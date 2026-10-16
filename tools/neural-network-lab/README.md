# Neural Network Lab

Навчальний інструмент для дослідження нейромереж і функцій активації.

**Статус:** E1.1–E1.5 пройшли зовнішнє review за повідомленням користувача; також підтверджено review E0.1 (`c58eed0`) і refining E2.1 (`10864269f8fde420ef6ab1503dd9d25e146e3cca`). Користувач погодив [O-02](docs/SYNTAX.md). E2.2 додав один MathLive-редактор у панель «Функції» і пройшов зовнішнє review для `2569bb9f8082916879c24e980b838a9a6aafa5ec` за повідомленням користувача. E2.3 пройшов зовнішнє review для `146012160843038e31cee00e3dd32a0b500f76b2`. E2.4 пройшов зовнішнє review за повідомленням користувача для `4580b585f279d1af0ae8edb5a9bb318b02c2ca0e`. E2.5 пройшов зовнішнє review за повідомленням користувача для `130bfb673779257ddb253727e200ef83b30117ff`. E2.6 пройшов зовнішнє review за повідомленням користувача для бази `830484408b1b03451ba90aaf90205e9f374876d1`: спільні Identity/Sigmoid/ReLU, calculator API/Worker та доступна довідка у штатному UI. E2.7a пройшов зовнішнє review за повідомленням користувача для `ad80ec8`: API підготовки явної кривої й point evaluation. E2.7b реалізовано, очікує review: domain-aware sampler і числова геометрія в Worker/scheduler. E2.7c і весь E2.7 не завершені. E0.2–E0.5, Braille-блокер, інтеграція обчислень у UI, повний калькулятор і редактор нейромереж залишаються відкритими.
## Документація

