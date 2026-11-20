# Визначення, залежності, явні криві та точки

[dependencies.ts](dependencies.ts) реалізує окремий продуктовий API над наборами рядків. E2.4 пройшов зовнішнє review за повідомленням користувача для `4580b585f279d1af0ae8edb5a9bb318b02c2ca0e`. [Real runtime E2.3](../math/README.md) пройшов зовнішнє review за повідомленням користувача для `146012160843038e31cee00e3dd32a0b500f76b2`; саме він обчислює скінченні числа та перевіряє область визначення.
## Інтеграція package/P1

[CalculatorList.tsx](CalculatorList.tsx) відображає items і локальні результати; [ScalarSlider.tsx](ScalarSlider.tsx) редагує числовий literal у source через store-команди. `scalar-literal.ts` — лише lexical numeric input, без математичного evaluator. Математичний документ завжди обчислює чинний dependency/runtime у Worker.

`preparePlot(row, rows)` та `prepareExplicitCurve(row, rows)` приймають рядок також у складі того самого authoritative документа. Для unary function definition готують її виклик із локальним `x`, зберігаючи оригінальні ID/source й усі визначення. Конфліктний однойменний ID з іншим source не фільтрується. Source/array accessors не виконуються. `drawableRows()` класифікує успішні explicit curves, unary-функції, окремі точки та scalar expression-results; scalar-визначення й помилкові рядки не займають графічний slot. Межі, UI/history та поточний gate — [package/P1](../../README.md#package-p1).

## API

```ts
import { createCalculatorRuntime } from './dependencies.ts';

const calculator = createCalculatorRuntime();
const result = calculator.evaluate([
  { id: 'call', source: 'f(3)' },
  { id: 'fn', source: 'f(x)=x^2+a' },
  { id: 'a', source: 'a=2' },
]);
// result.value.rows[0].result:
// { ok: true, value: { kind: 'scalar', value: 11 } }
// rows[0].dependencies: ['fn']; rows[1].dependencies: ['a']
```

`evaluate(rows, budget?)` повертає `CalculatorResult<CalculatorDocument>`. Вхід — масив власних рядкових `id` і `source`, без accessors; ID непорожній, унікальний і не довший за 128 UTF-16 code units. Source — LaTeX без clipboard-обгортки, як у E2.3. Для показника-виклику потрібне структуроване подання, наприклад `(-8)^{f(1/3)}`. API не змінює source, ID або вхідний масив.

Успішний документ містить:

- `rows` у вхідному порядку: `id`, `source`, `kind`, необов’язковий `symbol`, `parameters`, `dependencies`, необов’язковий `ast` і `result`;
- `symbols`: відсортовані canonical імена, вид `variable`/`function`/`conflict` та ID усіх відповідних визначень.

`dependencies` містить **ID прямих залежностей**, відсортовані незалежно від порядку рядків. `kind` — `expression`, `variable`, `function`, `curve`, `point`, `regression` або `invalid`. Числовий успіх має значення `{ kind: 'scalar', value: number }`; успіх визначення функції — `{ kind: 'function', symbol, parameters }`. Окрема точка E2.8a має `{ kind: 'point', coordinates: [x,y] }`. Це дані, без executable closure. Область функції в конкретній точці перевіряється при виклику: `f(t)=1/t` є коректним визначенням, а `f(0)` дає `divide-by-zero` біля рядка виклику.

Локальна відмова записана в `row.result`, без поля з попереднім числом. Зовнішня відмова `evaluate` означає некоректний набір/ID/бюджет або перевищення загального бюджету документа. Порожній набір допустимий. Успішний snapshot та вкладені дані заморожені й придатні для `structuredClone`. AST є похідним: для наступного обчислення передаються authoritative `id/source`, а не результати чи AST попереднього snapshot.
## Рядки аналізу P5

Похідні, підстановка, інтеграли, агрегати та рекурсивні виклики проходять звичайний граф залежностей. Рядок `kind:'regression'` додає кілька символів `variable`, кожен із тим самим ID власника; їх конфлікти й залежності перевіряються разом зі звичайними визначеннями. Редагування джерела чи даних не залишає попередні коефіцієнти доступними при наступному обчисленні. Підібрану криву можна задати окремим рядком, наприклад `y=m x+b`.

Read-only `row.result` показує числа, Measurement із похибкою, комплексні компоненти, параметри регресії/якість і розкривний список залишків. Визначення рекурсивної функції не має безперервного графіка без конкретного індексу. Результат і його діагностики не замінюють authored Editor source. Запис і область дії — у [профілі P5](../../docs/SYNTAX.md#профіль-аналізу-p5); алгоритми — у [math/analysis](../math/analysis/README.md).
## Класифікація та граф

Спочатку API збирає заголовки визначень для всього документа. Валідний заголовок зберігає вид символу навіть при незавершеному тілі, наприклад `a=`. Потім тіла й вирази повторно розбираються з повною таблицею видів та локальними параметрами. Класифікація не залежить від літери або позиції рядка:

| Визначення | Використання | Результат |
| --- | --- | --- |
| `f(x)=x^2` | `f(3)` | `9` |
| `f=2` | `f(3)` | `6` |
| немає `f` | `f(3)` | `ambiguous-call-or-product` |
| немає `f` | `f*3` | `unknown-symbol` |
| `a=2`, `b=1`, `c=2` | `a(b+c)` | `6` |

Діє [погоджений профіль](../../docs/SYNTAX.md#функції-та-виклики). Scalar-множення зберігає пріоритети: `f=2; f(3)^2` дає `18`; `f(t)=t+1; f(3)^2` дає `16`. Функції можуть мати від нуля до 32 різних локальних параметрів; аргументи мають відповідати їхній кількості. Параметри можуть бути координатними `x/y`, але не константами. Global scalar-визначення `x`, констант і недопустимих імен відхиляються. `y=E` у package/P1 класифікується як явна крива, без створення global `y`. Користувацькі функції потребують виклику, а не використання як scalar.

Нормалізація використовує той самий [symbols.ts](../math/symbols.ts), що й E2.3: Greek glyphs, aliases та simple subscripts мають узгоджені canonical ідентичності. Параметр затінює global-символ свого імені та не створює залежності. Вільний символ тіла створює залежність; тіло викликаної функції використовує власний lexical scope. Наприклад, при `a=3`, `h(t)=a+t`, `f(a)=h(a)` значення `f(2)` — `5`.

Ітеративний аналіз strongly connected components позначає справжніх учасників циклу. Їхні користувачі отримують `dependency-error`. Результати будуються в порядку залежностей. Кожний виклик `evaluate` створює новий snapshot із поточного набору source; зміна/видалення визначення, його виду або виправлення помилки оновлює прямі й непрямі залежності. Кеш попередніх значень не використовується.
## Область і точне походження

Scalar-визначення й аргументи функцій підставляються як перевірені початкові AST, зі збереженням точних числових токенів. Вони не підміняються обчисленим Float64. Тому `a=1/3; (-8)^a` дає `-2`; так само працюють `g(t)=t/3; f(x)=(-8)^{g(x)}; f(1)` та контрприклади втрати цифр E2.3 через користувацьку функцію. Недопустимий точний десятковий показник не стає цілим або дробом із непарним знаменником через округлення.

Для виклику розгорнутий AST містить внутрішній `WithArguments`: E2.3 спочатку перевіряє всі аргументи, потім обчислює підставлене тіло. Вузол не має source-синтаксису, не передається CE як числова операція й не виконує callbacks. Навіть `f(t)=1; f(1/0)` залишається невизначеним. `f(t)=t/t; f(0)`, анульовані добутки, степені до нуля та корені не обходять початкові domain/finite gates. Точна перевірка показника бере походження результату тіла після перевірки аргументів.

Власні визначення не присвоюються scope Compute Engine. Один додатковий parser в існуючому engine adapter читає raw AST; числові обчислення виконує E2.3. Fixed `resolveSymbol` handler отримує лише зібрані види й локальні параметри. [Офіційна документація парсингу](https://mathlive.io/compute-engine/guides/latex-syntax/) перевірена 14.10.2026; `resolveSymbol` додатково перевірено в типах та виконанням pinned CE 0.131.3. Новіший `resolveApplication` у встановленій версії відсутній і не використовується.
## Вбудовані активації E2.6

API підтримує [спільний реєстр Identity/Sigmoid/ReLU](../math/README.md#activations-e26). Source `\operatorname{sigmoid}(x)`, `\mathrm{sigmoid}(x)` і MathLive-форма `\operatorname{\mathrm{sigmoid}}(x)` означають один унарний виклик; вкладені виклики, арифметика, scalar-змінні та користувацькі функції використовують звичайні граф і lexical scopes E2.4. Підтримані аналогічні форми Identity/ReLU. Точні bare-токени назв також розпізнаються; simple subscript `x_{sigmoid}` зберігає свою identity.

Імена зарезервовані до збору користувацьких визначень. Спроба `\mathrm{relu}(x)=77` чи `relu=2` дає локальну `invalid-definition`, не додає запис у таблицю символів і не змінює `relu(-1)=0` в жодному порядку рядків. Ім’я не може стати локальним параметром. Активація без виклику дає `function-requires-call`, нуль або понад один аргумент — `invalid-arity`. Невідомі багатолітерні назви лишаються поза whitelist (`invalid-symbol` або `unsupported-node` залежно від raw-подання); невизначена однолітерна `g(1)` зберігає `ambiguous-call-or-product`.

Calculator AST отримав лише три унарні heads `identity`/`sigmoid`/`relu`. Розгортання зберігає їх і початкові аргументи для того самого real runtime. Типізовані помилки аргументів, exact provenance та бюджети описані в [math API](../math/README.md#activations-e26); `relu(1/0)` не перетворюється на 0. Вбудовані виклики не створюють залежність від користувацького рядка однойменного некоректного визначення.

[Каталог](catalog.ts) передає реєстр у штатну [довідку](ActivationHelp.tsx). Явні криві й окремі точки підключені до редактора через [plot session](../plot/README.md); інтеграцію API доведено через [справжній Worker](../../test/browser/activations.check.mjs).
<a id="explicit-curve-e27a"></a>
## Підготовка явної кривої E2.7a

**E2.7a пройшов зовнішнє review за повідомленням користувача для `ad80ec8`.** Той самий `createCalculatorRuntime()` надає два додаткові методи:

```ts
const prepared = calculator.prepareExplicitCurve(
  { id: 'curve-1', source: ' y = f(x)+a ' },
  [{ id: 'fn', source: 'f(t)=t^2' }, { id: 'a', source: 'a=2' }],
);
if (prepared.ok) {
  calculator.evaluateExplicitCurve(prepared.value, 3); // { ok: true, value: 11 }
  calculator.evaluateExplicitCurve(prepared.value, 4); // { ok: true, value: 18 }
  calculator.evaluateExplicitCurve(structuredClone(prepared.value), -2); // 6
}
```

`prepareExplicitCurve(row, definitions?, budget?)` повертає `CalculatorResult<PreparedExplicitCurve>`. Вхідний `row` містить authoritative `id/source` за правилами scalar API; `definitions` — поточний контекст рядків того самого формату, типово `[]`. ID кривої й контексту мають бути унікальними разом; бюджети документа враховують також криву. Source приймається як LaTeX без clipboard-обгортки. Підтримані `y=E(x)` та скорочений `E(x)`, включно зі сталими (`y=7`/`7`), scalar-залежностями, користувацькими функціями й Identity/Sigmoid/ReLU.

Спільні проходи E2.4 збирають види визначень, розбирають source, перевіряють граф і розгортають залежності **під час підготовки**. Вільний `x` кривої — локальний scalar, а не визначення `x` у документі або CE. Тіла користувацьких функцій зберігають власні lexical scopes: `f(t)=t+x` не отримує вільний `x` від кривої; натомість `f(x)=x^2` має локальний параметр і працює. Скалярне `s(E)` зберігає пріоритет неявного множення, функціональне — пріоритет виклику. `evaluate(rows)` у package/P1 також класифікує вираз із вільним `x` та `y=E` як `curve` з локальним параметром `x`; результат — не executable closure, а descriptor `{kind: "function", symbol: "y", parameters: ["x"]}`. Scalar-числа й значення визначень зберігають попередню семантику.

`PreparedExplicitCurve` містить лише глибоко заморожені cloneable дані:

| Поле | Значення |
| --- | --- |
| `kind`, `parameter` | `'explicit-curve'`, `'x'` |
| `id`, `source` | Початкові ID та source кривої без змін |
| `rawAst` | Розгорнутий і перевірений `RealAst`, без CE-об’єктів або executable closures |
| `symbols` | Вільні символи розгорнутого AST (`['x']` або `[]`) |
| `dependencies` | Відсортовані ID прямих залежностей кривої |
| `definitions` | Знімок початкових ID/source всього переданого контексту |
| `limits` | Повний набір real-запобіжників, обраний під час підготовки |

Підготовлений AST є похідним snapshot. Зміна, видалення або виправлення source залежності потребує нового `prepareExplicitCurve` із поточним контекстом; старий snapshot лишається незмінним і обчислює попередню формулу. Зміна вхідного масиву після підготовки не змінює його результат. API не зберігає активний документ чи кеш між викликами.

`evaluateExplicitCurve(curve, x, budget?)` повертає `Result<number>` із наявного real runtime. Кожна точка отримує окремий локальний binding `x` і свіжі лічильники; повторного parsing, resolution або розгортання немає. Runtime повторно перевіряє AST після `structuredClone`/Worker-передачі, а обчислення виконують ті самі дозволені числові операції E2.3. Навіть для сталої кривої `x` має бути скінченним числом. Метадані source/definitions при цьому не парсяться й не замінюють підготовлений AST.

Початкові domain/finite gates та exact provenance збережені: `x/x` при 0, `(sqrt(x))²` при x<0, `(x²−1)/(x−1)` при 1 й unused invalid аргументи повертають помилку. `a=1/3; y=(-8)^a+x` зберігає саме дріб у AST; значення scalar не підставляється як округлений Float64. `sigmoid` не стає точним раціональним показником через округлення. Правила й межі — у [real runtime](../math/README.md#negative-real-power).

Відмова підготовки має локальну типізовану діагностику source/залежності (зокрема `unknown-symbol`, `dependency-error` з ID/кодами причин, `ambiguous-call-or-product`); некоректний набір/ID/загальний бюджет також повертає явну відмову. Незалежна помилка контексту не блокує коректну криву, якщо загальні запобіжники документа не перевищені. Деталі стану рядків контексту доступні через звичайний `evaluate(definitions)`. Помилка в конкретній точці повертає real-діагностику з `reason/path/operator`; вона не записує нуль чи останнє число в snapshot і не блокує наступну точку.

E2.7a не розв’язує рівняння алгебраїчно: `x=2`, `2x=y`, `y²=x`, неявні рівняння, визначення `a=2` як сама крива, а поза authoritative context також пряме `f(x)=...`, нерівності, точки/списки, restrictions/piecewise й непідтриманий каталог відхиляються. Правий бік не може мати вільний `y`. `tan` та решта trig-каталогу залишаються E7.2; цей API їх не додає.

Підготовка використовує `DocumentBudget` E2.4, включно з source/token, AST/depth, графом, розгортанням і викликами функцій; parsing/resolution/expansion ділять часовий бюджет рядка. Point evaluation має свіжий бюджет real runtime із захопленими `limits`; додатковий `Partial<Limits>` може лише зменшити ефективні ліміти. Більший за захоплений, але допустимий глобально override не підвищує бюджет. Ліміти prep та однієї точки не є сумарним бюджетом майбутнього sampler; загальні бюджети геометрії/порцій належать E2.7b. Часові gates кооперативні, без окремого watchdog.

[Тести](../../test/unit/explicit-curve.test.ts) використовують незалежні числові/domain очікування з допуском `1e-10 * (1 + abs(expected))`, прямі перевірки ID/source/графа й усіх вкладених frozen даних. Перевірено переставлення, lexical shadowing, зміни/видалення/виправлення, exact provenance, вузький sigmoid, бюджети, відсутність повторного parser та витоку bindings. [Node Worker fixture](../../test/unit/fixtures/explicit-curve.worker.mjs) приймає підготовлені дані, обчислює кілька x без DOM і перевіряє domain/recovery. Це доказ переносності, а не новий продуктовий Worker-протокол. Sampler і Worker-геометрія додані окремо в [E2.7b](../plot/sampling/README.md). Renderer/UI додані окремо в [E2.7c](../plot/README.md); viewport controls належать E2.9. [Фактичні результати](../../README.md#явні-криві-e27a).
## Діагностики

| Код | Значення та контекст |
| --- | --- |
| `duplicate-definition` | Кілька визначень одного виду; `symbol`, ID усіх визначень |
| `symbol-kind-conflict` | Scalar і функція з одним іменем; `symbol`, ID визначень |
| `ambiguous-call-or-product` | Вид `s` у `s(E)` невідомий; `symbol`, порада про явний добуток |
| `unknown-symbol` | Невідомий scalar або вільний символ; `symbol` |
| `function-requires-call` | Функція використана як scalar; `symbol` |
| `cyclic-dependency` | Прямий/непрямий цикл, включно з функціями; ID усієї компоненти |
| `dependency-error` | Помилка прямої залежності; `rowIds`, `causes` з ID і кодами. Причину можна простежити далі за результатом цього ID |
| `invalid-definition`, `invalid-arity` | Заборонений заголовок/параметри або невідповідна кількість аргументів |

Дублікати й конфлікти позначають усі визначення, без правила «перший перемагає». Вони не блокують незалежні рядки. Зберігаються типізовані синтаксичні, domain, finite та ресурсні діагностики E2.3. Неуспішні рядки не отримують нуля, попереднього числа чи результату іншого документа.
## Бюджети та межі

Через `DocumentBudget` можна лише зменшувати [REAL_LIMITS](../math/README.md#ліміти-та-діагностики) та наведені `DOCUMENT_LIMITS`. Невідомі, недодатні, нецілі або завеликі значення відхиляються як `invalid-budget`.

| Додатковий ліміт | Значення | Область |
| --- | --- | --- |
| `maxRows` | 1000 | Документ |
| `maxTotalSourceLength` | 200 000 UTF-16 code units | Документ |
| `maxTotalNodes` | 100 000 | Перевірений AST документа, включно із заголовками |
| `maxDependencies` | 10 000 | Прямі ребра графа документа |
| `maxDocumentTimeMs` | 5000 | Кооперативний час усього виклику |
| `maxParameters` | 32 | Визначення функції |
| `maxFunctionCalls` | 1000 | Розгортання одного числового рядка |
| `maxExpansionNodes` | 10 000 | Відвідані й скопійовані вузли розгортання; додатково діє `maxNodes` E2.3 |

Source/token gate застосовується до **всього** початкового рядка, навіть коли заголовок і тіло парсяться окремо. AST, глибина, операції, модулі показників та точна перевірка E2.3 не послаблюються. Розгортання також обмежене `maxDepth`. Робота над заголовком, тілом, розгортанням і числовим обчисленням списується зі спільного `maxTimeMs` рядка; очікування проходів інших рядків не списується. Загальні ліміти документа дають зовнішній `document-budget`; ліміти одного рядка залишаються локальними. Це запобіжники, не затверджені O-04 орієнтири продуктивності чи hard watchdog.

API E2.4 працює з базовим real-каталогом E2.3 і не додає UI списку, операцій E2.11, persistence, графіків або рекурсії E7.23. Інтерактивний browser Worker і scheduler реалізовані окремо в [E2.5](../workers/README.md). Функції не є first-class значеннями; передача функції як аргументу не підтримується.
## Перевірка

[calculator-dependencies.test.ts](../../test/unit/calculator-dependencies.test.ts) перевіряє продуктовий API з незалежними математичними очікуваннями: класифікацію, forward references/переставлення, оновлення/виправлення, локальні параметри, duplicates/conflicts/cycles/unknown, початкову область та unused arguments, точне походження показників, Greek aliases, source/ID, snapshots, budgets та recovery. Float64-еталони мають похибку `1e-10 * (1 + abs(expected))`; граф, source, діагностики й snapshot перевіряються точно.

Справжній [Node Worker](../../test/unit/fixtures/calculator.worker.mjs) виконує ці самі модулі без DOM, отримує cloneable дані та повертає snapshot. Перевірено результати, незалежні числові/domain очікування, послідовні зміни/відмову/виправлення визначення, відсутність scope leakage й recovery. Продуктовий browser Worker/scheduler виконує цей API у [E2.5](../workers/README.md); явні криві й окремі точки підключені до редактора через [plot session](../plot/README.md).

```sh
node --test tools/neural-network-lab/test/unit/calculator-dependencies.test.ts
```

Фактичні результати команд і статус review — у [README тулу](../../README.md#визначення-й-залежності-e24).

<a id="numeric-point-e28a"></a>
## Окремі точки E2.8a

**Реалізовано, очікує review.** `preparePlot(row, definitions?, budget?)` використовує ті самі проходи `evaluate`/`prepareExplicitCurve` та повертає `CalculatorResult<PreparedPlot>`: підготовлену явну криву або числову точку з authoritative `id/source`, `kind: 'point'`, `coordinates: [x,y]` і прямими `dependencies`. Результат глибоко заморожений і cloneable. `prepareExplicitCurve` зберігає контракт тільки кривих.

```ts
calculator.preparePlot(
  { id: 'p', source: '(a,f(a))' },
  [{ id: 'a', source: 'a=2' }, { id: 'f', source: 'f(t)=t^2' }],
); // { ok: true, value: { id: 'p', source: '(a,f(a))', kind: 'point', coordinates: [2,4], dependencies: ['a','f'] } }
```

Лише top-level кругла пара з рівно двох scalar-компонентів є точкою; звичайні `(2)`/`(x+1)` лишаються групуванням. Точка всередині scalar-виклику, списки, зайві/неповні координати та `y=(2,4)` відхиляються. Координати не отримують локальний `x` кривої: `(x,4)` дає `unknown-symbol`. `evaluate(rows)` також повертає point-row з `ast: ['Point',xAst,yAst]`; визначення scalar і функцій залишаються scalar, без tuple-параметрів.

Розгортання scalar-визначень і користувацьких функцій зберігає lexical scopes, raw domain, unused arguments та exact provenance. Для обох координат разом діють source/token/AST/depth/document/expansion/call budgets; [real runtime](../math/README.md#координати-окремої-точки-e28a) використовує спільні operation/exact/time meters. Помилка однієї координати робить недоступною всю точку: координати не підміняються нулями чи останнім результатом. Нові authoritative визначення потребують нового виклику API; старий snapshot лишається незмінним.

Це API наявного контексту визначень, без UI списку E2.11. Параметричні криві, набори точок і нові математичні функції не додаються. Статичні style controls реалізовані окремо в [E2.8c](../plot/README.md#статичний-стиль-точки-e28c). [Unit/integration](../../test/unit/points.test.ts) та [справжній browser module Worker](../../test/browser/sampling.check.mjs) перевіряють числові еталони й оновлення визначень. [Продуктовий renderer](../plot/README.md) приймає тільки готові числа.
