# Real runtime E2.3

[runtime.ts](runtime.ts) — продуктовий API для базових скінченних дійсних виразів. Він не підключений до UI. Єдиний імпорт і приватний екземпляр явно зафіксованого **Compute Engine 0.131.3** міститься в [engine-adapter.ts](engine-adapter.ts); пакет перенесено до `dependencies` зі збереженням версії та оновленням спільного lockfile. Внутрішній engine MathLive не використовується. Лексичний gate [real-source.ts](../calculator/syntax/real-source.ts) передує CE parser; він не замінює clipboard-граматику E2.2 чи майбутню класифікацію рядків E2.4.
## API

```ts
import { createRealRuntime } from './runtime.ts';

const runtime = createRealRuntime();
const parsed = runtime.parse(' x/x ');
if (parsed.ok) {
  parsed.value.source;   // ' x/x ' — початковий рядок без змін
  parsed.value.rawAst;   // ['Divide', 'x', 'x']
  parsed.value.symbols;  // ['x']
  runtime.evaluate(parsed.value, { x: 2 }); // { ok: true, value: 1 }
  runtime.evaluate(parsed.value, { x: 0 }); // domain-error / divide-by-zero
}
runtime.evaluateSource('\\frac{7}{2}'); // { ok: true, value: 3.5 }
runtime.evaluateSource('x+1', { x: 2 }, { maxOperations: 3 });
```

`parse(source, budget?)` повертає `Result<RealExpression>`, `evaluate(expression, bindings?, budget?)` і `evaluateSource(source, bindings?, budget?)` — `Result<number>`. Успіх містить лише скінченне JavaScript-число. Відмова має форму `{ ok: false, diagnostic: { code, message, path?, operator?, symbol?, reason? } }`; повідомлення українською, `path` індексує аргументи AST від 1. Помилка не підміняється нулем або останнім коректним значенням.

Source — **LaTeX формули без clipboard-обгортки**, а не довільний plain text або файл. Для текстового paste чинний адаптер E2.2 спершу створює LaTeX; приклад `sqrt(x)` проходить через нього в `\sqrt{x}`. Runtime також розпізнає числові токени scientific notation на кшталт `1.2e-3`. Він не редагує source, не серіалізує результат назад у формулу й не виконує імпорт документа.

`RealExpression` містить тільки дані: незмінний source, перевірений AST і відсортований список вільних символів. Результат `parse` та його масиви заморожені. `structuredClone` переносить його у Worker; `evaluate` повторно перевіряє весь AST, тому клон або JS-дані не обходять whitelist/ліміти. Перед імпортом зовнішньої формули треба викликати `parse` її source; AST не є самостійним переносним джерелом документа. Список `symbols` — метадані, він не дозволяє виконання та не є графом залежностей.

Bindings — власні числові властивості `Record<string, number>`. Дозволені одна латинська/грецька літера, її simple subscript (`x_1`, `w_ab`) або MathJSON-ім’я грецької літери (`theta`, `alpha_12`). Значення всіх переданих bindings мають бути скінченними числами; масиви, рядки, функції, complex-об’єкти й accessors відхиляються. Успадковані властивості не читаються. Константи `Pi`, `ExponentialE`, `e` та complex-маркер `i` не можна перевизначати. Bindings копіюються в локальну Map, не присвоюються CE й не змінюють наступний виклик.
## Обсяг і математична семантика

