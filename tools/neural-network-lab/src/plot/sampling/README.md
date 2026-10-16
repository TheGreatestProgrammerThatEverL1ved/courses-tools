# Адаптивне семплювання E2.7b

**Реалізовано, очікує review.** [explicit.ts](explicit.ts) готує тільки числові сегменти, gaps і діагностики. Renderer, панель графіка й viewport controls належать наступним задачам. Значення функції завжди обчислює [API E2.7a](../../calculator/README.md#explicit-curve-e27a); окремого числового тлумачення source немає.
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

[domain.ts](domain.ts) поширює Float64-межі через початковий AST, зі збільшенням арифметичних меж. Це окремий domain/bounds gate, а не обчислення кінцевого f(x). Перевіряються всі початкові підвирази, знаменники, корені, Power й WithArguments, тому скорочені `x/x`, `(x-c)/(x-c)` і `0/(x-c)` не отримують містка через нуль знаменника навіть при off-grid c. Сталий показник Power використовує наявний bounded exact proof E2.3. Невідомі межі залишаються `uncertain`; функція не визнається визначеною через її спрощений результат. Від’ємна основа зі змінним показником та надто широкі залежні межі можуть лишатися невирішеними.

Внутрішній `NumericalCurve.enclose(a,b)` повертає `{ domain, range, slope }`: межі значень і всіх січних нахилів на інтервалі. `createDomainCheck` поширює нахили в тому самому проході AST за правилами суми, добутку, частки та композиції; для ReLU ділянка з кутом має множник нахилу `[0,1]`, а для sigmoid враховується максимум похідної в нулі й стійкий експоненційний хвіст. Корені/Power із необмеженим нахилом повертають `[-Infinity,Infinity]`. Це числові interval bounds, без символьного спрощення або нового point evaluator.

Для перевірки між пробами sampler бере меншу з двох верхніх оцінок: вертикальне відхилення прямокутника `[a,b] × range` від хорди або межі відхилення за січними нахилами. Нехай `e0,e1` — відхилення крайніх проб від повної хорди, `h=b-a`, а `[L,U]` — межі нахилу функції мінус нахил хорди. Для кожного `t` від 0 до `h`:

```text
max(e0 + L*t, e1 - U*(h-t)) ≤ f(a+t) - chord(a+t)
                          ≤ min(e0 + U*t, e1 - L*(h-t))
```

Екстремуми цих кусково-лінійних меж знаходяться на кінцях або в перетині двох прямих. До оцінки додається запас округлення `64*EPSILON*max(|y0|,|y1|,|range endpoints|)`. Кожна ділянка має вкластися в ті самі `0,5*0,75 px`; невідомий нахил сам по собі нічого не підтверджує, але достатньо вузький range може підтвердити ділянку. Якщо жодна оцінка не проходить, інтервал ділиться. При вичерпанні бюджету залишається явний gap/status, навіть коли всі п’ять проб рівні нулю. Таким чином прихований пік впливає на приймання без збільшення кількості фіксованих проб чи бюджетів.

Інтервал із перевіреною недопустимою областю має gap `domain`; одна проба тим самим runtime отримує локальну typed причину. Якщо bounds цілого допустимого інтервалу лежать за вертикальними межами viewport, геометрія пропускається з gap `offscreen`. Значення y не затискаються й не змінюються: незалежний point evaluation поза вікном зберігає оригінальну функцію. Невирішені/бюджетні інтервали не з’єднуються; DFS будує сегменти зліва направо лише після перевірки відповідного інтервалу.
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

`sampled` вимагає виконання bounds gate, але widened Float64 arithmetic й `Math` не є сертифікованою interval-бібліотекою з направленим округленням. Це не універсальний математичний сертифікат для довільних виразів: залежні широкі межі, сингулярні нахили, overflow/числова роздільність або вичерпані бюджети можуть залишити явні gaps. Такі обмеження не дозволяють приймати інтервал лише за збігом точкових проб.

[Scheduler tests](../../../test/unit/sampling-scheduler.test.ts) охоплюють geometry guards, stale identity, atomic/frozen publication та cooperative cancellation. [Browser suite](../../../test/browser/sampling.check.mjs) перевіряє default production module Worker через окремий fixture: справжній sampler, burst/formula/viewport/epoch, task cancel, main-thread click/rAF, watchdog/recovery, dispose та відсутність змін попередніх числових масивів. [Результати](../../../README.md#семплювання-й-геометрія-e27b). Універсальне знаходження розривів, performance SLA, renderer E2.7c та весь E2.7 цими доказами не закриті.
