# P11 / E11.3 — виробничі докази для 168 записів каталогу

База: `304bcfa3d19740854505b663934a50ba3aa68125`. Це звіт для **168 унікальних `name`** із [заморожених fixtures E0](../experiments/e0/catalog.mjs), за [маршрутизацією E6–E8](IMPLEMENTATION_REFERENCE.md#catalog-routing). Нормативні джерела: [U-05, CALC-02 і D-03/D-08–15](../REQUIREMENTS.md#графічний-калькулятор-і-відповідність-desmos), [погоджений синтаксичний профіль O-02 та пізніші профілі](SYNTAX.md). Окремого файла `DESIGN` у базовому checkout немає. Чинний baseline — Graphing Calculator 2D, а не всі продукти, формати й клавіші Desmos; актуальна довідка нижче уточнює вже заморожені можливості, не розширює baseline. [E0_RESULTS](../E0_RESULTS.md) — історія досліду, не production evidence. E0 не запускався.

**Висновок початкового проходу:** знайдено числову помилку `lcm`, прогалини кліку по графічному об’єкту та залежного Tone; для `and`/`or` та inference показано відмінності маршрутів. Стан виправлень і групова таблиця D-01–15 — у [зведенні P11](P11_RESULTS.md). Ця матриця не є доказом фізичного приймання чи продуктивності.
## Як читати матрицю

- **P / B / E** — позитив, межа, відмова відповідно. Це конкретні твердження, а не оцінка всіх можливих входів. «Відмова» переважно означає локальний `ok:false`; код, відсутність геометрії чи зміни стану зазначено, тільки коли їх перевірено. Набір із «такою ж властивістю» (наприклад, інше значення confidence) не видається за буквальний E0 input.
- **F** — authored source → production `createCalculatorRuntime`: розбір, класифікація й значення, не CE native. **W** — production `evaluateAnalysis` → `createSnapshotEvaluator` або сам snapshot evaluator; Node напряму викликає ті самі функції, а не браузерний Worker. **G** — перевіряються числові координати/сегменти, не paint. **K** — прямий production kernel або контролер; сам по собі не доказ вводу. **U** — конкретне історичне браузерне твердження, не повтор P11. Якщо U не вказано для запису, не переносимо UI-доказ сусідньої функції на цей запис. Загальна таблиця D доводиться окремо.
- Посилання `#L…` ведуть до конкретних рядків тестів; короткі коди нижче є ключами, а `P11 <name>` — назва/рядок даних у новому тесті. E-ID біля секції або сімейства — власник, не сила доказу. Припуски `≈` належать тестовим числовим еталонам, не обіцянці загальної похибки.
## Підтверджені розриви та рішення для передачі

1. **E7.3 / `lcm` — red відтворено, виправлено.** [Каталог 2D, Number Theory](https://help.desmos.com/hc/en-us/articles/212235786-Supported-Functions#number-theory) задає LCM для двох або більше чисел; frozen B задає `lcm(0,6)=0`, а [реєстр](../src/math/catalog/registry.ts#L8) приймає 2–1000 аргументів. На базі `lcm(0,9007199254740991,2)` давав `0`, `lcm(9007199254740991,2,0)` — `nonfinite-result`: fold перевіряв проміжний НСК до читання нуля. [Виправлення](../src/math/catalog/scalar.ts#L60-L68) перевіряє всі safe integers до повернення `0` при будь-якій позиції нуля, не змінює межу ненульового результату. [Штатна регресія](../test/unit/p11-catalog-lcm.test.ts) перевіряє перестановку, `-0`, невалідні аргументи, точність і переповнення.
2. **E8.3 / `action` — панельна дія є; реакції на клацання обʼєкта графіка немає.** [Actions → Clickable Objects](https://help.desmos.com/hc/en-us/articles/4407725009165-Actions#clickable-objects) описує клік по точці/кривій/зображенню, не тільки кнопку в списку; D-15 вимагає дії за натисканням, E8.3 — *clickable actions*. У [моделі](../src/interaction/model.ts#L1-L15) дія зберігає target/operand, ticker посилається на неї, але немає зв’язку action→намальований об’єкт; [панель](../src/interaction/InteractionPanel.tsx#L69-L86) запускає її власною кнопкою. `a→a+1` і `a\to a+1` відхилено production parser (`syntax-error` / `unsupported-command`). [Чинний профіль P7](SYNTAX.md#інтерактивні-команди-p7) явно застосовує типізовані поля, тож сам по собі інший запис стрілки **не** є доказом відсутності базової дії. Функціональний red-сценарій для parent: `a=1`, `(a,a^2)`, прив’язати `a += 1` до точки; наявний UI дозволяє виконати дію кнопкою, але не має кроку прив’язування. Після кліку потрібні `a=2`, точка `(2,4)`, один Undo; цей сценарій не виконувався в браузері тут. Не додавати state/renderer/lifecycle у цьому пакеті.
3. **E8.5 / `tone` — ізольований тон є; тон від змінної чи формули недоступний.** [Tone, July 2026](https://help.desmos.com/hc/en-us/articles/21373904717197-Tone#frequency-and-gain) задає `tone(a)` із slider і `tone(440,b)` із залежним gain. Це не вимога однакового написання, а можливість прив’язати частоту/амплітуду до математичних даних і змінювати звук, рухаючи слайдер. [ToneSettings](../src/interaction/model.ts#L7) має лише числа й waveform, [валідація](../src/interaction/model.ts#L51-L55) і [форма](../src/interaction/InteractionPanel.tsx#L87-L103) беруть тільки скінченні числові поля. `tone(440)` дає `unknown-symbol`, `\operatorname{tone}(440)` — `invalid-symbol`; у панелі можливий сталий тон 440 Гц, але немає альтернативної залежної прив’язки. Сценарій для рішення parent/High: `a=440`, Tone із частотою від `a`, явний старт, `a=660` без редагування поля Tone; прив’язати джерело зараз неможливо. У D-15/E8.5 явно вимагаються звук, частота, гучність, тривалість і явний старт; P7-профіль явно обмежує 20–12 000 Гц/0–1. Сумісність залежного Tone залишено відкритою за CALC-02, а не оголошено відсутністю звуку. Не переносити межі gain/частоти з довідки напряму в код; не ототожнювати Tone зі спеціалізованим D-17.
4. **Решта спостережень без прирівнювання до блокера.** Буквальні Desmos brace-compositions для `and`/`or` не проходять (`x^2+y^2<=25{x>0} and {y>0}` → `syntax-error`, `x^2+y^2<=25{x>0 and y>0}` → geometry `invalid-type` у [Restrict type guard](../src/math/value-types.ts#L149)); глобальна логічна форма `x^2+y^2<=25 and x>0 and y>0` дає region із `unresolved`, `x^2+y^2<=25 and (x<0 or y<0)` — region із `budget-exhausted` у пробі 600×400, viewport ±6. Для affine областей є строгі membership-тести нижче; потрібен окремий розгляд якості складених нелінійних областей, не твердження, що `and`/`or` взагалі відсутні. `log_2(8)` у прямому source дає `unsupported-node: Lb`; `\log_{2}(8)` і `log(8,2)` дають `3` — запис альтернативний, не відсутність логарифма. `count` у профілі P6 — **числовий** список/стовпець, `count([(1,2)])` відмовляє `invalid-type`; frozen fixture не вимагає point-list. `.null(0)` та `.conf(.95)` дають типізовані числа/інтервал, не Desmos significance diagram/графічний інтервал; [SYNTAX](SYNTAX.md#статистичні-тести) визначає числовий профіль, а frozen fixtures — числові еталони. Не зараховувати діаграми або автоматичну побудову `normaldist(0,1)` без `.pdf(x)`; `y=D.pdf(x)` — підтверджений маршрут.
## D-10 — дійсні числа, функції та константи (54)

**S0** = F: [існуюча таблиця всіх 49 позитивів із frozen AST-очікувань, але через authored source](../test/unit/p4-scalar.test.ts#L13-L19); також три константи. **S1** = F: [нові окремі B/E](../test/unit/p11-catalog-scalar.test.ts#L19-L56); `u` — невизначений символ, а не ідентифікатор `unknown` із кількох літер. [Попередні числові межі](../test/unit/p4-scalar.test.ts#L20-L31) та [великі числа/полюси](../test/unit/p4-scalar.test.ts#L32-L77) доповнюють, а не підміняють запис нижче.

| Запис | P → еталон (S0) | B / E (S1, крім зазначеного) |
| --- | --- | --- |
| `add` | `2+3` → 5 | `0+0` → 0 / `u+1` |
| `subtract` | `5-2` → 3 | `0-1` → −1 / `u-1` |
| `multiply` | `2*3` → 6 | `0*1` → 0 / `0*(1/0)` не спрощується до 0 |
| `divide` | `6/2` → 3 | `0/2` → 0 / `1/0` |
| `power` | `2^3` → 8 | `2^0` → 1 / `0^(-1)` |
| `sqrt` | `sqrt(4)` → 2 | `sqrt(0)` → 0 / `sqrt(-1)` у real |
| `nthroot` | `root(8,3)` → 2 | `root(-8,3)` → −2 / `root(-1,2)` у real |
| `abs` | `abs(-2)` → 2 | `abs(0)` → 0 / `abs(u)` |
| `exp` | `exp(0)` → 1 | `exp(-1000)` → 0 / `exp(1000)` |
| `ln` | `ln(1)` → 0 | `ln(1e-10)` ≈ −10 ln 10 / `ln(0)` |
| `log` | `log(100)` → 2 | `log(1)` → 0 / `log(-1)` |
| `log-base` | `log(8,2)` → 3; [P11 `\log_{2}(8)` → 3](../test/unit/p11-catalog-scalar.test.ts#L171) | `log(1,2)` → 0 / `log(8,1)`; див. залишок запису `log_2` |
| `sin` | `sin(0)` → 0 | `sin(pi)` ≈ 0 / `sin(u)`; G: [синус і розриви tan](../test/unit/p4-scalar.test.ts#L29-L33); U: [градуси й radians](../test/browser/p4-plane.check.mjs#L25-L27) |
| `cos` | `cos(0)` → 1 | `cos(pi/2)` ≈ 0 / `cos(u)`; U: [параметрична крива разом із sin](../test/browser/p4-plane.check.mjs#L52-L59) |
| `tan` | `tan(0)` → 0 | `tan(-pi/4)` → −1 / `tan(pi/2)`; G: [немає мостів через ±π/2](../test/unit/p4-scalar.test.ts#L29-L33) |
| `csc` | `csc(pi/2)` → 1 | `csc(-pi/2)` → −1 / `csc(0)` |
| `sec` | `sec(0)` → 1 | `sec(pi)` → −1 / `sec(pi/2)` |
| `cot` | `cot(pi/4)` → 1 | `cot(pi/2)` ≈ 0 / `cot(0)` |
| `arcsin` | `arcsin(0)` → 0 | `arcsin(1)` → π/2 / `arcsin(2)` |
| `arccos` | `arccos(1)` → 0 | `arccos(-1)` → π / `arccos(2)` |
| `arctan` | `arctan(0)` → 0 | `arctan(1)` → π/4 / `arctan(u)` |
| `arccsc` | `arccsc(1)` → π/2 | `arccsc(-1)` → −π/2 / `arccsc(0)` |
| `arcsec` | `arcsec(1)` → 0 | `arcsec(-1)` → π / `arcsec(0)` |
| `arccot` | `arccot(1)` → π/4 | `arccot(0)` → π/2 (гілка O-02) / `arccot(u)` |
| `sinh` | `sinh(0)` → 0 | `sinh(-1)` ≈ −1.17520119 / `sinh(1000)` |
| `cosh` | `cosh(0)` → 1 | `cosh(-1)` ≈ 1.54308063 / `cosh(1000)` |
| `tanh` | `tanh(0)` → 0 | `tanh(1000)` → 1 / `tanh(u)` |
| `csch` | `csch(1)` → 1/sinh(1) | `csch(-1)` ≈ −0.85091813 / `csch(0)` |
| `sech` | `sech(0)` → 1 | `sech(1000)` → 0 / `sech(u)` |
| `coth` | `coth(1)` → 1/tanh(1) | `coth(-1)` ≈ −1.31303529 / `coth(0)` |
| `arsinh` | `arsinh(0)` → 0 | `arsinh(-1)` → −ln(1+√2) / `arsinh(u)` |
| `arcosh` | `arcosh(1)` → 0 | нижня межа 1 / `arcosh(0)` |
| `artanh` | `artanh(0)` → 0 | `artanh(.5)` → ln(3)/2 / `artanh(1)` |
| `arcsch` | `arcsch(1)` → asinh(1) | `arcsch(-1)` → −ln(1+√2) / `arcsch(0)` |
| `arsech` | `arsech(1)` → 0 | `arsech(.5)` → ln(2+√3) / `arsech(2)` |
| `arcoth` | `arcoth(2)` → atanh(.5) | `arcoth(-2)` → −ln(3)/2 / `arcoth(1)` |
| `floor` | `floor(-1.2)` → −2 | `floor(-1)` → −1 / `floor(u)` |
| `ceil` | `ceil(-1.2)` → −1 | `ceil(0)` → 0 / `ceil(u)` |
| `round` | `round(1.2)` → 1 | `round(-1.5)` → −2, O-02 / `round(1.2,1.5)` |
| `sign` | `sign(-2)` → −1 | `sign(0)` → 0 / `sign(u)` |
| `factorial` | `factorial(5)` → 120 | `0!` → 1 / `(-1)!` |
| `nPr` | `nPr(5,2)` → 20 | `nPr(0,0)` → 1 / `nPr(2,-1)`; не CE native |
| `nCr` | `nCr(5,2)` → 10 | `nCr(0,0)` → 1 / `nCr(2,-1)` |
| `gcd` | `gcd(12,18)` → 6 | `gcd(0,6)` → 6 / `gcd(1.2,2)` |
| `lcm` | `lcm(4,6)` → 12 | `lcm(0,6)` → 0 / `lcm(1.2,2)`; пізній нуль → 0, перевірено в `p11-catalog-lcm.test.ts` |
| `mod` | `mod(17,5)` → 2 | `mod(-1,5)` → 4 / `mod(1,0)` |
| `sigmoid` | `sigmoid(0)` → .5 | `sigmoid(±1000)` → 0/1 / `sigmoid(u)`; U: [точка з sigmoid](../test/browser/plot.check.mjs#L132) |
| `relu` | `relu(-1)` → 0 | `relu(0)` → 0 / `relu(u)` |
| `identity` | `identity(-2)` → −2 | `identity(0)` → 0 / `identity(1/0)` |
| `pi` | `pi` → π | `sin(pi)` ≈ 0 / `pi=2` (`invalid-definition`) |
| `tau` | `tau`, `\tau`, `τ` → 2π | `cos(tau)` → 1 / `tau=2` (`invalid-definition`) |
| `e` | `e` → e | `ln(e)` → 1 / `e=2` (`invalid-definition`) |
| `infinity` | F, analysis memo: [integral від 0 до ∞ від exp(−x) → 1 із похибкою](../test/unit/p5-analysis.test.ts#L57-L69) | F/G: [скінченний interval приймається, нескінченний не матеріалізується; окреме `∞`, `1+∞`, `c for c=∞` відхиляє paste](../test/unit/p4-continuous-generators.test.ts#L26-L33), [paste B/E](../test/unit/p4-continuous-generators.test.ts#L69-L73). Не скінченний параметр |
| `viewport-width-height` | W/G: [800×400 → `width/height=2`, `y=2x`](../test/unit/p4-coordinates.test.ts#L63-L76) | 400×800 → .5 із новою геометрією / `width=2`, `height=-1`, відʼємний або нульовий розмір; числа CSS extent Worker, не твердження про фізичний дисплей |
## D-03, D-08, D-09 — типізовані дані й геометрія (16)

**SC** = F: [кольори в авторській формулі](../test/unit/p11-catalog-scalar.test.ts#L58-L72); **SL** = F: [операції зі списками](../test/unit/p11-catalog-scalar.test.ts#L74-L87). Для кольорів [референсні матриці/Oklab/окремий C++ Okhsv](../test/unit/p4-colors.test.ts#L7-L32) — K; не приписуємо новим F-тестам покриття всього gamut.

| Запис (E-ID) | P | B / E та межа доказу |
| --- | --- | --- |
| `rgb` (E7.4) | SC: `(255,0,0)` → `#ff0000` | білий / `1/0` у каналі; U: [red/blue SVG і синтаксична відмова](../test/browser/p4-presentation.check.mjs#L24-L27) |
| `hsv` (E7.4) | SC: `(0,1,1)` → `#ff0000` | hue 720 → red / `1/0`; K: saturation0; U: [залежний `hsv(a*60,1,1)`](../test/browser/p4-presentation.check.mjs#L27) |
| `okhsv` (E7.4) | SC: `(0,0,1)` → white | `(30,1,0)` → black / `1/0`; K: 12+ векторів окремого референсу |
| `oklab` (E7.4) | SC: `(0,0,0)` → black | `(1,0,0)` → white / `1/0`; K: primary/sRGB та незалежний обернений transform |
| `oklch` (E7.4) | SC: `(0,0,0)` → black | `(0.5,0,720)` → `#636363` / `1/0`; hue wrap ненульової chroma перевірено в K на `h+720`, не SVG |
| `repeat` (E6.11) | SL: `([2,4],[1,2])` → `[2,4,4]` | нульові counts → `[]` / `.5`; [K: від’ємний count, довжина й бюджет](../test/unit/p4-collections.test.ts#L26-L35) |
| `join` (E6.11) | SL: `([1],[2])` → `[1,2]` | два `[]` → `[]` / `([1],2)` |
| `sort` (E6.11) | SL: `[2,1,2]` → `[1,2,2]` | keyed tie: `[10,20,30]` з `[2,1,1]` → `[20,30,10]` / length mismatch; [F: стабільні keys/dependency](../test/unit/p4-collections.test.ts#L48-L57) |
| `shuffle` (E6.11) | W: [явний результат `[1,2,3]` з тим самим multiset](../test/unit/p11-catalog-scalar.test.ts#L131) | singleton `[4]` / `shuffle(1)` без proposal; [W/store/file: фактичні keys і спільна історія](../test/unit/p4-shuffle.test.ts#L33-L43); [U: кнопка й portable round-trip](../test/browser/p4-collections.check.mjs#L9) |
| `unique` (E6.11) | SL: `[1,2,1]` → `[1,2]` | `[]` / scalar `1` |
| `for` (E6.12) | F: [`x^2 for x=[1,2]` → `[1,4]`](../test/unit/p4-generators.test.ts#L19-L25) | lazy empty та [continuous locus без матеріалізації](../test/unit/p4-continuous-generators.test.ts#L26-L62) / [binder/type/ліміт Cartesian](../test/unit/p4-generators.test.ts#L31-L34); [U: finite scopes](../test/browser/p4-generators.check.mjs#L9), [continuous endpoints](../test/browser/p4-continuous-generators.check.mjs#L9) |
| `midpoint` (E6.10) | F: [`((0,0),(2,4))` → `(1,2)`](../test/unit/p4-geometry.test.ts#L17-L23) | F: [P11 збіжні → `(2,4)`](../test/unit/p11-catalog-scalar.test.ts#L175), K: Float64 extremes / F: [тривимірна точка](../test/unit/p4-geometry.test.ts#L39-L44); [U: залежні точки](../test/browser/p4-geometry.check.mjs#L9) |
| `distance` (E6.10) | F: [`((0,0),(3,4))` → 5](../test/unit/p4-geometry.test.ts#L17-L23) | збіжні → 0 / F: [P11 координата `1/0`](../test/unit/p11-catalog-scalar.test.ts#L175), K: unrepresentable distance; [W/G: числова крива](../test/unit/p4-geometry.test.ts#L54-L66) |
| `polygon` (E6.10) | W/G: [трикутник із площею 6 і 3 видимими ребрами](../test/unit/p4-geometry.test.ts#L67-L72) | [колінеарні — `path`, без fill](../test/unit/p4-geometry.test.ts#L73-L77) / [невалідна вершина](../test/unit/p4-geometry.test.ts#L39-L44); [U: заливка/залежності](../test/browser/p4-geometry.check.mjs#L9) |
| `r` (E6.9) | W/G: [`r=2` радіус 2, обидва angle modes](../test/unit/p4-parametric.test.ts#L15-L23) | [P11: `r=0` → закритий `(0,0)` / `r=1/0` → domain gap, без сегментів](../test/unit/p11-catalog-scalar.test.ts#L99-L129) |
| `theta` (E6.9) | W/G: [P11 кінцева точка `(0,1)` для `r=1` на θ=π/2 або 90°, також `r=sin(theta)` перевіряє посилання на θ](../test/unit/p11-catalog-scalar.test.ts#L99-L129) | radians/degrees за authored bounds / `r=u+theta` → `unknown-symbol`, без geometry slot |
## D-11, D-12 і D-14 — аналіз, scope, complex та умови (22)

**A5** = [P5 authored analysis fixtures](../test/unit/p5-analysis.test.ts); тести з `analyze` викликають production runtime з записом/читанням memo, а не окремий діалог/Worker. **AC** = F: [P11 complex](../test/unit/p11-catalog-analysis.test.ts#L14-L38). **U5** = [браузер P5: MathLive, analysis Worker, geometry, Undo і файл](../test/browser/p5-analysis.check.mjs#L39-L89); нижче тільки твердження, які цей сценарій робить.

| Запис (E-ID) | P | B / E та межа доказу |
| --- | --- | --- |
| `derivative` (E7.6) | F: [P11 `d/dx x^2` на x=2 → 4](../test/unit/p11-catalog-analysis.test.ts#L51) | `d/dx abs(x)` на 0 не має двобічної похідної / відмова на цьому nondifferentiable input; окремого unsupported case для `d/dx` не заявлено |
| `prime` (E7.6) | F: [A5 `f'(2)=4`, chain rule та prime як крива](../test/unit/p5-analysis.test.ts#L36-L46) | [P11 константа → 0 / recursive prime відхилено](../test/unit/p11-catalog-analysis.test.ts#L51) |
| `integral` (E7.7) | [A5 `int_0^1 x^2 dx` → Measurement 1/3 з перевіреною оцінкою похибки](../test/unit/p5-analysis.test.ts#L57-L69) | reverse, zero, convergent tail / полюс і divergent tail, без неявного cast; [W/G: значення інтеграла керує прямою](../test/unit/p5-worker-integration.test.ts#L53), U5: вивід і залежна крива |
| `summation` (E7.8) | [A5 `sum_(n=1)^4 n` → 10](../test/unit/p5-analysis.test.ts#L130-L139) | empty → 0, nested binder / нецілі межі, бюджет |
| `product` (E7.8) | [A5 `prod_(n=1)^4 n` → 24](../test/unit/p5-analysis.test.ts#L130-L139) | empty → 1 / переповнення `100^400` |
| `linear-regression` (E7.9) | [A5 native table `2x+1`, m=2/b=1, residual/R²/RMSE](../test/unit/p5-analysis.test.ts#L154-L177) | константний Y → `rSquared:null` / rank-deficient X; U5: authored regression, коефіцієнти в залежній кривій |
| `nonlinear-regression` (E7.10) | [A5 `2exp(.5x)` → a=2/b=.5, залишки ≈0](../test/unit/p5-analysis.test.ts#L250-L260) | rank, constant response, [критична точка не доводить мінімум](../test/unit/p5-analysis.test.ts#L262) / `regression-nonconvergence`; U5: authored exponential + числові коефіцієнти |
| `with` (E7.22) | F: [A5 `x+1 with x=2 → 3`, outer `a` лишається 9](../test/unit/p5-analysis.test.ts#L274-L284) | різні вкладені binders без capture / `with-cycle`, `with-capture`; також F через production paste adapter |
| `recursion` (E7.23) | [A5 факторіал 120, F(40)=165580141 за F(0)=F(1)=1](../test/unit/p5-analysis.test.ts#L320-L331) | [W: P11 F(0)/F(1)](../test/unit/p11-catalog-analysis.test.ts#L67) / A5 missing base, depth/overflow/cycle; U5: F(40) і файл |
| `complex-add` (E7.24) | AC: `(1+i)+(1-i)` → complex `(2,0)` | `0i+0` → complex zero / `u+i` |
| `complex-multiply` (E7.24) | AC: `i^2` → `(−1,0)` | `0i*(1+i)` → `(0,0)` / unrepresentable `1e308*(1e308+i)`; [A5: відновлення скінченних компонентів](../test/unit/p5-analysis.test.ts#L369) |
| `complex-divide` (E7.24) | AC: `1/i` → `(0,−1)` | `1/(1+i)` → `(.5,−.5)` / `1/(0i)` |
| `conjugate` (E7.24) | AC: `conj(1+i)` → `(1,−1)` | `conj(2)` → complex `(2,0)` (значення незмінне, тип complex) / `conj(u)` |
| `real` (E7.24) | AC: `Re(1+i)` → 1 | `Re(i)` → 0 / `Re(u)` |
| `imag` (E7.24) | AC: `Im(1+i)` → 1 | `Im(1)` → 0 / `Im(u)` |
| `complex-abs` (E7.24) | AC: `abs(3+4i)` → 5 | `abs(0i)` → 0 / `abs(u+i)` |
| `arg` (E7.24) | AC: `arg(i)` → π/2 | `arg(-1)` → π / `arg(0)` |
| `complex-roots` (E7.24) | AC: `sqrt(-1)` → `(0,1)` | principal `root(-8,3)` → `(1,√3)` / `root(1,0)`, `sqrt(-1)` у real |
| `complex-exp-log` (E7.24) | AC: `exp(i*pi)` → `(−1,0)` ≈ | натуральний `ln(-1)` → `(0,π)` / `ln(0i)`; `log` без основи у профілі — десятковий |
| `complex-plot` (E7.25) | W/G: [A5 `1+i` → `(1,1)` без масштабування координат](../test/unit/p5-analysis.test.ts#L340-L357) | [W/G: `0i` → `(0,0)` / `u+i` без geometry](../test/unit/p11-catalog-analysis.test.ts#L40-L49); log axis відхиляє `−1+i` лише на рівні G; U5: `(1,1)`, перемикач complex і Undo |
| `and` (E6.4) | F: [P11 істина при x=1](../test/unit/p11-catalog-scalar.test.ts#L89-L97) | x=0 → false / `1 and …` → `invalid-type`; [F: short-circuit](../test/unit/p4-conditions.test.ts#L9-L18), [W/G: квадрант і типи меж](../test/unit/p4-spatial.test.ts#L26-L33); brace-запис і nonlinear G — залишок вище |
| `or` (E6.4) | F: [P11 істина при x=3](../test/unit/p11-catalog-scalar.test.ts#L89-L97) | x=1 → false / `1 or …` → `invalid-type`; [F: short-circuit](../test/unit/p4-conditions.test.ts#L9-L18), [W/G: union, band, ціла площина](../test/unit/p4-spatial.test.ts#L60-L68); brace-запис і nonlinear G — залишок вище |
## D-13 — описи, діаграми, розподіли, вибірки, inference (74)

**SD** = W: [редуктори з authored source, реальні analysis entries і compute response, незалежний контрольний рядок](../test/unit/p11-catalog-statistics.test.ts#L14-L65). [K-тести](../test/unit/p6-statistics.test.ts#L15-L127) доповнюють quantile, quartile, ties, finite extremes і невалідні форми. **U6** = [історичний браузер P6](../test/browser/p6-statistics.check.mjs#L59-L110): конкретно `stats`, `histogram`, `dotplot`, `boxplot`, ztest, `T.p`, `T.score` у кривій, UI null/CI, uniform random і `mean(R)`, а не всі оператори.

| Запис (E7.11, діаграми E7.12) | P | B / E та межа доказу |
| --- | --- | --- |
| `mean` | SD: `[1,2,3]` → 2 | `[1]` → 1 / `[]`; U6: `mean(R)` після вибірки |
| `median` | SD: `[1,2,3]` → 2 | `[1,2]` → 1.5 / `[]` |
| `min` | SD: `[1,2,3]` → 1 | `[1]` → 1 / `[]` |
| `max` | SD: `[1,2,3]` → 3 | `[1]` → 1 / `[]` |
| `var` | SD: `[1,2,3]` → 1 | `[2,2]` → 0 / sample `[1]`; [W: значення в залежності](../test/unit/p6-runtime.test.ts#L32-L53) |
| `stdev` | SD: `[1,2,3]` → 1 | `[2,2]` → 0 / sample `[1]` |
| `total` | SD: `[1,2,3]` → 6 | `[]` → 0 / point-list |
| `count` | SD: `[1,2,3]` → 3 | `[]` → 0 / не-список; профіль числовий |
| `stdevp` | SD: `[1,2,3]` → √(2/3) | `[1]` → 0 / `[]` |
| `varp` | SD: `[1,2,3]` → 2/3 | `[1]` → 0 / `[]` |
| `quartile` | SD: q=2 → 3 | q=4 → max / q=5; K: q=0 та Moore–McCabe непарного набору |
| `quantile` | SD: p=.5 → 2 | p=0 → min / p<0; K: p=1 і type-7 інтерполяція |
| `cov` | SD: `[1,2,3],[2,4,6]` → 2 | константа → 0 / length mismatch |
| `covp` | SD: `[1,2,3],[2,4,6]` → 4/3 | одна пара → 0 / length mismatch |
| `mad` | SD: `[1,2,3]` → 2/3 | константа → 0 / `[]` |
| `corr` | SD: пряма залежність → 1 | відʼємна → −1 / zero variance |
| `spearman` | SD: обернені ранги → −1 | tied average ranks → √3/2 / zero rank variance |
| `stats` | SD: `[1,2,3,4,5]` → п’ять полів 1,…,5 | `[7]` → пʼять 7 / `[]`; U6: `S=stats(L)`, тип і поля після paste |
| `histogram` | [W/G: `[0,1,1]` → висоти `[1,2]`](../test/unit/p11-catalog-statistics.test.ts#L137-L160) | .5 і 1 в різних напіввідкритих бінах / `width=0`; U6: SVG шлях із реально зміненим стилем |
| `dotplot` | [W/G: `[1,1,2]` → `(1,1),(1,2),(2,1)`](../test/unit/p11-catalog-statistics.test.ts#L137-L160) | singleton `(1,1)` / `width=0`; U6: authored Worker stack |
| `boxplot` | [W/G: `[1,2,3,4,5]`, риска медіани x=3](../test/unit/p11-catalog-statistics.test.ts#L137-L160) | рівні → лише x=3 / `[]`; [K: whiskers/outliers](../test/unit/p6-statistics.test.ts#L186-L231); U6: authored Worker тип boxplot |

**DP** = W: [один тест на кожну пару constructor/method](../test/unit/p11-catalog-statistics.test.ts#L67-L94), source postfix через справжній аналіз і compute. Для кожного `.inversecdf` тестується також p=1.1, крім окремого constructor E; `∞` на boundary не стає scalar (`distribution-nonfinite`). [K: незалежні хвости, supports і jumps](../test/unit/p6-distributions.test.ts#L64-L336). Є [W/G normal PDF, discrete CDF та binomial interval](../test/unit/p6-runtime.test.ts#L32-L63), а не G/DOM для кожного числового методу.

| Запис | DP: P | DP: B / E (параметри невдалого конструктора) |
| --- | --- | --- |
| `normaldist.pdf` | N(0,1) на 1 → exp(−.5)/√(2π) | −40 → 0 / sd=0; W/G: `y=normaldist().pdf(x)` проти Gaussian oracle |
| `normaldist.cdf` | N(0,1) на 1 → .841344746068543 | −40 → 0 / sd=0 |
| `normaldist.inversecdf` | p=.5 → 0 | p=0 → діагностика нескінченної межі / sd=0 |
| `tdist.pdf` | df=1 на 1 → 1/(2π) | −1e20 ≈ 0 (абсолютний допуск; точність хвоста — K) / df=0 |
| `tdist.cdf` | df=1 на 1 → .75 | центр → .5 / df=0 |
| `tdist.inversecdf` | df=1, p=.5 → 0 | p=1 → діагностика нескінченної межі / df=0 |
| `chisqdist.pdf` | df=2 на 1 → .5 exp(−.5) | X=−1 → 0 / df=0 |
| `chisqdist.cdf` | df=2 на 1 → 1−exp(−.5) | X=0 → 0 / df=0 |
| `chisqdist.inversecdf` | df=2, p=.5 → 2 ln 2 | p=0 → 0 / df=0 |
| `uniformdist.pdf` | U(0,1) на 1 → 1 | X=0 → 1 / рівні min/max |
| `uniformdist.cdf` | U(0,1) на 1 → 1 | X=−1 → 0 / рівні min/max |
| `uniformdist.inversecdf` | p=.5 → .5 | p=1 → 1 / рівні min/max |
| `binomialdist.pdf` | (2,.5) на 1 → .5 | X=.5 → 0 без округлення / p=2 |
| `binomialdist.cdf` | (2,.5) на 1 → .75 | X=2 → 1 / p=2; W: interval `[1,1]` → .5 |
| `binomialdist.inversecdf` | p=.5 → 1 | p=0 → 0 / p конструктора=2 |
| `poissondist.pdf` | λ=1 на 1 → exp(−1) | X=−1 → 0 / λ=−1 |
| `poissondist.cdf` | λ=1 на 1 → 2exp(−1) | X=−1 → 0 / λ=−1 |
| `poissondist.inversecdf` | p=.5 → 1 | p=0 → 0 / λ=−1 |
| `geodist.pdf` | p=.5 на 1 → .5, trials-from-1 | X=0 → 0 / p=−1; K: p=0 і p=1 |
| `geodist.cdf` | p=.5 на 1 → .5 | X=0 → 0 / p=−1; K: p=0 і p=1 |
| `geodist.inversecdf` | p конструктора=.5, квантиль .5 → 1 | квантиль 0 → 1 / p конструктора=−1; K: endpoints і no finite quantile при p конструктора=0 |
| `discretedist.pdf` | values `[0,1]`, weights `[1,3]`, X=1 → .75 | X=.5 → 0 / нульова сума ваг |
| `discretedist.cdf` | values `[0,1]`, weights `[1,3]`, X=1 → 1 | X=−1 → 0 / нульова сума ваг; W/G: незалежна ступінчаста геометрія |
| `discretedist.inversecdf` | p=.5 → 1 | p=1 → 1 / нульова сума ваг; K: duplicate weights і generalized inverse |

**RP** = W: [16 значень на родину, перевірка підтримки, жодного звичайного draw, повтор із seed, точне відтворення з матеріалізованих даних](../test/unit/p6-runtime.test.ts#L109-L138). **RB** = W: [нова межа n=0, n=100001 відхилено, окрема відмова конструктора без proposal](../test/unit/p11-catalog-statistics.test.ts#L162-L187). Це не goodness-of-fit для PRNG. Файловий round-trip є [для матеріалізованого стану](../test/unit/p6-portability.test.ts#L127), не вісім окремих browser-import прогонів.

| Запис (E7.17) | P | B / E |
| --- | --- | --- |
| `normaldist.random` | RP: N(3,2), скінченні | RB: порожня / завелика, sd=0 |
| `tdist.random` | RP: df=4, shift=3, scale=2, скінченні | RB: порожня / завелика, df=0 |
| `chisqdist.random` | RP: df=3, ≥0 | RB: порожня / завелика, df=0 |
| `uniformdist.random` | RP: у [4,9]; U6: створення `D.random(8,42)` і replay | RB: порожня / завелика, рівні min/max |
| `binomialdist.random` | RP: цілі 0..7 | RB: порожня / завелика, p=2 |
| `poissondist.random` | RP: невідʼємні цілі | RB: порожня / завелика, λ=−1 |
| `geodist.random` | [W: P11 десять цілих ≥1](../test/unit/p11-catalog-statistics.test.ts#L189); RP: seed/replay | RB: порожня / завелика, p=−1; W: p=1 всі значення 1, p=0 без скінченної вибірки |
| `discretedist.random` | RP: рівно −2 або .5 | RB: порожня / завелика, нульова сума ваг |
| `random-uniform` | RB: `random()` scalar у `[0,1)`; RP: список і deterministic replay | той самий seed / `random(-1)` без proposal |
| `random-list` | RP: вибір із `[10,20,30]` із поверненням | RB: `[4].random()` → 4 / `[].random()` без proposal |

**IF** = W: [P11 кожен constructor/result field через авторську формулу й production analysis/compute](../test/unit/p11-catalog-statistics.test.ts#L96-L135). [K inference](../test/unit/p6-inference.test.ts#L10-L77) зберігає складніші незалежні SciPy, pooled/Welch, one-sided і χ² еталони. UI (U6) підтверджує один z-сценарій, не всі поля кожної родини.

| Запис | IF: P | IF: B / E та межа |
| --- | --- | --- |
| `ztest` | `ztest(1,4,1,0).score` → 2 | equal null → p=1 / σ=0; U6: ztest зі списком |
| `ttest` | `ttest(1,2,1,0).score` → √2 | equal null → p=1 / n=1 |
| `zproptest` | `60/100` проти .5 → score 2 | `0/100` → estimate 0 / null=0 |
| `chisqtest` | `[[2,8],[4,6]]` → score 20/21 | незалежна таблиця → score 0 / нульова очікувана комірка |
| `chisqgof` | `[10,20]` vs `[15,15]` → score 10/3 | тотожні частоти → score 0 / expected 0 |
| `two-sample-z` | рівні середні → score 0 | різні σ → stderr √5/2 / n=1 |
| `two-sample-t` | рівні середні → score 0 | Welch dof 75/17 / нульовий combined stderr; K: окремий paired t |
| `two-sample-proportion` | `50/100` vs `50/100` → score 0 | крайні спостережені 0,1 → estimate −1 / n=0; K: pooled SE і обидві крайні pooled пропорції |
| `test.null` | `.null(0).score` → 2 | `.null(1).score` → 0 / `.null([1])`; U6: підпис null у результаті іншого z, не графічна significance diagram |
| `test.p` | z=2 → .0455002638963584 | z=0 → 1 / unresolved `u.p`; U6: числовий результат залежного рядка |
| `test.pleft` | z=2 → .9772498680518208 | z=−12 → 1.77648e−33 з відносним допуском / `u.pleft` |
| `test.pright` | z=2 → .0227501319481792 | z=12 → 1.77648e−33 з відносним допуском / `u.pright` |
| `test.score` | z=2 → 2 | score 0 / нульовий stderr; U6: `y=T.score*x` |
| `test.dof` | t з n=2 → 1 | χ² 2×3 → 2 / `.dof` для z недоступне; negative dof не створюється навмисно для reader |
| `test.stderr` | σ=1, n=4 → .5 | 5e−21 з відносним допуском / n=0 |
| `test.conf` | z `.conf(.95)` → typed [ .020018…, 1.979982… ] | `.0001`, `.9999` / рівень 1; U6: UI довірчого інтервалу для z, не діаграма на площині |
| `test.conf.lower` | z `.conf(.95).lower` → .020018… | right-sided lower .177573… / left-sided lower відсутня |
| `test.conf.upper` | z `.conf(.95).upper` → 1.979982… | left-sided upper 1.822427… / рівень 1 |
| `test.estimate` | z mean 1 → 1 | `100/100` → 1 / `u.estimate`; K: крайня 0 |
## D-15 — інтерактивні записи (2)

| Запис | P | B / E та межа |
| --- | --- | --- |
| `action` (E8.3) | U: [панельна кнопка з `a=1` → `a=2`, accepted точка `(2,4)`](../test/browser/p7-interaction.check.mjs#L60-L86) | U: Undo/Redo; [K/store: один pre-frame batch і один Undo, invalid target/cycle без змін](../test/unit/p7-interaction.test.ts#L50-L70). **Немає action-on-plot binding**, стрілка не є MathLive grammar |
| `tone` (E8.5) | K: [P11 параметр 440 Гц до production oscillator scheduling](../test/unit/p11-catalog-scalar.test.ts#L147); U: [реальний offline oscillator 400 Гц та явний start/stop у штатній панелі](../test/browser/p7-interaction.check.mjs#L179-L228) | K: нульова огинаюча при gain 0, invalid frequency/gain до створення nodes; [K: stop до resume](../test/unit/p7-interaction.test.ts#L122-L132). **Немає залежного Tone**, ані `tone(440)` як формули. Немає фізичного прослуховування |
## Виконані перевірки

З кореня окремого worktree, з Node `v24.22.2`:

```sh
export PATH="$HOME/.nvm/versions/node/v24.22.2/bin:$PATH"
npm ci --offline
T=tools/neural-network-lab/test/unit
node --test --test-reporter=tap "$T"/p11-catalog*.test.ts
node --test --test-reporter=tap --test-concurrency=1 "$T"/p11-catalog*.test.ts "$T"/{p4-scalar,p4-conditions,p4-spatial,p4-coordinates,p4-parametric,p4-geometry,p4-colors,p4-collections,p4-shuffle,p4-generators,p4-continuous-generators,p5-analysis,p5-worker-integration,p6-statistics,p6-distributions,p6-inference,p6-runtime,p6-portability,p7-interaction}.test.ts
npm run typecheck -w @courses-tools/neural-network-lab
node --test tools/neural-network-lab/test/unit/p11-catalog-lcm.test.ts
```

Установка офлайн, **155/155** нових, **344/344** загалом у первинному цільовому проході (155 нових і 189 наявних), typecheck — exit 0. Історичний red перед виправленням — **0/1, exit 1** на `lcm(9007199254740991,2,0)`; контроль із нулем на початку пройшов усередині цього тесту. Після виправлення регресію включено до штатних unit-перевірок. Множини назв заморожених fixtures, рядків звіту й routing звірено: **168/168/168**, без відсутніх/зайвих записів. Для первинної карти не запускалися E0, браузер, build, фізичні сеанси чи benchmark; інтегровані перевірки зведено у [P11_RESULTS](P11_RESULTS.md). Наявний `p4-scalar` читає тільки frozen дані, не запускає E0.
