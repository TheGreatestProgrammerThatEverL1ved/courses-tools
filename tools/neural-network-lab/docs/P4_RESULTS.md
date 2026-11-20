# P4 — координатна площина, криві й дані

**На передачі P4:** пакет реалізовано й перевірено, підготовлено до review користувачем. Обсяг: E6.1–E6.15, E7.1–E7.4 та E7.26 за [довідником](IMPLEMENTATION_REFERENCE.md#e6--розширена-площина-й-дані), [вимогами](../REQUIREMENTS.md) і [каталогом](../experiments/e0/catalog.mjs). Початковий local/remote HEAD — `641848c35e360dcf5a5049aa50d2281d146b7ae4`, гілка `plan/neural-network-lab`, початкове дерево чисте. Згодом користувач дозволив використовувати ці докази як залежність [P5](P5_RESULTS.md); це не закриває фізичні checkpoint-и.

За уточненням користувача 18.11.2026 першими завершуються основні можливості, перевірки та доставка. Неблокувальні refinements залишаються в [чинному backlog](DEFERRED_REFINEMENTS.md). Цей документ замінює проміжні P4 handoff-и; наведені нижче фінальні результати відділені від історичних targeted доказів.
## Межі залежностей і приймання

P1–P3/C1-PERF використано в доведеному обсязі. [Desktop C1 на f9611ed](P3_RESULTS.md#desktop-c1-на-f9611ed-та-наступні-ui-виправлення) не доводить нові зміни, dirty Cancel, independent copy, явну activation change чи active lock-cancel у цьому записі. Новий фізичний сеанс не запитується: наступний комплексний checkpoint — C2 за планом. До готовності всього NNlab і якісного desktop UI/UX діє [mouse/trackpad protocol](../../../docs/MANUAL_TESTING.md). [Єдиний touch-перелік](DEFERRED_REFINEMENTS.md#touch-pass) зберігає невиконані обов’язкові вимоги; чинні touch handlers збережено.

Production preview B, історичний reserve 200% no-go та глобальні PERF/O-04 не закрито. [C1-PERF](P3_RESULTS.md#c1-perf-мультипоточність-і-великі-мережі) не є універсальною гарантією latency. Автоматизовані P4 regression gates не замінюють фізичного приймання й не поширюють ці межі.
## Покриття критеріїв

Тести у стовпці доказів розміщені в `test/unit/` і `test/browser/` відносно тулу; числові очікування включають незалежні ручні приклади. Загальні final gates наведено нижче.

| ID | Реалізований результат | Основні докази |
| --- | --- | --- |
| E6.1 | Межі, axis labels/steps/visibility, Cartesian/none/polar grid; store/history/file. Polar view має рівні CSS-pixel units при resize без переписування authored bounds | `p4-coordinates.test.ts`, `p4-plane.check.mjs` |
| E6.2 | Спільний radians/degrees lowering перед dependencies/runtime, inverse trig; зміна режиму інвалідує математику | `p4-scalar`, `p4-coordinates`, `p4-plane`; sin(90°)=1 |
| E6.3 | Прямий/зворотний log10 transform для geometry/cursor/pan/zoom/Shift+wheel/Fit/drag; ≤0 та inverse precision мають guards | `p4-coordinates`, `viewport-transform`, `p4-plane`, `p4-point-drag`; рівні позиції 1/10/100 |
| E6.4 | Lazy cases/boolean/chained comparisons/domain/range restrictions; raw validation усіх гілок, open/closed membership | `p4-conditions`, `p4-spatial`, `p4-continuous-generators`, `p4-geometry.check.mjs` |
| E6.5 | Неявний residual, вертикальні прямі, bounded interval subdivision, перевірка оригінального residual; ambiguous cells мають partial diagnostics | `p4-spatial`, `p4-implicit-features`, `p4-geometry.check.mjs`; коло, x=2, без контуру 1/x=0 |
| E6.6 | Primitive/composed/chained/negated regions, окремі strict/inclusive boundary paths, adaptive fill/log clipping | `p4-spatial`; independent point membership, unions/holes/contradiction, original-expression boundary certificate; `p4-geometry.check.mjs` |
| E6.7 | Cursor, trace, roots/intersections/Y-extrema; scalar/NN/family/implicit/native/generated contexts, змішані та двопараметричні перетини; live/copy/history/file | `p4-{features,feature-integration,network-features,parametric-features,family-features,implicit-features,paired-features,generated-features}`; `p4-features.check.mjs`, п’ять сцен `p4-generic-features.check.mjs` |
| E6.8 | Native t, двокоординатний interval/slopes sampler, залежні min/max, розриви/endpoints; вироджений сталий образ дає точку | `p4-parametric`, `p4-parametric-features`, `p4-geometry.check.mjs`; одиничне коло |
| E6.9 | r/theta scope, signed radius, radians/degrees через parametric sampler; released r залишається legacy scalar | `p4-parametric`, `p4-portability`, `p4-geometry.check.mjs`; r=2, theta=π/2, negative radius |
| E6.10 | Typed points, midpoint/distance, shared vertices/polygon, stable point sets, open/filled markers та authored-order connections; adaptive log edges | `p4-geometry`, `p4-point-connections`, `p4-collections`; geometry/collections browser |
| E6.11 | Однорідні typed lists, індексація/арифметика/join/sort/unique/repeat; stable keys, explicit realized shuffle, shared history/file | `p4-collections`, `p4-shuffle`, `p4-curve-family`; collections/family browser |
| E6.12 | Finite exact-endpoint ranges, nested/dependent Cartesian For scopes; interval binders без нескінченної матеріалізації, bounded continuous sampler | `p4-generators`, `p4-continuous-generators`, `p4-generated-features`; обидва generator browser |
| E6.13 | Native tables, sparse physical slots, column formulas, TSV/CSV paste, function/expression→table, незалежна point copy, linked sets; stable IDs/history/file | `p4-{tables,column-slots,table-runtime,table-conversion}`; tables/conversion browser |
| E6.14 | Direct/shared/mixed mouse point drag змінює спільні vars як одну history transaction; log inverse, keyboard equivalent, finite/range/source/epoch fences | `p4-point-drag.test.ts`, `p4-point-drag.check.mjs`; `(a,a²)`→a→y=ax |
| E6.15 | Залежні slider min/max/step у shared Worker graph, cycle/domain diagnostics, значення не обрізається приховано; gesture/keyboard/cancel | `p4-slider-bounds.test.ts`, `p4-slider-bounds.check.mjs` |
| E7.1 | Scalar whitelist: roots/abs/exp/log/constants/rounding/sign; Float64 domain/overflow guards | `p4-scalar`: усі 49 позитивних D-10 AST cases та negative/boundary/extreme fixtures |
| E7.2 | Усі 24 circular/hyperbolic та inverse names, principal real branches/poles/degrees/radians, interval ranges/slopes | `p4-scalar`, `domain-analysis`, `p4-spatial`; independent inverse/log fixtures, subnormal/extreme inputs, tan no-bridge; geometry browser |
| E7.3 | factorial/nPr/nCr/gcd/lcm/mod з integer/domain/overflow/budget guards | `p4-scalar`; 120/20/10/6, safe-integer limits та oversized requests |
| E7.4 | П’ять typed colors, palettes, залежні styles/conditions/label templates й per-element renderer; table/NN contexts, explicit shuffle outcomes | `p4-{colors,color-values,presentation,presentation-shuffle}` та `okhsv-reference.json`; presentation/tables browser, обидві теми |
| E7.26 | Readonly width/height у CSS-пікселях; actual resize dimensions, assignment/shadow/invalid-extent guards; selective runtime cache keys | `p4-coordinates`, plane/continuous-generators browser, resize/lifecycle regression gates |
## Числова семантика й геометрія

Підтверджено користувачем: arccot має principal range (0,π), arccot(0)=π/2; round на половині округлює від нуля. `round` працює з фактичним Float64 input: bounded exact rational decomposition унеможливлює intermediate overflow і штучні ties. Наприклад, `round(0.045,2)=0.04`, бо вхідний binary64 нижчий від точної половини; ±1.5 дають ±2. Overflow є діагностикою. Деталі синтаксису — у [SYNTAX](SYNTAX.md).

Scalar sampling перевіряє original raw operations, domain і розриви. Немає кореня чи хибного bridge через pole 1/x. Для складених лінійних нерівностей original interval/error certificate захищає від зміни семантики через переасоціацію Float64 coefficients. Boolean partition створює окремі convex pieces без з’єднання holes; nonlinear невизначені cells уточнюються й залишають partial gaps, коли certificate не отриманий. `Not`/grouping/chained comparisons нормалізуються зі збереженням strictness та вихідної формули для перевірки.

Parametric geometry оцінює обидві координати й interval/slopes certificates. Сталий включений образ відображається closed marker навіть за відкритого parameter interval. Continuous generator endpoints належать оригінальній активній гілці; excluded endpoint не виконує іншу branch, open marker потребує доведеного finite continuation. Unbounded intervals використовують rational maps; непідтверджені хвости й singular limits мають partial diagnostics без вигаданих точок. Загальна автоматична анотація всіх scalar-branch меж є окремою необов’язковою пропозицією DR-08, а не зміною domain membership.

Polygon collinearity перевіряється для фактичних Float64 vertices. Point connections зберігають authored order й не замикаються автоматично; sparse/приховані елементи не створюють ребер через пропуски. Mathematical endpoint open/closed semantics мають пріоритет над звичайним pointFilled style.
## Дослідження кривих і portable recipes

Feature analysis працює у штатному bounded/cancellable Worker/scheduler, без SVG interpolation. Scalar/NN використовують вихідний runtime; native curves — t/θ. Family discovery перевіряє control/shape guards, stable authored keys і original traces. Generated projection зберігає lexical binders та original continuous site, повторно перевіряє кожну координату й ключ. Для необмеженого generated source показується явне finite search window; повнота стосується цього вікна.

Implicit trace ізолює Y при X; вертикальна пряма при її X є nonisolated trace з діагностикою. Smooth extrema ізолюються як F=0/Fx=0 зі знаком −Fxx/Fy. Внутрішній bounded derivative зберігає original domain checks і не додає authored calculus P5. Implicit/implicit та native/native intersections використовують bounded interval subdivision/Krawczyk inclusion/contraction, original residual і native search bounds. Невизначені, singular, nonsmooth, nonisolated та budget-exhausted cases мають partial result, а не довільний root.

Live point зберігає source IDs, search intervals, branch keys та ordinal/count; copy зберігає лише числа. Зміна типу source або кількості гілок дає діагностику замість мовчазного переключення. Зміна знака a у `(a*t,t²−1)` зберігає native branch навіть при зміні порядку X. Приклад linear NN y=2x−1 перевірено за trace(2)=(2,3), root=.5 та intersection з y=x при (1,1). Feature save має source/model/epoch/transaction/extent fences; stale/reversed/duplicate replies не застосовуються.

Capabilities і strict data-only validation описані в [FILE_FORMAT](FILE_FORMAT.md). Generated recipe використовує `branches`+`parameter:true`; mixed family/implicit — `branches`+`spatial`, два native параметри — `secondInterval`. Координати, expanded NN formulas та proof boxes не підміняють durable recipe. Released v1 без `calculator.extended-real.v1` імпортується з `legacySyntax:true`: old tau product та scalar r не змінюють значення; IDs/source/resources зберігаються. Нові типи, getters/unknown fields/capability mismatch та portable roundtrip перевіряються до атомарного open.
## Дані, історія та інтеграція

Finite ranges рахують cardinality за source provenance без epsilon: `[0,.1...0.3]` включає 0.3, endpoint `0.29999999999999999` — ні. For scopes підтримують nested/dependent definitions без захоплення function binders. Structured length-prefixed keys не мають колізій; duplicate remap переносить namespaces, export/import не виконує нового random draw.

Table resolver зберігає physical rows, sparse holes та local cell diagnostics. Source order не впливає на computed columns: contextual expansion бере перевірений authored AST навіть до готовності result. Постійний regression переставляє X/cells/Y/plot у різних порядках. Expression→table план готує Worker, UI не підміняє формулу текстовою заміною. Live f(x) та independent formula/point copy відрізняються і в history, і у файлі.

Залежні styles повертаються лише з accepted publication із source/presentation echo. Перехід dynamic→static очищує попередні overrides, missing/invalid palette entry приховує відповідну частину. Shared point drag зберігає ownership до release/cancel навіть коли залежний style тимчасово приховує handle; новий gesture вимагає видимої точки. Усі source changes мають спільні Undo/Redo, lock/epoch/stale/cleanup fences; чинні budgets не піднято.
## Фактичні перевірки

На фінальному продуктовому source:

- `npm test` — **4/4 server + 705/705 unit/integration pass**; unit/integration 24.489 с.
- `npm run build` — main/Worker/tools typecheck та Vite pass; Vite 1.85 с. Dependencies/lockfile не змінювалися. Наявні warnings про JSXGraph direct eval і розмір chunks збережені; production CSP/browser перевірено.
- Усі **46 browser файлів / 312 reporter-тестів** перевірено на незмінному продуктовому коді. Спільний прогін (250.953 с) мав 310/312 pass: один старий fit-сценарій і його parent очікували рівно два Tab між controls. Після адаптації лише цього fixture до native Tab/Shift+Tab через новий explorer control весь `fit-curve.check.mjs` пройшов **22/22**, 65.698 с. Решта 45 файлів дали **290/290** у спільному прогоні; жодного skip. Hash-порівняння 206 продуктових source/package файлів підтвердило їх незмінність між цими запусками. Assertion фокуса, Enter/Space, exact history, held/reversed/duplicate/stale delivery та cleanup збережено.
- Реальні screenshots desktop UI у світлій і темній темах переглянуто для нових P4 сцен; фінальні generated light/dark і narrow curve-light/point-dark теж переглянуто. Згорнутий explorer більше не перекриває geometry.
- `git diff --check`, staged diff та local documentation links перевірено; generated dist, logs, одноразові diagnostic scripts і user records не включено в Git.

Browser regression знайшла й виправила три продуктові дефекти: згорнутий explorer перекривав narrow plot; editable point handle блокував wheel; folder focus прибирав mathematical footer і зміщував кнопку між mouse down/up. Explorer control перенесено до navigation toolbar, expanded body відокремлено від board; wheel над handle проходить до штатного zoom. Folder toggle завершує click до зміни фокуса; native Space/focus та перший mouse click перевірено. Старі fixtures враховують нові controls/subscription owners/legacy import semantics зі збереженням native дій, exact state й cleanup assertions.

Відтворення з Node 24 і вже встановленими залежностями:

```sh
npm test
npm run build
cd tools/neural-network-lab
node --test --test-concurrency=4 test/browser/*.check.mjs
```

Build завершують до browser gate: одночасна перебудова очищує shared `dist`, потрібний harness-ам. Concurrency 4 обмежує конкуренцію fixture builds; усі файли й сценарії лишаються у перевірці.
## Запуск, served build і збереження записів

Обидві executable точки входу запущено за абсолютними шляхами з `/tmp` по два рази, з окремими портами 43141/43142 та `npm_config_offline=true`. Початковий PATH містив Node 22; скрипти самі обрали встановлений **Node v24.22.2**. Пакети не перевстановлювалися й npm registry не використовувався.

Основний сервер і C1 harness видали `nnlab-build=641848c35e360dcf5a5049aa50d2281d146b7ae4-dirty`; harness додатково видав `physical-build=641848c35e360dcf5a5049aa50d2281d146b7ae4`. Це dirty marker перевіреної реалізації до комітів, а не старий released runtime. Main JS HTTP bytes звірено зі свіжим `dist`; served compute Worker `/assets/compute.worker-DqGFLEg7.js` мав SHA-256 `8f538400277c355dd4bcc2b6d83e9f2cf4855294b7a5b15bb3c7c8165ec13de0`. Worker bytes однакові в обох запусках main і harness. Реальне редагування `(2,3)` дало native Worker point result та accepted renderer geometry; не використано synthetic pong як заміну обчисленням.

Перед кожним запуском порт був вільним. SIGINT завершив власну process group; після кожної зупинки HTTP став недоступним. Повторний запуск перебудував і знову видав актуальний App/Worker. Окремий автоматизований запис із явною позначкою «NOT A PHYSICAL ACCEPTANCE SESSION» збережено в тестовий каталог поза Git; його SHA-256 `8dfd6ee76fecc87bee3e03f815d0ff0691cb0253abbdad075e77c36d36ab859f` не змінився після shutdown/restart. Усі **17** наявних користувацьких файлів у `~/.local/share/courses-tools/nnlab-e29i-sessions` звірено за шляхами й hashes до/після: без змін. Новий фізичний C1-сеанс не заявляється.

Тимчасові докази поза Git: `/tmp/nnlab-p4-final-{unit,build,browser}.log`, `/tmp/nnlab-p4-final-fit-browser.log`, `/tmp/nnlab-p4-startup-results.json`; актуальні browser captures — `/tmp/nnlab-e28a/browser/`. Ці локальні шляхи можуть зникнути після очищення середовища; наведені команди, permanent fixtures та довготривалі висновки збережено в репозиторії.
## Доставка й залишені межі

Коміт реалізації та перевірок — `85b097c00e11cddcb077366bdba189c97c9d4351`. Початкова база — `641848c35e360dcf5a5049aa50d2281d146b7ae4`; окремий документаційний commit містить цю матрицю, посібник, syntax/file contracts та manual policy. SHA всіх delivery commits і статус звичайного push до `plan/neural-network-lab` наводяться у фінальному повідомленні, щоб документ не потребував self-referential commit hash.

Блокерів поточного desktop P4 за виконаними перевірками не залишилося. Неблокувальні DR-07/08, відкладений обов’язковий touch-прохід, межі фізичного C1/production B/глобального PERF та наступний C2 збережені у своїх канонічних місцях. Це не приймання користувачем. Наступний пакет потребує окремого доручення після review P4.
