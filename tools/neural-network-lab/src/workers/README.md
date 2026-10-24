# Інтерактивні обчислення та геометрія

[scheduler.ts](scheduler.ts) керує одним browser module [compute.worker.ts](compute.worker.ts), який виконує [API E2.4](../calculator/README.md). Парсинг, граф залежностей і математика працюють у Worker. У головному потоці — обмежена перевірка/копіювання повідомлень, черга, таймери та публікація snapshot. API незалежний від React; [plot session E2.7c/E2.8a](../plot/README.md) підключає його до одного редактора; readiness/error/retry оболонки E1.1 збережено окремо.

**E2.5 пройшов зовнішнє review за повідомленням користувача для `130bfb673779257ddb253727e200ef83b30117ff`.**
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

`submit({ rows, budget? }, versions)` синхронно повертає `{ requestId, completion }`. Source/ID і бюджети — E2.4; scheduler копіює вхід, не зберігає посилання на mutable дані власника. `requestId` генерується scheduler; усі чотири версії — невід'ємні safe integers. Немає parsing/evaluate у UI, patches, математичного кешу чи тривалого analysis Worker. Константи бюджетів E2.4 винесені в [limits.ts](../calculator/limits.ts) зі збереженням старих exports; protocol/scheduler не імпортують Compute Engine в головний потік.

