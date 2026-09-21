# Neural Network Lab

Навчальний інструмент для дослідження нейромереж і функцій активації.

**Статус:** E1.1 (`b81ab16`) пройшов зовнішнє review за повідомленням користувача: продуктова стартова сторінка React/TypeScript/Vite, strict typecheck та справжній module Worker. E1.2 виконано й очікує нового review: типізований document store з командами, ревізіями, undo/redo та числовою чернеткою. Редактор нейромереж і графічний калькулятор ще не реалізовані. Користувач також підтвердив review E0.1 для `c58eed0`; E0/R1–R5 залишаються дослідженням. E0.2–E0.5 і Braille-блокер відкриті, наступні задачі не розпочато.
## Документація

- [REQUIREMENTS.md](REQUIREMENTS.md) — єдине основне місце вимог: вигляд і чотири поля, світла/темна теми, можливості калькулятора, редагування та візуалізація мережі, пресети, зв'язок із графіками, швидкодія й сценарії перевірки.
- [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) — задачі зі стабільними ID, потрібне читання, залежності, критерії приймання та покриття вимог.
- [API document store](src/state/README.md) — фактичні типи E1.2, команди, ревізії, транзакції та політика selection/чернетки.
- [E0_RESULTS.md](E0_RESULTS.md) — докази R1–R5 і команди відтворення. Дослідницький код у `experiments/e0/` не входить у штатний build і не є готовим продуктом; повтор для читання плану не потрібний.
- [Контекст проєкту](../../docs/PROJECT_CONTEXT.md) — аудиторія та навчальний задум.
- [AGENTS.md](../../AGENTS.md) — правила для агентів.
- [Промпт на планування](../../docs/prompts/neural-network-lab-plan.md) і [Linux-команди](../../docs/CODEX_START.md) — підготовка до роботи в Codex.

TypeScript/React/Vite дозволені користувачем для E1.1. Остаточний математичний стек та позначені у специфікації варіанти UI залишаються відкритими.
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
| `npm run test:unit -w @courses-tools/neural-network-lab` | 23 Node-тести: 7 для readiness Worker і 16 для document store; браузер/порти не потрібні. Node 24 виконує `.ts`, typecheck є окремим кроком. |
| `npm test` | 4 серверні тести та unit-тести workspace. Не запускає E0 або браузер. |
| `npm run build` | Production-збірка всіх тулів, включно з typecheck NN Lab. |
| `npm run test:browser -w @courses-tools/neural-network-lab` | 3 browser/HTTP-сценарії у спільному harness; потребує свіжої production-збірки та Chrome/Chromium. |

Browser smoke запускає наявний `createToolServer` на випадковому loopback-порті й закриває сервер/браузер також при помилці. Типовий executable — `/opt/google/chrome/chrome`; інший шлях задається через `NNLAB_CHROMIUM`. Необов'язковий `NNLAB_ARTIFACTS` з абсолютним шляхом зберігає screenshots готовності й помилки:

```sh
NNLAB_CHROMIUM=/path/to/chromium NNLAB_ARTIFACTS=/tmp/nnlab-e1.1 npm run test:browser -w @courses-tools/neural-network-lab
```

На стартовій сторінці перевірка надсилає типізований `ping` і приймає `pong` з тим самим token. Відмова конструктора/завантаження/повідомлення або відсутня відповідь протягом 5 секунд дає видиму помилку. Кнопка «Завершити перевірку» прибирає компонент, слухачів і таймер та викликає `terminate()`; нова перевірка запускається лише явною дією. Це мінімальна перевірка зв'язку, без scheduler, черг, автоматичних перезапусків чи математичного runtime.

Структура E1.1: `src/app/App.tsx` — сторінка й компонент сесії, `src/workers/` — протокол, клієнт і Worker; `src/main.tsx`, `src/styles.css` — вхід та базове оформлення. DOM і WebWorker типізуються окремо через `tsconfig*.json`.

Загальні інструкції та розміщення на Heroku — у [README репозиторію](../../README.md).
## Стан документа E1.2

[Публічний API](src/state/index.ts) та [його опис](src/state/README.md) надають один авторитетний документ, стабільні ID, атомарні команди, підписки з відпискою й selectors. Snapshot відділяє дані від сесії редагування та версій. Підтримані лише числові записи параметрів/поточних входів, їхній порядок/підписи/видимість і область графіка. Один drag — одна undo-дія; cancel і undo/redo відновлюють дані без повернення старих службових ревізій. Заміна документа створює новий epoch і початкову history.

Це фундамент STATE-01, PERF-03/04 і D-02, а не їх повне виконання. Store перевіряється незалежно від React через публічний API; продуктові панелі ще не використовують його. Нових UI, залежностей, моделі мережі E3.1, persistence E5, обчислень чи scheduler E2.5 не додано. Повний набір типів документа розширюватиметься у відповідних задачах.

Фактично перевірено 21.09.2026 на **Node 24.21.0 / npm 11.19.0**, Linux x64, **Google Chrome 153.0.8010.52**:

- `npm test` — **4 серверні + 23 unit/integration**, без пропусків; 16 нових [поведінкових тестів store](test/unit/store.test.ts) охоплюють незмінність snapshots, атомарність відмов, ID, транзакції/redo, чернетки, ревізії, заміну документа й узгоджені підписки/cleanup.
- `npm run build` — strict typecheck UI/Worker/tools і production Vite build успішні.
- `NNLAB_ARTIFACTS=/tmp/nnlab-e1.2 npm run test:browser -w @courses-tools/neural-network-lab` — чинні **3 production browser/HTTP-сценарії** на фінальній збірці (reporter: **4 passed** із батьківським harness). Це перевірка каркаса E1.1; поведінку store доводять тести API.
- `git diff --check` і локальні посилання зміненої документації перевірені. Залежності не змінені; `npm ci`, повний E0 та performance benchmarks у E1.2 не повторювалися.

Node 24 завантажено в `/tmp` з офіційного `nodejs.org`, SHA-256 перевірено. Серверні та browser-тести виконані з дозволеним розширенням доступу після невдалого серверного запуску в restricted sandbox. E1.1 пройшов зовнішнє review за повідомленням користувача; **E1.2 очікує нового зовнішнього review**, наступну задачу не розпочато.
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