Базовий синтаксичний обсяг та виключення опубліковано в [SYNTAX.md](../../docs/SYNTAX.md#real-e23). Whitelist числових операторів: `Add`, `Subtract`, `Multiply`, `Divide`, `Negate`, `Power`, `Sqrt`, `Root`; унарний `Delimiter` зберігає групування. Raw `InvisibleOperator` адаптується в scalar `Multiply`, числовий MathJSON-об’єкт `{ num: "…" }` — у скінченне число. Це не canonical/simplify. Вузли мають перевірену кількість аргументів; інші MathJSON-об’єкти й оператори не передаються CE.

Увесь raw AST перевіряється **до canonical/box/N**. Потім runtime обходить початкове дерево знизу вгору й обчислює кожну операцію через CE лише зі скінченними числовими аргументами. Кожний підвираз проходить domain/type/finite gate, навіть якщо його результат множиться на 0 або підноситься до 0. Canonical-обробка всередині CE дозволена лише для однієї вже перевіреної числової операції. `simplify`, компіляція формул у JavaScript, `eval`, `Function`, довільні CE-визначення й callbacks із вводу не використовуються.

- Ділення на `+0` або `-0` — `divide-by-zero`.
- `Sqrt` потребує невід’ємного аргументу. `Root` потребує ненульового цілого індексу; від’ємний аргумент дозволений лише для непарного індексу; від’ємний індекс при нульовому аргументі заборонений.
- `0^0` та від’ємний степінь нуля невизначені. Решта степенів використовує числову семантику pinned CE, зокрема `(-8)^(1/3)=-2`; комплексний тип перевіряється також до апроксимації, щоб underflow обох компонент не перетворив недопустимий степінь на дійсний 0.
- Будь-яке проміжне переповнення відхиляється, навіть якщо зовнішній вираз міг би його скоротити. Результат кожної операції переводиться у Float64 без UI-округлення. Float64 underflow може дати 0; точна довільна арифметика не є контрактом E2.3. CE має `precision: 'machine'`, `tolerance: 0`, тому малий ненульовий знаменник не прирівнюється до нуля.

Наприклад, `x/x` та `0*(1/x)` при `x=0`, `(\sqrt{x})^2` при `x<0`, `(x^2-1)/(x-1)` при `x=1` дають domain-діагностику після parse і після передачі підготовленого виразу у Worker. Початковий source зберігає знаменники та корені.
## Ліміти та діагностики

Ліміти одного виклику містяться в `REAL_LIMITS`. Через `budget` можна лише зменшувати додатні цілі значення; невідомий, нульовий, нескінченний або більший ліміт дає `invalid-budget`. Це запобіжники E2.3, а не затвердження O-04 чи гарантія продуктивності.

| Ліміт | Значення | Відмова |
| --- | --- | --- |
| Source, UTF-16 code units | 20 000 | `source-budget` |
| Лексичні токени перед parser | 10 000 | `syntax-budget` |
| AST-вузли, включно з числами/символами, без імен операторів | 10 000 | `node-budget` |
| Глибина AST (корінь 0), групування й послідовні prefix-оператори | 128 | `depth-budget` |
| Кроки runtime, включно з листками й групуванням | 10 000 | `operation-budget` |
| Модуль показника `Power` або індексу `Root` | 1024 | `operation-budget` |
| Час виклику | 1000 мс | `time-budget` |

`evaluateSource` має спільний часовий бюджет розбору й обчислення. Перед CE boxing перевіряються показник і прогноз переповнення степеня, оскільки engine може почати обчислення величезного точного цілого ще до `N()`. CE також отримує `iterationLimit: 1024`, `recursionLimit: 128` і синхронний `withTimeLimit`. Whitelist виключає цикли, рекурсію та довільні довгі алгоритми.

Часові перевірки кооперативні: перевірка перед/після parser та між AST-вузлами не може жорстко перервати монолітний синхронний виклик. Твердий watchdog із `terminate()` належить E2.5; E2.3 його не оголошує реалізованим. Межі source/токенів/дерева/степенів діють окремо від часу. Модулі не мають DOM/React/MathLive-залежностей і проходять typecheck з `WebWorker` замість `DOM`.

Інші коди: `syntax-error`, `unsupported-command`, `unsupported-node`, `invalid-arity`, `invalid-symbol`, `unknown-symbol`, `invalid-type`, `nonfinite-number` (source/AST/binding), `nonfinite-result` (обчислення), `domain-error` з конкретним `reason`, `invalid-input`, `engine-error` (контрольований неочікуваний збій). Тексти CE/stack traces не стають продуктовими повідомленнями.
## Перевірка

[math-runtime.test.ts](../../test/unit/math-runtime.test.ts) перевіряє саме production API з реальним pinned engine, незалежними числовими очікуваннями та похибкою `1e-10 * (1 + abs(expected))`. Перевірено raw domain, source/AST, Float64-арифметику, пріоритети, дроби, степені, корені, scientific notation, bindings, clipboard → runtime, усі категорії типів/whitelist і бюджети. Після кожної відмови на тому самому runtime перевіряється коректний наступний вираз. Справжній Node Worker використовує ті самі модулі й cloneable дані без DOM; він не є продуктовим scheduler.

```sh
node --test --test-isolation=none tools/neural-network-lab/test/unit/math-runtime.test.ts
```

Актуальні фактичні результати команд — у [README тулу](../../README.md#real-runtime-e23).

Офіційні [CE expressions](https://mathlive.io/compute-engine/guides/expressions/) та [numeric evaluation](https://mathlive.io/compute-engine/guides/numeric-evaluation/) перевірено 14.10.2026. Конкретний API `form: 'raw'`, `withTimeLimit`, `precision` і limits додатково перевірено в типах та виконанням встановленої версії 0.131.3. Прототип E0/R1 не копіювався: його lazy piecewise, comparisons, колекції, активації, shared scope й часткові domain-gates не є контрактом цього runtime.