- [REQUIREMENTS.md](REQUIREMENTS.md) — єдине основне місце вимог: вигляд і чотири поля, світла/темна теми, можливості калькулятора, редагування та візуалізація мережі, пресети, зв'язок із графіками, швидкодія й сценарії перевірки.
- [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) — задачі зі стабільними ID, потрібне читання, залежності, критерії приймання та покриття вимог.
- [Синтаксичний профіль](docs/SYNTAX.md) — погоджене O-02: текстовий/LaTeX-ввід, математична семантика, класи рядків і діагностики.
- [API базового real runtime E2.3](src/math/README.md) — синтаксичний обсяг, raw AST, діагностики, бюджети та перевірки.
- [API визначень і залежностей E2.4](src/calculator/README.md) — scalar/function-визначення, локальні параметри, граф, діагностики, точне походження та ліміти.
- [Спільні активації E2.6](src/math/README.md#activations-e26) — реєстр, числові межі, source-форми, exact provenance та довідка.
- [Sampler E2.7b](src/plot/sampling/README.md) — адаптивна screen error, raw domain, сегменти/gaps, frame budgets та task yields; [Worker-протокол](src/workers/README.md#sampling-e27b).
- [API явної кривої E2.7a](src/calculator/README.md#explicit-curve-e27a) — підготовка source/залежностей один раз, локальний x, immutable cloneable AST і point evaluation.
- [API інтерактивного Worker E2.5](src/workers/README.md) — черга, статуси, протокол, stale rejection, cancel, watchdog і recovery.
- [API document store](src/state/README.md) — фактичні типи E1.2, команди, ревізії, транзакції та політика selection/чернетки.
- [E0_RESULTS.md](E0_RESULTS.md) — докази R1–R5 і команди відтворення. Дослідницький код у `experiments/e0/` не входить у штатний build і не є готовим продуктом; повтор для читання плану не потрібний.
- [Контекст проєкту](../../docs/PROJECT_CONTEXT.md) — аудиторія та навчальний задум.
- [AGENTS.md](../../AGENTS.md) — правила для агентів.
- [Промпт на планування](../../docs/prompts/neural-network-lab-plan.md) і [Linux-команди](../../docs/CODEX_START.md) — підготовка до роботи в Codex.

TypeScript/React/Vite дозволені користувачем для E1.1. Для E1.3 користувач обрав компонування з трьома колонками й послідовними секціями на вузькому екрані. O-02 погоджено; остаточний математичний стек та інші відкриті рішення залишаються окремими.
## Запуск і розробка

Потрібен Node **24.x**. У кореневому `.env`: `COURSE_TOOL=neural-network-lab`.

З кореня репозиторію:

```sh
npm ci
npm run build
npm start
```

Кореневий build збирає всі workspaces. Для цього тулу він спершу запускає `typecheck`, потім Vite: результат — `dist/index.html`, локальні JS/CSS і Worker у `dist/assets/`. HTML-вхід перенесено з `public/index.html` у корінь workspace. `experiments/e0/` не входить до продуктового build. Сервер, `Procfile` і `copy-static.mjs` не змінені; `COURSE_TOOL` обирає вже зібраний тул під час запуску.

Команди з кореня:

| Команда | Призначення |
| --- | --- |
| `npm run dev -w @courses-tools/neural-network-lab` | Vite для розробки, адреса в консолі (типово `http://127.0.0.1:5173`), React Fast Refresh. |
| `npm run typecheck -w @courses-tools/neural-network-lab` | `tsc --noEmit` у strict-режимі: UI, окреме WebWorker-середовище, Vite config і unit-тести. Vite сам перевірку типів не виконує. |
| `npm run test:unit -w @courses-tools/neural-network-lab` | Unit/integration: readiness Worker, scheduler/protocol, document store, компонування, single-expression paste та real/document APIs; браузер/порти не потрібні. Node 24 виконує `.ts`, typecheck є окремим кроком. |
| `npm test` | 4 серверні тести та unit-тести workspace. Не запускає E0 або браузер. |
| `npm run build` | Production-збірка всіх тулів, включно з typecheck NN Lab. |
| `npm run test:browser -w @courses-tools/neural-network-lab` | Production smoke, UI-регресії та окремі fixtures, включно з scheduler E2.5; потребує свіжої production-збірки та Chrome/Chromium. |

Browser smoke запускає наявний `createToolServer` на випадковому loopback-порті й закриває сервер/браузер також при помилці. Типовий executable — `/opt/google/chrome/chrome`; інший шлях задається через `NNLAB_CHROMIUM`. Необов'язковий `NNLAB_ARTIFACTS` з абсолютним шляхом зберігає screenshots макета, фокуса, граничних розмірів і помилки:

```sh
NNLAB_CHROMIUM=/path/to/chromium NNLAB_ARTIFACTS=/tmp/nnlab-e2.2 npm run test:browser -w @courses-tools/neural-network-lab
```

При mount застосунку readiness probe надсилає типізований `ping` і приймає `pong` з тим самим token. Успішна перевірка не займає місця в робочому просторі. Відмова конструктора/завантаження/повідомлення або відсутня відповідь протягом 5 секунд дає компактне повідомлення та кнопку «Повторити»; панелі залишаються доступними. Unmount прибирає слухачів, таймер і Worker через `terminate()`. Це перевірка зв’язку без scheduler, автоматичних перезапусків чи математичного runtime. Browser smoke спостерігає справжній `NativeWorker` і відповідь на конкретний запит, не генерує підроблених `pong`.

Структура: `src/app/App.tsx` — оболонка та повідомлення відмови; `src/ui/panels/` — панелі, геометрія та розділювачі; `src/workers/` — протокол, клієнт і Worker. `src/main.tsx` створює один store поза React-рендером, `src/styles.css` задає базовий макет, `src/styles/tokens.css` — кольори двох тем. `src/ui/ThemeControl.tsx` і `theme.ts` керують окремим налаштуванням теми. DOM і WebWorker типізуються окремо через `tsconfig*.json`.

Загальні інструкції та розміщення на Heroku — у [README репозиторію](../../README.md).
## Семплювання й геометрія E2.7b

**Реалізовано, очікує review; початковий HEAD `ad80ec8a2d17ddf00060049e3635d793db36b1d8`, гілка `plan/neural-network-lab`.** [Sampler API](src/plot/sampling/README.md) використовує prepared curve E2.7a, початковий domain AST, viewport і screen error. Числові сегменти та domain/offscreen/unresolved gaps обмежені спільними frame budgets. [Worker/scheduler](src/workers/README.md#sampling-e27b) приймає необов’язкові curves/viewport; підготовка одна на криву/request, а samples не парсять source. Timer task yields дозволяють cooperative supersession; public cancel/terminate, latest pending, watchdog/recovery, усі metadata gates і standalone scalar API збережені. Геометрія та діагностики публікуються атомарно після завершення запиту. Звичайні clone-масиви заморожуються в publication; наступний запит не detach або змінює попередні координати.

**Refinement E2.7b, 16.10.2026 — виправлено пропуск піків між пробами; очікує review.** База `8880cfecb3aab828b3f754058b3156c8258fc066`; локальний checkout починався з `130bfb673779257ddb253727e200ef83b30117ff` і підтягнутий до бази звичайним fast-forward. Сторонній порожній рядок у кореневому README збережено поза змінами задачі.

- **До виправлення:** спочатку додані регресії впали для `sigmoid(10000(x-0.10))-sigmoid(10000(x-0.12))` і `relu(1-10000(x-0.11)^2)` у viewport `{xMin:-2,xMax:2,yMin:-0.1,yMax:1.1,width:800,height:600}`. Point evaluator дає 1 у `x=0.11`; обидві browser-публікації `current` містили ребро `[[0,0],[0.125,0]]`, `sampled`, `gaps=[]` — **500 px** помилки у вершині. Логи до виправлення: `/tmp/nnlab-e27b-refinement/before-unit.log`, `before-browser.log`; clone-геометрія: `before-browser/sampling-browser.json` у тій самій папці.
- **Зміна:** [AST bounds gate](src/plot/sampling/README.md) передає назовні межі значень і січних нахилів. Sampler обмежує можливе відхилення між пробами від повної хорди, уточнює непідтверджені інтервали й повертає явні gaps при вичерпанні бюджету. Кількість фіксованих проб, screen-space допуски, всі константи бюджетів, point runtime та wire-протокол збережені. Символьної алгебри й другого point evaluator немає.
- **Після виправлення, справжній browser module Worker:** усі 8 варіантів із чотирма зміщеннями/масштабами/viewport повернули `sampled` без gaps із типовими бюджетами. Для початкових sigmoid/ReLU максимуми похибки в незалежних точках — **0,291394 / 0,273578 px**, 549/357 point evaluations, 138/90 vertices. Найбільша похибка серед незалежних точок усіх 8 fixtures — **0,357177 px**. JSON із координатами, publication metadata, похибками та stats: `/tmp/nnlab-e27b-refinement/after-browser/sampling-browser.json`.
- **Перевірки:** `npm test` — **4 серверні + 140 unit/integration**, без пропусків; `npm run build` — strict typecheck і production build успішні. [20 sampling tests](test/unit/explicit-sampling.test.ts) включають незалежні внутрішні точки піків і 11 точок кожної хорди, похилу базову лінію/користувацьку функцію, bounds значень/січних, unresolved/depth/evaluation gaps, попередні прямі/x², sigmoid `10⁶`, полюси, sqrt, скорочувані дроби, спільні frame budgets і cancellation.
- **Browser:** `NNLAB_ARTIFACTS=/tmp/nnlab-e27b-refinement/after-browser node --test tools/neural-network-lab/test/browser/sampling.check.mjs tools/neural-network-lab/test/browser/scheduler.check.mjs tools/neural-network-lab/test/browser/activations.check.mjs tools/neural-network-lab/test/browser/production.check.mjs` — **24 сценарії, 28/28 tests із harness**. Збережені перевірки task cancel у тому самому Worker, stale/duplicate rejection, атомарної frozen publication, watchdog/recovery, main-thread click/rAF та cleanup. Середовище: Linux x64, **Node 24.22.0 / npm 11.19.1 / Chrome 155.0.8059.84**; логи `npm-test.log`, `build.log`, `browser.log` у `/tmp/nnlab-e27b-refinement/`.
- У першому повному unit-прогоні новий sigmoid fixture вичерпав чинні 1500 мс під час паралельного старту suites. Розширені регресії розміщено після наявних sampling-сценаріїв; повторний `npm test` і окремий реальний Worker пройшли без збільшення бюджетів. Це не performance SLA під довільним навантаженням. Відтворюваний finite gate зберігає явну неповну геометрію при вичерпанні часу.

**Межі refinement:** widened Float64 bounds не є формальним сертифікатом із направленим округленням; широкі залежні межі, необмежені нахили або числова роздільність можуть давати gaps. Збігу проб недостатньо для `sampled`: потрібен описаний bounds gate. Незалежні контрольні точки є доказом конкретних fixtures. E2.7c/renderer/UI не розпочаті, повний E0 не повторювався; MathLive chunk warning **1053,88 kB** залишився. Нижче збережені історичні результати початкової реалізації.

**Фактично перевірено 15.10.2026**, Linux x64, **Node 24.22.0 / npm 11.19.1 / Chrome 155.0.8059.79**, headless:

- `npm test` — **4 серверні + 129 unit/integration**, без пропусків. [9 sampling tests](test/unit/explicit-sampling.test.ts) перевіряють незалежну геометрію/екранну похибку прямої/x²/real Power, 1/x і зміщеного полюса, sqrt, x/x та скорочуваних дробів із off-grid c, вузький sigmoid у кількох viewport/zoom. Test-only numerical tan проходить справжній sampler із власними pole/bounds, без готових сегментів; продуктовий trig source не додається. Перевірено бюджети, task cancel, відсутність parsing кожного семпла, finite/shape/coverage/wire-size guards і незмінність point evaluation при clipping. [3 scheduler tests](test/unit/sampling-scheduler.test.ts) додають matching geometry, stale identity, immutable publication, malformed/mismatched frames і cancel ack.
- `npm run build` — strict typecheck UI/Workers/tools та production build успішні. Нових залежностей і змін lockfile/server немає. Попередження про великий MathLive chunk збережено: **1053,88 kB** до gzip.
- `NNLAB_ARTIFACTS=/tmp/nnlab-e2.7b-browser node --test tools/neural-network-lab/test/browser/sampling.check.mjs tools/neural-network-lab/test/browser/scheduler.check.mjs tools/neural-network-lab/test/browser/activations.check.mjs tools/neural-network-lab/test/browser/production.check.mjs` — перевірені всі **22 сценарії (26 tests із harness)** з урахуванням вибіркового повтору. [5 нових browser-сценаріїв](test/browser/sampling.check.mjs) перевіряють справжній production module Worker без DOM, незалежні числа, off-grid hole, frozen arrays, наступну передачу, burst 100 запитів і зміну formula/viewport/epoch між порціями, cooperative cancel у тому самому Worker, delayed/stale/duplicate, hard cancel/dispose, watchdog/recovery та main-thread click/rAF. Попередні 11 scheduler, 3 activation і 3 production сценарії пройшли.
- Перший browser-прогін виявив зміну тестового error fixture: після async listener навмисний `throw` давав rejected promise й watchdog замість `Worker.error`. Ін’єкцію виправлено на uncaught error в окремій task. Повторено лише зачеплені sampling/scheduler suites після фінального уточнення domain-діагностики: **18/18 tests із harness**. JSON-докази збережені в `/tmp/nnlab-e2.7b-browser/sampling-browser.json` і `scheduler-browser.json`; попередні успішні activation/production результати залишаються застосовними.
- `git diff --check`, зміст документації та **200 локальних посилань/якорів** перевірені. Початкове робоче дерево було чисте; generated dist, тимчасові логи й browser artifacts до Git не додаються.

**Межі:** finite probes й widened Float64 bounds не доводять універсального виявлення всіх особливостей; оцінка 0,5 px — політика алгоритму з незалежними fixtures, не глобальний сертифікат для довільної функції. Невідомі bounds, числова роздільність або budget exhaustion дають явні gaps/status, без вигаданих містків. Відомі offscreen інтервали не змінюють point evaluation. Часові/chunk пороги кооперативні, довгі синхронні виклики перериває watchdog. Performance SLA/O-04, фізичні пристрої й інші браузери не перевірялися; повний E0 не повторювався. Renderer/JSXGraph, продуктова панель, viewport controls, стилі, мережа й UI списку не додані. E2.7c і весь E2.7 не завершені; потрібне review E2.7b, наступний підкрок автоматично не починається.
## Явні криві E2.7a

**Зовнішнє review E2.7a підтверджене користувачем для `ad80ec8a2d17ddf00060049e3635d793db36b1d8`; початковий HEAD реалізації `830484408b1b03451ba90aaf90205e9f374876d1`, гілка `plan/neural-network-lab`.** [API](src/calculator/README.md#explicit-curve-e27a) приймає authoritative ID/source `y=E(x)` або `E(x)` та контекст визначень. Спільний resolver E2.4 готує immutable cloneable AST зі scalar-залежностями, користувацькими функціями й трьома активаціями; кожна точка використовує real runtime E2.3 з локальним x, без повторного parsing/resolution. Source та ID збережені, globals не змінюються; початкові domain/finite gates, lexical scopes, exact provenance й бюджети діють також після передачі prepared даних у Worker.

**Фактично перевірено 15.10.2026**, Linux x64, **Node 24.22.0 / npm 11.19.1**:

- `npm test` — **4 серверні + 117 unit/integration**, без пропусків. [13 нових тестів E2.7a](test/unit/explicit-curve.test.ts) охоплюють незалежні x²/2x+1, сталі, scalar/functions, переставлення/зміни/видалення/виправлення залежностей, lexical shadowing, усі три активації й вузький sigmoid; 1/x, sqrt, скорочувані вирази, unused arguments, exact provenance, unknown/cycles/unsupported, budgets і recovery. Попередні тести scalar API, scheduler/protocol, store та UI helpers пройшли.
- Окрема проба блокує parser після підготовки й виконує **102 point evaluations** у двох runtime, включно зі structuredClone snapshot, без жодного виклику parser. Вхідні source/ID, AST і вкладені дані не змінюються. [Справжній Node Worker](test/unit/fixtures/explicit-curve.worker.mjs) отримує prepared AST, повертає незалежні −2/4/−0.5/1, domain-діагностику й коректне наступне обчислення без DOM.
- `npm run build` — strict typecheck UI/Workers/tools та production Vite build успішні. Залежності, lockfile, сервер, Worker-протокол і UI не змінені. Збережене попередження про великий MathLive chunk: **1053,62 kB** до gzip.
- Перший цільовий прогін виявив втрату typed domain/budget-діагностики в новій обгортці point evaluation; виправлено повернення `Result` наявного runtime. Після виправлення всі 13 цільових тестів і повний `npm test` пройшли. Node 24 встановлено лише в `/tmp` з офіційного nodejs.org із перевіркою SHA-256.
- `git diff --check` та **183 локальні посилання/якорі** зміненої документації перевірені. Усі 117 попередніх ID плану збережені, додано лише E2.7a–c; перевірені шляхи залежностей від E2.7 і E7.2 не мають циклів.

**Межі:** це E2.7a, без sampler, renderer, нового Worker-протоколу, UI списку, viewport controls чи trig-каталогу. Browser-тести не запускалися: браузерна поведінка не змінена; API та cloneability перевірені unit/integration і справжнім Node Worker. Повний E0 й performance-прогони не повторювалися. Зміни authoritative source потребують нової підготовки; старий snapshot лишається попередньою формулою. Часові gates кооперативні, бюджет кожної точки окремий. [План](IMPLEMENTATION_PLAN.md#e2--самостійний-базовий-калькулятор) зберігає E2.7 як незавершений сукупний результат E2.7a–c; tan у майбутніх sampler/renderer перевіряється test-only fixture, повна продуктова підтримка й контроль CALC-04 залишаються E7.2. Наступний підкрок автоматично не починається.
## Активації E2.6

**Зовнішнє review E2.6 підтверджене користувачем для бази `830484408b1b03451ba90aaf90205e9f374876d1`; початковий HEAD реалізації `130bfb673779257ddb253727e200ef83b30117ff`, гілка `plan/neural-network-lab`.** [Спільний реєстр і фактичний API](src/math/README.md#activations-e26) задають Identity/Sigmoid/ReLU без DOM/React; [каталог](src/calculator/catalog.ts), shortcuts, clipboard, calculator API і compute Worker використовують ті самі назви й операції. [Синтаксис](docs/SYNTAX.md#функції-та-виклики) включає operatorname, mathrm і MathLive nested-style source, reserved names, один scalar-аргумент і локальні діагностики. Стійка sigmoid не обчислює експоненту додатного аргументу; Identity/ReLU не мають clamp. Початкові domain/finite gates, lexical scopes, exact provenance та бюджети збережені.

У панелі «Функції» є згорнута [довідка](src/calculator/ActivationHelp.tsx) з трьома назвами, формулами, аргументами й результатами. Вона пояснює зважену суму плюс bias та нелінійність sigmoid, використовує native details/summary, Tab/Shift+Tab і Enter/Space, видимий фокус і токени двох тем. Загальне обчислення редактора до UI не підключене.

**Фактична перевірка, 15.10.2026**, Linux x64, **Node 24.22.0 / npm 11.19.1 / Chrome 155.0.8059.79**, headless:

- `npm test` — **4 серверні + 104 unit/integration**, без пропусків. [8 нових тестів](test/unit/activations.test.ts) охоплюють незалежні sigmoid(0/±1/±1000), Identity/ReLU для від’ємних/нульових/>1 значень, відсутність проміжного overflow sigmoid, вкладені виклики, змінні, lexical scopes, переставлення, reserved-name conflicts, арність, unknown/type/domain/finite помилки, бюджети, exact provenance, structuredClone і protocol guards. Попередні E2.3–E2.5 перевірки пройшли.
- `npm run build` — strict typecheck UI/Workers/tools та production build успішні. Нових залежностей немає; lockfile, сервер, readiness/retry і scheduler не змінені. Збережене попередження про великий MathLive chunk: **1053,62 kB** до gzip.
- `NNLAB_ARTIFACTS=/tmp/nnlab-e2.6 npm run test:browser -w @courses-tools/neural-network-lab` запущено повністю. Усі нові [3 сценарії E2.6](test/browser/activations.check.mjs) пройшли: фактичний source після keyboard shortcuts, paste/copy/paste/remount та редагування обчислює default browser module Worker; незалежні результати, вкладені користувацькі виклики, локальні помилки, reserved conflicts, переставлення й recovery перевірено чисельно. Підтверджено `DedicatedWorkerGlobalScope`, відсутність DOM і module-only поведінку Worker. Native accessibility tree містить назву та expanded-стан довідки; клавіатура й фокус працюють у двох темах при **1366/390/320 px** без горизонтального overflow.
- Перший повний browser-прогін виявив дві застарілі Tab-послідовності в theme/workspace suites через новий summary перед розділювачем. Перевірки оновлено: вони підтверджують фокус довідки, контраст її контуру та подальший перехід до розділювача. Повторено лише зачеплені `node --test tools/neural-network-lab/test/browser/theme.check.mjs tools/neural-network-lab/test/browser/workspace.check.mjs` — **15/15** із harness. Сукупно всі **42 browser-сценарії (49 tests із harness)** пройшли; зокрема readiness/error/retry/404, scheduler/watchdog/lifecycle, editor, focus, theme й layout. Повтор повного E0 або performance benchmarks не виконувався.
- Скриншоти `activations-light-1366.png` і `activations-dark-320.png` у `/tmp/nnlab-e2.6/` переглянуто візуально: читабельні формули, видимий фокус, вузьке компонування без обрізання. JSON числових browser-доказів: `/tmp/nnlab-e2.6/activations-browser.json`. Node 24 встановлено лише в `/tmp` з офіційного nodejs.org із перевіркою SHA-256.

**Межі:** це лише E2.6. Графіки, модель мережі, forward pass, E2.7/E2.11, повний D-10 і загальна UI-інтеграція обчислень не додані. Для sigmoid exact proof не виводить раціональність із округленого числа; [точне правило](src/math/README.md#activations-e26). Фізичні пристрої, інші браузери, screen reader/Braille і performance-профілі не перевірялися. Користувач підтвердив зовнішнє review: 4 серверні + 104 unit/integration, typecheck/build і 49 браузерних перевірок успішні. Результат E2.7a описаний окремо вище.
## Інтерактивний Worker E2.5

**Зовнішнє review E2.5 підтверджене користувачем для `130bfb673779257ddb253727e200ef83b30117ff`; база реалізації `4580b585f279d1af0ae8edb5a9bb318b02c2ca0e`, гілка `plan/neural-network-lab`.** Підтверджене користувачем review E2.4 для цього SHA зафіксоване нижче й у плані. [API scheduler/Worker](src/workers/README.md) виконує API E2.4 у справжньому browser module Worker: одна active й одна замінювана latest pending, контрольовані завершення всіх promises, точна перевірка epoch/revisions/requestId/session, атомарний immutable snapshot результатів і локальних діагностик.

Cancel і watchdog головного потоку викликають `terminate()`. Після обмеженої automatic спроби передається лише актуальний повний snapshot; constructor/postMessage/error/messageerror, startup timeout і malformed response мають контрольовану відмову та явний шлях retry. Dispose прибирає timers/listeners/Worker/підписки й блокує пізню публікацію. [Ліміти, статуси, відповідальність власника й recovery](src/workers/README.md) описані біля API. Readiness/error/кнопка retry оболонки та серверний контракт збережені; SharedArrayBuffer/COOP/COEP не потрібні.

**Фактична перевірка, 14.10.2026**, Linux x64, **Node 24.22.0 / npm 11.19.1 / Chrome 155.0.8059.79**, headless:

- `npm test` — **4 серверні + 96 unit/integration**, без пропусків. [20 перевірок E2.5](test/unit/scheduler.test.ts) охоплюють протокол, бюджети, snapshots, promises, pending replacement, усі версії, stale callbacks/duplicates, constructor/postMessage/error/messageerror, startup/watchdog/recovery, dispose та reentrant observers. Математичні APIs E2.3/E2.4 пройшли наявні незалежні тести; винесення констант лімітів не змінило їхніх exports або значень.
- `npm run build` — strict typecheck UI/Workers/tools, включно з новими fixtures, та production build успішні. Без нових залежностей або зміни lockfile/server. Попередження про великий MathLive chunk збережене: **1050,86 kB** до gzip.
- `NNLAB_ARTIFACTS=/tmp/nnlab-e2.5 node --test tools/neural-network-lab/test/browser/scheduler.check.mjs tools/neural-network-lab/test/browser/production.check.mjs` — **11 сценаріїв E2.5 + 3 production smoke**, reporter **16 passed** із двома harness. Окремий Vite production fixture у `/tmp` імпортує той самий продуктовий scheduler і default module Worker. Доведено незалежні `a=2; f(t)=t²+a; f(3)=11`, після `a=5` — **14**, локальну domain-помилку поряд із коректним рядком і recovery після зовнішньої calculator-діагностики. Burst 100 запитів передає лише active й останню pending; 99 проміжних promises завершені, delayed/duplicate відповіді та старий epoch не публікують 11 після 14. Cancel active/pending, manual restart і callbacks попередньої сесії перевірені окремо.
- Навмисний нескінченний синхронний цикл у test Worker припинено watchdog/terminate; головний потік виконує click та rAF під час зависання, новий Worker повертає актуальне **14**. Повторне зависання вичерпує automatic budget без третього самовільного запуску; явний restart/submit відновлює роботу. Перевірені реальні error, startup timeout, malformed response й відмова HTTP-завантаження Worker, dispose під час hang/pending та **10 повторних lifecycle**. Після cleanup native browser targets фактично закриті, слухачів і незавершених promises немає. Звіт: `/tmp/nnlab-e2.5/scheduler-browser.json`.
- Production smoke зберігає реальний readiness ping/pong, видиму відмову/ручний retry та 404, зокрема для нового fixture. `git diff --check`, локальні посилання зміненої документації та staged diff перевірені перед комітом. Сторонній початковий порожній рядок у кореневому README збережено поза комітом. Node 24 встановлено лише в `/tmp` з офіційного `nodejs.org`, SHA-256 перевірений.

**Межі історичної перевірки E2.5:** обчислення ще не підключені до редактора; штатний App продовжує запускати лише readiness Worker, а окремий production fixture доводить API E2.5. UI списку E2.11, активації E2.6, графіки, мережа та analysis lane не додані. Решта UI/browser suites і повний E0 не повторювалися; фізичні пристрої, інші браузери, P1–P5, точний wall-clock deadline й повна пам'ять не вимірювалися. Запобіжники й коротка перевірка чутливості не є гарантією продуктивності, повним виконанням U-08/PERF/A-08 або закриттям O-04. Початкові надто короткі очікування native target cleanup/startup у browser harness виправлено; фактичний cleanup тепер перевіряється з очікуванням закриття target. Реалізація E2.6 та її перевірки описані окремо вище.
## Визначення й залежності E2.4

**Зовнішнє review підтверджене користувачем для `4580b585f279d1af0ae8edb5a9bb318b02c2ca0e`; база реалізації `146012160843038e31cee00e3dd32a0b500f76b2`.** [Типізований API](src/calculator/README.md) приймає рядки зі стабільними ID/source, збирає види всіх визначень, класифікує використання й будує залежності. Користувацькі функції мають локальні параметри; forward references та переставлення зберігають результат. Duplicate, kind-conflict, unknown, cycle і помилки залежних рядків локальні. Новий snapshot після зміни/виправлення source не містить застарілих чисел.

Scalar-визначення й аргументи розгортаються зі збереженням початкового AST та exact exponent provenance. Числа обчислює E2.3; внутрішній `WithArguments` перевіряє також unused arguments. Підстановка не стирає початкові знаменники/корені; `f(t)=t/t; f(0)` лишається undefined, `a=1/3; (-8)^a=-2`. Бюджети E2.3 збережені; додані запобіжники документа, викликів і розгортання. [Семантика, діагностики й ліміти](src/calculator/README.md).

**Фактична перевірка, 14.10.2026**, Linux x64, Node **24.21.0**, npm **11.19.0**:

- Цільовий [набір E2.4](test/unit/calculator-dependencies.test.ts) — **13/13**, без пропусків: усі обов’язкові незалежні scalar/domain сценарії, локальні scopes, forward references/переставлення, прямі/непрямі залежності, конфлікти/цикли, invalid → repaired, exact provenance, Greek aliases, source/ID, snapshots, захист типів/whitelist та бюджети. Справжній Node Worker підтверджує результати й діагностики cloneable даних, послідовні зміни/відмову/виправлення та recovery без DOM.
- `npm test` — **4 серверні + 76 unit/integration**, без пропусків. Попередні **27** математичних перевірок E2.3, включно з finite/domain/rational budgets і Worker, пройшли.
- `npm run build` — strict typecheck UI/Worker/tools та production build успішні. API E2.4 включено до Worker typecheck без DOM. Browser-регресії не запускалися: browser-інтеграція не змінена, production JS/CSS/readiness Worker мають ті самі hashes, що й база review. Збережене попередження про MathLive chunk **1049,29 kB**.

Обчислення залишаються окремим API. UI списку/операції E2.11, scheduler E2.5, активації E2.6, графіки й рекурсія E7.23 не реалізовувалися в цій задачі. Часові бюджети кооперативні; hard watchdog реалізовано окремо в [E2.5](#інтерактивний-worker-e25).
## Real runtime E2.3

**Зовнішнє review підтверджене користувачем для `146012160843038e31cee00e3dd32a0b500f76b2`.** Нижчі історичні «очікує review» описують стан на момент відповідних перевірок.

Додано [engine-adapter/runtime](src/math/README.md) і лексичний gate для базових real-виразів. Source незмінний; увесь raw AST перевіряється до canonical/числових операцій, початкові знаменники й корені зберігають область визначення. Результат типізований: скінченне число або конкретна діагностика. Один pinned Compute Engine 0.131.3 ізольований в адаптері; власні числові bindings не змінюють scope рушія. Діють ліміти вводу, AST, обчислень і кооперативного часу. Модулі придатні для Worker та не підключені до редактора.

**Початкова перевірка E2.3 (`1e071d2c93ae0a49dbc188888dccc256559d3326`), 14.10.2026**, Linux x64, Node **24.21.0**, npm **11.19.0**:

- Цільові математичні й інтеграційні перевірки [production API](test/unit/math-runtime.test.ts) — **12/12**: незалежні scalar/domain-еталони, усі обов’язкові виключені значення, clipboard → runtime, source/AST, типи/whitelist/бюджети, recovery після кожної відмови та справжній Worker без DOM. Додаткові регресії охоплюють compact fraction depth і complex underflow до числового 0.
- `npm test` — **4 серверні + 48 unit/integration**, без пропусків; `npm run build` — strict typecheck UI/Worker/tools та production build успішні. Runtime додатково входить у Worker typecheck без DOM. Після фінального domain-виправлення обидві команди повторено успішно.
- `git diff --check`, змінені локальні посилання та узгодженість документації перевірені. Node 24 завантажено з офіційного `nodejs.org` у `/tmp` із перевіркою SHA-256; `npm ci` встановив pinned залежності. DNS/`listen EPERM` у sandbox вимагали дозволеного доступу для завантажень і серверних тестів.

Browser-регресії не запускалися: редактор, clipboard, UI, assets і продуктова browser-інтеграція не змінені; математика залишається окремим API. Збірка має попереднє попередження про MathLive chunk **1049,29 kB** до gzip. Кооперативний часовий ліміт не замінює watchdog E2.5; повний каталог, E2.4–E2.6, графіки й persistence не реалізовувалися.

**Refining E2.3, 14.10.2026; база review `1e071d2c93ae0a49dbc188888dccc256559d3326`; очікує зовнішнього review:** виправлено область `Power` від’ємної основи без приблизної раціоналізації CE та єдину ідентичність грецьких AST-символів і bindings. Точні початкові числові токени збережені до Float64; скорочений раціональний показник контролює знаменник і знак. Нормалізація aliases та індексів виявляє колізії й забороняє bindings констант після нормалізації. [Семантика, правила точної перевірки та ліміти](src/math/README.md).

- Спочатку додано й виконано регресії на базовому коді: обидва десяткові контрприклади неправильно дали скінченне число, три грецькі приклади — `unknown-symbol`, а binding `π` помилково прийнявся.
- Після виправлення цільовий набір пройшов **24/24** (18 основних перевірок і 6 підперевірок). Незалежні математичні очікування охоплюють цілі й точні дробові степені, недопустимі десяткові наближення, числові bindings, композиції арифметики/коренів, великі непарні знаменники та парність чисельника. Після `structuredClone` і в справжньому Node Worker збережені результати, початковий source, aliases/константи й recovery того самого runtime; bindings не змінюються, accessors не виконуються. Усі попередні domain/whitelist/budget-регресії пройшли.
- `npm test` — **4 серверні + 60 unit/integration**, без пропусків; `npm run build` — strict typecheck UI/Worker/tools і production build успішні на Node **24.21.0** / npm **11.19.0**. Серверні тести виконані з дозволеним доступом до localhost. Browser-тести не запускалися: зміни стосуються окремого math API та його тестового Worker, продуктова browser-інтеграція не змінена.

Додані межі точної перевірки — **4096 біт** скорочених чисельника/знаменника й **10 000 кроків** за виклик; решта лімітів E2.3 збережена. Непідтверджена раціональність дає `unproven-real-power`, перевищення бюджету — `operation-budget`; наближений дріб не підставляється. Результат залишається Float64, часовий контроль кооперативний. Збережено попереднє попередження про MathLive chunk **1049,29 kB**; граф залежностей, scheduler, UI й математичний каталог не розширювалися.

**Вузький refining E2.3, 14.10.2026; база review `5cd97c9bc317cb61f855fe65d0b057974ccac049`; очікує зовнішнього review:** модуль `Power` від’ємної основи й його overflow gate тепер використовують Float64-перетворення того самого доведеного `p/q`, який визначає область і знак. [Остаточна семантика й межі](src/math/README.md#negative-real-power).

- До виправлення обидва контрприклади відтворено: різниця великих сусідніх цілих дала `-1`, композиція десяткових дробів — `-2.4242790237440546`; нова регресія впала на очікуванні `-2`.
- Після виправлення `npm test` — **4 серверні + 63 unit/integration**, без пропусків; серед них **27 математичних перевірок** (21 основна й 6 підперевірок). Обидва контрприклади дають `-2` через `evaluateSource`, parse/evaluate, `structuredClone` і справжній Node Worker. Незалежні BigInt-еталони перевіряють точний показник; числові еталони — результат. Покрито нульові/додатні/від’ємні/дробові показники, bounded дроби з великими чисельником і знаменником, включно з `(-2)^{1+0.2^{1000}}=+2`, двійкові межі округлення й underflow. Попередні domain/finite/budget, корені, aliases, source preservation і recovery пройшли.
- `npm run build` — strict typecheck UI/Worker/tools і production build успішні на Node **24.21.0** / npm **11.19.0**. Node завантажено з `nodejs.org` у `/tmp` з перевіркою SHA-256. Browser-регресії не запускалися: продуктова browser-інтеграція не змінена. Збережене попередження про MathLive chunk **1049,29 kB**. Загальна арифметика залишається Float64; ліміти не збільшувалися, E2.4 не починалася.
## Редактор одного виразу E2.2

**Зовнішнє review підтверджене користувачем 14.10.2026 для бази `2569bb9f8082916879c24e980b838a9a6aafa5ec`.** Наведені нижче історичні «очікує review» стосуються моменту відповідних перевірок.

Панель «Функції» містить один MathLive 0.110.0 рядок із фізичним вводом і кнопкою математичної клавіатури. Дроби, степені, прості індекси й дужки редагуються у самому полі. Поле зберігає поточний source LaTeX у `LabDocument.expressionSource` після вводу, вставлення, undo/redo та підтвердження; DOM не є єдиним сховищем. Незавершений ручний ввід лишається редагованим. Зміна теми, пропорцій і ширини панелей не пересоздає поле й не змінює його курсор або виділення. `replaceDocument` завантажує source назад у те саме поле; після remount воно відновлюється зі store. Файловий імпорт/експорт з’явиться в E5.

`text/plain` paste проходить обмежений синтаксичний розбір усього виразу, включно з вкладеними операндами. Текстовий `/` зберігає погоджений пріоритет: `1/2(x+1)` стає `\frac{1}{2\left(x+1\right)}`, а `1/2*x` — `\frac{1}{2}\cdot x`. Scientific token під степенем групується повністю: `1e3^2` зберігає значення `10^6`; `2^-{2}` не втрачає знак. `sigmoid`, `relu` та `identity` із дужками стають операторними викликами `\operatorname{…}` і під час paste, і під час фізичного набору через MathLive inline shortcuts. Приймається один LaTeX-вираз із `$...$`, `$$...$$` (як при Ctrl+C у MathLive) або `\(...\)`; короткий дріб `\frac12` теж нормалізується. Компактний аргумент квадратного кореня (`\sqrt2`, `\sqrt x`) читається як один LaTeX-токен: `\sqrt23` стає `\sqrt{2}3`, а `\sqrt x^2` — `\sqrt{x}^{2}`; наступне число, множення чи степінь не потрапляє під корінь. Для цілого виразу під коренем використовуються `{…}`. Командний аргумент обмежений наявними `\sqrt`, `\frac` і константами; вкладені аргументи перевіряються рекурсивно. Корені з індексом `\sqrt[n]{…}` лишаються непідтримуваними. Переноси всередині груп `\frac{...}{...}` лишають вираз одним рядком. Явні `\cdot` і `\times` можна повторно вставити, зокрема без пробілу перед числом. Неповний, непідтримуваний або багатовиразний clipboard відхиляється з повідомленням до будь-якої зміни source, виділення чи undo-history. Ручні чернетки при цьому лишаються можливими. Paste не виконує формулу й не діагностує невизначені змінні. Підтримувані тут LaTeX-команди обмежені дробом, коренем, групуванням, базовими операторами й названими функціями; середовища на кшталт `cases` ще не реалізовані. Повна специфікація майбутніх класів — у [SYNTAX.md](docs/SYNTAX.md).

Фактичні клавіші: `/` створює структурований дріб, `^` — степінь, `_` — індекс; дужки й стрілки редагують позицію за правилами MathLive. Після знаменника або показника степеня ArrowRight виводить курсор назовні перед наступною операцією. Enter зберігає поточний source і лишає фокус у полі; нового рядка не створює. Escape закриває математичну клавіатуру й виходить із поля. Tab/Shift+Tab виходять до наступного/попереднього керування сторінки; поза полем діють звичайні браузерні команди. Ctrl/Command+C/X/V і Ctrl/Command+Z/Y працюють у активному MathLive. MathLive володіє undo/redo цього поля; числовий document store E1.2 має окрему наявну історію для своїх команд, яка не повертає source формули. Другої історії для всього документа немає.

Ресурси шрифтів MathLive видаються локально з pinned пакета на `/fonts/` у Vite dev; production build копіює їх у `dist/fonts/`, звідки їх видає наявний сервер. Звук вимкнено. На unmount редактор знімає власні слухачі, прибирає MathLive DOM і закриває видиму клавіатуру. E2.2 не додає список item, багатовиразний paste, runtime E2.3, таблицю символів E2.4, активації E2.6 або файлове persistence. Повна D-01–D-17 і A-11 залишаються відкритими.

**Перевірено 23.09.2026:** Node 24.21.0 / npm 11.19.0, headless Chrome 153.0.8010.52. `npm test` пройшов (4 серверні + 30 unit), `npm run build` пройшов із strict typecheck; повний `NNLAB_ARTIFACTS=/tmp/nnlab-e2.2 npm run test:browser -w @courses-tools/neural-network-lab` пройшов (25 сценаріїв, reporter 30 passed). Нові браузерні сценарії перевірили фізичні клавіші й keypad, локальні шрифти, paste/відмову без зміни source та виділення, undo/redo, навігацію фокуса, відновлення source, remount і роботу в обох темах на широкому й вузькому екранах. Скриншоти `editor-light-desktop.png` і `editor-dark-narrow.png` у `/tmp/nnlab-e2.2/` переглянуто візуально. Збірка повідомляє про великий JS chunk MathLive (1 045 kB до gzip); окремої перевірки часу завантаження E2.2 не було.

**Refining E2.2, 23.09.2026:** `npm test` пройшов (4 серверні + 32 unit), `npm run build` пройшов із typecheck; `NNLAB_ARTIFACTS=/tmp/nnlab-e2.2-refine npm run test:browser -w @courses-tools/neural-network-lab` пройшов (26 сценаріїв, reporter 31 passed). Регресії перевіряють незалежну структуру дробів при неявному й явному множенні, синтаксичну відмову у вкладених групах і обгортках, фактичний keyboard/ Ctrl+V та тотожний raw AST названих викликів, збереження source й відмову поверх виділення з наявним redo. Для шрифтів у dev і production перевіряються MIME `font/woff2` і сигнатура `wOF2`. Скриншоти світлої теми на 1366×768 і темної на 390×844 у `/tmp/nnlab-e2.2-refine/` переглянуто візуально. MathLive може серіалізувати набраний оператор як `\operatorname{\mathrm{sigmoid}}`, а вставлений як `\operatorname{sigmoid}`; обидва дають той самий raw AST із одним іменем оператора. Це внутрішнє source-подання не є побайтовим контрактом профілю.

**Історична перевірка refining E2.2, 24.09.2026:** `npm test` пройшов (4 серверні + 34 unit), `npm run build` пройшов із typecheck; `NNLAB_ARTIFACTS=/tmp/nnlab-e2.2-power-clipboard npm run test:browser -w @courses-tools/neural-network-lab` пройшов (28 сценаріїв, reporter 33 passed). Для `1e3^2`, `2.5e3^2`, `1.2e-3^2` і від’ємних показників браузер перевірив незалежні числові очікування на фактичному значенні MathLive до і після remount та дописування `+0`. Справжні Ctrl+C/Ctrl+V і Ctrl+X/Ctrl+V пройшли для суми, дробу, явного множення, scientific степеня, від’ємного степеня й `sigmoid(x)`; undo/redo та попередні відмови paste з незмінним selection/history також пройшли. Скриншоти проблемного степеня у світлій і темній темах у `/tmp/nnlab-e2.2-power-clipboard/` переглянуто візуально. На момент цієї перевірки parser обмежувався граматикою E2.2; актуальні runtime APIs описані в E2.3–E2.6 вище. Повний LaTeX і `cases` ще не реалізовані.

**Історична перевірка refining E2.2 — квадратні корені, 13.10.2026:** Node 24.19.0 / npm 10.9.9, headless Chrome 155.0.8059.39. `npm test` пройшов (4 серверні + 36 unit); `npm run build` пройшов із typecheck. Штатний `NNLAB_ARTIFACTS=/tmp/nnlab-e2.2-root-clipboard npm run test:browser -w @courses-tools/neural-network-lab` запущено повністю: інші 23 сценарії пройшли, дві редакторні перевірки спочатку впали через перетворення числового JSON-об'єкта Compute Engine на JavaScript-число. Після виправлення тестової перевірки на `.N().re` повторено лише зачеплений `node --test tools/neural-network-lab/test/browser/editor.check.mjs` із тим самим Node та `NNLAB_ARTIFACTS`: усі 5 редакторних сценаріїв пройшли (reporter 6/6 із harness). Сукупно перевірено всі 28 сценаріїв; build і вже успішні незачеплені тести не повторювалися.

Справжні Ctrl+C/Ctrl+V і Ctrl+X/Ctrl+V перевірені для `sqrt(2)`, `sqrt(x)`, `sqrt(1+sqrt(2)/2)` та `sqrt(1+sqrt(x^2))`: між copy/cut і paste clipboard не підмінюється. Для `sqrt(2)` перевірено фактично скопійований `\sqrt2`. Незалежні числові очікування — `Math.SQRT2`, `3*Math.SQRT2` для `\sqrt23`, `2` для `\sqrt2^2` та `Math.sqrt(1+Math.SQRT2/2)` для вкладеного числового кореня. Літеральні raw AST перевіряють структуру коренів, дробу й степеня до/після paste, remount і дописування; source відповідає фактичному полю. Некоректні корені відхиляються поверх виділення з наявними undo і redo, показують помилку й не змінюють source/selection/history; наступні Ctrl+Z/Y відновлюють попередні записи. Попередні регресії scientific powers, знаків, дробів, множення й усіх трьох активацій пройшли. Скриншоти `editor-root-light.png` і `editor-root-dark.png` у `/tmp/nnlab-e2.2-root-clipboard/` переглянуто візуально. Clipboard parser лишається обмеженим граматикою E2.2; математичний runtime реалізовано окремо в E2.3–E2.6, повний LaTeX ще не реалізований. Зберігається попередження build про великий MathLive JS chunk (~1 049 kB до gzip).

## Інспектор і навігація E1.5

У панелі «Нейромережа» кнопка **«Відкрити інспектор»** відкриває native modal `<dialog>` із заголовком «Інспектор» та видимою кнопкою «Закрити». Порожній стан чесно повідомляє, що мережі й об’єктів для перегляду ще немає; вигаданих нейронів, параметрів або полів у продукті немає. E1.5 (`98904ec5af36e73a8d4f50b1fcadb52eefca4e71`) пройшов зовнішнє review за повідомленням користувача.

Керування й фокус:

- Чотири видимі посилання в шапці — «Функції», «Графіки», «Нейромережа», «Пульт». Tab/Shift+Tab обирає посилання, Enter переводить фокус на відповідну іменовану секцію та прокручує її у видиму область. Секції мають `tabIndex=-1`, тому не додають зайвих зупинок у звичайний Tab-порядок. Наступний Tab переходить до наступного керування в DOM. На desktop лишаються чотири одночасні панелі E1.3, на вузькому екрані — послідовні секції.
- Від початку сторінки Tab проходить чотири посилання, вибір теми, а далі на desktop — розділювач «Функції», розділювач «Графіки», кнопку інспектора й розділювач «Нейромережа». На вузькому екрані приховані розділювачі пропускаються. Звичайна навігація не змінює URL/history браузера; модифіковані кліки лишаються native-переходами посилань. Глобальних shortcuts немає, введення тексту й стандартні команди браузера не перехоплюються.
- Відкриття мишею, Enter або Space переводить фокус на **«Закрити»**. `showModal()` робить решту сторінки inert; локальний обробник Tab/Shift+Tab замикає цикл на доступних елементах dialog. Приховані й disabled-елементи пропускаються, список визначається при кожному Tab. Навігація позаду modal недоступна та додатково перевіряє наявність відкритого modal перед програмним фокусуванням.
- Escape або «Закрити» прибирають dialog і повертають фокус до конкретного opener. Якщо він видалений, прихований чи disabled, fallback — секція **«Нейромережа»** з видимою рамкою фокуса; за потреби вона прокручується. **Клік по фону не закриває dialog.**
- Unmount закриває native dialog; повернення фокуса виконується після видалення DOM, з урахуванням повторного setup у React StrictMode. CSS блокує прокручування сторінки лише поки існує відкритий інспектор; після unmount це правило перестає діяти. Нових глобальних listeners, observers, таймерів чи ручних змін `inert` немає. Якщо host видаляє весь застосунок разом з opener і fallback, фокус не спрямовується до від’єднаних вузлів; вибір наступного екрана належить host.

[Inspector](src/ui/Inspector.tsx) — оболонка одного modal без залежності від моделі чи store. Її API:

| Prop | Контракт |
| --- | --- |
| `title: string` | Видимий заголовок і доступна назва через `aria-labelledby` з унікальним `useId`. |
| `children: ReactNode` | Вміст майбутнього інспектора; поточний App передає лише порожній стан. |
| `onClose: () => void` | Власник прибирає компонент з React-дерева. Mount відкриває modal; окремий `open` не потрібен. |
| `returnFocus: HTMLElement` | Конкретний елемент, який відкрив поточний інспектор. |
| `fallbackFocus: RefObject<HTMLElement \| null>` | Видимий і фокусований елемент поза dialog, який залишається після його закриття. Ref дає актуальну ціль після DOM-оновлення. |

Оболонка призначена для одного інспектора зі звичайним DOM і природним Tab-порядком. Вкладені dialogs, portals усередині вмісту, shadow-DOM widgets і додатні `tabIndex` не є її API; їх інтеграція потребуватиме перевірки відповідного редактора. Native modal й політику фокуса звірено з [HTML Standard](https://html.spec.whatwg.org/multipage/interactive-elements.html#the-dialog-element), [WAI-ARIA Dialog Pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) та [React useLayoutEffect](https://react.dev/reference/react/useLayoutEffect).

Відкриття зберігається лише в локальному React-стані Workspace. Навігація та закриття не викликають команд store: документ, selection, чернетка, history, ревізії/epoch і пропорції панелей лишаються тими самими; store та Worker не перестворюються. Нового persistence немає.

Оболонка, кнопки й рамки використовують семантичні токени E1.4; у `tokens.css` додано лише пару `modal-backdrop` для затемнення. Ширина dialog обмежена 480 px і шириною viewport з відступами, висота — `100dvh - 32px`; довгий вміст прокручується, sticky-заголовок утримує закриття видимим. Нові посилання в шапці переносяться на вузькому екрані.
### Фактичні перевірки E1.5

**21–22.09.2026**, Linux Mint 22.1 x64, Node **24.21.0** / npm **11.19.0**, headless Chrome **153.0.8010.52**, DPR 1:

- `npm test` — **4 серверні + 27 unit/integration**, без пропусків. `npm run build` — strict typecheck UI/Worker/tools і production Vite build; після додавання TSX-fixture окремо пройшов `npm run typecheck -w @courses-tools/neural-network-lab`. Математика, залежності, lockfile, shared server і контракт COURSE_TOOL не змінені.
- [focus.check.mjs](test/browser/focus.check.mjs) — **7 сценаріїв**, reporter **8 passed** із harness. Реальні mouse/Enter/Space, доступна назва й порожній стан, початковий фокус, прямий/зворотний Tab, Escape/close/backdrop, блокування переходів позаду modal, opener/fallback. Повний шлях між усіма панелями, вибір теми, відкриття й закриття пройдено **лише клавіатурою** в обох темах на 1366×768 і 390×844.
- Окремий [fixture](test/browser/fixture/inspector.tsx) із кількома інтерактивними елементами перевіряє введення тексту/Ctrl+A, пропуск hidden/disabled, зміну Tab-елементів, прихований/видалений opener, повторні mount/unmount інспектора та всього App у StrictMode. Довгий вміст на 320×240 досяжний прямим і зворотним Tab; hit-test підтверджує, що сфокусований вміст не перекритий заголовком, закриття доступне також після scroll.
- Fixture використовує справжній App/store/Worker. Після resize, навігації та повторних відкриттів зберігається **тотожність усього snapshot і DOM-панелей**, кількість повідомлень store та реальний Worker із його трафіком. Перевірені selection, чернетка `1e-`, redo з відновленням значення `9`, активна транзакція з чернеткою `2e-` і подальший cancel. Після unmount знімаються modal/scroll lock і підписка, Worker завершується; новий mount дає робочий UI.
- Окремо пройдені всі **16 наявних browser/HTTP-сценаріїв E1.1–E1.4**, reporter **19 passed** із трьома harness. Збережено production assets/module Worker/retry/404, resize та cancel/cleanup, адаптацію, теми й перевірки контрасту. У старих клавіатурних тестах змінено лише кількість Tab до теми/retry через чотири нові посилання. Загалом — **23 сценарії**, **27 passed** з harness, без пропусків; перевірки виконано двома окремими командами нижче.
- Візуально переглянуті обидві теми на desktop, 390×844, 320×640, 960×360 і 320×240, фокус секцій і кнопки закриття, початок/кінець довгого fixture. Текст продукту й закриття не обрізані, горизонтального overflow немає. Modal-скриншоти знімають viewport; скриншоти панелей — повну сторінку.

Команди відтворення з кореня, після `npm run build` (потрібен Node 24):

```sh
NNLAB_ARTIFACTS=/tmp/nnlab-e1.5 node --test tools/neural-network-lab/test/browser/focus.check.mjs
NNLAB_ARTIFACTS=/tmp/nnlab-e1.5 node --test tools/neural-network-lab/test/browser/production.check.mjs tools/neural-network-lab/test/browser/theme.check.mjs tools/neural-network-lab/test/browser/workspace.check.mjs
```

Їх також об’єднує наявний `npm run test:browser -w @courses-tools/neural-network-lab`. Fixture збирається в окремий `/tmp`-каталог; тестовий API й інтерактивні тестові поля не входять у продуктовий `dist`, fixture URL на продуктовому сервері повертає 404. Після перезапуску середовища Node 24 відновлено в `/tmp` з офіційного `nodejs.org` із перевіркою SHA-256; додатковий успішний запуск на системному Node 22 не замінює наведену перевірку Node 24. Початкові `listen EPERM`/DNS у sandbox усунені дозволеним розширенням доступу. Тимчасовий ліміт автоматичної перевірки дозволу відклав один запуск; після відновлення доступу перевірку виконано.

Вибрані скриншоти збережені в репозиторії для review:

| Стан | Світла тема | Темна тема |
| --- | --- | --- |
| Dialog, desktop 1366×768 | [Світла](docs/screenshots/e1.5/focus-light-dialog-1366.png) | [Темна](docs/screenshots/e1.5/focus-dark-dialog-1366.png) |
| Dialog, вузький 390×844 | [Світла](docs/screenshots/e1.5/focus-light-dialog-390.png) | [Темна](docs/screenshots/e1.5/focus-dark-dialog-390.png) |
| Dialog, низький 320×240 | [Світла](docs/screenshots/e1.5/focus-light-dialog-320x240.png) | [Темна](docs/screenshots/e1.5/focus-dark-dialog-320x240.png) |
| Фокус «Пульта», desktop | [Світла](docs/screenshots/e1.5/focus-light-panel-1366.png) | [Темна](docs/screenshots/e1.5/focus-dark-panel-1366.png) |
| Довгий fixture після scroll, 320×240 | [Світла](docs/screenshots/e1.5/focus-light-long-end.png) | [Темна](docs/screenshots/e1.5/focus-dark-long-end.png) |

Повний набір `focus-*.png` відтворюється в `NNLAB_ARTIFACTS`. **Межі:** E1.5 покриває оболонку й навігацію. Редагування формул/мережевих параметрів ще немає; повний **A-11**, QUALITY-01, UI-03 і доступність застосунку не оголошуються завершеними. Ручний screen reader, інші браузери/пристрої, фізичний проєктор і native zoom у цій задачі не перевірялися. E0, benchmarks, push і deployment не виконувалися. Наступна задача не розпочинається до окремого доручення.
## Теми E1.4

У шапці додано компактний native select із видимою назвою «Тема»: «Системна», «Світла», «Темна». Він доступний через Tab і стандартні клавіші вибору. Світла й темна палітри охоплюють шапку, всі чотири панелі, порожні стани, розділювачі, select, повідомлення відмови Worker та кнопку «Повторити», включно з hover/active і видимим фокусом. Desktop-шапка лишається 52 px; на вузькому екрані керування переходить у другий рядок, секції E1.3 збережені.

Пріоритет і збереження:

- Ключ `neural-network-lab.theme` у localStorage поточного origin містить `system`, `light` або `dark`. Явний вибір діє незалежно від системи й відновлюється після reload. `system`, відсутнє чи некоректне значення означають системну тему; повернення до «Системна» відновлює її негайно.
- `color-scheme: light dark` та семантичні пари `light-dark()` реагують на зміну системної теми засобами браузера. Явні `data-theme="light"`/`"dark"` обмежують `color-scheme` одним режимом. У теми немає JS media-query listeners, observers чи таймерів для очищення; наявні підписки Workspace та Worker зберігають свій cleanup. Синхронізації між вкладками немає.
- [Vite config](vite.config.ts) вставляє синхронний inline head-script до CSS і React в обидва entry: продукт і fixture. Він застосовує коректний збережений явний вибір до першого оформленого кадру, не очікуючи module bundle. Storage getter/read захищені `try/catch`; fallback — системний режим. При помилці запису вибір продовжує діяти в поточній сторінці; після reload використовується доступне збережене значення або системний fallback.
- [ThemeControl](src/ui/ThemeControl.tsx) змінює лише налаштування оформлення. Store створюється один раз у `main.tsx`; тема не імпортує його API. Параметри, viewport, усі ревізії/epoch, selection, чернетка, пропорції панелей, history та активна транзакція зберігаються. Worker не перезапускається. Налаштування теми не є частиною математичного документа чи майбутнього імпорту демонстрацій.

Механізми звірено з [MDN: light-dark()](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Values/color_value/light-dark), [color-scheme](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/color-scheme), [localStorage](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage) та [Vite transformIndexHtml](https://vite.dev/guide/api-plugin.html#transformindexhtml). `light-dark()` має Baseline 2024; фактична браузерна перевірка нижче обмежена Chrome, остаточна матриця пристроїв O-04 лишається відкритою.
### Використання токенів

Єдине місце палітри — [src/styles/tokens.css](src/styles/tokens.css). Кожен `light-dark(світлий, темний)` задає пару одного семантичного призначення. Наявні компоненти посилаються на `var(--color-…)`; локальні hex/rgb для цих кольорів не потрібні.

| Токени `--color-…` | Призначення |
| --- | --- |
| `background`, `surface` | Фон сторінки та поверхні панелей/шапки/інспектора |
| `modal-backdrop` | Додане в E1.5 затемнення позаду модального інспектора |
| `text`, `text-muted` | Основний та другорядний текст |
| `border`, `divider` | Межі поверхонь і декоративні розділення заголовків |
| `resize-handle` | Видимий маркер регульованої межі |
| `hover`, `active` | Стани нейтрального керування й resize |
| `focus`, `focus-surface` | Контрастна рамка фокуса та фон сфокусованого розділювача |
| `control`, `control-text`, `control-border` | Фон, текст і функціональна межа select; текст використовує загальний `text` |
| `action`, `action-text`, `action-hover`, `action-active` | Кнопка дії та її стани |
| `error-surface`, `error-text` | Повідомлення помилки |

Наступні компоненти використовують ці токени за призначенням, наприклад `color: var(--color-text); background: var(--color-surface)`. Текст і фон дії/помилки застосовуються відповідними парами. Декоративний `divider` не замінює контрастну межу керування. Новий семантичний колір додається парою лише з потребою конкретного компонента й перевіряється в обох темах. Зміна теми не анімується. Кольори майбутніх кривих, сітки, формул і схеми мережі ще не визначені цими перевірками.
### Фактичні перевірки E1.4

**21.09.2026**, Linux x64, Node **24.21.0**, npm **11.19.0**, headless Chrome **153.0.8010.52**, DPR 1:

- `npm test` — **4 серверні + 27 unit/integration**, без пропусків. `npm run build` — strict typecheck UI/Worker/tools/fixture та production build успішні. Залежності, lockfile, shared server, COURSE_TOOL, локальні assets і 404 не змінені.
- `NNLAB_ARTIFACTS=/tmp/nnlab-e1.4 npm run test:browser -w @courses-tools/neural-network-lab` — **16 сценаріїв**, reporter **19 passed** із трьома батьківськими harness, на фінальній production-збірці. [Theme suite](test/browser/theme.check.mjs) перевіряє live system, явний пріоритет, клавіатурний вибір, reload усіх режимів, три некоректні значення storage, окремо відмови getter/read/write, справжній Worker і retry в обох темах. Із затриманим entry JS перевірені перші кадри з CSS до React для dark/light/system — збережений dark одразу має темний фон при світлій системі.
- [Workspace suite та fixture](test/browser/workspace.check.mjs) використовують той самий App, CSS, head-script і store. Перемикання тем і системи зберігає **тотожність усього snapshot та DOM-панелей**, не повідомляє store й не змінює реальний Worker або його трафік. Перевірені незавершена чернетка, selection, параметри/viewport/ревізії/epoch, попередній resize, redo-гілка, активна транзакція з cancel та окрема транзакція з commit/undo/redo. Три mount/unmount не накопичують підписок. Тестовий API не потрапляє в продуктовий dist.
- Збережено всі сценарії E1.3: resize кожної межі, клавіші/мінімальні розміри, Escape/touch cancel/lost capture/resize під час drag, адаптація та cleanup. Tab-сценарій враховує новий select; перевірка Control+End тепер очікує фактичного завершення native scroll, який може тривати довше двох кадрів.
- В обох темах перевірені keyboard resize, видимий фокус select/розділювача/retry, desktop **1366×768**, вузькі **390×844** і **320×640** без горизонтального overflow чи обрізаного тексту. E1.3 додатково перевіряє **1920×1080**, **960×520** та **960×360**. Візуально переглянуті обидві теми на 1366×768 і 390×844, звичайний стан, помилка Worker, select/resize/retry з фокусом.
- **48 вимірів контрасту** з реальних computed styles: перевірений текст ≥ **6,06:1** у світлій і ≥ **7,31:1** у темній темі; функціональні межі, resize-маркери та фокус ≥ **3,93:1** / **4,79:1**. Пороги — **4,5:1** для тексту та **3:1** для керування/фокуса за [WCAG: текст](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) і [нетекстові елементи](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html). Значення, пари кольорів і пороги збережені в `/tmp/nnlab-e1.4/theme-contrast.json`; це перевірка названих пар, не повний аудит WCAG.
- Скриншоти в `/tmp/nnlab-e1.4/`: `theme-{light,dark}-ready-{1366,390,320}.png`, `theme-{light,dark}-error-{1366,390}.png`, `theme-{light,dark}-{select,resize,retry}-focus.png`, `theme-before-react-{dark,light,system}.png`; також оновлені `workspace-*.png` і `production-*.png`. Артефакти можна відтворити наведеною browser-командою.
- Після `listen EPERM` серверні/browser-перевірки виконані з дозволеним розширенням доступу для локального сервера та Chrome. `git diff --check`, локальні посилання та узгодженість зміненої документації перевірені. Повний E0, benchmarks, встановлення залежностей і deployment не запускалися.

**Межі:** E1.4 (`f7d98fbc9159a991ee9cbb32870850d09e497b23`) пройшов зовнішнє review за повідомленням користувача. Це не завершення повного UI-03: графіки, сітка, формули й мережа перевірятимуться після реалізації; оболонку інспектора перевірено в E1.5 вище. Фізичний проєктор, інші браузери/пристрої та ручний screen reader не перевірені.
## Робочий простір E1.3

Реалізоване обране користувачем [компонування O-03](REQUIREMENTS.md#вигляд-і-чотири-поля): «Функції» ліворуч, найбільше початкове поле «Графіки» посередині, «Нейромережа» над «Пультом» праворуч. У панелях короткі порожні стани; математичне наповнення залишається наступними задачами. Три розділювачі мають `role="separator"`, назву керованої панелі, `aria-controls`, орієнтацію, поточне значення та допустимі межі; фокус видимий.

Фактична поведінка:

- Desktop від **960 CSS px**: чотири панелі одночасно. Початкові пропорції колонок **22 / 50 / 28%**, правої колонки **58 / 42%**. Розділювачі займають 12 px; мінімальні ширини панелей — **200 / 320 / 240 px**, мінімальна висота кожної правої панелі — **160 px**. Явний drag вертикальної межі змінює лише дві сусідні колонки. За малої висоти вікна робоча область має мінімум 420 px і доступна через прокручування сторінки.
- Стрілки вздовж осі resize змінюють розмір на **10 px**, із Shift — **40 px**. Home/End задають допустимий мінімум/максимум. Згортання панелей не додане; переходи між панелями описані в E1.5 вище.
- Pointer capture утримує жест після виходу за межі розділювача; `pointerup` застосовує останню координату. Escape, `pointercancel`, втрата захоплення, зміна розміру робочої області під час drag та unmount скасовують жест до початкових пропорцій. Рух об'єднується до одного оновлення на animation frame; завершення скасовує відкладений кадр. Глобальних pointer listeners немає; ResizeObserver і media-query listener видаляються на unmount.
- Вужче **960 CSS px**: послідовні секції «Функції» → «Графіки» → «Нейромережа» → «Пульт», звичайне вертикальне прокручування; розділювачі приховані та недоступні через Tab. Ті самі DOM-панелі й один store живуть протягом переходів.
- `snapshot.workspace` зберігає бажані пропорції. Поточні мінімальні розміри й вузьке компонування — лише проєкція, яка не перезаписує налаштування. Resize не змінює параметри, математичний viewport, ревізії, selection або числову чернетку. **History:** resize не створює undo-запису та не скидає redo; математичні undo/redo не змінюють компонування. Точний [контракт workspace](src/state/README.md#компонування-e13) описує також cancel транзакції та заміну документа.

Семантику розділювачів звірено з [WAI-ARIA Window Splitter](https://www.w3.org/WAI/ARIA/apg/patterns/windowsplitter/); Pointer capture — з [MDN](https://developer.mozilla.org/en-US/docs/Web/API/Element/setPointerCapture), React-підписку — з [useSyncExternalStore](https://react.dev/reference/react/useSyncExternalStore). Це не твердження про повне ручне приймання доступності.

Фактично перевірено **21.09.2026**, Linux x64, **Node 24.21.0 / npm 11.19.0 / Chrome 153.0.8010.52**, headless Chromium, DPR 1:

- `npm test` — **4 серверні + 27 unit/integration** без пропусків. [4 нові перевірки](test/unit/workspace.test.ts): ізоляція layout/history/чернетки/ревізій, незмінність/валідація, математична транзакція/заміна документа й незалежні очікувані розміри проєкції.
- `npm run build` — strict typecheck UI, Worker, tools і TSX-fixture; production Vite build успішний. Контракт `COURSE_TOOL`, локальні assets/Worker і 404 збережений; залежності, lockfile та shared server не змінені.
- `NNLAB_ARTIFACTS=/tmp/nnlab-e1.3 npm run test:browser -w @courses-tools/neural-network-lab` — **8 сценаріїв**, reporter **10 passed** із двома батьківськими harness. [Production smoke](test/browser/production.check.mjs) зберігає реальний module Worker, `ping/pong`, відмову завантаження/повторну спробу, завершення та 404. [Workspace suite](test/browser/workspace.check.mjs) перевіряє mouse/keyboard resize кожної межі, мінімальні розміри, release поза розділювачем, Escape, справжній touch `pointercancel` через CDP, браузерний `lostpointercapture`, resize під час жесту та три цикли mount/unmount з cleanup Worker/підписок/observer/listener.
- [Fixture](test/browser/fixture/main.tsx) збирається окремим production entry у тимчасовому каталозі `/tmp`, через той самий App та store. Він містить параметр, поточний вхід, selection, незавершену чернетку `1e-` і redo-гілку. Desktop → 960×520 → 390×844 → desktop зберігає їх, пропорції та DOM-панелі; 960×360 перевіряє прокручування за малої висоти. Тестовий API та fixture не входять у штатний `dist`; шлях fixture на продуктовому сервері повертає 404.
- Візуально переглянуті **1366×768**, **1920×1080**, **390×844**, клавіатурний фокус, граничні розміри й стан відмови Worker. Назви/порожні стани не обрізані; горизонтального overflow немає. Скриншоти: `/tmp/nnlab-e1.3/workspace-1366x768.png`, `workspace-1920x1080.png`, `workspace-390x844.png`, `workspace-keyboard-focus.png`, `workspace-resized-limits.png`, `production-ready.png`, `production-error.png` у тому самому каталозі.
- `git diff --check`, локальні посилання та узгодженість зміненої документації перевірені. Серверні/browser-тести потребували дозволеного розширення доступу після `listen EPERM` у restricted sandbox. У layout unit-перевірці використано допуск `1e-9` CSS px для похибки Float64; фінальні перевірки успішні.

**Межі доказів E1.3:** це перевірка компонування в браузері, не фізичного проєктора, іншого пристрою чи ручного screen reader. Компонування живе у пам'яті до перезавантаження; імпорт/експорт і повний STATE-01 не реалізовані. Inspector/dialog та навігацію додано й перевірено окремо в E1.5 вище. Тему й окреме локальне збереження її вибору додано в E1.4 вище. Питання зворотного редагування формул O-03 залишається відкритим. Повний E0, performance benchmarks і повторне встановлення залежностей не запускалися. **E1.3 (`3784697cfdf8ead1a9c1951472c25355083226f1`) пройшов зовнішнє review за повідомленням користувача.**
## Стан документа E1.2

[Публічний API](src/state/index.ts) та [його опис](src/state/README.md) надають один авторитетний документ, стабільні ID, атомарні команди, підписки з відпискою й selectors. Snapshot відділяє дані від сесії редагування та версій. Підтримані лише числові записи параметрів/поточних входів, їхній порядок/підписи/видимість і область графіка. Один drag числового параметра — одна undo-дія; cancel і undo/redo відновлюють дані без повернення старих службових ревізій. Заміна документа створює новий epoch і початкову history.

Це фундамент STATE-01, PERF-03/04 і D-02, а не їх повне виконання. У межах E1.2 store перевірявся незалежно від React через публічний API; інтеграція панелей із workspace додана в E1.3 вище. E1.2 не додавав UI, залежностей, моделі мережі E3.1, persistence E5, обчислень чи scheduler E2.5. Повний набір типів документа розширюватиметься у відповідних задачах.

Фактично перевірено 21.09.2026 на **Node 24.21.0 / npm 11.19.0**, Linux x64, **Google Chrome 153.0.8010.52**:

- `npm test` — **4 серверні + 23 unit/integration**, без пропусків; 16 нових [поведінкових тестів store](test/unit/store.test.ts) охоплюють незмінність snapshots, атомарність відмов, ID, транзакції/redo, чернетки, ревізії, заміну документа й узгоджені підписки/cleanup.
- `npm run build` — strict typecheck UI/Worker/tools і production Vite build успішні.
- `NNLAB_ARTIFACTS=/tmp/nnlab-e1.2 npm run test:browser -w @courses-tools/neural-network-lab` — чинні **3 production browser/HTTP-сценарії** на фінальній збірці (reporter: **4 passed** із батьківським harness). Це перевірка каркаса E1.1; поведінку store доводять тести API.
- `git diff --check` і локальні посилання зміненої документації перевірені. Залежності не змінені; `npm ci`, повний E0 та performance benchmarks у E1.2 не повторювалися.

Node 24 завантажено в `/tmp` з офіційного `nodejs.org`, SHA-256 перевірено. Серверні та browser-тести виконані з дозволеним розширенням доступу після невдалого серверного запуску в restricted sandbox. E1.1 та **E1.2 (`c9578a4fc74494e71964ffefbd91d321cb055f90`) пройшли зовнішнє review** за повідомленням користувача. Наведені тут перевірки стосуються завершення E1.2; поточний результат E1.3 описаний вище.
## Версії та перевірка E1.1

Перевірено 21.09.2026 за опублікованими npm-метаданими, файлами ліцензій установлених пакетів та офіційними джерелами. Нові прямі залежності зафіксовані точними версіями в `package.json` і спільному lockfile:

| Пакет | Версія, ліцензія | Сумісність і офіційне джерело |
| --- | --- | --- |
| `react`, `react-dom` | **19.3.0**, MIT | [React metadata](https://registry.npmjs.org/react/19.3.0): Node `>=0.10.0`; [React DOM](https://registry.npmjs.org/react-dom/19.3.0) потребує React `^19.3.0`; [ліцензія](https://github.com/react/react/blob/v19.3.0/LICENSE). |
| `typescript` | **7.0.2**, Apache-2.0 | [Metadata](https://registry.npmjs.org/typescript/7.0.2): Node `>=16.20.0`; [ліцензія](https://github.com/microsoft/TypeScript/blob/main/LICENSE.txt). Установлений compiler пройшов усі три конфігурації на Node 24. |
| `@types/react`, `@types/react-dom` | **19.3.0**, MIT | [React types](https://registry.npmjs.org/@types/react/19.3.0), [DOM types](https://registry.npmjs.org/@types/react-dom/19.3.0): сумісний peer `@types/react ^19.3.0`; [ліцензія DefinitelyTyped](https://github.com/DefinitelyTyped/DefinitelyTyped/blob/master/LICENSE). |
| `@types/node` | **24.13.6**, MIT | [Metadata](https://registry.npmjs.org/@types/node/24.13.6): типи лінійки Node 24; та сама ліцензія DefinitelyTyped. |
| `@vitejs/plugin-react` | **6.1.1**, MIT | [Metadata](https://registry.npmjs.org/@vitejs/plugin-react/6.1.1): Node `^20.19.0 || >=22.12.0`, Vite `^8.0.0`; [ліцензія](https://github.com/vitejs/vite-plugin-react/blob/main/LICENSE). React Compiler та його optional peers не додані. |

Наявні **Vite 8.3.0** (MIT, Node `^20.19.0 || >=22.12.0`) і **Playwright 1.63.0** (Apache-2.0, Node `>=20`) використані без оновлення. Версії решти наявних пакетів також не змінені. [Vite](https://vite.dev/guide/) описує вимоги до Node; [typecheck і module Workers](https://vite.dev/guide/features.html#typescript) перевірені на продуктовому build.

Фактично виконано на **Node 24.21.0 / npm 11.19.0**, Linux x64, **Google Chrome 153.0.8010.52**:

- `npm ci --cache /tmp/nnlab-npm-cache --no-audit --no-fund` — чисте встановлення зі спільного lockfile; 48 пакетів. Cache/audit/fund-параметри не змінюють dependency graph.
- `npm run typecheck -w @courses-tools/neural-network-lab` і `npm run build` — успішно; build також виконує typecheck.
- `npm test` — **4 серверні + 7 unit-перевірок**, без пропусків.
- `NNLAB_ARTIFACTS=/tmp/nnlab-e1.1 npm run test:browser -w @courses-tools/neural-network-lab` — **3 сценарії**: локальні assets/реальна відповідь module Worker/unmount/нова сесія; відмова завантаження та ручне відновлення; 404 для відсутніх ресурсів і E0. Node reporter додатково рахує батьківський harness: **4 passed**.
- Screenshots готовності й помилки переглянуто: текст і кнопка доступні, вміст не обрізаний. `git diff --check` та локальні посилання документації перевірені.

У restricted sandbox DNS повертав `ENOTFOUND`, а серверні порти — `listen EPERM`; мережеве встановлення й серверні/browser-перевірки успішно виконані з дозволеним розширенням доступу. Це усунуті обмеження середовища, не пропущені перевірки. Node 24 завантажено з офіційного `nodejs.org` у `/tmp` з перевіркою SHA-256; системний Node не змінено.

Результат доводить каркас і запуск/cleanup Worker, а не виконання всього PERF-02 чи математичних вимог. Повний E0, performance benchmarks, ручна доступність, інші браузери та deployment у E1.1 не перевірялися. E0.1 і E1.1 прийняті за повідомленням користувача; для E1.1 (`b81ab16`) зовнішнє review незалежно підтвердило встановлення, typecheck, production build, 11 серверних/unit-тестів і 3 браузерні сценарії.
## Вибіркові перевірки E0

Передумови: Node **24.x**, `npm ci` з кореня; для браузера — локальний Chrome/Chromium (типово `/opt/google/chrome/chrome`, інший шлях через `E0_CHROMIUM`). Команди нижче запускаються з кореня з `-w @courses-tools/neural-network-lab`.

| Команда `npm run … -w @courses-tools/neural-network-lab` | Обсяг і передумови |
| --- | --- |
| `e0:math`, `e0:analysis` | Незалежні математичні очікування, без браузера. |
| `e0:lifecycle` | Worker/RPC, черги, cleanup сервера/браузера й stalled download; підміни, без портів і зовнішньої мережі. |
| `e0:persistence:quick` | Round-trip і негативна валідація без великого заміру пам'яті. |
| `e0:build` | Окрема збірка стендів; потрібна перед усіма `e0:browser*`, `e0:lifecycle:browser`, `e0:portability`. |
| `e0:browser:core` | MathLive keyboard/реєстрація, parser/Worker, завантаження геометрії. |
| `e0:browser:plot`, `e0:browser:scheduling`, `e0:browser:accessibility` | Core та вибрана група; accessibility запускає лише потрібний Identity-frame, без stress-послідовності scheduling. |
| `e0:browser` | Усі попередні браузерні групи, включно з cancel/watchdog. |
| `e0:lifecycle:browser` | Негативні сценарії startup/error/messageerror, dispose й запізнілого імпорту в реальному браузері. |
| `e0:persistence` → `e0:portability` | Генерація малого/великого fixtures, потім переносність/ресурси/20 циклів; запускати за релевантної зміни. |
| `e0:prepare-mathcat` → `e0:braille` | Перша команда потребує мережі й перевіряє pinned SHA-256; друга працює з локальною копією, без повторного download. |

`E0_ARTIFACTS` задає каталог браузерних звітів та persistence-fixtures; рекомендовано **абсолютний шлях**, бо npm запускає script із workspace. Типово це `experiments/e0/artifacts/`. Для `e0:persistence` та `e0:portability` використовувати той самий каталог. Джерельна копія MathCAT лишається в `artifacts/mathcat-local/`; `e0:tactile` пише `artifacts/tactile.svg`. Python-проба `experiments/e0/braille-input.check.py` також враховує `E0_ARTIFACTS`, потребує системних Python/Liblouis **3.29.0** і перевіряє всі три текстові round-trip.

Браузерний harness обмежує запуск Chrome 15 секундами, сценарій — 90 секундами й закриває browser/server при відмові. Startup Worker — 5 секунд; RPC — 10 секунд; decode image — 5 секунд. Lane допускає щонайбільше два перезапуски за життя сесії. Це захист вузького стенда від зависань, не продуктові бюджети PERF.

[Результат E0.1](E0_RESULTS.md#review-e01) містить baseline, виправлення, фактичні перевірки та залишені межі.