Власник передає актуальні версії з document store при кожній зміні математичних залежностей. При заміні документа він передає новий `documentEpoch` разом із повним snapshot або одразу викликає `cancel()`. Scheduler знає останній переданий запит, а не читає store самостійно. У E2.5 усі revisions перевіряються консервативно, включно з input/viewport; тема не потребує submit. UI-інтеграція [E2.7c](../plot/README.md) відповідає за coalescing до rAF, debounce/flush тексту й позначення попереднього frame згідно з [§W](../../IMPLEMENTATION_PLAN.md#workers).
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

**Реалізовано, очікує зовнішнього review.** [fit-protocol.ts](fit-protocol.ts) — окремий контракт без dispatch, Worker lifecycle, session, history або UI. Interactive `ComputeInput`/`ComputeResponse`, їхня version 1 й scalar/plot поведінка збережені. [Числовий estimator c](../plot/sampling/README.md#curve-bounds-e29d2c) та [арифметика d](../../docs/CURVE_FIT_CONTRACT.md#curve-fit-arithmetic-e29d2d) не змінені.

Кожне fit-повідомлення має `protocol:1`, `purpose:'fit'`, `sessionId`, `requestId`, `intentId` та всі чотири document versions. Типи навмисно відокремлені від interactive protocol:

| Тип | Додаткові поля |
| --- | --- |
| `fit-request` (`FitRequest`) | `snapshot:FitSnapshot` |
| `fit-cancel` (`FitCancel`) | Лише identity цільового запиту, без snapshot |
| `fit-result` (`FitResult`) | Повний захоплений `snapshot`, `result:FitOutcome` |
| `fit-cancelled` (`FitCancelled`) | Лише identity; це ack, не успішна оцінка |

`FitSnapshot` містить authoritative `curve:{id,source}`, впорядковані `rows:[{id,source}]` контексту, чотири bounds `viewport`, цілий `extent:{width,height}`, замкнений X-`interval`, явну `accuracy:{absoluteTolerance,relativeTolerance}` c та **повні** `limits:{preparation,sampling}`. Preparation включає всі поля `REAL_LIMITS` і `DOCUMENT_LIMITS`, sampling — усі поля `SAMPLING_LIMITS`; пропущені defaults, невідомі або підвищені ліміти відхиляються. Дозволені лише додатні цілі зниження чинних caps. Viewport/extent проходять чинний `isViewport`; endpoints I побітово збігаються з X viewport, включно зі знаком нуля. ID у curve/контексті унікальні; кількість рядків **разом із curve**, сумарний source й довжина кожного source вкладаються в захоплені preparation limits. AST, підготовлені engine-об'єкти й callbacks не є authoritative вхідними полями. У майбутній queue власник має копіювати/фіксувати snapshot до dispatch; сам guard не захоплює store й не парсить source.

`FitOutcome` зберігає п'ять discriminated outcomes c: `estimated`, `empty-domain`, `unresolved`, `budget-exhausted`, `cancelled`. Лише `estimated` має `bounds`, `sampleBounds`, `residuals`, `tolerance`; зайві success-поля в інших outcomes відхиляються, навіть коли `coverageComplete=true`. Окремий `preparation-failed` має лише calculator diagnostic й не підміняє математичний empty-domain. Причини unresolved/budget та відповідні point diagnostics перевіряються за фактичним API c. `fit-cancelled` не містить часткових результатів; збережений estimator outcome `cancelled` також не придатний для арифметичного fit.

Внутрішні `Infinity` у range/slope coverage не проходять finite-only `isWireData`. `FitWireRange` використовує числа або явні `'-infinity'`/`'+infinity'`, зберігаючи кожну межу окремо та її порядок. Наприклад, `[-Infinity,Infinity]` стає `['-infinity','+infinity']`, `[0,Infinity]` — `[0,'+infinity']`. Це **невідома оцінка**, не доказ математичної необмеженості. `invalid`/`uncertain` частини не вилучаються й не замінюються на empty; domain, slope та openness усіх частин зберігаються. X/endpoints, probes, success bounds і статистика лишаються скінченними числами. Невідомий slope допустимий і для `estimated` (наприклад, sqrt endpoint); невідомий range допустимої частини блокує success.

Публічні API:

- `isFitSnapshot`, `isFitInput`, `isFitResponse` спершу застосовують bounded plain-data gate; потім exact keys, типи, caps і узгодженість. Загальні `WIRE_LIMITS` незмінні: 400 000 відвідувань, 2 000 000 UTF-16 units, depth 160 та 8 000 000 логічних JSON UTF-16 bytes. Додатковий `FIT_WIRE_LIMITS.maxOutcomeBytes` дорівнює чинному `PLOT_LIMITS.maxGeometryBytes` (2 000 000). Немає truncation, cycles, accessors, sparse arrays, сторонніх prototypes, symbol/non-enumerable полів або typed arrays. Plain null-prototype objects і повторні посилання без циклу допустимі; throwing/revoked proxies дають `false`.
- `matchesFitRequest(response, request)` повторно перевіряє обидва повідомлення й звіряє session/request/intent, epoch/revisions та **весь** echoed snapshot: source/ID, порядок контексту, I, viewport/extent, accuracy й кожний limit. Порядок полів об'єкта неважливий, знак нуля важливий. Сам `isFitResponse` не перевіряє належність іншому запиту. Ack звіряється за всіма identity-полями; чи справді був запитаний cancel, визначить lifecycle f.
- `isFitBoundsOutcome(value,snapshot)` перевіряє окремий wire outcome c. `encodeFitEstimate(trustedOutcome,snapshot)` лише кодує Infinity й перевіряє відповідність; невідповідний outcome дає `RangeError`. Encoder приймає довірений числовий outcome c, не довільний raw payload з accessors. `decodeFitEstimate(unknown,snapshot)` спершу застосовує guard, потім відновлює внутрішній `EstimatedCurveBounds` або повертає `undefined`. Жоден adapter не обчислює криву й не змінює status.

Coverage має в правильному порядку повністю й без перетинів покривати I, з одним власником кожного стику та закритими зовнішніми endpoints. Вироджена частина — лише замкнена точка. `coverageComplete` точно відповідає «всі частини invalid або valid зі скінченним range», а не достатності точності. Кожна унікальна finite-проба належить рівно одній не-invalid частині. Для success вона також вкладається в локальний range; кожний закритий valid endpoint має пробу. Outer bounds точно є min/max range усіх valid частин, sampleBounds — min/max проб; виконуються `L≤l≤u≤U`, точні residuals `[l−L,U−u]`, формула tolerance c та обидві нерівності точності. Empty потребує всіх invalid частин і відсутності успішних проб. Невідповідність bounds у failure може лишатися діагностичними даними, але не стає success.

Statistics — невід'ємні safe counters та finite `elapsedMs≥0`, перевірені проти захоплених sampling caps. Evaluations не менші за кількість успішних проб; `records` — high-water mark, тому не обов'язково дорівнює coverage+probes: він охоплює також невдалі point-виклики й один резерв subdivision. Enclosures/depth/AST counters мають узгоджені структурні нижні/верхні межі; нуль enclosures допускає лише початковий untouched uncertain interval. Budget reasons evaluations/intervals/depth узгоджуються з досягнутим лімітом. Час відповіді може перевищувати deadline; guard не перетворює виміряний elapsed у гарантію wall-clock чи математичний доказ.

**Межа довіри:** guard доводить форму, внутрішню узгодженість числових тверджень та належність snapshot, але не правильність raw domain/range/slope або те, що Worker справді обчислив наведені дані з source. Самоузгоджені вигадані числа можуть пройти structural gate. Числова семантика лишається відповідальністю довіреного preparation/runtime/domain kernel; актуальність store/publication/extent перед commit — майбутньої session g.

**Singleton не є wire-властивістю.** Немає поля `shape`/`singleton`, автоматичного підвищення рівних проб, `L=U`, малого span чи residual до constant-вікна. [Явний `CurveFitShape` d](../plot/fit-curve.ts) лишається окремим твердженням довіреного caller'а: підстава — перевірена незалежність підготовленого raw виразу/контексту від x разом із raw-domain/runtime k, або встановлений domain з єдиною допустимою точкою та її значенням. Wire guard такої підстави не створює; до виклику d її має незалежно встановити довірений математичний шар. У e немає нового solver або автоматичної класифікації констант. Навіть прийнятий `estimated` з `L=U`, переданий у d як `range`, дає `degenerate-range`.

[Вісім груп перевірок](../../test/unit/fit-protocol.test.ts) містять незалежні valid лінійний/sqrt приклади, усі реальні outcomes c з clone/JSON round-trip, бюджетні причини й cancel, іноземні source/IDs/версії/контекст/limits, coverage/endpoints/числові суперечності, caps та uncloneable payloads. Окремий тест навмисно показує межу structural guard на математично неправдивому, але самоузгодженому source/result.
## Cancel, watchdog, recovery і dispose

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
