# Courses Tools

Набір інтерактивних інструментів для навчальних курсів. Кожен тул має власну папку в `tools/`; один спільний сервер запускає обраний тул за змінною середовища `COURSE_TOOL`.

**Neural Network Lab — перша повна локальна версія готова до використання.** Багаторядковий калькулятор, редактор нейромереж і живі зрізи, переносні демонстрації, аналіз/статистика, зображення, інтерактивність та бібліотека працюють без хмарного акаунта. [Локальний запуск](#локальний-запуск) · [Посібник користувача](tools/neural-network-lab/docs/USER_GUIDE.md) · [Фінальна перевірка P11/E11.9](tools/neural-network-lab/docs/P11_RESULTS.md#завершальна-звірка-локального-e119). Cloud/P10 і touch-приймання відкладено; числові гарантії O-04 не погоджено. Проєктор і спеціальний ноутбук не є умовами [локальної версії](tools/neural-network-lab/REQUIREMENTS.md#local-v1-scope).
## Історія ранньої реалізації

**Поточний стан:** готовий каркас репозиторію, збірка й перемикання тулів. Neural Network Lab має продуктовий каркас React/TypeScript/Vite та перевірку справжнього module Worker (E1.1 пройшов зовнішнє review), незалежний від React document store (E1.2 пройшов зовнішнє review) та чотири адаптивні панелі з регульованими межами (E1.3 пройшов зовнішнє review). Додано світлу/темну теми, системний вибір і кольорові токени (E1.4 пройшов зовнішнє review). Модальний інспектор із порожнім станом і клавіатурні переходи між панелями також пройшли зовнішнє review (E1.5). Refining E2.1 пройшов зовнішнє review, O-02 погоджено. E2.2 додав один MathLive-редактор у панель «Функції» та пройшов review (`2569bb9`). E2.3 пройшов зовнішнє review для `146012160843038e31cee00e3dd32a0b500f76b2`. E2.4 пройшов зовнішнє review (`4580b585f279d1af0ae8edb5a9bb318b02c2ca0e`). E2.5 пройшов зовнішнє review (`130bfb6`). E2.6 пройшов зовнішнє review (`8304844`), додав спільні Identity/Sigmoid/ReLU та доступну довідку. E2.7a пройшов зовнішнє review (`ad80ec8`). E2.7b пройшов зовнішнє review (`6323fd491ca4970e96a99607ee8b39eef8591cef`). E2.7c підключив редактор → Worker → числовий JSXGraph renderer у панелі графіків і пройшов зовнішнє review (`06905606f114a052e1f073b41ba795e8bc63bb62`). E2.8a додав окремі числові точки через той самий редактор і Worker; реалізовано, очікує review. E2.8b додав статичний стиль явної кривої (theme/custom color, товщина, opacity, solid/dashed/dotted) через document store з undo/redo без нових mathematical requests; реалізовано, очікує review. E2.8c додав незалежний статичний стиль точки (колір, розмір, opacity, заповнений/порожній круг); code review не знайшло блокерів, reviewer не мав незалежного browser-повтору. E2.8d додає приховування/показ геометрії поточного виразу зі збереженням математики; реалізовано, очікує review. E2.8e додав статичний текстовий підпис окремої точки; числовий refinement прийнято reviewer за повідомленням користувача. E2.8f додав один буквальний підпис явної кривої; зовнішнє review пройдено за повідомленням користувача для `eaad674`. E2.9a додав [кнопковий zoom](tools/neural-network-lab/README.md#кнопковий-zoom-e29a) через document viewport/history; зовнішнє review пройдено за повідомленням користувача для `b5168c0`. E2.9b додав [«Початковий вид»](tools/neural-network-lab/README.md#початковий-вид-e29b); зовнішнє review пройдено для `838a3d8` за повідомленням користувача. E2.9c.1 пройшов зовнішнє review для `94e9e40` за повідомленням користувача: pan мишею. Refinement E2.9c.2 пройшов зовнішнє review для `b0fe498` за повідомленням користувача: незалежно 114/114 browser tests. Числовий refinement E2.9d.1 ([fit точки](tools/neural-network-lab/README.md#підгонка-до-окремої-точки-e29d1)) пройшов зовнішнє review для `e9235fd` за повідомленням користувача: незалежно 4 серверні + 222 unit/integration, build, 123/123 browser (fit 9/9). **E2.9d.2i та реалізований current-X/Y-only curve-fit E2.9d.2 прийнято зовнішнім review за повідомленням користувача 27.10.2026**; [історичні reviewer-відмови та межі доказів](tools/neural-network-lab/README.md#сукупний-доказ-e29d2i) збережені. [E2.9e](tools/neural-network-lab/README.md#блокування-виду-e29e) прийнято незалежним review за повідомленням користувача 27.10.2026; сукупний E2.9, повні D-04/A-02 і глобальні PERF відкриті. Статичний багаторядковий шлях додано у package/P1; залежні підписи/кольори залишаються E7.4/P4. Багаторядковий калькулятор реалізовано у [package/P1](tools/neural-network-lab/README.md#package-p1); редактор нейромереж належить P2.

[Чиста арифметика viewport E2.9g.1](tools/neural-network-lab/README.md#числова-трансформація-viewport-e29g1) разом із rounded pan no-op прийнята незалежним review за повідомленням користувача. [Lifecycle E2.9g.2](tools/neural-network-lab/README.md#lifecycle-viewport-жесту-e29g2) прийнято review за повідомленням користувача в дорученні g.3. [Wheel-zoom E2.9g.3](tools/neural-network-lab/README.md#wheel-zoom-e29g3), outside-scroll і readiness/focus refinement прийнято review за повідомленням користувача в дорученні h.1. P5/P6 погоджено; [однопальцевий touch pan E2.9h.1](tools/neural-network-lab/README.md#touch-pan-e29h1) разом із reservation-isolation прийнято незалежним review за повідомленням користувача. [Pinch і переходи h.2](tools/neural-network-lab/README.md#touch-pinch-e29h2) разом із timing-diagnostic refinement прийнято reviewer за повідомленням користувача в дорученні i. [Фізичне приймання i](tools/neural-network-lab/README.md#physical-navigation-e29i): підготовлено локальний маршрут і test-only recorder; фізичні результати ще відкриті.

**Інтеграція package/P1:** спільний список MathLive-рядків, змінні/функції, кілька графіків і точок, папки/нотатки та статичні числові слайдери. [Робочий інтерфейс і межі](tools/neural-network-lab/README.md#package-p1). Наведені вище SHA й review описують історію, не чинний стан приймання.

## Тули

| Значення `COURSE_TOOL` | Інструмент | Статус |
| --- | --- | --- |
| `neural-network-lab` | [Редактор нейромереж і графічний калькулятор](tools/neural-network-lab/README.md) | Калькулятор, нейромережа й переносний файл P1–P3; криві, аналіз, статистика [P4–P6](tools/neural-network-lab/README.md); інтерактивність і локальна бібліотека [P7](tools/neural-network-lab/docs/P7_RESULTS.md); [докази й межі P11](tools/neural-network-lab/docs/P11_RESULTS.md) |
Package/P2 додає [редактор мережі, параметри, схему та linked-графіки](tools/neural-network-lab/README.md#package-p2) від бази P1 `e3ed1fe`. Числові та інтеграційні перевірки й обмеження reviewer-доказів зібрано в [P2_RESULTS.md](tools/neural-network-lab/docs/P2_RESULTS.md). Package/P3 додає [переносний файл v1](tools/neural-network-lab/docs/FILE_FORMAT.md), ізольовану перевірку та атомарне відкриття; [результати P3](tools/neural-network-lab/docs/P3_RESULTS.md). [Комплексний C1](tools/neural-network-lab/docs/C1_ACCEPTANCE.md) виконується в продовженні P3 після перевіреного LAN-fix та runtime checkpoint commit.

**Локальне збереження:** файл і бібліотека з ревізіями працюють без акаунта. [C2](tools/neural-network-lab/docs/C2_ACCEPTANCE.md) містить фізичне перенесення на інший ПК і додаткове підтвердження користувача 25.11.2026. Хмарні сценарії відкладено за межі першої локальної версії.

## Структура

| Шлях | Призначення |
| --- | --- |
| `tools/<tool-name>/` | Окремий тул зі своїм `package.json` і README |
| `tools/neural-network-lab/src/`, `index.html` | Вихідний React/TypeScript та HTML-вхід Vite у workspace тулу |
| `tools/<tool-name>/public/` | Вихідні файли простих статичних тулів; для Vite — додаткові статичні ресурси |
| `tools/<tool-name>/dist/` | Готовий вебінтерфейс після збірки; не зберігається в Git |
| `server.mjs` | Вибір тулу та видача його файлів |
| `scripts/copy-static.mjs` | Збірка простих статичних тулів |
| `test/` | Перевірки вибору тулу та HTTP-сервера |
| `.env.example` | Приклад локальних налаштувань |
| `Procfile` | Команда запуску на Heroku |

Тули організовані як npm workspaces. `npm run build` збирає **всі** тули, а `npm start` читає `COURSE_TOOL` **під час запуску**. Тому перемикання між уже зібраними тулами потребує лише зміни змінної й перезапуску процесу.
## Документація для розробки

Для роботи з OpenCode див. [посібник із налаштування та перевірки маршрутів](docs/OPENCODE_WORKFLOW.md).

| Файл | Призначення |
| --- | --- |
| [AGENTS.md](AGENTS.md) | Інструкції для агентів і правила роботи з репозиторієм |
| [PROJECT_CONTEXT.md](docs/PROJECT_CONTEXT.md) | Навчальна мета, аудиторія та контекст проєкту |
| [Комплексне ручне приймання](docs/MANUAL_TESTING.md) | Спільна практика для всіх тулів: один сценарій, запис і підсумкові спостереження |
| [Вимоги Neural Network Lab](tools/neural-network-lab/REQUIREMENTS.md) | Чотири поля UI, відповідність Desmos, нейромережа, інтеграція, критерії перевірки та відкриті питання |
| [План Neural Network Lab](tools/neural-network-lab/IMPLEMENTATION_PLAN.md) | Продуктові пакети /goal, залежності, три checkpoint-и, покриття вимог і відкриті блокери |
| [Синтаксичний профіль Neural Network Lab](tools/neural-network-lab/docs/SYNTAX.md) | Погоджений профіль O-02: запис формул, класи рядків і діагностики |
| [Результати E0](tools/neural-network-lab/E0_RESULTS.md) | Дослідницькі результати R1–R5, обмеження доказів і команди відтворення |
| [Промпт для Codex](docs/prompts/neural-network-lab-plan.md) | Створення плану реалізації без початку програмування |
| [Початок роботи на Linux](docs/CODEX_START.md) | Авторизація, клонування, підготовка та запуск Codex із промптом |

**Чинний обсяг Neural Network Lab:** спеціалізована частина D-17 поза обсягом за [рішенням користувача](tools/neural-network-lab/REQUIREMENTS.md#d17-scope). Відсутність Braille-валідації більше не блокує продукт. Актуальні можливості, зокрема файлове збереження, — у [README тулу](tools/neural-network-lab/README.md).

**Історична довідка ранніх етапів E0–E2** (статуси нижче описують ті етапи, не нинішні блокери):

Вимоги є робочою специфікацією; запропоновані рішення позначені окремо. E0 завершено як дослідження з відкритим Braille-блокером. Користувач підтвердив зовнішнє review E0.1 для `c58eed0`, E1.1 для `b81ab16`, E1.2 для `c9578a4`, E1.3 для `3784697`, E1.4 для `f7d98fb` та E1.5 для `98904ec`. Для E1.5 незалежно підтверджено 31 серверний/unit-тест, typecheck/build і 23 браузерні сценарії; [інспектор, навігація та межі доказів](tools/neural-network-lab/README.md#інспектор-і-навігація-e15). Refining E2.1 у `10864269f8fde420ef6ab1503dd9d25e146e3cca` пройшов зовнішнє review за повідомленням користувача; O-02 погоджено: [синтаксичний профіль](tools/neural-network-lab/docs/SYNTAX.md). [E2.2](tools/neural-network-lab/README.md#редактор-одного-виразу-e22) реалізує один редактор і пройшов зовнішнє review для `2569bb9f8082916879c24e980b838a9a6aafa5ec` за повідомленням користувача. [E2.3](tools/neural-network-lab/src/math/README.md) пройшов зовнішнє review для `146012160843038e31cee00e3dd32a0b500f76b2` за повідомленням користувача. [E2.4](tools/neural-network-lab/src/calculator/README.md) пройшов зовнішнє review за повідомленням користувача для `4580b585f279d1af0ae8edb5a9bb318b02c2ca0e`. [E2.5](tools/neural-network-lab/src/workers/README.md) пройшов зовнішнє review за повідомленням користувача для `130bfb673779257ddb253727e200ef83b30117ff` (latest pending, cancel, watchdog/recovery і stale rejection). [E2.6](tools/neural-network-lab/README.md#активації-e26) пройшов зовнішнє review за повідомленням користувача для бази `830484408b1b03451ba90aaf90205e9f374876d1`. [E2.7a](tools/neural-network-lab/README.md#явні-криві-e27a) пройшов зовнішнє review за повідомленням користувача для `ad80ec8a2d17ddf00060049e3635d793db36b1d8`. [E2.7b](tools/neural-network-lab/README.md#семплювання-й-геометрія-e27b) пройшов review для `6323fd491ca4970e96a99607ee8b39eef8591cef`; [E2.7c](tools/neural-network-lab/src/plot/README.md) пройшов зовнішнє review (`06905606f114a052e1f073b41ba795e8bc63bb62`); E2.8a реалізовано, очікує review; файлового збереження ще немає. E0.2–E0.5 й остаточний математичний стек залишаються відкритими.
## Локальний запуск

Потрібен **Node.js 24.x** із npm. Усі команди виконуються з кореня репозиторію.

```sh
git clone --branch plan/neural-network-lab https://github.com/TheGreatestProgrammerThatEverL1ved/courses-tools.git
cd courses-tools
npm ci
COURSE_TOOL=neural-network-lab PORT=3000 ./start-server.sh
```

Відкрий [localhost:3000](http://localhost:3000). Для зупинки натисни Ctrl+C. Сервер слухає всі мережеві інтерфейси, тому запускай його в довіреній мережі. Репозиторій приватний, тому для клонування потрібна авторизація GitHub.

Необов’язкові налаштування для наступних запусків без змінних у команді можна зберегти в `.env` (див. [`.env.example`](.env.example)):

```dotenv
COURSE_TOOL=neural-network-lab
PORT=3000
```

- `COURSE_TOOL` — назва папки тулу. Типове значення: `neural-network-lab`.
- `PORT` — порт локального сервера, типово `3000`. На Heroku він надається платформою.
- Змінні, задані середовищем запуску, мають пріоритет над `.env`. Сам файл `.env` не додається в Git.

Щоб переключитися на інший доданий тул, зміни тільки `COURSE_TOOL` і перезапусти `npm start`. Після редагування коду або додавання тулу знову запусти `./start-server.sh`: він перебудує всі workspace. Для ручного `npm start` спочатку потрібний `npm run build`. Невідома назва тулу чи відсутня збірка зупиняє запуск із поясненням.
## Запуск одним файлом

| Файл у корені репозиторію | Що запускає |
| --- | --- |
| [`start-server.sh`](start-server.sh) | Свіжа збірка всіх тулів і штатний основний сервер, типово `http://localhost:3000`. Вибір `COURSE_TOOL` та `PORT` через `.env`/середовище збережено. |
| [`start-harness.sh`](start-harness.sh) | Тестовий C1 harness Neural Network Lab із підготовленою демонстрацією та recorder, типово порт `4173`, доступний у LAN. Після готовності друкує фактичні URL, Git SHA та каталог записів. Відмова переліку LAN-інтерфейсів не зупиняє сервер. |

Потрібні встановлений Node.js 24.x і один раз підготовлені залежності через `npm ci`. Скрипти беруть Node 24 із PATH або з уже встановлених версій у `${NVM_DIR:-$HOME/.nvm}`. Після підготовки запуск і збірка працюють без доступу до npm registry: пакети повторно не завантажуються. Якщо залежності відсутні, виводиться вказівка виконати `npm ci`.

Після перезавантаження чи відновлення живлення достатньо запустити потрібний файл знову. Можна запускати його за абсолютним шляхом із будь-якої папки:

```sh
/home/olexandr/Lessons/courses-tools/start-server.sh
/home/olexandr/Lessons/courses-tools/start-harness.sh
```

Для звичайного клонування використовуйте шлях до своєї копії. Кожна команда запускає сервер у поточному терміналі; залиште термінал відкритим, для штатної зупинки натисніть Ctrl+C. Основний сервер і harness можна тримати у двох терміналах. Якщо порт зайнятий, зупиніть попередній власний процес або оберіть інший порт:

```sh
PORT=3001 ./start-server.sh
NNLAB_PHYSICAL_PORT=4174 ./start-harness.sh
```

Для harness також діють `NNLAB_PHYSICAL_HOST` (типово `0.0.0.0`), `NNLAB_PHYSICAL_SCENE` (типово `c1`, для P7 — `c2`) та `NNLAB_PHYSICAL_ARTIFACTS`. Користувацькі записи зберігаються поза Git і залишаються після зупинки/повторного запуску. [Приймання C1](tools/neural-network-lab/docs/C1_ACCEPTANCE.md) · [Приймання C2](tools/neural-network-lab/docs/C2_ACCEPTANCE.md). `0.0.0.0` є адресою прив’язки; у браузері відкрийте надруковану loopback або LAN-адресу. Якщо `networkInterfaces()` недоступний, локальний `http://127.0.0.1:<порт>` працює; LAN-IP знайдіть у налаштуваннях мережі ОС або `hostname -I`, виберіть адресу мережі спільної з другим пристроєм і відкрийте `http://<LAN-IP>:<порт>`. Для роботи з медіаресурсами потрібен localhost або HTTPS. Перелік інтерфейсів є лише підказкою, не умовою готовності сервера.

`start-server.sh` друкує Git HEAD після збірки й фактичний локальний URL після listen. У served HTML Neural Network Lab meta `nnlab-build` містить SHA збірки (суфікс `-dirty` означає незакомічені зміни checkout); у harness `physical-build` містить checkpoint SHA. Це дозволяє відрізнити свіжу збірку від старого процесу/вкладки. Після зупинки/перезапуску оновіть вкладку. Новий процес на вже зайнятому порту завершується з помилкою; не сприймайте відповідь старого сервера як успішний запуск.

Основний сервер не має автозбереження роботи. Перед закриттям вкладки або перезавантаженням експортуйте `.nnlab.json`, а після запуску імпортуйте його. Це окремо від файлів recorder, які harness зберігає після натискання «Зберегти».
## Додавання нового тулу

1. Створи `tools/my-tool/` і додай README та `public/index.html`. Використовуй малі латинські літери, цифри й дефіси в назві папки.
2. Додай у цю папку `package.json`:

```json
{
  "name": "@courses-tools/my-tool",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "build": "node ../../scripts/copy-static.mjs"
  }
}
```

3. Виконай `npm install`, щоб оновити спільний `package-lock.json`, потім `npm run build`.
4. Задай `COURSE_TOOL=my-tool` у `.env` і запусти `npm start`.
5. Додай тул у таблицю вище та збережи оновлений lockfile в Git.

Для інтерфейсу на TypeScript або з іншим збирачем задай власний build-скрипт і залежності у workspace. Контракт лишається одним: збірка створює `tools/<tool-name>/dist/index.html` та всі необхідні браузеру файли всередині `dist/`. Ресурси й Web Workers мають бути доступні від кореня сайту `/`. Сервер повертає 404 для відсутніх файлів і не підміняє їх HTML-сторінкою.

Під час одного запуску сервер видає лише обраний тул. Обчислення навчальних моделей виконуватимуться в браузері; сервер відповідає за доставку файлів.
## Ручне приймання

Для всіх тулів діє [один комплексний сценарій на обране середовище](docs/MANUAL_TESTING.md). Агент готує build та автоматизовані перевірки, користувач вільно пробує основні дії під запис і надає один підсумковий відгук. Інструкції запуску й recorder конкретного тулу — у його README; [Neural Network Lab](tools/neural-network-lab/README.md#comprehensive-manual-testing) уже має такий harness.

## Heroku

Потрібні Heroku CLI, авторизований обліковий запис і локальна копія репозиторію. Для нового застосунку на Cedar заміни `your-app-name` на свою унікальну назву:

```sh
heroku login
heroku create your-app-name --stack heroku-24
heroku buildpacks:set heroku/nodejs --app your-app-name
heroku config:set COURSE_TOOL=neural-network-lab --app your-app-name
git push heroku main
heroku ps:scale web=1:basic --app your-app-name
heroku open --app your-app-name
```

Heroku встановлює залежності, запускає кореневий `npm run build` і стартує сервер за `Procfile`. Basic — платний тариф; активні студентські кредити можуть покривати його вартість. Актуальні умови — на [сторінці тарифів](https://www.heroku.com/pricing/).

Якщо Heroku-застосунок уже існує, замість `heroku create` прив'яжи його до локального репозиторію:

```sh
heroku git:remote --app your-app-name
```

На Heroku змінна задається через **Settings → Config Vars**, а не через файл `.env`. `PORT` вручну задавати не потрібно.

Після додавання та розгортання іншого тулу для перемикання достатньо:

```sh
heroku config:set COURSE_TOOL=my-tool --app your-app-name
```

Зміна Config Var перезапускає застосунок. Повторний deploy для вибору вже зібраного тулу не потрібен. Перезавантаж сторінку браузера, щоб відкрити новий тул; уже відкрита вкладка сама не переключиться.

Довідка: [Node.js на Heroku](https://devcenter.heroku.com/articles/deploying-nodejs), [збірка](https://devcenter.heroku.com/articles/nodejs-classic-buildpack-builds), [Config Vars](https://devcenter.heroku.com/articles/config-vars).
## Перевірка

```sh
npm test
```

`npm test` запускає серверні перевірки (`npm run test:server`) та unit-тести workspace. Серверні тести перевіряють вибір уже зібраних тимчасових тулів, ресурси, помилки конфігурації й межі доступу до файлів. Браузерні тести запускаються окремо після збірки:

```sh
npm run typecheck -w @courses-tools/neural-network-lab
npm run build
npm run test:browser -w @courses-tools/neural-network-lab
```

Browser smoke використовує production `dist/` і наявний `createToolServer`. Потрібен Chrome/Chromium; шлях і точні команди розробки/unit/browser наведено в [README тулу](tools/neural-network-lab/README.md#запуск-і-розробка). Команди E0 залишаються окремими.
