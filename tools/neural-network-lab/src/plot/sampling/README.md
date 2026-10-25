# Адаптивне семплювання E2.7b

**Зовнішнє review пройдено за повідомленням користувача для `6323fd491ca4970e96a99607ee8b39eef8591cef`.** [explicit.ts](explicit.ts) готує тільки числові сегменти, gaps і діагностики. Renderer і панель графіка додані окремо в [E2.7c](../README.md); viewport controls належать E2.9. Значення функції завжди обчислює [API E2.7a](../../calculator/README.md#explicit-curve-e27a); окремого числового тлумачення source немає.
## API

```ts
import { createCalculatorRuntime } from '../../calculator/dependencies.ts';
import { sampleExplicitCurve } from './explicit.ts';

const calculator = createCalculatorRuntime();
const prepared = calculator.prepareExplicitCurve(
  { id: 'curve', source: 'y=f(x)' }, [{ id: 'f', source: 'f(t)=t^2' }],
);
if (prepared.ok) {
  const geometry = await sampleExplicitCurve(prepared.value, {
    xMin: -2, xMax: 2, yMin: -2, yMax: 5, width: 800, height: 600,
  });
  // geometry: { status, segments, gaps, diagnostics, stats, tolerancePx }
}
```

`sampleExplicitCurve(prepared, viewport, budget?, control?, meter?)` споживає вже підготовлений immutable AST; він не парсить source. Public wrapper створює evaluator E2.7a, який зберігає raw domain, lexical scopes, exact provenance й захоплені real-ліміти. `control.cancelled()` перевіряється між порціями; `meter`, створений через `createSamplingMeter(budget)`, може обмежувати весь frame з кількома кривими. Прямі некоректні viewport/budget дають `RangeError`; на межі scheduler вони відхиляються як `invalid-request` до Worker.

Viewport містить скінченні `xMin < xMax`, `yMin < yMax`, скінченні різниці/масштаби й цілі `width/height` від 1 до 16 384 CSS px. DPR не змінює числа приховано. Між endpoints sampler перевіряє середину й дві чверті, порівнює їх із хордою в екранних координатах та уточнює інтервал. Політика: цільова оцінка **0,5 px**, запас 0,75 у критерії приймання та максимальний span **32 px**. Перевіряється також великий стрибок. Збіг цих п’яти проб із хордою є лише попереднім критерієм: кожна з чотирьох внутрішніх ділянок додатково проходить AST bounds gate відхилення від повної хорди.

[domain.ts](domain.ts) поширює Float64-межі через початковий AST, зі збільшенням арифметичних меж. Це окремий domain/bounds gate, а не обчислення кінцевого f(x). Перевіряються всі початкові підвирази, знаменники, корені, Power й WithArguments, тому скорочені `x/x`, `(x-c)/(x-c)` і `0/(x-c)` не отримують містка через нуль знаменника навіть при off-grid c. Семантика Power залежить від знака основи й повторює гілки point runtime E2.3 (див. нижче). Невідомі межі залишаються `uncertain`; функція не визнається визначеною через її спрощений результат. Від’ємна основа зі змінним показником та надто широкі залежні межі можуть лишатися невирішеними.

Для Power bounds зберігають різницю між числовим показником і точним доказом:

- **Додатна основа:** сталий показник обчислюється через наявний `createRealRuntime().evaluate` з початкового AST, зі звичайним порядком операцій, Float64-округленням, raw domain і захопленими лімітами E2.3. Результат кешується на час одного `createDomainCheck`; source повторно не парситься. Цей числовий показник визначає range і slope. Для змінного показника поширюються його числові interval bounds. Exact proof для додатної основи не запускається.
- **Від’ємна основа:** наявний bounded exact proof визначає допустимість непарного знаменника, парність знака й Float64-показник модуля. Числовий обхід показника та його ліміт перевіряються раніше; точний ліміт також зберігається. Невдалий proof не підміняється числовим показником.
- **Нульова основа:** допустимість визначає саме числовий показник: додатний дає 0, нульовий або від’ємний — invalid. Перехід через нуль із різними показниками гілок, невідомим proof чи недопустимим нулем залишається `uncertain` з невідомими range/slope. Sampler ділить такий інтервал; непідтверджена ділянка завершується явним gap. Спільні bounds через нуль дозволені за доведеної від’ємної гілки, однакового додатного показника модуля та допустимого нуля.
- Кеш числового показника перевіряє **весь** його raw AST, включно з початковими аргументами `WithArguments`; сталий результат тіла функції не приховує `1/0` в аргументі. Domain-відмова дає invalid, інші невдалі або бюджетні обчислення — uncertain. Перевірка спільного часу виконується до й після цього bounded виклику E2.3; його час входить до frame budget, окремі point evaluations кривої ним не додаються.

Наприклад, для `x^{9007199254740993-9007199254740992}` числовий показник дорівнює 0: на додатній півосі значення 1 й нахил 0, у нулі — `zero-to-zero`. На від’ємній півосі точний показник 1 дає значення x й нахил 1. Для `x^{(0.1+0.2-0.3)*10000000000000000+1}` числовий показник E2.3 дорівнює `1.2775557561562891`, точний — 1; при x=3 значення `4.069574518871745` не можна відкинути за range `[2,3]`. Scalar-визначення та користувацькі функції зберігають ці відмінності після розгортання AST.

Внутрішній `NumericalCurve.enclose(a,b)` повертає `{ domain, range, slope }`: межі значень і всіх січних нахилів на інтервалі. `createDomainCheck` поширює нахили в тому самому проході AST за правилами суми, добутку, частки та композиції; для ReLU ділянка з кутом має множник нахилу `[0,1]`, а для sigmoid враховується максимум похідної в нулі й стійкий експоненційний хвіст. Корені/Power із необмеженим нахилом повертають `[-Infinity,Infinity]`. Це числові interval bounds, без символьного спрощення або нового point evaluator.

Для перевірки між пробами sampler бере меншу з двох верхніх оцінок: вертикальне відхилення прямокутника `[a,b] × range` від хорди або межі відхилення за січними нахилами. Нехай `e0,e1` — відхилення крайніх проб від повної хорди, `h=b-a`, а `[L,U]` — межі нахилу функції мінус нахил хорди. Для кожного `t` від 0 до `h`:

```text
max(e0 + L*t, e1 - U*(h-t)) ≤ f(a+t) - chord(a+t)
                          ≤ min(e0 + U*t, e1 - L*(h-t))
```

Екстремуми цих кусково-лінійних меж знаходяться на кінцях або в перетині двох прямих. До оцінки додається запас округлення `64*EPSILON*max(|y0|,|y1|,|range endpoints|)`. Кожна ділянка має вкластися в ті самі `0,5*0,75 px`; невідомий нахил сам по собі нічого не підтверджує, але достатньо вузький range може підтвердити ділянку. Якщо жодна оцінка не проходить, інтервал ділиться. При вичерпанні бюджету залишається явний gap/status, навіть коли всі п’ять проб рівні нулю. Таким чином прихований пік впливає на приймання без збільшення кількості фіксованих проб чи бюджетів.

Інтервал із перевіреною недопустимою областю має gap `domain`; одна проба тим самим runtime отримує локальну typed причину. Якщо bounds цілого допустимого інтервалу лежать за вертикальними межами viewport, геометрія пропускається з gap `offscreen`. Значення y не затискаються й не змінюються: незалежний point evaluation поза вікном зберігає оригінальну функцію. Невирішені/бюджетні інтервали не з’єднуються; DFS будує сегменти зліва направо лише після перевірки відповідного інтервалу.
<a id="domain-analysis-e29d2b"></a>
## Y-незалежний domain/range E2.9d.2b

**Зовнішнє review пройдено для `cf48799` за повідомленням користувача.** `createDomainAnalysis(rawAst, check, limits)` у [domain.ts](domain.ts) працює з перевіреним розгорнутим AST та захопленими real-лімітами [E2.7a](../../calculator/README.md#explicit-curve-e27a). Y, screen extent, padding і критерій точності не є аргументами. Це спільне ядро чинного render gate, без другого AST-тлумача чи окремого обходу для пошуку меж.

```ts
const domain = createDomainAnalysis(prepared.rawAst, check, prepared.limits);
const enclosed = domain.enclose({
  xMin: -2, xMax: 2, xMinClosed: true, xMaxClosed: true,
}); // RawCurveEnclosure: { domain: 'valid' | 'invalid' | 'uncertain', range, slope }
const pieces = domain.partition(-2, 2); // DomainPiece[]: { interval, enclosure }
```

`enclose` приймає скінченні впорядковані endpoints та явні boolean-прапорці відкритості; точка `xMin === xMax` допустима лише з обома закритими межами. Некоректний інтервал дає `RangeError`. Межі range/slope охоплюють також граничні значення відкритих частин; невідома оцінка залишається `[-Infinity,Infinity]`. `uncertain` означає невирішений domain **або bounds**, а не дозвіл відкинути частину. Це widened Float64-оцінки, **не сертифікована interval arithmetic**; внутрішній Infinity сам по собі не доводить необмеженість функції.

`partition(a,b)` покриває весь замкнений `[a,b]` неперетинними частинами, включно з `invalid` та `uncertain`. Під час того самого AST-проходу розпізнаються лише `Sqrt` від самого параметра x та `Divide` зі знаменником x; `Delimiter`/`identity` і повернене тіло `WithArguments` зберігають тотожність параметра, але всі початкові аргументи перевіряються. За наявності такої межі всередині `[a,b]` або на endpoint створюються щонайбільше три записи: ліва частина з відкритим 0, окрема замкнена точка 0, права частина з відкритим 0. Кожна частина перевіряється тим самим ядром і callback `check`; довільного epsilon немає.

- `sqrt(x)` на `[-2,2]`: `[-2,0)` — invalid, `{0}` і `(0,2]` — valid; range допустимої частини охоплює `[0,√2]`, slope біля 0 лишається невідомим.
- На `[-2,0]` зберігається допустима точка 0; на `[-2,-1]` є лише invalid-частина.
- `1/x`: `{0}` — invalid; сусідні відкриті частини зберігаються як uncertain з невідомими range/slope. Вони не є domain gaps. Такий самий консервативний результат для `x/x` і `0/x` не приписує їм необмеженість.
- Зміщені корені/полюси (`sqrt(x+1)`, `1/(x-1)`), довільні нулі підвиразів і загальний пошук ізольованих допустимих точок не розв'язуються. Якщо звичайні bounds не встановлюють domain, частина лишається uncertain. Відомі raw-domain відмови, включно зі скороченими множниками й unused arguments, зберігаються.

`createDomainCheck(ast, check, viewport, limits)(a,b)` залишився чинною обгорткою: запитує в ядра замкнений `[a,b]` і лише перетворює valid на outside за Y. Range/slope не змінюються; render/sampler не використовує нове partition. Незмінні numerical/exact Power-гілки, кеші показників, real-бюджети й перевірки deadline; callback-відмова поширюється назовні також між частинами та після точного доказу. Primitive не створює власного meter або deadline: їх контролює caller, як у sampler. Адаптивний estimator, fit-черга, viewport-кандидат і UI до цього API не входять.

Незалежні [перевірки](../../../test/unit/domain-analysis.test.ts) охоплюють ручні range й січні нахили, Y/outside, повноту та відкритість покриття включно з subnormal сусідами 0, endpoints/empty, poles/holes, WithArguments, lexical/exact Power, невідомі bounds/overflow і caller deadline. Чинні [sampling-регресії](../../../test/unit/explicit-sampling.test.ts) додатково перевіряють приховані sigmoid/ReLU-піки, геометрію й незмінні бюджети.
<a id="curve-bounds-e29d2c"></a>
## Estimator Y-bounds E2.9d.2c

**Зовнішнє review c пройдено для `23f4021` за повідомленням користувача.** [bounds.ts](bounds.ts) експортує `estimateExplicitCurveBounds(prepared, interval, accuracy, budget?, control?, execution?)`. `prepared` — immutable snapshot E2.7a; parsing/preparation тут немає. Один `createDomainAnalysis` і один calculator runtime обслуговують весь виклик. Старий Y, полілінія, screen extent, padding та UI не є аргументами.

```ts
import { estimateExplicitCurveBounds } from './bounds.ts';

const result = await estimateExplicitCurveBounds(prepared, { xMin: -2, xMax: 2 }, {
  absoluteTolerance: 1e-22, relativeTolerance: 1e-4,
});
if (result.status === 'estimated') {
  // bounds: outer [L,U]; sampleBounds: min/max проб [l,u]
  // residuals: [l-L,U-u]; tolerance: a + r*(u-l)
}
```

Інтервал — замкнений I з двома скінченними endpoints `xMin < xMax`; нульовий span відхиляється. Навіть якщо різниця endpoints overflow, midpoint обчислюється без overflow. `accuracy` обов'язкова: скінченні `absoluteTolerance=a ≥ 0`, `0 ≤ relativeTolerance=r < 1`, принаймні один додатний. Некоректні interval/accuracy/budget дають `RangeError`. Параметри копіюються до першого task yield; typed prepared snapshot, як у sampler, передається вже підготовленим, не є новою wire-схемою.

Для успіху кожна частина I встановлена invalid або valid зі скінченним range. `[L,U]` — об'єднання range всіх valid частин; `[l,u]` — min/max усіх скінченних проб того самого E2.7a point runtime. Обов'язкові `L ≤ l ≤ u ≤ U` та обидві перевірки:

```text
δ = a + r * (u-l)
0 ≤ l-L ≤ δ
0 ≤ U-u ≤ δ
```

Формула використовує Float64-порядок вище без floor масштабу 1, pixel span або старого Y. Нескінченний/NaN `δ` дає `unresolved/nonfinite-arithmetic`; нескінченні залишки не проходять успіх. Нульовий span проб дає δ=a; без окремого доказу сталості relative-only конфігурація може не завершитися через widened округлення. Refinement h додає [структурний raw-AST доказ константи та уточнення valid range до `[k,k]`](../../../docs/CURVE_FIT_CONTRACT.md#curve-fit-constant-refinement); формула точності й усі guards збережені. Надто малий додатний добуток може округлитися до 0: допуск не збільшується мовчки. Проби поза outer bounds дають `unresolved/inconsistent-bounds`. Наприклад, `1e-12*(x-0.11)^2` на `[-2,2]` має range `[0,4.4521e-12]`; при `a=1e-22, r=1e-4` початкових проб недостатньо, estimator уточнює off-grid мінімум. Це математичні параметри виклику, без прийняття продуктових padding/minimum-span правил.

Перший `partition` викликається лише на початковому замкненому I. Подальший поділ при внутрішньому m створює ліву частину з включеним m і праву з виключеним m; зовнішні прапорці успадковуються. Обидві частини проходять `enclose`, без повторного `partition` відкритого інтервалу. Ізольована допустима точка 0 семплюється окремо. Проби беруться на включених endpoints та строго внутрішньому midpoint; відкритий endpoint не підставляється навіть при злитті midpoint через округлення.

Спочатку уточнюється ліва з uncertain-частин, інакше — частина з найбільшим `max(l−rangeMin, rangeMax−u)`; рівність вирішується за зростанням x. Усі valid частини беруть участь незалежно від того, де був Y. Проби не замінюють outer bounds: збіг проб із нулем не приховує peak. Невідомі частини, полюс, removable hole або відсутність представимого midpoint не доводять empty. Дочірні записи замінюють батьківський атомарно, тож зупинка між проходами залишає повне покриття батьком.

| Outcome | Дані й умови |
| --- | --- |
| `estimated` | Повне встановлене покриття, хоча б одна допустима проба, скінченні bounds/sampleBounds/residuals/tolerance та виконаний критерій. |
| `empty-domain` | Усі частини встановлено invalid, включно з endpoints. Відсутність проб сама по собі не достатня. |
| `unresolved` | `resolution`, `nonfinite-arithmetic`, `inconsistent-bounds` або `point-runtime`; за наявності — початкова typed diagnostic. |
| `budget-exhausted` | `evaluations`, `vertices`, `depth`, `time`, `intervals` або `point-budget` (із typed real diagnostic). |
| `cancelled` | Cooperative cancel; дані лише діагностичні. |

Усі outcomes містять `interval`, `accuracy`, `coverage: DomainPiece[]`, `coverageComplete`, допустимі `probes: [x,y][]` та `stats`. `coverage` завжди топологічно повне, впорядковане, неперетинне й зберігає uncertain. `coverageComplete` означає встановлені domain/скінченні bounds, але ще не виконану точність або завершення всіх проб; budget/cancel можуть мати true. Лише `estimated` має фінальні `bounds`; частковий результат не маскується під успіх. Дані plain/cloneable, readonly для споживача; окремого wire guard тут немає.

Один meter виклику використовує незмінні верхні [SAMPLING_LIMITS](contract.ts); можна лише зменшувати ліміти. `maxEvaluations` рахує всі нові point-спроби, кеш спільний для всіх частин. `maxIntervals` тут обмежує **всі фактичні AST enclosure-проходи**, також початковий whole і частини `partition`; разом із captured real AST/operation/proof limits це обмежує обхід, без окремої необмеженої роботи. Callback `check(work?)` domain API з E2.9d.2c додатково отримує `'enclosure'` на початку кожного проходу, а без аргументу — AST/proof checks; старі callbacks без аргументів сумісні. `maxDepth` спільний (початкові partition-частини depth 0). `maxVertices` обмежує суму збережених leaf-записів покриття та кешованих point-спроб, включно з невдалими; перед поділом резервується додатковий leaf. Фіксовані scratch-дані одного поділу/partition (до трьох частин), AST-кеші та метадані мають окрему сталу/захоплену real-межу; масиви результату посилаються на ті самі записи.

`stats` містить evaluations, enclosures, astChecks (виклики AST/proof check, включно з додатковим raw-проходом незалежності від x у refinement h), records (пікові зарезервовані leaf+probe записи), depth, yields та elapsedMs. Є один deadline від початку виклику, з перевіркою в кожному вузлі та навколо point runtime. Standalone deadline починається при виклику. У f.1 optional довірений `execution:{startTime,runtime}` включає попередню preparation в той самий deadline й передає екземпляр calculator point runtime; startTime має бути скінченним невід’ємним минулим часом. Порядок subdivision та caps не змінені. Реальний `setTimeout` task yield є перед роботою й між порціями за `maxChunkMs` або `maxChunkEvaluations` (для estimator також AST checks і кроки огляду покриття). Поріг перевіряється між атомарними bounded викликами: один синхронний point/enclose/partition не переривається timer-повідомленням. Cooperative cancel перевіряється в проходах та після yields; hard terminate/watchdog і Worker не додаються. За невичерпаних бюджетів математичний результат, покриття, проби й лічильники роботи детерміновані; elapsedMs/yields залежать також від часу виконання.

[11 груп тестів](../../../test/unit/curve-bounds.test.ts) перевіряють незалежні range/extrema, tiny relative refinement, endpoints/open boundaries, повноту всіх outcomes, no-midpoint, holes/poles/unknown, бюджети включно з AST deadline, task cancel після початку роботи, відсутність parsing, завершений повтор без старого Y та lexical/exact/numerical Power. Наявні sigmoid/ReLU fixtures використовують зовнішній tanh/parabola oracle на extrema й плечах. Це widened Float64-оцінки без сертифікованого направленого округлення та глобального solver; не гарантія успіху для довільної формули. Продуктовий sampler/renderer не перемикаються на estimator. Viewport-кандидат і padding/no-op [реалізовано окремо в d](../../../docs/CURVE_FIT_CONTRACT.md#curve-fit-arithmetic-e29d2d); [fit-протокол e й Worker-виконавець f.1](../../workers/README.md#fit-worker-e29d2f1) реалізовано окремо; черга f.2, store/history/session g та UI h реалізовані окремими задачами; [поточний refinement h](../../../README.md#refinement-e29d2h-константи-й-narrow-повідомлення) зберігає їхні межі.

У f.1 [singleton.ts](singleton.ts) додає `curveSingletonEvidence(trustedPrepared,trustedEstimate)` — обмежений математичний доказ для вже завершеної оцінки: raw-AST незалежність від x або повне покриття c з єдиною допустимою точкою. Він не парсить source, не спрощує вираз і не робить висновку з рівних проб/малого span; unknown залишається без підстави. Wire-передавання й точні умови — у [Worker API](../../workers/README.md#fit-worker-e29d2f1).
## Статуси та дані

| Поле | Контракт |
| --- | --- |
| `status` | `sampled`, `unresolved`, `budget-exhausted` або `cancelled` |
| `segments` | Окремі звичайні масиви `[x,y]`; скінченні координати, строго зростаючий x усередині сегмента |
| `gaps` | `{ xMin, xMax, reason }`; `domain`, `offscreen`, `unresolved`, `depth`, `evaluations`, `vertices`, `time`, `intervals`, `message`, `cancelled` |
| `diagnostics` | До 8 різних typed причин на криву, без вигаданих 0/останнього числа |
| `stats` | Фактичні unique point evaluations, повернені vertices, найбільша depth, task yields та elapsedMs |
| `tolerancePx` | 0,5 — цільова оцінка політики, не сертифікована глобальна похибка |

`sampled` допускає відомі domain/offscreen gaps. `unresolved` означає невизначеність оцінки/числової роздільності. `budget-exhausted` містить причини та покриття необробленої області; перевірені сегменти лишаються доступними як явно неповний фінальний результат. Depth exhaustion також має цей статус. `cancelled` повертає порожні сегменти; Worker не публікує таку часткову роботу як current. Поле `message` виникає при перевищенні логічного обсягу готової геометрії: сегменти вилучаються з явним budget status та gap на весь viewport.

Прямий API повертає власні plain дані без зовнішніх посилань; `readonly` описує контракт споживача. Scheduler додатково глибоко заморожує publication після clone-передачі. Typed arrays/ArrayBuffer не входять у протокол E2.7b; transfer lists не використовуються. Наступне повідомлення не може detach або змінити попередній frame.
## Бюджети

[contract.ts](contract.ts) є основним місцем констант. Можна лише зменшувати додатні цілі значення.

| Ліміт | Значення та межа |
| --- | --- |
| `maxEvaluations` | 20 000 на весь frame; кеш x локальний кожній кривій |
| `maxVertices` | 8192 на весь frame, без мовчазного обрізання |
| `maxDepth` | 24; кореневий інтервал має depth 0 |
| `maxTimeMs` | 1500 мс кооперативно на frame, включно з calculator/preparation |
| `maxIntervals` | 2048 shared threshold для gaps; додатково резерв одного terminal gap на кожну криву (загалом не більше 2048+8) |
| `maxChunkEvaluations` | 32 evaluations між task yields як поріг; один інтервал може додати до 5 проб |
| `maxChunkMs` | 8 мс як кооперативний поріг порції; окремий синхронний виклик не переривається timer-повідомленням |
| Криві | Від 1 до 8 в одному запиті |
| Геометрія | Не більше 2 000 000 логічних bytes: `2 * JSON.stringify(geometry).length` |

Per-point budgets E2.7a не замінюють meter. Worker звужує часові бюджети parsing/preparation до залишку frame; після вичерпання нові криві отримують явний time gap. Час перевіряється між вузлами/пробами; довгий синхронний виклик захищає окремий scheduler watchdog/terminate. Це запобіжники, а не погоджені O-04 ліміти чи performance SLA.

Bounds gate виконує один AST-прохід для цілого інтервалу та щонайбільше чотири додаткові для кандидата на приймання. Кожен вузол перевіряє спільний часовий бюджет; це не додаткові point evaluations. Нові проходи враховуються в elapsed/chunk time, а subdivision використовує чинні depth/evaluations/vertices та frame meter. Невідомі або широкі bounds можуть спричинити більше уточнень і budget gaps.

Порції використовують `setTimeout(...,0)`, а не лише microtasks; Worker може обробити cancel-повідомлення до продовження sampler. Фактичну task-семантику та clone-передачу перевірено 15.10.2026 за [HTML Workers](https://html.spec.whatwg.org/multipage/workers.html#the-event-loop) і [Worker.postMessage](https://developer.mozilla.org/en-US/docs/Web/API/Worker/postMessage) та browser-тестами цього репозиторію.
## Перевірки та межі

[Unit/geometry tests](../../../test/unit/explicit-sampling.test.ts) перевіряють незалежні прямі/x²/real Power, 1/x і зміщений полюс, sqrt, скорочувані дроби, off-grid holes та вузький sigmoid у різних viewport. В 11 незалежних точках кожної поверненої хорди fixtures перевіряють екранну похибку з допуском 0,505 px за незалежними формулами; це не доказ для всіх внутрішніх точок довільної функції. Test-only tan передає `Math.tan` і власну pole/bounds перевірку в **той самий numerical kernel** `sampleNumericalCurve`; готових сегментів fixture не передає. Callback створений лише довіреним тестовим кодом, не source чи wire payload. Продуктова `tan` відхиляється до E7.2.

[Регресії прихованих піків](../../../test/fixtures/sampling-peaks.ts) задають незалежні від sampler точки на вершині, плечах і переходах різниці sigmoid та ReLU-параболи: чотири зміщення/масштаби/viewport для кожної формули. Значення sigmoid перевіряються через тотожність із `tanh`; ReLU — безпосередньою параболою. Вимагаються `sampled`, відсутність gaps і похибка полілінії ≤0,505 px у цих точках; ті самі критерії діють для геометрії зі справжнього browser module Worker. Окремі перевірки охоплюють пік поверх похилої прямої через користувацьку функцію, явні gaps при малому бюджеті та незалежні значення/січні для нових меж AST.

[Регресії Power](../../../test/fixtures/sampling-power.ts) перевіряють обидва контрприклади безпосередньо, через scalar, функцію кривої та функцію показника. Незалежні binary64-еталони перевіряють point values, range, похідні/січні й покриття видимих точок полілінією з похибкою ≤0,505 px; ті самі геометричні критерії діють у справжньому browser module Worker. Збережені negative exact sign/magnitude, zero/domain holes, raw arguments і rational/exponent budgets.

`sampled` вимагає виконання bounds gate, але widened Float64 arithmetic й `Math` не є сертифікованою interval-бібліотекою з направленим округленням. Це не універсальний математичний сертифікат для довільних виразів: залежні широкі межі, сингулярні нахили, overflow/числова роздільність або вичерпані бюджети можуть залишити явні gaps. Такі обмеження не дозволяють приймати інтервал лише за збігом точкових проб.

[Scheduler tests](../../../test/unit/sampling-scheduler.test.ts) охоплюють geometry guards, stale identity, atomic/frozen publication та cooperative cancellation. [Browser suite](../../../test/browser/sampling.check.mjs) перевіряє default production module Worker через окремий fixture: справжній sampler, burst/formula/viewport/epoch, task cancel, main-thread click/rAF, watchdog/recovery, dispose та відсутність змін попередніх числових масивів. [Результати](../../../README.md#семплювання-й-геометрія-e27b). Універсальне знаходження розривів і performance SLA цими доказами не закриті. Renderer перевірений окремо в [E2.7c](../README.md); E2.7a–c пройшли review за повідомленням користувача. Окремі точки [E2.8a](../../calculator/README.md#numeric-point-e28a) обчислюються тим самим runtime без sampler; production budgets збережені.
