# Інтерактивні обчислення та геометрія

[scheduler.ts](scheduler.ts) керує одним browser module [compute.worker.ts](compute.worker.ts), який виконує [API E2.4](../calculator/README.md). Парсинг, граф залежностей і математика працюють у Worker. У головному потоці — обмежена перевірка/копіювання повідомлень, черга, таймери та публікація snapshot. API незалежний від React; [plot session E2.7c/E2.8a](../plot/README.md) підключає його до одного редактора; readiness/error/retry оболонки E1.1 збережено окремо.

**E2.5 пройшов зовнішнє review за повідомленням користувача для `130bfb673779257ddb253727e200ef83b30117ff`.**
## Автоматичні slots package/P1

Звичайний explicit `plot.curves` API збережено для незалежних regressions. Product session надсилає повний документ у `rows` та `plot:{automatic:true,curves:[],viewport}`. Worker виконує один shared dependency/runtime; той самий sampling meter обмежує всі побудови. Результат має `geometry.automatic:true`, точні ID/source успішних drawable rows і чинні limits/viewport. Понад 8 drawable rows дають весь mathematical result плюс порожню geometry та явний `operation-budget`; scheduler відхиляє мовчазне пропускання, дублювання, чужі slots або вигадану cap-діагностику. Підготовчі помилки також доходять до відповідних UI-рядків. Числовий source слайдера — єдине значення змінної; presentation не надсилається у Worker.

## Атомарна група мережі package/P2

Необов’язковий `snapshot.network = {model?, bindings:[{rowId,binding}]}` передає повний DAG окремо від calculator rows. Тільки явно додані linked rows займають drawable slots; dependencies не губляться й cap 8 не піднято. Для linked rows Worker використовує forward та interval/secant propagation через DAG і той самий numerical sampler, без expanded helper rows.

Одна `publication.network` містить networkId, поточний forward, live formulas та markers за item ID; вона публікується разом із result/geometry. Runtime guards та scheduler перевіряють відповідність network/forward/source IDs, поточних inputs і marker→forward, крім чинних session/request/epoch/revision fences. Попередній мережевий frame має явний waiting-стан; sources, видалені з поточної моделі, та інший epoch не отримують попередньої геометрії. [Перевірки й межі](../../docs/P2_RESULTS.md).

## API й відповідальність власника

```ts
import { createComputationScheduler } from './scheduler.ts';

const scheduler = createComputationScheduler();
const unsubscribe = scheduler.subscribe(() => {
  const state = scheduler.getSnapshot(); // stable immutable reference до наступного переходу
  // state.phase === 'current': одна атомарна publication з усіма числами й діагностиками.
});
const versions = { documentEpoch: 1, mathRevision: 0, inputRevision: 0, viewportRevision: 0 };
const ticket = scheduler.submit({ rows: [
  { id: 'a', source: 'a=2' },
  { id: 'f', source: 'f(t)=t^2+a' },
  { id: 'call', source: 'f(3)' },
] }, versions);
const outcome = await ticket.completion;
// outcome.status === 'current': publication.result.value.rows[2].result.value.value === 11
// У реальному клієнті спершу перевірити discriminants status / ok / kind.

unsubscribe();
scheduler.dispose();
```

`submit({ rows, budget? }, versions)` синхронно повертає `{ requestId, completion }`. Source/ID і бюджети — E2.4; scheduler копіює вхід, не зберігає посилання на mutable дані власника. `requestId` генерується scheduler; усі чотири версії — невід'ємні safe integers. Немає parsing/evaluate у UI; інтерактивний Worker не виконує тривалі вузли P5. Константи бюджетів E2.4 винесені в [limits.ts](../calculator/limits.ts) зі збереженням старих exports; protocol/scheduler не імпортують Compute Engine в головний потік.

<a id="analysis-lane-e75"></a>
## Черга аналізу E7.5

[analysis-scheduler.ts](analysis-scheduler.ts) і [analysis.worker.ts](analysis.worker.ts) не займають чергу `compute.worker.ts` або геометричного Fit. Власник у [plot/session.ts](../plot/session.ts) запускає окремий snapshot за наявності P5 source, паралельно із запитом звичайного кадру. Analysis Worker має один target; `init → ready → run → started → result` (або явна відмова). [Протокол](analysis-protocol.ts) має `purpose:'analysis'`, версію 1, `sessionId`, `requestId` і чотири ревізії. Початок задачі та повторні/чужі повідомлення не дають публікації; `result` або `task-error` до відповідного `started` не завершують запит. Входи й відповіді проходять bounded wire/точні поля/cloneability; максимум 256 результатів та 200 000 UTF-16 units ключів, також діють спільні wire caps.

Скасування, supersede, `restart()` і `dispose()` від’єднують callbacks і **термінують Worker**: cancel не стоїть у повідомленнях за довгим синхронним циклом. Startup limit 5 s, watchdog 7 s після `run`, до одного автоматичного повтору актуального запиту за замовчуванням. Збій, скасування й відновлення видимі; зовнішня помилка не маскується під математичне число.

Після завершення session повторно звіряє authored target, epoch, усі ревізії, viewport і розмір. Лише поточний готовий набір результатів надсилається до інтерактивного Worker для атомарної публікації зі звичайними рядками, NN і геометрією. Не завершений довгий вузол дає локальне «очікується» і не заважає новому NN-кадру. Старі результати не серіалізуються, не створюють history-команди та не дають Fit/inspection право використати непоточний кадр.

Analysis, звичайний кадр і Fit розв’язують збережені рецепти live points з актуальних рядків і за потреби того самого linked-network snapshot. Пробні координати для перевірки залежностей не додаються до публікації аналізу. Команда Shuffle використовує проєкцію прийнятого актуального кадру й повторно звіряє її перед записом однієї authored-перестановки; результат зі старого viewport або документа не створює команди history. Якщо shuffle вкладений у довгий вузол, лише окремий Worker команди може його повторно обчислити за чинними бюджетами, і лише в дозволених залежностях цільового рядка. Звичайний графічний запит не має такого режиму.

Власник передає актуальні версії з document store при кожній зміні математичних залежностей. При заміні документа він передає новий `documentEpoch` разом із повним snapshot або одразу викликає `cancel()`. Scheduler знає останній переданий запит, а не читає store самостійно. У E2.5 усі revisions перевіряються консервативно, включно з input/viewport; тема не потребує submit. UI-інтеграція [E2.7c](../plot/README.md) відповідає за coalescing до rAF, debounce/flush тексту й позначення попереднього frame згідно з [§W](../../docs/IMPLEMENTATION_REFERENCE.md#workers).
## Черга, публікація та завершення

Максимум одна active і одна pending задача, включно зі startup. Новий запит негайно завершує promises попередніх active/pending як `superseded`, замінює pending й стає єдиною ціллю публікації. Уже надісланий синхронний виклик може працювати до відповіді або watchdog; наступна задача не надсилається, поки active slot не звільнений. Проміжні snapshots не накопичуються.

`getSnapshot()` має явні стани:

| `phase` | Дані та значення |
| --- | --- |
| `idle` | Новий scheduler або явний `restart()`; Worker створюється ліниво під час submit |
| `waiting` | Metadata найновішого запиту; необов'язкові `previous` і `recovery` |
| `current` | Одна `publication = { metadata, sessionId, result }` |
| `cancelled` | Скасована робота; необов'язковий `previous` явно лишається попереднім |
| `error` | `failure`, необов'язкові metadata й `previous`; старе число не є новим результатом |
| `disposed` | Термінальний стан без Worker, підписок, snapshot чи майбутніх публікацій |

`previous` зберігається лише як явно попередня publication; новий epoch прибирає його. `result` — **цілий** `CalculatorResult<CalculatorDocument>` E2.4: рядки, числа, AST, символи й локальні діагностики заморожуються та публікуються разом. `current` означає актуальну відповідь обчислювача, включно із зовнішньою математичною відмовою на кшталт `duplicate-row-id`; потрібно перевірити `result.ok`. Domain-помилка одного рядка не стає аварією Worker і не прибирає незалежні коректні рядки. Transport/lifecycle failure має окремі `phase: 'error'` і `failure.code`.

Кожна `completion` виконується рівно один раз, без reject: `current`, `superseded`, `cancelled`, `restarted`, `disposed` або `error`. `current` містить publication, інші статуси — metadata; `error` також містить failure. Це результат конкретного запиту в момент завершення; для поточного відображення потрібні `getSnapshot()`/підписка, бо завершена promise не змінюється після нового запиту. Відписка прибирає callback; винятки підписників ізольовані від lifecycle.
## Протокол і stale rejection

[protocol.ts](protocol.ts) задає типи й runtime guards для обох напрямків:

```text
init:     { type: 'init', protocol: 1, sessionId }
ready:    { type: 'ready', protocol: 1, sessionId }
evaluate: { type: 'evaluate', sessionId, requestId,
            documentEpoch, mathRevision, inputRevision, viewportRevision,
            snapshot: { rows: [{ id, source }], budget? } }
result:   { type: 'result', sessionId, requestId,
            documentEpoch, mathRevision, inputRevision, viewportRevision, result }
fault:    { type: 'fault', sessionId, code: 'protocol-error' }
taskFault:{ type: 'fault', sessionId, requestId,
            documentEpoch, mathRevision, inputRevision, viewportRevision, code: 'runtime-error' }
```

Protocol fault означає пошкоджену сесію; runtime fault несе всі metadata задачі й перевіряється так само, як результат. Застаріла відмова не замінює новішу успішну publication. `ready` підтверджує завантаження та створення runtime. До нього жодний evaluate не надсилається. Повторний ready не скидає watchdog active задачі.

Спочатку callback перевіряє, що належить чинному Worker. Потім перевіряються форма payload і session, усі metadata active запиту, його тотожність актуальній цілі та ID/source рядків відповіді. Valid stale/duplicate/wrong-version відповіді не звільняють active slot і не скидають таймер. Відповіді старої сесії, включно з callback, уже поставленим у чергу до terminate, не публікуються. Malformed payload спричиняє контрольовану відмову/recovery.

Wire gate відхиляє accessors, cycles, сторонні prototypes, sparse arrays, функції, nonfinite числа, невідомі поля повідомлень, невалідні типи діагностик/AST/значень та неправильні бюджети. Допустиме повторне посилання на дані без циклу. Повідомлення має максимум **400 000 відвіданих значень**, **2 000 000 UTF-16 units рядків і назв полів**, глибину **160**. Додатково діють `maxRows=1000` і сумарний source **200 000 units** E2.4. Перевищення не обрізає математичний результат: вхід дає `invalid-request`, надмірна/некоректна відповідь runtime — контрольовану runtime-відмову задачі. Public uncloneable/proxy input теж дає контрольований `invalid-request`; валідний наступний submit може виправити такий вхід. При невалідних metadata outcome використовує нульові версії з власним requestId, а не публікує їх як результат.

E2.6 додає до calculator AST лише унарні `identity`/`sigmoid`/`relu`; [реєстр і числові межі](../math/README.md#activations-e26). Обидва guards результату перевіряють ці heads та їхню точну арність; решта whitelist і wire-ліміти збережені. Формат повідомлень і protocol version 1 не змінені. [Браузерний сценарій E2.6](../../test/browser/activations.check.mjs) передає source після MathLive keyboard/copy/paste/remount у той самий default compute Worker, отримує числа/локальні діагностики й перевіряє відновлення після помилки. Scheduler, readiness/retry та серверний контракт не змінені.
<a id="sampling-e27b"></a>
## Геометрія E2.7b

**Зовнішнє review пройдено за повідомленням користувача для `6323fd491ca4970e96a99607ee8b39eef8591cef`.** `ComputeSnapshot` додатково приймає необов’язкове `plot: { curves: [{id,source}], viewport, budget? }`. `rows` зберігає формат E2.4 й надає контекст визначень. Від 1 до 8 кривих мають різні ID; сумарний source рядків і кривих обмежений 200 000 units. [Viewport, алгоритм і бюджети sampler](../plot/sampling/README.md) — основний контракт геометрії. Без `plot` scalar API працює як раніше.

```ts
const ticket = scheduler.submit({
  rows: [{ id: 'a', source: 'a=2' }],
  plot: {
    curves: [{ id: 'curve', source: 'y=a*x^2' }],
    viewport: { xMin: -2, xMax: 2, yMin: -2, yMax: 5, width: 800, height: 600 },
    budget: { maxEvaluations: 10000 },
  },
}, versions);
```

[Worker evaluator](evaluate.ts) обробляє authoritative snapshot: scalar document, не більше однієї підготовки E2.7a на кожну криву, потім її sampler. Підготовка не повторюється для кожного x. Один meter охоплює всі криві та час calculator/preparation; локальна відмова однієї кривої не вилучає незалежних. Після завершення всього запиту `result`-повідомлення й publication мають необов’язкову `geometry: { viewport, limits, curves: [{id,source,result}] }`. Числа, геометрія, gaps, статистика, локальні діагностики й metadata публікуються атомарно. Проміжних frame/progress publication немає. Фінальний budget-exhausted результат явно позначений і не є повністю уточненою кривою.

Protocol version 1 розширено додатковими полями та control-повідомленнями:

```text
cancel:    { type: 'cancel', sessionId, requestId, documentEpoch,
             mathRevision, inputRevision, viewportRevision }
cancelled: { type: 'cancelled', ті самі metadata }
result:    { попередні поля, geometry? }
```

При supersession sampler scheduler надсилає не більше одного `cancel` на active задачу, залишаючи лише latest pending. Worker обробляє його між timer tasks, завершує стару роботу відповіддю `cancelled` без геометрії, і тоді scheduler звільняє active slot та передає latest snapshot. Ack перевіряється за session/requestId/усіма revisions до зміни slot/watchdog; ack для ще актуального запиту є protocol failure. Public `cancel()` зберігає hard terminate, як описано нижче; watchdog/recovery/dispose також не залежать від cooperative ack. Синхронний scalar API не намагається обробляти cancel усередині монолітного виклику.

Guards перевіряють plain структуру, status, діагностики, finite coordinates, x-межі viewport, strict ordering, повне покриття viewport сегментами/gaps без перетинів, точний vertices count і сумарні evaluations/vertices budgets. Scheduler додатково звіряє viewport, captured limits, кількість кривих і їхні ID/source із active request. Відсутня/підмінена геометрія не стає current. Wire-обмеження E2.5 доповнено консервативним обліком вузлів/рядків і **8 000 000 логічних JSON UTF-16 bytes** на повідомлення (`2 * JSON.stringify(message).length`); геометрія має окремий cap 2 000 000 bytes. Oversize/malformed input дає `invalid-request`, неприпустимий runtime payload — контрольовану runtime failure, без мовчазної передачі префікса.

Координати є звичайними числовими масивами. Structured clone створює власну копію для отримувача; main thread глибоко заморожує publication. Typed arrays, ArrayBuffer і transfer lists у цьому розширенні не допускаються, тому повторна передача не detach чинний frame. Readiness/retry E1.1 та standalone scalar requests збережені; [E2.7c](../plot/README.md) підключає renderer/plot UI. [Перевірки й обмеження E2.7b](../../README.md#семплювання-й-геометрія-e27b).
<a id="fit-protocol-e29d2e"></a>
## Fit wire-контракт E2.9d.2e

**Зовнішнє review e пройдено для `ef6fe4b` за повідомленням користувача.** [fit-protocol.ts](fit-protocol.ts) — окремий контракт; dispatch додано лише у [f.1 нижче](#fit-worker-e29d2f1), без scheduler/store/session/history/UI. Interactive `ComputeInput`/`ComputeResponse`, їхня version 1 й scalar/plot поведінка збережені. Числовий алгоритм [estimator c](../plot/sampling/README.md#curve-bounds-e29d2c) та [арифметика d](../../docs/CURVE_FIT_CONTRACT.md#curve-fit-arithmetic-e29d2d) збережені; optional shared-deadline/runtime API c описано у f.1.

Кожне fit-повідомлення має `protocol:1`, `purpose:'fit'`, `sessionId`, `requestId`, `intentId` та всі чотири document versions. Типи навмисно відокремлені від interactive protocol:

| Тип | Додаткові поля |
| --- | --- |
| `fit-request` (`FitRequest`) | `snapshot:FitSnapshot` |
| `fit-cancel` (`FitCancel`) | Лише identity цільового запиту, без snapshot |
| `fit-result` (`FitResult`) | Повний захоплений `snapshot`, `result:FitOutcome`; у f.1 — optional `singleton:FitSingleton` |
| `fit-cancelled` (`FitCancelled`) | Лише identity; це ack, не успішна оцінка |

`FitSnapshot` містить authoritative `curve:{id,source}`, впорядковані `rows:[{id,source}]` контексту, чотири bounds `viewport`, цілий `extent:{width,height}`, замкнений X-`interval`, явну `accuracy:{absoluteTolerance,relativeTolerance}` c та **повні** `limits:{preparation,sampling}`. Preparation включає всі поля `REAL_LIMITS` і `DOCUMENT_LIMITS`, sampling — усі поля `SAMPLING_LIMITS`; пропущені defaults, невідомі або підвищені ліміти відхиляються. Дозволені лише додатні цілі зниження чинних caps. Viewport/extent проходять чинний `isViewport`; endpoints I побітово збігаються з X viewport, включно зі знаком нуля. ID контексту унікальні; selected curve може один раз бути присутньою у context лише з тотожним source. Цей самий рядок рахується один раз; інший source або повторний context ID відхиляються; кількість рядків **разом із curve**, сумарний source й довжина кожного source вкладаються в захоплені preparation limits. AST, підготовлені engine-об'єкти й callbacks не є authoritative вхідними полями. Fit scheduler f.2 копіює/фіксує snapshot до dispatch; сам guard не захоплює store й не парсить source.

`FitOutcome` зберігає п'ять discriminated outcomes c: `estimated`, `empty-domain`, `unresolved`, `budget-exhausted`, `cancelled`. Лише `estimated` має `bounds`, `sampleBounds`, `residuals`, `tolerance`; зайві success-поля в інших outcomes відхиляються, навіть коли `coverageComplete=true`. Окремий `preparation-failed` має лише calculator diagnostic й не підміняє математичний empty-domain. Причини unresolved/budget та відповідні point diagnostics перевіряються за фактичним API c. `fit-cancelled` не містить часткових результатів; збережений estimator outcome `cancelled` також не придатний для арифметичного fit.

Внутрішні `Infinity` у range/slope coverage не проходять finite-only `isWireData`. `FitWireRange` використовує числа або явні `'-infinity'`/`'+infinity'`, зберігаючи кожну межу окремо та її порядок. Наприклад, `[-Infinity,Infinity]` стає `['-infinity','+infinity']`, `[0,Infinity]` — `[0,'+infinity']`. Це **невідома оцінка**, не доказ математичної необмеженості. `invalid`/`uncertain` частини не вилучаються й не замінюються на empty; domain, slope та openness усіх частин зберігаються. X/endpoints, probes, success bounds і статистика лишаються скінченними числами. Невідомий slope допустимий і для `estimated` (наприклад, sqrt endpoint); невідомий range допустимої частини блокує success.

Публічні API:

- `isFitSnapshot`, `isFitInput`, `isFitResponse` спершу застосовують bounded plain-data gate; потім exact keys, типи, caps і узгодженість. Загальні `WIRE_LIMITS` незмінні: 400 000 відвідувань, 2 000 000 UTF-16 units, depth 160 та 8 000 000 логічних JSON UTF-16 bytes. Додатковий `FIT_WIRE_LIMITS.maxOutcomeBytes` дорівнює чинному `PLOT_LIMITS.maxGeometryBytes` (2 000 000). Немає truncation, cycles, accessors, sparse arrays, сторонніх prototypes, symbol/non-enumerable полів або typed arrays. Plain null-prototype objects і повторні посилання без циклу допустимі; throwing/revoked proxies дають `false`.
- `matchesFitRequest(response, request)` повторно перевіряє обидва повідомлення й звіряє session/request/intent, epoch/revisions та **весь** echoed snapshot: source/ID, порядок контексту, I, viewport/extent, accuracy й кожний limit. Порядок полів об'єкта неважливий, знак нуля важливий. Сам `isFitResponse` не перевіряє належність іншому запиту. Ack звіряється за всіма identity-полями; чи справді був запитаний cancel, перевіряє lifecycle f.2.
- `isFitBoundsOutcome(value,snapshot)` перевіряє окремий wire outcome c. `encodeFitEstimate(trustedOutcome,snapshot)` лише кодує Infinity й перевіряє відповідність; невідповідний outcome дає `RangeError`. Encoder приймає довірений числовий outcome c, не довільний raw payload з accessors. `decodeFitEstimate(unknown,snapshot)` спершу застосовує guard, потім відновлює внутрішній `EstimatedCurveBounds` або повертає `undefined`. Жоден adapter не обчислює криву й не змінює status.

Coverage має в правильному порядку повністю й без перетинів покривати I, з одним власником кожного стику та закритими зовнішніми endpoints. Вироджена частина — лише замкнена точка. `coverageComplete` точно відповідає «всі частини invalid або valid зі скінченним range», а не достатності точності. Кожна унікальна finite-проба належить рівно одній не-invalid частині. Для success вона також вкладається в локальний range; кожний закритий valid endpoint має пробу. Outer bounds точно є min/max range усіх valid частин, sampleBounds — min/max проб; виконуються `L≤l≤u≤U`, точні residuals `[l−L,U−u]`, формула tolerance c та обидві нерівності точності. Empty потребує всіх invalid частин і відсутності успішних проб. Невідповідність bounds у failure може лишатися діагностичними даними, але не стає success.

Statistics — невід'ємні safe counters та finite `elapsedMs≥0`, перевірені проти захоплених sampling caps. Evaluations не менші за кількість успішних проб; `records` — high-water mark, тому не обов'язково дорівнює coverage+probes: він охоплює також невдалі point-виклики й один резерв subdivision. Enclosures/depth/AST counters мають узгоджені структурні нижні/верхні межі; нуль enclosures допускає лише початковий untouched uncertain interval. Budget reasons evaluations/intervals/depth узгоджуються з досягнутим лімітом. Час відповіді може перевищувати deadline; guard не перетворює виміряний elapsed у гарантію wall-clock чи математичний доказ.

**Межа довіри:** guard доводить форму, внутрішню узгодженість числових тверджень та належність snapshot, але не правильність raw domain/range/slope або те, що Worker справді обчислив наведені дані з source. Самоузгоджені вигадані числа можуть пройти structural gate. Числова семантика лишається відповідальністю довіреного preparation/runtime/domain kernel; актуальність store/publication/extent перед commit — майбутньої session g.

**Singleton — окреме твердження math layer.** У f.1 додано optional `FitResult.singleton`: `{basis:'independent-of-x',value}` або `{basis:'singleton-domain',x,value}`. Математичний helper [curveSingletonEvidence](../plot/sampling/singleton.ts) встановлює першу підставу лише коли повністю розгорнутий і валідований raw AST не містить x, включно з unused authored arguments; k бере з успішної проби того самого runtime після завершеного estimator. Другу підставу дає повне покриття c: всі частини invalid, крім однієї замкненої valid точки з успішною пробою. Немає спрощення `x-x`/`0*x`, solver або висновку зі збігу проб/малого span. Нерозпізнана константа лишається звичайним range.

Guard дозволяє singleton лише для `estimated`, перевіряє exact keys/basis, finite k у bounds і збіг усіх успішних проб із k; для singleton-domain також перевіряє точкове valid-покриття й X проб. Він **не доводить** незалежність source від x або істинність domain kernel. Джерело довіри — виконання математичного шару Worker, а не raw payload від стороннього відправника. Future session g після identity/актуальності може передати `{kind:'singleton',value}` до d лише з цією підставою; інакше — `{kind:'range'}`. Без singleton навіть `L=U` дає `degenerate-range`. Preparation failures/cancel/budget/empty ніколи не несуть singleton. Версія fit protocol лишається 1: це additive optional поле ізольованого API без наявного UI consumer; старий guard e відхилить нове поле, а не прийме його мовчки.

[Вісім груп перевірок](../../test/unit/fit-protocol.test.ts) містять незалежні valid лінійний/sqrt приклади, усі реальні outcomes c з clone/JSON round-trip, бюджетні причини й cancel, іноземні source/IDs/версії/контекст/limits, coverage/endpoints/числові суперечності, caps та uncloneable payloads. Окремий тест навмисно показує межу structural guard на математично неправдивому, але самоузгодженому source/result.

<a id="fit-worker-e29d2f1"></a>
## Fit Worker-виконавець E2.9d.2f.1

**Зовнішнє review пройдено для `ac98fbc` за повідомленням користувача; незалежні перевірки й межі — у README тулу.** [fit-worker.ts](fit-worker.ts) має лише `createFitWorker()` зі статичним Vite URL та `{type:'module'}`. [fit.worker.ts](fit.worker.ts) підключає message/messageerror до [fit-executor.ts](fit-executor.ts). Factory й [fit-worker-protocol.ts](fit-worker-protocol.ts) не завантажують математичний runtime у main thread. Endpoint не створює Worker сам, не має pending slot, scheduler, watchdog, automatic retry/recovery, publication, store/history або UI. Завершення Worker через `terminate()` й зовнішні listeners належать caller'у; керований lifecycle реалізовано окремим f.2 нижче.

Startup і failures мають окремі строгі exact-schema guards `isFitWorkerInput`/`isFitWorkerResponse` із чинними wire caps:

| Повідомлення | Поля понад protocol/purpose/sessionId |
| --- | --- |
| `fit-init` / `fit-ready` | Лише type; ready після створення чинного calculator runtime |
| `fit-fault` | `code` зі значенням `protocol-error` або `startup-error`; до init sessionId=`uninitialized` |
| `fit-task-fault` | Повна request/intent/epoch/revisions identity та `code` зі значенням `busy` або `runtime-error` |

Ініціалізація одноразова. Чужі session/purpose, malformed payload, повторний init та messageerror дають protocol fault, не змінюючи active job. Foreign cancel з коректною schema і невідповідною request/intent/версією мовчки ігнорується; wrong-session дає protocol fault, також без скасування. `matchesFitWorkerRequest` перевіряє повну належність result/ack/task-fault; session faults/ready не є відповіддю задачі.

Endpoint синхронно фіксує власну deep-frozen structured clone запиту до першого yield. [fit-evaluate.ts](fit-evaluate.ts) виконує `prepareExplicitCurve(curve,rows,limits)` **один раз**, потім c з цим prepared raw AST та тим самим екземпляром calculator point runtime. [Refinement h для доведених арифметичних констант](../../docs/CURVE_FIT_CONTRACT.md#curve-fit-constant-refinement) уточнює valid range всередині c до перевірки residual; singleton evidence формується лише після `estimated`, протокол/guards не змінені. Між запитами немає prepared/source cache. Preparation failures зберігають calculator diagnostic, включно з budgets; empty-domain повертає лише estimator. Unexpected throw, invalid/oversize outcome або failure `postMessage(result)` дають task runtime fault із захопленою identity. Якщо також неможливо передати fault, результат не публікується: виявлення мертвого transport/timeout належить f.2, повторів усередині endpoint немає.

Один deadline починається перед yield/preparation і дорівнює захопленому `sampling.maxTimeMs`. Preparation отримує `min(свій cap, floor(залишок))` для real/document time; нульовий залишок дає time-budget без запуску preparation. Optional довірений `BoundsExecution` c передає той самий startTime/runtime: estimator рахує elapsed разом із preparation, probes отримують звужений залишок, всі інші caps незмінні. Майбутній startTime відхиляється. Числовий алгоритм, standalone defaults і ліміти c не змінені; echoed snapshot зберігає початкові caps. Deadline не є обіцянкою точного wall-clock: синхронна preparation/engine operation має чинні cooperative gates, hard terminate виконує окремий f.2.

Поки job active, будь-який наступний fit-request одразу отримує свій task-fault `busy`; ніякий request не зберігається як pending. Це також стосується повторної доставки request під час його виконання; caller має не дублювати активний dispatch. Лише cancel, що збігається за session/request/intent і всіма версіями, встановлює прапорець. Endpoint перевіряє його до preparation, estimator — на task yields/gates. Після виходу з роботи повертається рівно один `fit-cancelled` без partial outcome; повторний/пізній cancel не генерує додатковий ack. Active slot звільняється після result/ack/fault, наступний запит обробляється тим самим Worker. Cancel не перериває синхронний виклик посеред операції.

Перевірки: [8 unit/integration груп](../../test/unit/fit-worker.test.ts) з незалежними числами, singleton/d, snapshot mutation, лічильниками однієї preparation/shared runtime, детермінованим спільним deadline, lowered caps, busy/foreign/cancel, fault injection та exact guards. [Browser fixture](../../test/browser/fit-worker.check.mjs) збирає й запускає справжній production module Worker через factory, без scheduler: числа/контекст/raw domain/singleton, preparation/budget failures, busy/foreign/malformed, cancel під час роботи й наступний request, click/rAF main thread, terminate та фактичне зникнення browser targets у п'яти повторних циклах. Fixtures не входять у продуктовий dist.

Семантику clone/task delivery й module Worker перевірено 24.10.2026 за [MDN Worker.postMessage](https://developer.mozilla.org/en-US/docs/Web/API/Worker/postMessage) і [Vite Workers](https://vite.dev/guide/features.html#web-workers). Фактичні результати та межі загального gate — у [README тулу](../../README.md#fit-worker-виконавець-e29d2f1). Окремий f.2 нижче реалізує чергу/watchdog/recovery/cleanup навколо цього endpoint.

<a id="fit-scheduler-e29d2f2"></a>
## Fit scheduler E2.9d.2f.2

[fit-scheduler.ts](fit-scheduler.ts) додає незалежний від React `createFitScheduler(options?)` навколо готового f.1. Один scheduler створює Worker ліниво, тримає один active та один latest pending. Немає зв'язку з interactive publications, meter, plot session, store/history або UI; два scheduler можуть працювати одночасно з окремими snapshot і бюджетами. Session g володіє scheduler і створює його за першою валідною командою; [session ownership](../plot/README.md#session-команда-curve-fit-e29d2g). Нового UI-запуску ще немає. Зовнішнє review f.2 пройдено для `2884cb8` за повідомленням користувача; незалежні 4 серверні + 301 unit/integration, build, 136/136 browser та додаткові lifecycle-послідовності без блокерів.

```ts
import { createFitScheduler } from './fit-scheduler.ts';
import type { FitSnapshot } from './fit-protocol.ts';

function runFit(snapshot: FitSnapshot) {
  const scheduler = createFitScheduler();
  const ticket = scheduler.submit(snapshot,
    { documentEpoch: 1, mathRevision: 2, inputRevision: 3, viewportRevision: 4 }, 'fit-intent-1');
  // Власник зберігає scheduler до завершення/скасування роботи.
  return { scheduler, ticket }; // await ticket.completion; потім scheduler.dispose().
}
```

`submit(snapshot, versions, intentId)` синхронно повертає `FitTicket = {requestId, completion}`. Власник задає непорожній intent token до 128 units та чотири версії; requestId генерує scheduler, sessionId — кожне нове створення Worker. Snapshot має повну форму e з явною точністю й усіма лімітами. Bounded guards та власна deep-frozen structured clone застосовуються **до** повідомлення підписникам/dispatch. Подальші мутації caller'а не змінюють очікуваний або відтворений запит. Некоректний вхід завершується `invalid-request`, інвалідує попередню роботу й не проходить у Worker; валідний submit виправляє input error без restart. При невалідній identity completion містить власний requestId, intentId=`invalid` та нульові версії, які не публікуються як обчислення.

`getSnapshot()` повертає незмінне посилання до наступного переходу. `FitSchedulerState` має `idle`, `waiting` з metadata й optional recovery, `current` з цілим `FitResult`, `error` з failure/optional metadata, `cancelled` та термінальний `disposed`. Попередня fit publication не переноситься у waiting: чинний interactive frame належить його окремому scheduler. `subscribe(listener)` повертає відписку; observer exceptions ізольовані. Після reentrant submit/cancel/restart/dispose scheduler перечитує чинні slots; disposed припиняє також решту поточної нотифікації.

Кожна promise виконується рівно раз без reject: `current` із замороженою `publication:FitResult`; `superseded`, `cancelled`, `restarted`, `disposed` із `FitMetadata`; `error` також із failure. Metadata містить requestId/intentId/epoch та всі revisions; session/protocol/purpose і повний захоплений snapshot присутні у publication. Завершена promise описує свій момент завершення; актуальний стан читається через `getSnapshot()`. Математичні `preparation-failed`/`empty-domain`/`unresolved`/`budget-exhausted`/estimator `cancelled` залишаються перевіреними current outcomes, не запускають recovery й не є дозволом застосувати viewport.

Ready потрібний до dispatch. Callback спершу перевіряє чинний екземпляр Worker, bounded wire/schema, session/request/intent/усі revisions. Wire-safe повідомлення з явним іншим purpose ігнорується. Result додатково проходить `matchesFitRequest`: весь echoed snapshot, включно зі знаком нуля, порядком rows, interval, viewport, extent, accuracy й limits, та узгоджений outcome. Тільки ще актуальний target отримує current; результат superseded active може звільнити slot, але не публікується. Guard не доводить математичну істинність сторонніх чисел: її джерело — довірений runtime f.1; store/extent/accepted-result fences перед commit належать g.

Supersession завершує старі tickets як superseded, замінює pending та надсилає **один** cooperative cancel active запиту. Slot залишається зайнятим до його перевіреного result/ack/fault або watchdog. `fit-cancelled` приймається лише за повною identity **та** встановленим фактом запиту cancel цього active; unsolicited ack ігнорується навіть для вже superseded ticket. Foreign/stale/duplicate result/ack/task-fault, інша session та duplicate ready не звільняють slot і не вимикають watchdog. Некоректний payload або result з правильною identity, але підміненим snapshot, дає `malformed-response`; matching task fault — `runtime-error` або `worker-busy`, session startup fault — `startup-error`.

`FitSchedulerOptions` використовує чинні `SchedulerOptions` і той самий `SCHEDULER_LIMITS`, без підвищення timeouts: startup 5000 мс, watchdog 2000 мс, одна automatic спроба за весь строк життя scheduler; допустимі діапазони й правила — нижче. Main-thread timer має власний generation fence: знятий startup/watchdog callback не може завершити наступну роботу. Constructor/postMessage/error/messageerror/startup/watchdog/malformed/runtime failures виконують hard terminate, cleanup і bounded replay лише останнього ще актуального повного snapshot. Request/intent/promise збережені, sessionId новий. Успіх, ready, cancel і ручний restart не поновлюють lifetime budget. Вичерпання спроб дає error latch; нові submit — `recovery-required`, доки власник не викличе restart.

Explicit `cancel()` hard-terminate завершує ще актуальну роботу як cancelled; `restart()` — як restarted і прибирає error latch; `dispose()` ідемпотентно завершує її як disposed, прибирає Worker/listeners/timers/підписки й забороняє нову роботу. Старі callbacks і recovery microtasks перевіряють live session/generation/disposed; після dispose не створюється новий Worker. Cancel/restart не запускають fit самі — власник подає новий поточний snapshot.

Перевірки: [детерміновані unit/integration](../../test/unit/fit-scheduler.test.ts) з реальним математичним outcome f.1 і fake lifecycle clock; [browser suite](../../test/browser/fit-scheduler.check.mjs) та [fixture](../../test/browser/fit-scheduler-fixture/index.html) зі справжнім module Worker. Adversarial Worker змінює лише доставку справжнього результату або навмисно зависає/помиляється. Перевіряються незалежні числа, burst/ack, delayed/duplicate, native hard terminate/recovery, click/rAF, одночасні незалежні interactive обчислення `11 → 14`, повторні lifecycle й фактичне закриття targets. Fixture не входить у продуктовий dist. Фактичні результати — у [README тулу](../../README.md#fit-черга-й-lifecycle-e29d2f2).

Семантику hard terminate, clone/task delivery та статичного module Worker повторно звірено 24.10.2026 із [MDN terminate](https://developer.mozilla.org/en-US/docs/Web/API/Worker/terminate), [MDN postMessage](https://developer.mozilla.org/en-US/docs/Web/API/Worker/postMessage) і [Vite Workers](https://vite.dev/guide/features.html#web-workers). Ці APIs не гарантують точного wall-clock чи всіх performance budgets.
## Cancel, watchdog, recovery і dispose

Цей розділ задає чинну політику interactive scheduler E2.5/E2.7b, повторно використану окремим fit scheduler f.2. Відмінності типів outcomes і fit ack guards описано вище.

`cancel()` негайно завершує ще актуальні promises як `cancelled`, очищає slots/timer/listeners і викликає **`terminate()`**. Cancel-повідомлення не використовується як спосіб перервати синхронний API E2.4. Наступний submit створює новий Worker і передає повний snapshot.

Початкові запобіжники `SchedulerOptions`:

| Параметр | Типово | Допустимий діапазон |
| --- | --- | --- |
| `startupTimeoutMs` | 5000 мс | Ціле 1–60 000 мс, від конструктора до ready |
| `watchdogMs` | 2000 мс | Ціле 1–60 000 мс, від dispatch до валідної відповіді active |
| `maxAutomaticRestarts` | 1 | Ціле 0–2, на весь строк життя scheduler |

`createWorker` дозволяє підставити фабрику для integration-тестів; типова фабрика використовує статичний Vite URL і `{ type: 'module' }`. Некоректні options дають `RangeError` до створення scheduler/запитів.

Watchdog живе в головному потоці й завершує завислий Worker через terminate. Після constructor/postMessage/error/messageerror, startup timeout, watchdog, malformed response чи runtime fault допускається обмежений automatic restart. Він переносить **лише останній ще актуальний повний snapshot**, зберігаючи його requestId/promise до успіху або остаточної відмови. Нові запити можуть замінити його під час recovery. Старі active/pending не відтворюються. Ліміт не скидається через ready, успішний результат чи ручний restart; нескінченного automatic recovery немає.

Після вичерпання спроб актуальна promise завершується `error`, Worker прибирається, нові submit дають `recovery-required`. Явний `restart()` завершує незавершену роботу як `restarted`, прибирає сесію/попередній snapshot і знімає цей error latch. Потім власник викликає submit із поточними source/versions. Ручний restart/cancel не витрачає додаткової automatic спроби, але й не поновлює вичерпаний бюджет. `dispose()` ідемпотентний, завершує promises як `disposed`, прибирає timers/listeners/Worker/підписки й блокує також queued recovery та пізні callbacks. Submit після dispose завершується `disposed` без створення Worker.

Браузерні timers залежать від доступності головного потоку й throttling; 2000 мс не є обіцянкою точного wall-clock дедлайну. Копіювання й валідація повідомлень теж мають вартість. Запобіжники не доводять бюджети PERF чи закриття O-04. Серверний контракт не змінений; немає залежності від SharedArrayBuffer, COOP/COEP чи обчислень на сервері. Семплювання числової геометрії додано в E2.7b вище; renderer/UI додані в [E2.7c](../plot/README.md), окрема analysis lane лишається наступним ID.

Семантика module Worker/terminate перевірена 14.10.2026 за [HTML Standard](https://html.spec.whatwg.org/multipage/workers.html#dom-worker-terminate); clone-передача й event loop — [Worker.postMessage](https://developer.mozilla.org/en-US/docs/Web/API/Worker/postMessage), статичний URL та `{ type: 'module' }` — [Vite Workers](https://vite.dev/guide/features.html#web-workers).
## Перевірки

- [scheduler.test.ts](../../test/unit/scheduler.test.ts): typed guards, bounds, незалежні числа, переходи, повне завершення promises, усі metadata, повторні ready/response, injected constructor/postMessage/error/messageerror, startup/watchdog, обмежений replay, recovery, reentrant observers і cleanup. Fake timers перевіряють, що stale ready/response не вимикають watchdog і dispose не запускає queued restart.
- [scheduler.check.mjs](../../test/browser/scheduler.check.mjs): production Vite build окремого [fixture](../../test/browser/scheduler-fixture/index.html) у `/tmp`, через спільний `createToolServer`. Default factory запускає справжній module Worker з продуктовим API E2.4 без DOM. Adversarial fixture змінює доставку **справжніх** результатів, навмисно зависає в синхронному нескінченному циклі або дає startup/error/malformed failure. Старі callbacks відтворюються з реально отриманих browser events; математичні числа не підміняються.
- Перевіряються burst 100 запитів/один pending, `11 → 14`, epoch, delayed/duplicate, cancel, bounded restart, main-thread click/rAF під час hang, local domain/outer diagnostics, retry після справжньої HTTP-відмови, dispose та 10 повторних lifecycle. Після cleanup перевіряються і listener/terminate облік, і фактичне закриття native browser targets. Це перевірка lifecycle, не вимір усієї пам'яті чи P1–P5.

```sh
node --test tools/neural-network-lab/test/unit/scheduler.test.ts
NNLAB_ARTIFACTS=/tmp/nnlab-e2.5 node --test tools/neural-network-lab/test/browser/scheduler.check.mjs
```

Фактичні результати, середовище й review status — у [README тулу](../../README.md#інтерактивний-worker-e25). Fixture/test hooks не входять у штатний `dist` і не видаються продуктовим сервером.
## Числова точка E2.8a

Наявні `plot.curves` — слоти графічних source: кожний проходить `preparePlot` один раз у Worker. Успішний результат слота є `SampledCurve` або явним `NumericPoint = { kind: 'point', coordinates: [x,y] }`. Точка не має сегментів/gaps і не маскується повтореною вершиною. `rows` лишається чинним контекстом scalar-змінних/користувацьких функцій; source/ID повертаються без змін. Calculator document також підтримує point-row/result, його AST guard перевіряє точну арність `Point`.

Обидва числа точки мають бути скінченними. Geometry guard перевіряє точну форму пари, відхиляє сторонні поля/типи й застосовує спільні wire/geometry caps; скінченні offscreen координати дозволені без clamp. Одна точка споживає одну evaluation й одну vertex зі спільного frame meter, а її координати поділяють real/document бюджети. Час підготовки й обчислення входить до frame deadline. Production limits не підвищені.

Cancellation перевіряється до/після обробки кожного слота; синхронний runtime має кооперативні gates і scheduler watchdog. Сесії, усі revisions/request IDs, перевірки authoritative source/ID, latest-only publication, structured clone/freeze, cancellation, recovery й dispose використовують наявний шлях E2.5/E2.7b. [Перевірки](../../test/unit/points.test.ts), [browser Worker](../../test/browser/sampling.check.mjs) і [MathLive/renderer stale-response](../../test/browser/plot.check.mjs).

## Ізольований файловий Worker P3

`persistence.worker.ts` — окремий короткоживучий module Worker для import/export: JSON/migration/validation, resource SHA-256/decode та candidate CE/forward. Він не отримує поточні jobs/frames/AST caches і не підміняє interactive/fit sessions. [client.ts](../persistence/client.ts) тримає одну latest-only операцію з requestId, hard terminate на cancel/supersede/dispose/finish/error і watchdog 10 с. Late/duplicate callbacks не застосовуються. File controls не запускають export паралельно з validation.

`prepared` містить повністю перевірені document/selection/workspace/work/resources; controller перевіряє власне покоління й поточний dirty перед `replaceWork`. Новий document epoch відкидає старі interactive/fit результати штатним протоколом. Candidate math errors є допустимими локальними diagnostics; structural/resource errors не змінюють live store. [Формат і guards](../../docs/FILE_FORMAT.md), [докази](../../docs/P3_RESULTS.md).
