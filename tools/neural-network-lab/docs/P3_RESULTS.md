# Результати package/P3

**Поточне продовження від 2683c8f:** LAN-fix і розширений C1 harness перевірено; фізичні записи ще очікуються в цьому самому goal. Перший розділ нижче зберігає історичний стан передачі 2683c8f; актуальні докази продовження — наприкінці.

E5.1–E5.6 реалізовано в окремому worktree `courses-tools-p3`, гілка `feat/neural-network-lab-p3`, від reviewed бази **`c3e30d8f635277837d8d873d5ee3ab4e7d3fc8ff`**. Функціональні P3 перевірки пройшли; **останній повний browser gate не green через native Chrome renderer crash**. Це суттєва межа передачі на review, а не прихований pass. [Комплексний C1](C1_ACCEPTANCE.md) підготовлено до запуску після review; фізичний сеанс у цьому goal не запитувався.

Основний worktree `plan/neural-network-lab` на `7240cf46480ad9c0de25441324150c4fd9141df5`, користувацький JSON, reviewer ZIP та reviewed worktree P2 не змінювалися. [Адресний аналіз reviewer P1 архіву](P1_RESULTS.md#reviewer-gate-e3ed1fe) завершено одноразово; невідома причина його timeout-ів лишається невідомою.
## Реалізований контракт

- [Продуктовий формат v1](FILE_FORMAT.md) переносить наявний E1–E4 document: items/order/folders/notes, sources і математичні чернетки, styles/labels/visibility, slider settings, viewport, network IDs/параметри/активації/inputs/slice, явні live/missing bindings, selection/workspace, назву/documentId і PNG bytes/hash. Прийняті RandomSettings стали canonical document; незавершені UI-поля окремі. Restore зберігає actual weights/biases без нового draw. Frames/jobs/cache/URLs/history/theme у файл не потрапляють.
- Strict structure/ID/reference/version/capability validation, SHA-256/decode та candidate CE/forward виконуються короткоживучим persistence Worker. Структурна помилка відрізняється від локальної math diagnostic. Послідовний чистий migration engine перевірено синтетичними 1→2→3 fixtures; production має лише першу v1, без вигаданої історичної сумісності.
- Справжній named browser download/file picker і dirty-dialog export/replace/cancel. Export захоплює одну coherent snapshot і не підтверджує replace; пізніші правки залишаються dirty. Savepoint keyed by store переживає remount UI та містить primitive identity stamps через WeakMap, не утримуючи старі resource bytes.
- `store.replaceWork` перевіряє весь кандидат до однієї публікації document/resources/workspace/selection/work metadata, збільшує epoch, припиняє transaction і очищує history. Request IDs/generation відкидають late/duplicate/cancel/dispose callbacks. Старі interactive/fit jobs використовують штатний epoch fence.
- Новий epoch перемонтовує editors/parameter controls з унікальними keys. Native MathLive має новий initial baseline; local numeric drafts очищуються. Epoch guards охоплюють source saves, selection, multi-paste та Ctrl+Enter; range updates вимагають owned pointer/keyboard transaction. Resource URLs/decoded handles мають окремий lifecycle.
## Середовище й перевірки

Node **24.22.2**, Chrome **156.0.8078.79** (`/opt/google/chrome/chrome`), Linux Mint **22.1 Xia**, kernel **7.0.0-42-generic**, x86_64; AMD Ryzen 9 **3900X**, 12 cores / **24 logical CPUs**, RAM **67 357 429 760 bytes**, `availableParallelism=24`. Штатний runner допускав **23** одночасні test-file processes; для завершальних прогонів явно задано **4**, підтверджено PID/PPID. Це авторський стенд, не погоджений навчальний пристрій O-04.

Команди з кореня worktree, Node24 у PATH:

```sh
export PATH=/home/olexandr/.nvm/versions/node/v24.22.2/bin:$PATH
npm ci
npm test
npm run build
npm run test:browser -w @courses-tools/neural-network-lab
npm run test:manual -w @courses-tools/neural-network-lab
cd tools/neural-network-lab
node --test --test-concurrency=4 test/browser/*.check.mjs
```

| Перевірка | Фактичний результат / межа |
| --- | --- |
| `npm ci` | Pinned залежності встановлено; нових dependencies немає |
| `npm test` | **4 server + 487 unit/integration**, pass; останні UI fences перевірено browser gate, останній leave ownership guard — додатково wheel subset **22/22** |
| P3 unit/client | 9/9: independent v1 fixture, canonical roundtrip, invalid drafts/missing bindings, schema/network/slider negatives, resource errors/cancel/close, synthetic migrations, latest-only/late/dispose/watchdog, dirty/remount, atomic epoch/history/gesture. Посилений atomic assertion перевіряє рівно одну coherent publication всіх імпортованих полів; persistence subset 7/7 |
| `npm run build` після фінальних source guards | Pass: три typecheck-конфігурації й production build. Чинні JSXGraph direct-eval/chunk-size warnings збережено |
| P3 browser | **7 leaf + parent = 8/8** у фінальному gate: mixed download→clean context→import→independent structure/numbers/styles/IDs→edit→second roundtrip; dirty/cancel/unknown JSON; PNG; accepted random settings/actual parameters; held validation/edit/cancel/stale/gesture; production bundle; same-ID native undo/drafts/old editor actions |
| Незалежні числові UI oracles | Teaching output при x=2: 0.9866142981514305, після x=4: 0.006692545022057739; calculator point (2,4), після edit/export/import — (3,9). IDs/styles/network/workspace/selection звірено з підготовленою snapshot |
| Visual QA | Переглянуто light desktop і dark 390×844 після roundtrip; немає horizontal page overflow чи дубля пульта після epoch. Контраст/focus/keyboard/browser regressions лишаються у повному наборі |
| C1 recorder | `test:manual` **3/3**, 12.413 с після фінальних guards; bounded retention/server/save recovery/timer |

Чистий browser context на тому самому ПК — **не інший фізичний комп'ютер**, E11.2 цим не закрито. Незмінені числові докази reviewed P2 використовуються в їхньому обсязі; весь E0/R5 повторно не запускався. Assertions, timeouts, sampling/wire/source budgets і production preview B не послаблено.
## Повні browser gates та виправлення

| Прогін | Паралельність | Результат | Первинні симптоми й межі |
| --- | --- | --- | --- |
| №1 | штатна | 258 pass / 9 fail / 0 cancelled; 267 results, 115.318 с | 2 subscription fixtures, 2 tab-order fixtures, 1 delayed-worker callback count; 4 parent summaries. Fixtures узгоджено з новими file owners/controls, teardown/focus assertions збережено |
| №2 | штатна | 259 pass / 9 fail / 0 cancelled; 268 results, 115.723 с | 4 keyboard-fixture startup waits без доведеної причини; P3 assertion читав non-enumerable legacy view після structured clone; touch/wheel guard помилково покладався лише на CSS hover. Три parent summaries |
| №3 | штатна; паралельно окремі build/recorder | 243 pass / 25 fail / 1 cancelled; 269 results, 177.489 с | 90-секундний parent g і target-closed каскад; pong/readiness timeout, sampling budget-exhausted, watchdog, pending/focus/geometry assertions. Єдина причина всіх відмов не встановлена. P3 8/8 |
| №4 | 4, без інших checks | 267 pass / 2 fail / 0 cancelled; 203.157 с | Одна первинна native-undo baseline regression та parent |
| №5 | 4, після undo fix | **269/269**, 203.352 с | Повний green до останнього посилення old-editor multi-paste/Ctrl+Enter epoch fences; fit/math/navigation/resource код між №5 та №6 не змінювався |
| №6, останній | 4, після фінальних editor fences | **267 pass / 2 fail / 0 cancelled**, 269 results, 199.042 с | `Target crashed` у g duplicate/cancel/retry/dispose/remount, `curve-fit-session.check.mjs:187`; друга відмова — parent. Усі P3 та решта сценаріїв pass. Цей gate **failed**, не замінений №5 |

Виправлені конкретні інтеграційні дефекти:

- Стабільні слоти dirty/status файлової панелі запобігають зсуву площини під час gesture. Physical mouse coordinates + current hit-test враховують втрату CSS hover після заміни SVG; pointerout/mouseleave оновлюють координати до синхронно queued wheel. Окремий unit-контрприклад і реальні outside/touch сценарії пройшли; 180 ms і B незмінні.
- Same-ID import знайшов дубль keys сусідніх NetworkControls/ParameterInspector, який залишав старий пульт із draft `1e-`; keys унікальні, regression вимагає рівно один пульт і нові drafts/history.
- `resetUndo()` у pinned MathLive 0.110.0 очищав stack без initial baseline: перший paste ставав нескасовуваним. Зайвий виклик прибрано; новий editor отримує baseline штатним `value` setter. Перевірено відсутність old undo/redo, undo першого paste та old input/multi-paste/Ctrl+Enter на межі epoch→React commit.

Дві діагностичні fixture-помилки не називаються продуктовими дефектами: click по unfocused MathLive не створив edit; mouse click «Замінити» під час held range capture взагалі не збільшував epoch. Останній сценарій тепер використовує реальну keyboard confirmation, вимагає epoch increment і перевіряє old pointer tail, збережений input=2 та порожню history. Первинне 6.3 не було доказом stale запису в уже імпортований документ. Вузькі pass не видаються за успішний повний gate.

Для №6 systemd зафіксував **Chrome renderer SIGSEGV**, PID **179387**, 03.11.2026 **17:08:21 UTC**; native stack має `chrome+0x350a6e8`, точна причина не встановлена. Build ID **1499b1a70ea5cd542ef34bd30fd1fd9a40173c3a**. Це окремий native failure; однаковий Build ID з історичним browser не доводить однакової причини. Новий mathematical/data-loss/lifecycle дефект P3 цим не доведено, але стабільний full gate для фінального стану не заявляється. Повторів до pass після цього crash немає.

Логи невдалих повних gates, №5 green, checksum manifest і native evidence збережено **поза Git** у `/home/olexandr/.local/share/courses-tools/nnlab-p3-failures-20261103/`. Підкаталог `native-crash-179387` містить coredump info, compressed core **22 333 432 bytes**, SHA-256 **abd49effaaca56311422f30ada8e3e526e583adf828019d5c44ec41d695ab797**, compressed Chrome ELF та worktree patch від reviewed бази. Source snapshots перших чотирьох прогонів не захоплювалися; вони не оголошуються самодостатніми checkout. Raw logs/core/ZIP у коміти не входять.
## Ресурсний замір і lifecycle

Власний fixture — PNG 2×2, **75 bytes**. Реальний Worker також виконав один bounded decode→export→import для deterministic noisy PNG 768×768: **2 030 257 raw bytes**, **2 712 625 bytes** переносного файла, **1197.7 ms**, SHA-256 **4e9f61d0e4be76d04579a0d12eea0aeeaa783250ae0b47a12448b8c8017c880f**. Створено/закрито **3/3 ImageBitmap**; imported hash/bytes точні. URL lease став недоступним після epoch; harness cleanup підтвердив browser disconnected, обидва servers closed, errors=[].

Логічний шлях включає base64 record/structured clone, decoded Uint8Array/Blob, JSON/export Blob та imported Blob; це **не zero-copy** і не точний облік усіх native allocations. Sum RSS Chrome descendants цього P3 test з 50 ms sampling: before **1 733 623 808**, observed max **1 903 345 664**, after **1 794 875 392 bytes**. Shared pages враховані у кожному процесі; це не гарантований peak, не окремий Worker/main/decoder heap і не доказ відсутності всіх memory leaks. Explicit handles/URLs/Workers мають окремі cleanup assertions. Near-limit/20-cycle/навчальний пристрій належать E11.7/O-04, не закриті цим заміром.
## C1 і передача

`NNLAB_PHYSICAL_PORT=0 npm run manual -w @courses-tools/neural-network-lab` реально зібрав і запустив harness. Останній smoke використав власний тимчасовий каталог reports і адресу `http://127.0.0.1:37307`: підготовлена **до Start** мережа не замінилася службовою точкою; start→input edit→stop→download містив comprehensive-v1, initial/final demonstration, final input=2 та не містив token. Це automation, **не physical evidence**. Власний сервер штатно зупинено, порт звільнено; користувацький каталог записів не змінювався. [C1_ACCEPTANCE](C1_ACCEPTANCE.md) дає одну вільну сцену/один report на середовище: mouse/trackpad разом, touchscreen окремо, без повтору успішних старих записів.

Production B, E2.9i/E2.9, G1/G2 no-go, PERF/O-04 та інші непокриті вимоги зберігають статус. Cloud, локальна бібліотека, image placement E8.1, training/backpropagation, P4+ не реалізовані. Native crash/full-gate limitation відкрита й не записується як дрібний deferred refinement. Перед commit перевірено staged diff, **725** локальних Markdown links/anchors без помилок і `git diff --check`; SHA та push status наведено у фінальній передачі без самопосилального commit. Після push — review користувача, без автоматичного P4, merge чи deployment.

## Продовження P3/C1 від 2683c8f: незалежний review

Reviewer ZIP `courses-tools-p3-review-2683c8f.zip`: **31 227 bytes**, SHA-256 **89bc8faf15c2cfbce880ef3fbd68bfd92a07d502e2374e617aa5cf188abe2b8e**. Усі **7** manifest entries звірено за byte length/SHA-256. 240 source/test/config/fixture files збігаються з GitHub SHA за reviewer evidence; 487 unit/integration + 4 server і build/typecheck — pass. Послідовні g/network/persistence/wheel-outside: **28 pass / 2 fail / 0 cancelled**, 30 results. Первинна відмова — OS RSS sampler `execFileSync(ps)`, exit1, `fatal library error, lookup self`; друга — parent P3. Та сама команда падає без застосунку. Це instrumentation failure, не renderer crash і не доказ пошкодженого ресурсу.

Окремий real Worker probe без RSS: **2 030 257 raw bytes**, точні hash/bytes, decoded handles **3/3**, file **2 708 255 bytes**, 861.5 ms; інша snapshot пояснює інший розмір JSON. g — **11/11**, включно з колишнім crash-сценарієм. Невідтворення не закриває авторський SIGSEGV чи останній failed gate.

Відтворено origin-блокер: non-local HTTP має `isSecureContext=false`, `randomUUID/subtle=undefined`, `getRandomValues=function`; App не монтувався (`crypto.randomUUID is not a function`). Localhost control тієї самої збірки монтувався. Середовище reviewer: Node24.22.1, Chrome for Testing headless shell156.0.8078.79, Linux x86_64, 8 available CPUs / cgroup RAM8GiB. Це browser-origin reproduction, не фізичне C1.

Висновки reviewer перенесено сюди; після завершення аналізу тимчасові reviewer ZIP P1/P3 видалено за прямим дорученням користувача. Користувацькі фізичні записи та історичні native evidence archives зберігаються.

### Перевірена реалізація LAN/C1

Усі UUID callsites переведено на `src/ids.ts`: native randomUUID або UUIDv4 через getRandomValues; import не переписує IDs. `origins.check.mjs` використовує справжній network interface HTTP-origin **192.168.0.135**, без crypto mocks/routing чи treating-insecure-as-secure flags: startup, math/folder/note/duplicate, 2×2 network resize, metadata, export→clean import→edit зі stable IDs; PNG capability error без зміни live work і secure-localhost PNG roundtrip. Цільовий origins+persistence gate — **11/11**, 54.377 с.

OS RSS sampler тепер opt-in `NNLAB_RESOURCE_RSS=1`; його unavailable/error є окремим instrumentation result і не перешкоджає реальному resource Worker job. Functional byte/hash/decode/close assertions збережені. Нові unit перевіряють відмову інструмента до/під час job та збереження первинної помилки самого job; default full gate не запускає RSS measurement.

До фізичного C1 додано [постійну демонстрацію](../test/fixtures/persistence/c1-demonstration.nnlab.json), автоматичне відкриття через штатний file input/Worker та bounded canonical content trace, input/change values/filenames. Повний content calculator/network/styles/random settings зберігається при зміні; viewport/selection/workspace/history — у states. Canonical trace відділяє однаковий content у новому epoch, має 4000 entries / 8 388 608 UTF-16 units, explicit dropped/incomplete; старі events/states/128 MiB budgets збережені. Сервер приймає старі reports без цього optional extension. Проміжні file/parameter/history можна перевірити незалежно, без припущення про кожний намір користувача.

`npm test`: **4 server + 492 unit/integration**, pass (15.074 с unit); `npm run build`: pass з усіма трьома typecheck configurations. `test:manual`: **4/4**, 29.451 с; останній сценарій на реальному insecure LAN перевіряє підготовлену сцену до Start, незалежні h/y/curve/point, export/edit/cancel/import/epoch/slider undo, canonical trace та server save без token. Це automation з явною позначкою, не фізичне приймання. Дві проміжні typecheck відмови виправлено до build: декларація helper mjs (helper переведено в TS) і literal default type canonicalRecorder (явний number); assertions не послаблено.

Середовище 04.11.2026: Node **24.22.2**, installed Chrome **157.0.8103.38** (браузер оновився від попереднього 156), Mint22.1 Xia / Linux7.0.0-42-generic x64, Ryzen9 3900X 12-core / 24 logical CPUs, RAM67 357 429 760 bytes, availableParallelism=24. Результати Chrome157 не є діагнозом/виправленням старого SIGSEGV156. Фінальний повний browser gate запускається на готовому коді з concurrency=4, після завершення build/unit/recorder jobs, без RSS measurement.


Фінальний повний прогін продовження: **272/272**, 0 fail/cancelled/skipped, **247.474 с**, Chrome157.0.8103.38. Команда з каталогу тулу: `NNLAB_ARTIFACTS=/tmp/nnlab-p3-c1-gate node --test --test-concurrency=4 test/browser/*.check.mjs`, Node24 у PATH. Усі попередні build/unit/recorder jobs завершилися до запуску; RSS opt-in вимкнений. Це один завершальний повний gate після LAN/harness змін, без повторів до pass. Нового Target crashed не було; старий SIGSEGV156 і його невідома причина не закриті green на іншій версії браузера. Тимчасові logs/artifacts цього продовження збережено поза Git перед очищенням, а runtime/harness перед фізичним сеансом фіксується окремим логічним комітом.

## Фізичний C1: Mouse, 04.11.2026, checkpoint 9876c39

Користувач надав `1793780274736-b2453c94.json`: **18 166 204 bytes**, SHA-256 **a3e1a5003ba8e4af9a8a5f7aa75800a979255d3791071cfea5e76a9b8bbe229e**. Оригінал збережено поза Git у `~/.local/share/courses-tools/nnlab-e29i-sessions/`; незалежний аналіз — у `~/.local/share/courses-tools/nnlab-p3-c1-20261104/analysis-1793780274736-b2453c94.json`. Provenance: користувач сам надав ім’я після фізичного сеансу; `isTrusted` не використовується як доказ фізичності.

`nnlab-physical-v1` / `comprehensive-v1`, build **9876c39f4f381fd86e1b538101a86a729fc1bcdc**, Computer 1, Mouse / G502 Hero. UA Chrome157 Linux x86_64, screen1920×1080, window1920×953, DPR1, zoom100%, maxTouchPoints0. Запис 08:02:09.840–08:07:09.843 UTC, 300.002 с за performance timestamps, штатна зупинка time-limit. **3341 events, 415 states, 148 canonical entries / 710150 UTF-16 units; dropped=0**. Часові послідовності монотонні, фінальна транзакція закрита, token у report відсутній. Сам report не містить origin/isSecureContext: LAN capability підтверджене окремим автоматизованим smoke того самого checkpoint, а не цим полем фізичного запису.

Незалежний розрахунок Python (без імпорту production math) підтвердив початковий документ, ідентичний C1 fixture: hidden `3,1`, outputs `6,3`, точки A=(2,4), z=(2,3), y1=(2,6), y2=(2,3); похибка чисел нульова. Фінальна створена користувачем мережа `1–2–1` при x=0 дає y=1, маркер (0,1) точний; A=(2,4) збережена. Попередні linked-рядки після створення нових мереж мають missing-source за контрактом; це не арифметична помилка.

Траса містить **27 транзакцій**: 26 завершених змін з одним Undo кожна та один no-op без нового Undo. З них 12 числових і 15 viewport-груп (6 pan + 9 wheel; один pan без руху). Незалежна перевірка кінцевих bounds має максимальну похибку **1.4210854715202004e-14**. Pan використовує цілий renderer extent, wheel anchor — дробовий DOM rect. Подія wheel, що одночасно закриває старий burst і починає новий, віднесена до нового transaction begin; подвійного підрахунку немає. Натискання Undo/Redo, lock, Escape/pointercancel у цьому записі не доведені.

Export виконано на 268.546 с; після нього змінено мережу. File input на 287.049 с містить `Комплексна демонстрація C1.nnlab.json`, 7905 bytes, application/json. Replace на 290.018 с → commit на 290.021 с: canonical content **точно збігається зі станом на Export**, viewport та IDs/стилі/налаштування відновлено; epoch=2, revisions/history=0, dirty=false. Решта приблизно 10 с не змінює content. Оригінальні байти завантаженого файла не прикладені: доведено логічний roundtrip, не hash byte-for-byte. Dirty Cancel, invalid import, activation change, independent copy і конкурентне редагування під validation фізично не доведені; їхні автоматизовані докази зберігаються окремо.

103 DOM-спостереження мережі узгоджуються з незалежним forward. У 24 проміжних store callbacks DOM ще містить попередній React render при вже новій моделі. Recorder не має accepted publication IDs, тому ці спостереження **не доводять stale defect і не доводять accepted-frame atomicity**. Кінцеві значення перевірено; adversarial Worker тести P2 залишаються окремим доказом.

**C1 не прийнято.** Користувач відзначив нормальну на вигляд роботу, але повідомив блокувальну незручність UI, що заважає провести тест: надлишкові тексти/меню, неясний зв’язок рядків із графіком, окреме створення мережі поза архітектурою, відсутність згортання пульта та масштабування великих схем. Також замовлено посібник усієї фактично реалізованої функціональності в репозиторії. Ці правки виконуються всередині поточного P3/C1, не відкладені як дрібний refinement. Подальший фізичний сеанс потрібний через суттєву зміну взаємодій і цей відгук; успішні старі фізичні докази не анулюються.

### UX refinement за цим фізичним відгуком

Уточнення вимоги збережено біля UI-01 у [REQUIREMENTS](../REQUIREMENTS.md#вигляд-і-чотири-поля). Рядки показують формулу/потрібне число, кольоровий toggle видимості й компактну клавіатуру; «⋯» містить дії, папку та розгорнуту linked-формулу. Ціль стилів підписана формулою й номером рядка. Пульт має окремі згортані розділи; створення довільної підтримуваної моделі та resize — в єдиній «Архітектурі», пресети — у вкладеній явній дії нової мережі зі збереженням старих bindings. Модальний інспектор показує редактор без зайвого вкладеного disclosure. [Посібник](USER_GUIDE.md) охоплює поточні формули, списки, стилі, gestures/history, мережу/зв’язування та файли з фактичними межами.

Вписування схеми застосовує незалежні пороги >3 hidden за шириною та >4 neurons у будь-якому шарі за висотою, з пропорційним масштабом і перемикачем 1:1. На checkpoint `076d28b` це було робочим трактуванням заданих порогів, явно позначеним біля UI-01 до відповіді користувача; x/y/h збережено. Подальше уточнення інтерактивної навігації описано нижче. Boundary-перевірка включає рівно 3 hidden/4 neurons, кожний поріг окремо, inputs/outputs >4 та обидва разом, keyboard selection і відсутність документних змін від масштабу.

Проміжний targeted gate виявив, що native MathLive touch toggles 60×60 займали центр вузької порожньої формули: повторний center tap натискав toggle замість поля. Візуальний native context-menu toggle приховано через документований CSS part; саме context menu доступне через right-click/long press/клавіатуру ([офіційна довідка](https://mathlive.io/mathfield/guides/menu/)). Обидва keyboard toggles збережено, native має 44×44 touch target. Тести меню/Tab оновлені до реальних нових дій, без автоматичного розгортання застосунку. Помилку очікуваного кольору нового тесту виправлено до фактичного fixture #b36b00, а не зміною fixture.

Перший повний UX browser gate: **266 pass / 11 fail / 0 cancelled, 277 results, 161.592 с**. Шість leaf-відмов: два старі empty-modal focus шляхи через зайвий summary, старий theme selector видаленого hint, narrow pan і два outside-wheel сценарії. Native crash не було. Виявлено реальну регресію компактного UI: interactive waiting прибирає current calculation, а тимчасовий row-result збільшував висоту рядка на 22 px та рухав площину під жестом. Арифметику/rollback не змінювали: попередній accepted результат використовується лише для стабільного місця, під waiting він прихований; поточний global status лишається явним. Cache живе в epoch-keyed CalculatorList і не переноситься до іншої роботи. Спершу перевірка лише row kind була недостатньою саме через відсутню calculation; новий held-Worker regression відтворив зсув до виправлення.

Після виправлення **32/32 targeted** (28.788 с): compact UI з pending-layout regression, modal/focus, theme contrast, реальний outside scroll/re-entry та wheel Undo/Redo. Старі bounds/history/accepted assertions не послаблено. Full gate повторюється через конкретні виправлені відмови й доданий regression, не як спроба приховати попередній результат. Logs обох етапів збережено поза Git.

Фінальний gate після UX/lifecycle виправлень: **278/278**, 0 fail/cancelled/skipped, **160.852 с**, `node --test --test-concurrency=4 test/browser/*.check.mjs`, Node24.22.2 / Chrome157.0.8103.38. Unit/server повторено на фінальному коді: **492 + 4 pass** (7.127 с unit), recorder **4/4** (15.121 с), build/typecheck pass. До full gate ці jobs завершено; RSS sampling не ввімкнений. Нового native crash не було; історичний Chrome156 SIGSEGV лишається відкритим. `~/.local/share/courses-tools/nnlab-p3-c1-20261104/ux/` містить logs, structured browser evidence, візуальні captures й manifest SHA-256; попередні failed logs не замінені фінальними. Звірено 15 старих фізичних JSON та отриманий C1 за byte length/hash — без змін. Runtime checkpoint фіксується перед наступним фізичним записом; автоматизація не приймає зручність від імені користувача.

## Інтерактивна камера схеми після 076d28b

Користувач уточнив, що «масштабування» означає wheel zoom-in/zoom-out та mouse pan, як на графіку; вписування саме по собі не виконує доручення. Також підтверджено доступний touchscreen. Попередній checkpoint `076d28bafd2971371ad17654516159164cdc44db` залишається перевіреним етапом компактного UI, а уточнена поведінка виконується в цьому самому P3/C1.

`NetworkViewport` має окрему локальну SVG-камеру: коліщатко масштабує навколо курсора, drag мишею рухає схему, кнопки +/− працюють навколо центра, «Вписати» та 1:1 повертають відомий вид. Стрілки/Shift, +/−, Home доступні клавіатурою; offscreen об’єкт у клавіатурному фокусі повертається в поле зору. Tap обирає нейрон/зв’язок, drag не змінює вибір. На touchscreen є pan, pinch із рухом центра та перехід 2→1; третій палець, Escape, blur або resize скасовують активний drag. Нова мережа/epoch від’єднує попередні callbacks і починає нову камеру. Масштаб має finite guards і межі 1/256–16; це межі UI-камери, не зміна математичних sampling/source limits.

Камера не змінює graph viewport, model/source, dirty, history або файл і не запускає математичний Worker. Початкове вписування за порогами лишається зручністю огляду, ручна навігація доступна для всіх розмірів. [Посібник](USER_GUIDE.md#створення-та-будова-нейромережі) описує фактичні жести та розділяє дві області навігації.

Native browser checks порівнюють zoom із незалежним affine очікуванням, перевіряють cursor anchor, точний pan, tap проти drag, Escape/blur/fresh gesture, клавіатуру, actual file replace та відсутність store/history/Worker змін. Native CDP touch перевіряє pinch+pan, третій палець, touchCancel і новий жест; це automation, не фізичний touchscreen. Перший touch test виявив неправильне скасування при передаванні implicit capture від SVG-нейрона до host: `lostpointercapture` дочірнього елемента тепер не вважається втратою capture самого host. Старий тест вибору прихованого clipping-ом нейрона відкриває його штатною дією «Вписати», без force click. Числовий fit oracle виправлено з округленого clientHeight=101 на фактичний DOM extent=100.546875; camera=0.2513671875 була правильною, assertion не є продуктним дефектом.

Цільовий gate після цих уточнень — **19/19**, 13.847 с (network navigation, compact UI і P2). `npm test`: **4 server + 494 unit/integration**, pass, 7.376 с unit; нові 2 camera tests мають незалежні очікувані anchor/clamp значення та invalid/nonfinite guards. Build/typecheck pass. Recorder **4/4**, 16.585 с: його optional diagram state містить rect, scale/translation, natural extent, dragging і фактичну SVG matrix. Пасивний MutationObserver з чинним bounded state budget фіксує зміни transform; events розрізняють overDiagram/capture і зберігають +/−/Home. Математичний canonical trace не змінює семантики; старі фізичні reports приймаються. LAN recorder test реально zoom-ить схему й підтверджує scale/matrix=2 у збереженому report без token, потім штатний file/epoch reset. Фізичне приймання цих нових жестів ще потрібне.

Фінальний повний gate інтерактивної камери: **283/283**, 0 fail/cancelled/skipped, **167.453 с**, concurrency=4, Node24.22.2 / Chrome157.0.8103.38. Перед ним завершено build/unit/recorder jobs; RSS вимкнений. Додатково перевірено blur rollback і наступний fresh mouse gesture. Нового native crash не було; старий Chrome156 SIGSEGV не закрито. Цільові відмови, виправлення, підсумкові logs, browser evidence та captures збережено поза Git у `~/.local/share/courses-tools/nnlab-p3-c1-20261104/network-navigation/`. Наступний runtime checkpoint має містити саме ці код і recorder до фізичного desktop/touchscreen C1; автоматизовані жести не є фізичним прийманням.
## Фізичний C1 після merge в plan/neural-network-lab

Нове доручення продовжує приймання після merge PR #5. Основний checkout оновлено fast-forward з локального `7240cf46480ad9c0de25441324150c4fd9141df5` до початкового remote HEAD **79cdd469dbc6eccbcee3ad30497ccf16fb7f8006**. Перевірка ancestry підтвердила `aa8cbc2f255d57e8bc6a9270282bbb12567ea172`; Git tree обох SHA однаковий — `86a14cefebdd20ebc54c5395eb7620330fcef31c`. Тому наведені вище 283 browser, 494 unit +4 server та незалежні числові докази застосовні до незмінених source/tests, а сам merge не є причиною повторювати full gate. Чинні вказівки AGENTS/плану/C1 переведено на роботу й звичайний push безпосередньо в `plan/neural-network-lab`, review за SHA та diff. Наявні гілки й worktree збережено; `main` і deployment не змінюються.

Початкова інвентаризація `~/.local/share/courses-tools/nnlab-e29i-sessions/` містить **15 JSON**: reports із build `79cdd46` або `aa8cbc2` відсутні. Перелік, metadata, byte lengths і SHA-256 збережено поза Git у `~/.local/share/courses-tools/nnlab-c1-plan-20261104/physical-inventory-initial.json`. Кореневий незакомічений `nnlab-comprehensive-1793642880505.json` залишено на місці, його позарепозиторна копія byte-identical (SHA-256 `840d14767b365cbd18f48772a9592bbd3cd4cdc6e09212a80b2921157c5134ae`); локальне Git exclude запобігає випадковому включенню raw до commit. Старі докази не видалені й не запитуються повторно.

**C1 відкрито:** після оновлення UI та інтерактивної камери ще немає фізичних desktop/touchscreen reports. Пріоритети — ергономіка, вибір після pan/zoom і справжній touchscreen pinch; додатково dirty Cancel, activation change, independent copy та graph Undo/Redo/lock/rollback у тому самому вільному сценарії. Числа й логічний roundtrip першого C1 повторно використовуються в доведеному обсязі. S4 active lock-cancel та покадровий preview мають свої попередні межі; автоматизоване покриття не називається фізичним. Фактичний build/Worker/recorder/LAN перевірено на runtime checkpoint нижче; кінцевий висновок залежить від фізичних даних.
### Runtime checkpoint 52d7ea5

На **52d7ea5cec3992bfebe399e6f16e08d62fab6e39** в основному checkout виконано свіжий `npm run build`: усі три typecheck конфігурації й Vite pass, відомі JSXGraph eval/chunk warnings збережені. `npm run test:manual -w @courses-tools/neural-network-lab` — **4/4**, 17.784 с. Повний gate не повторювався: runtime/app/tests ідентичні перевіреним `aa8cbc2`, змінено лише документацію.

Стару власну службу `nnlab-c1-p3.service` з worktree P3 зупинено. Власна `nnlab-c1-plan.service` запускає harness з `/home/olexandr/Lessons/courses-tools/tools/neural-network-lab`, bind `0.0.0.0:4173`; поточна LAN-адреса **http://192.168.0.135:4173** звірена з route/interface. На 1366×900 і 390×844 фактично відданий meta build дорівнює повному SHA checkpoint, `isSecureContext=false`, App відкрив C1 через справжній persistence Worker і створив compute Worker. Сцена має виходи 6 і 3, закриті початкові меню, немає page overflow чи pageerror. Fixture SHA-256 залишився `077a9d565fdcce710635d8b6f033eee7e201fba35c801682f47ba5070654d96c`.

Фактичний POST/save цієї служби перевірено окремим **автоматизованим**, явно позначеним NOT PHYSICAL сеансом. `1793796407173-fdb07668.json`: **92 888 bytes**, SHA-256 `cf1e4f0b40971d65f7d6e6a116afcf96ebfac5d32a4acb470e962c9f076f5a3d`, build checkpoint, reason=operator, dropped events/states/canonical=0, token відсутній, canonicalUnits=4570 звірено як UTF-16. Власний automation report перенесено з каталогу фізичних записів до `~/.local/share/courses-tools/nnlab-c1-plan-20261104/automation/`; він не зараховується як desktop C1.

Незалежна перевірка цього automation report без production math підтвердила forward 6/3 та незмінність документа, graph viewport і history під zoom схеми. Для cursor anchor (169.0625,86) wheel −600 дав очікувані camera `(scale=2,x=−169.0625,y=−86)` і SVG matrix. Безпосередній event.afterDispatch ще мав scale=1, а наступний post-render transform state — scale=2: для аналізу фізичних записів потрібна відповідна ділянка таймлайна, а не припущення про синхронний React render.

`runtime-readiness.json`, `automation-analysis.json`, logs, screenshots та SHA-256 manifest збережено поза Git у `~/.local/share/courses-tools/nnlab-c1-plan-20261104/`. Служба залишається на незмінній збірці checkpoint під час очікування; наступні суто документні коміти її не перемонтовують. Через підтверджений живий journal follower нових фізичних save поки не отримано; запит користувачу на два вільні сеанси вже передано. **C1 залишається відкритим** до аналізу desktop і touchscreen файлів та відгуків. Після завершення цих записів власний harness буде зупинено; P4, E11.2, Braille й глобальний PERF/O-04 цим проходом не закриваються.
## Відновлюваний запуск серверів одним файлом

За дорученням користувача додано виконувані кореневі `start-server.sh` та `start-harness.sh`. Перший виконує штатну збірку workspace й `npm start`, зберігаючи `.env`/COURSE_TOOL/PORT контракт. Другий задає defaults C1 (`0.0.0.0:4173`, підготовлена сцена) й запускає штатний `npm run manual`; актуальні URL, SHA та каталог записів друкуються після готовності. Обидва знаходять корінь незалежно від cwd, використовують Node24 із PATH або вже встановлений nvm, перевіряють prerequisites і не встановлюють пакети під час запуску. [Інструкція користувача](../../../README.md#запуск-одним-файлом), правило й адресовані review-агенту перевірки закріплені в AGENTS.md та спільному manual protocol.

Перевірка недоступності виявила зупинену службу (`inactive/dead`, Result=success), потім `Unit nnlab-c1-plan.service not found`; точну зовнішню причину її зупинки не встановлено. Власний harness створено й запущено знову; фактичний LAN HTTP відповідає 200. Працююча збірка `536ad8fe675c9035055c2f3a158508e4c9b143ac` збережена під час додавання launcher-ів, щоб не обривати можливі користувацькі сеанси. Нові скрипти перевірено на окремих портах; після наступного запуску harness фіксує SHA поточного checkout.

`bash -n` обох файлів — pass. Інтеграційна перевірка реально виконала обидва `.sh` з чужої cwd, мінімальним PATH (вибір установленого Node24 через nvm) та `npm_config_offline=true`: main build/typecheck/App, змінний PORT, підготовлена C1, фактичні URL/SHA, recorder POST/save без token/dropped, Ctrl+C, закриття портів і повторний запуск harness на тому самому порту. Збережені байти report пережили зупинку/запуск; requests App не зверталися до зовнішніх ресурсів. Окремо перевірено зрозумілі відмови за відсутніх Node/dependencies, зокрема шлях із пробілами. Це automation, не фізичне C1 і не випробування фактичним відключенням електроживлення. Logs і результати — `~/.local/share/courses-tools/nnlab-launchers-20261104/`; власні тимчасові процеси/порти перевірки закриті, фізичні записи не змінені. Математика й production UI не змінювалися; повний browser gate повторно не запускався. C1 та його попередні межі залишаються відкритими.
## Другий фізичний desktop C1: checkpoint 536ad8f

Отримано користувацький `1793806529364-688f6aaf.json`: **34 682 521 bytes**, SHA-256 **`2531b435d097fbedd9a0a26945b900fa3fd7b4308f6cf5d91f1b29ac786873d2`**. Raw лишається поза Git у `~/.local/share/courses-tools/nnlab-e29i-sessions/`. Build — **`536ad8fe675c9035055c2f3a158508e4c9b143ac`**, фактична незмінна збірка відновленої служби; наступний commit launcher-ів `3345752` не перемонтовував її. Це запис після виправлень AA8, а не перший запис `9876c39` і не automation.

Метадані користувача: **Computer1, Mouse/G502 Hero**, Linux x86_64, Chrome/157 UA, zoom 100%; screen 1920×1080, window 1920×919, DPR=1, maxTouchPoints=0. Від 15:11:24.244 до 15:16:08.706 UTC 04.11.2026; тривалість за monotonic timeline **284.4613 с**. Позначені calculator/network/file, parameters/bindings, navigation, history. Позначка теми не означає виконання всіх її маршрутів.

Цілісність: 3899 events, 1244 states, 248 canonical entries; **4 404 029 UTF-16 units**, звірено незалежним підрахунком; усі потоки впорядковані, усі ліміти дотримані, dropped events/states/canonical=0, token відсутній, reason=operator. Початкова демонстрація точно збігається з fixture. Фінальний стан ready, dirty=true, history undoDepth=57 / redoDepth=0 / transactionActive=false. Завершення recorder не зберігає автоматично `.nnlab.json` роботи; canonical фінальної роботи є в raw report.

Незалежний Python-розрахунок без production math:

- Перевірено придатність усіх 248 canonical мереж до прямого проходу. Endpoint outputs точно відповідають ручним формулам Identity/Sigmoid: спочатку **6/3**; наприкінці для архітектури **4–4–4–4–4–4** — **4.92279097658413, 2.92279097658413, 3.92279097658413, 3.92279097658413**. У середині користувач також застосував **8–4–4–4–4–8** та **4–4–4–4–4–8** і рухав x4.
- Усі 8 endpoint markers (включно з прихованими) та їх screen coordinates узгоджені з даними/viewport; **88 збережених samples** п’яти початкових і шести фінальних кривих збігаються з незалежними функціями й мережевими зрізами. Це перевірка збережених samples, не всіх точок кривої та не всього часу сеансу.
- **194 diagram wheel events у 44 bursts** відповідають affine zoom навколо курсора з нульовою похибкою в збережених endpoint cameras. **43 mouse pan** відповідають зсуву курсора. Graph viewport, document versions і shared history у перевірених групах не змінюються; canonical до/після wheel однаковий. Спостережений діапазон diagram scale — **0.174924718…–2.297396710…**.
- Після transform є **10 змін вибору** схеми, зокрема нейрон `c1-h1` на 8.774 с, ребро `c1-h2-w1` на 40.113 с та x4 на 77.905 с. Отже, вибір після wheel/pan підтверджений фізично; це не доказ touchscreen pinch або вибору кожного елемента великої мережі.
- **15 graph wheel і 5 pan транзакцій** звірено з незалежним viewport oracle: max error **7.11×10⁻¹⁵**. 15 wheel та 4 фактичні pan додають по одному Undo; один pan без зміни viewport не додає history. Ще 26 не-viewport транзакцій не змінюють graph viewport: 25 додають один Undo, одна без зміни — нуль. Shared Undo на **168.847 с** і Redo на **169.683 с**, хоча натиснуті у списку, точно повернули попередній і наступний graph viewport; canonical не змінювався, depths коректно відновилися.

945 ready DOM-спостережень сумісні з найближчим canonical. Ще 32 знято через **0–0.7 мс** після зміни моделі, коли DOM показував попередні outputs; 17 мають пізніший сумісний snapshot тієї самої mathRevision, решта швидких проміжних revisions не мають такого окремого знімка. Recorder не містить accepted-version fence для цього DOM, тому ці точки збережені як обмеження спостереження, не оголошені ані доведеним stale дефектом, ані доказом відсутності такого дефекту. Інтервали до наступного snapshot не є вимірюванням latency.

**Відгук користувача:** «Набагато кращий UX»; zoom/pan мережі працюють добре, ініціалізація зрозуміла, формули структуровані. Збережено всі **9 пунктів**: (1) параметр→output/loss — новий [запит LINK](../REQUIREMENTS.md#звязок-графіків-із-нейромережею), математичний зміст уточнюється; (2) знаходження наявних кольорів, (3) дві клавіатурні кнопки, (5–8) компактна верхня панель, відсутність зайвих заголовків, приховані help і компактне керування графіком — [уточнення UI-01](../REQUIREMENTS.md#вигляд-і-чотири-поля); (4) Shift+wheel для однієї осі — [D-04](../REQUIREMENTS.md#графічний-калькулятор-і-відповідність-desmos); (9) прогалини малювання, запас близько 200% і умовне прибирання затемнення — [PERF-04](../REQUIREMENTS.md#швидкодія-та-узгодженість). Перевірка source підтвердила власну keypad-toggle та окремий MathLive virtual-keyboard-toggle; причина двох кнопок не вигадана. Збережені endpoint geometry не спростовують повідомлені прогалини під pan/zoom. У цьому проході аналізу ці UI/preview зміни ще не реалізовані й прийманням не називаються; обов’язкові запити не перенесені до дрібного необов’язкового backlog.

**Прогалини C1:** touchscreen report цієї або наступної збірки ще відсутній; немає фізичного pinch, dirty Cancel/нового import, явного перемикання активації через відповідне керування, незалежної копії linked-формули, lock/cancel/rollback. Канонічні активації змінилися з архітектурою, що не доводить окреме керування активацією. Epoch залишається 1, тому цей report не додає нового file roundtrip. Старі докази roundtrip/автоматизації зберігаються у своїх межах; повтор desktop для вже підтверджених дій не запитується.

**C1 відкрито.** Аналіз і відтворювані Python scripts — `~/.local/share/courses-tools/nnlab-c1-desktop-20261104/`. Зміни цього проходу стосуються документації, full browser gate не повторювався; raw не змінений. Harness залишено працювати для вже запитаного touchscreen сеансу. P4, нова підсистема параметричних графіків, production preview та глобальний PERF не запускаються й не закриваються фактом отримання цього запису.

## Банк другого desktop C1: реалізація поточного goal

База й звірений remote HEAD — `062b398615cb92794d5760648ee543f7b4511709`, чиста `plan/neural-network-lab`. Цей прохід охоплює всі дев’ять пунктів банку та відновлюваний запуск; новий фізичний сеанс не запитується, **C1 відкрито**. Погодження LINK уточнене користувачем у цій сесії: X=weight/bias, Y=post-activation hidden/output або MSE всіх виходів для поточних входів і редагованих targets. Решта P4 й навчання не запускаються.

| № відгуку | Поточний результат і межі |
| --- | --- |
| 1 — параметр→нейрон/loss | C1-LINK реалізовано через model/bindings/спільний Worker. Вага/bias, вибір hidden/output після активації, MSE всіх виходів, редаговані targets, актуальна точка/число, незалежна копія. Новий binding capability з validator/roundtrip. Немає dataset/training. |
| 2 — кольори | Обидва наявні статичні кольори відкриваються безпосередньо в «⋯» відповідного рядка, включно з поверненням до теми. Повні стилі лишаються доступними для вибраного рядка. |
| 3 — дві клавіатури | Внутрішній MathLive-toggle сховано; одна кнопка ⌨ застосунку. Touch tap, keycaps, зовнішній tap, Tab/Shift+Tab/Enter/Escape та delayed-focus lifecycle збережено. |
| 4 — Shift+wheel | [Контракт](VIEWPORT_NAVIGATION_CONTRACT.md#c1-axis-wheel): видима вісь ±12 CSS px, nearest/tie X, перший anchor, тільки одна пара bounds; 180 ms й coordinator/history/lock/cancel. XY/X/Y + кнопки — keyboard/touch еквівалент. |
| 5 — верхня панель | Компактні назва, ⚙ і ▤; тема, назва роботи й файлові дії в native disclosures із Escape/фокусом. Dirty/import/export controller лишається тим самим. |
| 6 — заголовки панелей | Видимі заголовки й постійна навігація прибрані. Секції мають доступні назви; клавіатурні посилання з’являються у фокусі й переводять до секції. |
| 7 — help | ? із доступними назвами відкривають довідку введення, активацій, схеми й графіка. Постійного тексту очевидних жестів немає. |
| 8 — керування графіком | Компактний toolbar, без фіксованого порожнього блоку 224 px. Один 40 px scrollable status slot зберігає extent під час fit/помилок. Labels використовують той самий числовий extent, що й renderer, також за fractional CSS-розмірів. |
| 9 — preview 200%/затемнення | [Нова необхідна correctness-перевірка](../experiments/preview-completed/RESULTS.md#c1-200-reserve-під-контрольованою-затримкою--no-go) завершена: candidate **no-go**, тому дозволений дорученням fallback — production B та stale-сигнал/затемнення збережено. На різкому pan лишилося 80/800 red columns, на zoom-out ×4 — 400/800. Безшовність не заявляється; інша стратегія preview лишається відкритим рішенням після review. |

Інфраструктура: відмова `networkInterfaces()` відтворена через injected native Error у тесті зі справжнім listening harness. Вона дає попередження й достовірний loopback URL, а не падіння сервера. Перевірено cleanup після announcement failure; раннє читання fixture/Git теж перебуває під cleanup. Основна збірка містить meta `nnlab-build` (SHA, суфікс `-dirty` для зміненого checkout), recorder — `physical-build`; це діагностика збірки, не поле математичного файла. Посібник, контракт осей і file-format оновлені.

Незалежна математика: для 1–1–2 Identity при input=2, h=2w+1, y1=4w+1, y2=3−2w, targets=(5,1) отримано **MSE=10(w−1)²**; поточний w=3 дає 40. Окремий реальний C1 UI/Worker fixture дає **MSE=10w²**, при w=1 — 10. Weight/bias→hidden/output, Identity/Sigmoid/ReLU, interval slope/range, scientific independent copy, overflow, targets deep-freeze, schema negatives, missing outputs, model change, target Undo/Redo та capability roundtrip перевіряються окремими unit/browser сценаріями.

Перший повний browser gate після ущільнення: **210 pass /63 fail /1 cancelled, 274 результати**, 217.585 с, concurrency4. Це failed gate. Діагностика виявила реальне resize→fit-cancel через змінну висоту статусів, error↔waiting relayout та fractional extent labels; вони виправлені до фінального gate. Додатково актуалізовані tests, що вимагали видиму прибрану навігацію/другу клавіатуру/224 px notice, та точний anchor test-only wheel diagnostics. Ці старі UI-очікування не збережені як продуктові вимоги. Підготовчі невдалі запуски й raw diagnostics збережені поза Git; вони не оголошені pass.

### Фінальна автоматизована перевірка банку

Node **24.22.2**, headless Chrome **157.0.8103.38**, встановлені workspace dependencies звірено `npm ls --depth=0`, без зміни package/lockfile. Команди виконані в поточному checkout; UI gate не підмінює фізичне приймання.

| Команда / перевірка | Фактичний результат |
| --- | --- |
| `npm test` | 4/4 server та 501/501 unit/integration. Пізніше доданий один axis-zone/числовий regression покритий цільовим запуском нижче; після UI-only виправлень математика не змінювалась. |
| `node --test tools/neural-network-lab/test/unit/wheel-zoom.test.ts tools/neural-network-lab/test/diagnostics/physical-startup.test.mjs` | **29/29**: 25 wheel/axis +4 startup. Реальний listening server при відмові interfaces, announcement failure й зайнятий порт; чужий server збережено, temporary build видалений. |
| `npm run build` | Успішні typecheck main/Worker/tools та Vite production build. Історичні warnings JSXGraph eval і великого bundle не змінювалися. |
| `node --test --test-concurrency=4 tools/neural-network-lab/test/browser/*.check.mjs` — останній gate | **288/288**, fail/cancelled/skipped=0, **211.385 с**. Свіжа незмінна збірка протягом gate. Усі file/accepted/stale/Fit/history/lock, extreme wheel/touch, keyboard/focus, UI й C1-LINK сценарії пройшли. |
| `node --test tools/neural-network-lab/test/diagnostics/physical-harness.test.mjs` | **4/4** recorder/LAN/scene/file/canonical/cleanup; автоматизовані test reports явно не є фізичним C1. |
| C1 coverage probe + `raster.py` | **1/1**, усі 12 PNG збігаються з незалежним numeric X-union. Candidate no-go збережений, без старої benchmark-серії. |
| Документація / diff | **593 локальні Markdown targets/anchors**, без відмов; `git diff --check` pass. |

Додаткові цільові browser-перевірки після виправлень — **23/23** C1 bank/extreme zoom/keyboard pan. Фінальний gate також включає Escape чернетки назви, другий Escape із меню, dirty import Cancel із поверненням фокуса, нові MSE bindings та file roundtrip. Широкий/вузький UI й обидві теми переглянуто за screenshots; це авторська візуальна перевірка, не затвердження користувача.

Проміжні відмови збережені як підготовчі докази: status/alert relayout виправлено єдиним bounded slot, labels отримали числовий containing extent, keyboard focus — scroll-margin. Перенесена navigation-діагностика зберігає обидва наявні test/diagnostic CSS-селектори. Один проміжний failed run перетнувся з перебудовою `dist` і не є доказом фінальної збірки; останній успішний gate виконувався без rebuild/source змін. Не заявляється performance qualification чи закриття глобального PERF/O-04.

Повні logs, screenshot-копії, asset hashes та перевірка збереження попередніх reports — `~/.local/state/courses-tools-c1-delivery/`; preview raw окремо у `~/.local/state/courses-tools-c1-coverage/`. Тимчасові builds/browsers/servers закриваються test harness cleanup. Підготовлено manifest усіх **16** наявних записів перед перевіркою launchers; результати запуску наведено нижче після їх фактичного виконання.

### Запуск із іншої папки й передача

Implementation checkpoint — **`788edd99945d84b324754ef38e38850de4563c3e`**. Обидва виконувані entrypoints фактично запущено абсолютними шляхами з **`/tmp`**, зі звичайним системним PATH (launcher сам обрав встановлений Node24), `npm_config_offline=true` та registry `http://127.0.0.1:9`. Залежності вже встановлені; `npm ci` і завантаження пакетів не виконувалися.

| Entrypoint | Перевірений результат першого запуску |
| --- | --- |
| `start-server.sh` | Свіжа build/typecheck, HTTP **`http://127.0.0.1:3000`**, App/площина готові; `nnlab-build` точно дорівнює checkpoint без `-dirty`. Усі **6 JS/CSS/Worker assets** byte-for-byte відповідають hash manifest збірки успішного 288/288 gate. |
| `start-harness.sh` | Свіжа test-only збірка, HTTP **`http://127.0.0.1:4173`**, `physical-build` і `nnlab-build` точно дорівнюють checkpoint; підготовлений C1 file/import/Worker дійшов до ready з **y1=6 /y2=3**, browser errors=0. |

Обидва власні process groups зупинено SIGINT (npm parent exit −2 як переривання): listening порти закриті, browser закритий, нові temporary physical builds прибрані. Контрольні суми й набір усіх **16 попередніх reports незмінні**. Вони не видалялися та не включалися в Git. Ці browser-сеанси є автоматизацією launcher smoke, не фізичним C1.

Останній doc-only commit містить цей звіт; повторний цикл запускається на чистому фінальному HEAD тими самими entrypoints для перевірки restart і актуальних served SHA. Його machine-readable доказ зберігається поруч із `cycle1-launches.json` у `~/.local/state/courses-tools-c1-delivery/`; `.sh` та README достатні для звичайного користувацького відновлення без цих діагностичних scripts. Фінальний SHA й local/remote відповідність передаються у звіті користувачу після фактичного push.

Банк готовий до review; єдина нездійснена UX-мета — seamless preview, для якої цей goal явно дозволив production B fallback після no-go. C1 та фізичні прогалини лишаються відкритими; нового сеансу не запитано. Наступний продуктовий пакет автоматично не починається.
## Продовження фізичного C1 від reviewed HEAD 5f373f4

Нове доручення 05.11.2026 включає два відтворені виправлення та два комплексні фізичні сеанси. Початковий local і remote HEAD — `5f373f475b36b2d4beb1c576537960774f40c088`, checkout чистий; робота безпосередньо в `plan/neural-network-lab`. Попередні висновки й усі 16 збережених reports зберігаються. Відсутність нових фізичних сеансів у попередньому goal є історичним фактом, а не обмеженням цього доручення. P4 лишається для наступного review.

**Shift+wheel:** регресія з viewport `[-4,12] × [-12,4]`, rect `(10,20,800,600)`, двома `deltaY=+600` у `(218,176)` із кадром між ними спочатку підтвердила самовільний X→Y. Класифікація тепер утримується під нерухомим курсором, включно з cancel-tail; власний preview не є рухом курсора. Реальний рух, навіть відхід і повернення між wheel-подіями, заново перевіряє поточні лінії. Друга пара bounds лишається незмінною, сумарний span обраної осі — 64 і один Undo. Окрема Y-регресія `(218,181)`, zone exit, idle 180 мс, cancel-tail і browser rendered-preview сценарій доповнюють чинні lifecycle/lock/native/plain/Ctrl/touch перевірки. Нормативні правила — у [контракті](VIEWPORT_NAVIGATION_CONTRACT.md#c1-axis-wheel).

**MSE:** два Identity-виходи із залишками `[1.5e154,0]` мають `1.125e308`. Новий тест спочатку отримав помилку переповнення. Обчислення кожного доданка `(residual/N)·residual` тепер уникає проміжного `residual²`; evaluator, поточна точка, outward interval bounds і розгорнута незалежна формула узгоджені. Перевірено range/slope на `[1.49e154,1.51e154]`, справжнє переповнення при `2e154` та відсутність хибної поточної точки. Реальний file→UI→Worker перевіряє велике MSE й незалежну копію через звичайний numeric-point шлях. Binding schema/capability і history не змінено; звичайні числа й roundtrip перевіряються чинними тестами. Production preview B та waiting-сигнал збережено; дослід reserve 200% не повторювався.

### Перевірки перед runtime checkpoint

Node 24.22.2 та встановлені dependencies без зміни package/lockfile. Початкові дві регресії: 29 pass /2 fail; після виправлення й додавання motion/zone/tail — **32/32** цільових unit. `npm test` — **4/4 server +505/505 unit/integration**; `npm run build` — typecheck main/Worker/tools і Vite pass. Попередження JSXGraph eval/розміру bundle лишаються відомими. Browser-регресії перевіряють фактичні event coordinates/rect; у підготовці виправлені власні fixture selection/bindingStates і звернення до ID незалежної копії. Ці невдалі підготовчі запуски не зараховуються як pass.

Raw logs, hash manifests і runtime diagnostics цього продовження зберігаються поза Git у `~/.local/state/courses-tools-c1-physical-20261105/`. Один фінальний `node --test --test-concurrency=4 tools/neural-network-lab/test/browser/*.check.mjs` — **290/290**, fail/cancelled/skipped=0, **295.184 с**, Chrome **157.0.8103.38**. Усі 6 production JS/CSS/Worker assets збігаються з hash manifest до gate; паралельної production-перебудови не було. Переглянуто screenshots широкого світлого й вузького темного UI; це авторська перевірка, не фізичне приймання. `git diff --check` і 429 локальних Markdown-посилань — pass.

`node --test tools/neural-network-lab/test/diagnostics/physical-harness.test.mjs` — **4/4**: recorder retention/cleanup, save/recovery, LAN і підготовлена C1/file/canonical/epoch/history сцена. Це pre-checkpoint automation на зміненому checkout, не фізичні записи нової збірки. Тимчасові test reports не змішуються зі збереженими фізичними.

### Чистий runtime checkpoint і відновлення

Implementation checkpoint — **`09daa5fb7015869c2fef8bea0c06f4d643dc7306`**. Обидва `.sh` реально запущено з `/tmp`, установленими dependencies, `npm_config_offline=true` і registry `http://127.0.0.1:9`, без завантажень. Основний сервер на `127.0.0.1:3000` віддав чистий `nnlab-build` checkpoint; усі **6 assets** byte-for-byte збігаються зі збіркою 290/290 gate. Через actual module Worker обчислено `x²` і отримано ready.

Harness на `127.0.0.1:4173` віддав `physical-build` і `nnlab-build` того самого SHA; C1 import/Worker — ready, **y1=6 /y2=3**, browser errors=0. Усі надруковані URL перевірені HTTP, включно з актуальним **`http://192.168.0.23:4173`**; route/interface звірені. Адреса змінилася з попередньої `192.168.0.135`, тому чинною є адреса готового launcher. Це доступність із host, не доказ фізичного touchscreen. Обидва process groups зупинено SIGINT, порти закрито, тимчасові builds видалено. Усі **16 reports незмінні**; build і SHA-256 другого desktop окремо збігаються з попереднім канонічним аналізом.

Наступний doc-only commit фіксує ці факти; перед передачею обидва entrypoints повторно запускаються на чистому фінальному HEAD. Machine-readable результати restart зберігаються в `cycle2-launches.json` поруч із першим циклом. Після перевірки harness запускається для двох фізичних сеансів і залишається працювати до їх завершення; остаточний served SHA передається користувачу. Після сеансів власний harness має бути зупинений. Поточні `.sh` та [README](../../../README.md#запуск-одним-файлом) достатні для відновлення після перезавантаження без агентських scripts.

### Фізичні сеанси

Початково обидва записи очікувалися. Тепер desktop отримано й проаналізовано [нижче](#desktop-c1-на-f9611ed-та-наступні-ui-виправлення); touchscreen користувач зняв із поточного приймання 05.11.2026. Старі desktop докази camera/selection, graph Undo/Redo, чисел і логічного roundtrip використовуються в описаних вище межах. Phone1 із test-only G1-R не доводить новий production UI, незалежний масштаб осей або поточний C1. Єдиний вільний сценарій і теми — у [C1_ACCEPTANCE](C1_ACCEPTANCE.md). Автоматизація цього продовження не є фізичним прийманням.
## Desktop C1 на f9611ed та наступні UI-виправлення

Отримано **`1793865037772-346cea0e.json`**, **33 181 065 bytes**, SHA-256 **`f2e4137f466255c8e6edcc8180d235494ba0aff65902a90fcdc4d7f8b961daff`**. Build **`f9611ed47fb4945904f5bcdcb51c0ef84894df1b`** відповідає переданому clean runtime checkpoint. Computer1, Mouse/G502 Hero, Linux/Chrome 157, zoom 100%, screen 1920×1080, window 1920×953, maxTouchPoints=0. Запис тривав **300.001 с**, завершився `time-limit`; фінальний стан ready, транзакція не активна. Усі 3584 events мають trusted=true, але фізичне походження підтверджується користувачем і контекстом, не самим прапорцем.

Перевірено schema, build, відсутність token, монотонні timestamps і limits: **3584 events /2782 states /12 canonical**, dropped усіх трьох типів =0, canonicalUnits **142 389** незалежно звірено як UTF-16. Початкова canonical демонстрація точно збігається з fixture C1. Raw лишається в постійному каталозі `~/.local/share/courses-tools/nnlab-e29i-sessions/`; `analyze-desktop.py` та `desktop-analysis.json` — у `~/.local/state/courses-tools-c1-physical-20261105/`, поза Git.

### Підтверджене й межі запису

- На 7.84/8.64 с натиснуто Undo, на 9.62/10.38 с — Redo. Історія починається з 0/0, завершується 188/0 без активної транзакції. Це спостереження цього сеансу; попередні незалежні history-докази збережені.
- На 54.05 с додано bias h1,1 → y1; на 72.79 с архітектуру змінено з `2–2–2` на `5–5–5–5–5`. На 134.29 с додано інший weight→нейрон, на 174.56 с його видалено. На 193.87 с додано MSE всіх 5 виходів із target y1=10 і рештою targets=0.
- Запис містить **1585 wheel**, із них **722 оброблені Shift+wheel над графіком**; зафіксовано зміни тільки X і тільки Y. Користувач прямо підтвердив, що незалежний zoom осі й параметр→output працюють добре. Endpoint samples не доводять покадрової відсутності прогалин; production B і waiting-сигнал збережені.
- Незалежний Python forward/MSE звірив усі 12 canonical моделей, числові й screen координати всіх початкових/фінальних маркерів та збережені samples кривих. Початкові виходи **6/3**; фінальні **5.966535369707381 /3.9665353697073806 /4.966535369707381 /4.966535369707381 /4.966535369707381**. Поточна MSE-точка — приблизно **21.200332099724907**. Це не доказ accepted-version fence в кожному проміжному DOM snapshot.
- Epoch лишається 1; немає нового file roundtrip/dirty Cancel, independent copy, явної зміни активації через її control або active lock-cancel. Locked states=0, wheel схеми=0. Позначка coverage сама по собі не закриває ці маршрути. Старі фізичні й автоматизовані докази використовуються у своїх межах; вони не анульовані.

Після запису користувач додатково підтвердив: **звичайний вхідний зріз працює чудово**. Це окремий якісний відгук, не дія всередині JSON. Також користувач прямо зняв телефон/touchscreen із поточного приймання: вони не в пріоритеті. Touch не оголошується перевіреним; його відсутність більше не блокує завершення цього проходу. Новий фізичний повтор уже підтверджених desktop дій не запитується.

### Великі моделі та пріоритет PERF-02

Наведені нижче проби виконані користувачем **після основного запису**, щоб уникнути крашу в JSON-сеансі. Числові позначення збережені з його повідомлення; це якісні спостереження без instrumented latency/memory trace.

| Архітектура користувача | Спостереження |
| --- | --- |
| `10, 10*5, 10` | Працює |
| `20, 5*20, 20` | Працює |
| `20, 10*20, 20` | Працює, але дуже повільно |
| `20, 11*20, 20` | Працює; далі hidden layers не додавалися |
| `32, 32, 32` | Досягнута користувачем межа в його пробі одного hidden layer |
| `5, 11*2, 5` | 11 hidden layers по 2 нейрона |

Факт source: `NETWORK_LIMITS` обмежує **входи 32, hidden layers 11, нейрони в шарі 64, weights+biases 20 000**. Отже, 11 hidden layers — явний запобіжник, а не встановлена цим записом межа пам’яті. Проба `32,32,32` не доводить ліміту 32 для hidden/output. Ліміти не підвищувалися й не оголошені гарантією швидкодії O-04.

Одна агентська діагностика старого `f9611ed` на `20 /10 hidden layers ×20 /20`: **4400 ребер**, **4620 option** у старому X-select, **24 606 DOM nodes**. Синхронний dispatch resize — 28.6 мс, до першого rAF — **448.5 мс**; viewport dispatch — 22.2 мс, до rAF — **232.9 мс**; зафіксовано main-thread long tasks до **403 мс**. Це один автоматизований diagnostic, не benchmark або performance pass; він не визначає всю причину затримки. Source підтверджує compute/sampling у Worker, а побудову SVG/списків і підготовку/серіалізацію snapshot — у main thread. Додаткові Worker самі по собі не усувають це навантаження. `large-ui-probe.mjs/json` збережено поза Git.

Запит багатопотоковості зафіксовано як **пріоритетний PERF-01/02**; після цього користувач прямо включив [C1-PERF](../IMPLEMENTATION_PLAN.md#c1-perf) у цей goal. Реалізація й докази наведені [нижче](#c1-perf-мультипоточність-і-великі-мережі); початкові UI-зміни самі по собі не були виконанням цього запиту. Глобальні PERF/O-04, seamless preview і P4 лишаються відкритими.

### Два виправлення UI після відгуку

Користувач повідомив, що багато/довгі виходи забирають усю схему. Регресія з 32 довгими виходами спочатку підтвердила **висоту схеми 0 px**. Список виходів тепер має обмежену висоту й окрему прокрутку, доступну Tab/End; точні значення не змінюються, довгі рядки переносяться. Схема зберігає область, список не перекриває кнопку інспектора. Для малої панелі доступна її штатна прокрутка. Реальна browser-перевірка на ширинах 1366/1000 підтверджує прокрутку й вибір нейрона після неї.

Другий запит — позбутися величезного списку параметрів/нейронів. X тепер обирається **шар → нейрон → bias/вхідна вага**, Y — **MSE або шар → нейрон після активації**. У сцені `20–20–20–20` замість усіх 1260 параметрів кожний локальний X-список містить **21** параметр. Батьківські вибори відновлюються з чинних stable binding IDs; чернетки не змінюють модель/history. Перевірено target edit, Undo/Redo, видалення власника через resize та повернення ID після Undo. Schema/capability, Worker math і збережені bindings не змінювалися.

Обидва виправлення перевірено автоматично; вони зроблені **після** фізичної збірки `f9611ed` і не оголошуються фізично затвердженими цим JSON. Свіжа build/typecheck — pass; фінальний `node --test --test-concurrency=4 tools/neural-network-lab/test/browser/*.check.mjs` — **292/292**, fail/cancelled/skipped=0, **183.707 с**. Усі 6 production JS/CSS/Worker assets лишилися незмінними протягом gate. Після нього посилено лише test-side очікування всіх 32 довгих чисел/актуальних Worker versions і прокручено controls для screenshot: цільові network/slice повторно — **9/9**, 26.393 с. Переглянуто screenshots; вони підтверджують обмежену область виходів, відсутність перекриття інспектора й короткі X-списки. Старі **4 server +505 unit/integration** та числові регресії застосовні до незміненої математики; без підстав не повторювалися.

Після отриманого desktop і скасування touchscreen **власний harness зупинено SIGINT**: exec session завершився 130, порт 4173 закрито, temporary physical builds відсутні. SHA-256 усіх **16 попередніх reports** та отриманого desktop незмінні; загалом збережено **17 JSON** поза Git. Для остаточного review новий clean checkpoint перевіряється обома `.sh` із `/tmp` з offline registry, після чого обидва сервери зупиняються. Machine-readable доказ — `review-launches.json` у тому самому каталозі diagnostics; фінальні SHA й звичайний push передаються користувачу. P4 не почато; C1-PERF згодом прямо включено користувачем у поточне доручення й виконано окремим блоком нижче.

## C1-PERF: мультипоточність і великі мережі

Користувач прямо доручив виконати C1-PERF зараз у межах поточного goal. Залежності — P2, P3/C1 і PERF-01–04; контрольна реалізація для порівняння — `c1b48d2a9576cf3abca84c9b248651582c43fd70`, уже з обмеженим списком виходів і поділеними LINK-select. P4 не розпочато; ліміти архітектури й формат демонстрації не змінено.

### Реалізація та lifecycle

Compute Worker продовжує рахувати математику. Новий незалежний diagram Worker готує геометрію, підписи й PNG ребер для схем **понад 512 weights**: [OffscreenCanvas підтримує рендеринг у Worker](https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas). Нейрони й вибране ребро залишаються інтерактивними vector-елементами; точне значення доступне в інспекторі. Схеми до цього порога зберігають SVG. На великих схемах усі параметри також доступні через короткі списки **шар → нейрон → елемент**, без тисяч Tab stops. Pan/zoom/Fit змінює одну спільну world-transform і не запускає підготовку PNG знову.

Raster має бюджет **4 000 000 pixels** (до 16 MB сирих RGBA на один raster, не ліміт загальної пам’яті застосунку). Окремі X/Y pixel scales й `preserveAspectRatio="none"` зберігають збіг world-координат після округлення розміру. Автоматично перевірена також висока допустима мережа `32 / [64,1,64,1,64,1,64,1,64,1,64] / 64`: decoded PNG вкладається в бюджет, native click у 1:1 вибирає правильну вагу.

Scheduler утримує один active і один замінний latest pending job. Request/model/theme та generation Worker відсікають застарілі результати, callbacks помилок і watchdog; reset/зміна epoch та перехід на малу схему terminate старий Worker. Відповідь перевіряється за поточними IDs/from/to/value, розміром PNG і budget; timeout — 10 с, є видимий Retry. Поточний [Blob URL відкликається](https://developer.mozilla.org/en-US/docs/Web/API/URL/createObjectURL_static) при заміні/dispose/retry. Фіксована висота статусного рядка усуває скасування активного camera drag через власне завершення фонової підготовки. Сценарії held response → edit → latest, delete/reset → stale reply, constructor failure → Retry, old error → new Worker та completion під час drag перевірено окремо.

Immutable model/items/sliders повторно використовуються лише через приватні registry перевірених власних копій. Чужий shallow `Object.freeze`, accessor, mutable descendant або sparse array не дає права на shortcut: регресія shallow-frozen shell із getter спочатку була red, після виправлення getter не викликається перевіркою довіри. Повна wire cost owned network кешується, але її nodes/units/bytes/depth і далі враховуються в тих самих загальних limits; public input та Worker copy перевіряються. Viewport/selection не копіюють модель і не будують усі текстові labels параметрів. Model identity token замінює повторний JSON усієї мережі в локальному ключі geometry; versions/epoch/geometry acceptance лишилися чинними.

Всередині compute Worker sampling використовує локальний числовий план із typed arrays і приватним scratch замість Map/Result-дерев для кожної точки. Порядок multiply/add, перевірки скінченності проміжних значень, активації й MSE `Σ((prediction−target)/N)×(prediction−target)` збережено. Current point і interval-контракт не замінено наближенням; незалежні очікувані числа, deep network, overflow і крайній finite MSE перевіряються. Targets — для поточних входів і кожного output, як погодив користувач. Derived raster не потрапляє у файл/history; large MSE export/import відновлює canonical document і capability без Blob URL або resource bytes.

### Порівняння шести сцен

Один matched diagnostic: AMD Ryzen 9 3900X, 24 logical CPUs, Linux, Node 24.22.2, Chrome **157.0.8103.38** headless, viewport **1366×900**. Reference і candidate виконані послідовно, без паралельного build/gate, по одній свіжій сторінці на сцену з C1 fixture. Після одного resize очікується актуальна geometry та схема; далі 12 viewport steps. У таблиці **reference → C1-PERF**. Перший кадр — dispatch resize → наступний rAF; p95 — nearest-rank серед 12 dispatch viewport → rAF (для 12 це максимум); DOM — уся сторінка. JS heap — CDP `JSHeapUsedSize` після серії, без примусового GC, не peak/RSS/GPU. Числа не є гарантією latency на іншому комп’ютері.

| Входи / hidden layers×neurons / виходи | Перший кадр, мс | p95 viewport, мс | DOM nodes | JS heap, MiB |
| --- | --- | --- | --- | --- |
| 10 / 10×5 / 10 | 42.4 → 48.4 | 50.3 → 44.0 | 2613 → 2613 | 32.3 → 27.7 |
| 20 / 5×20 / 20 | 206.9 → 57.4 | 162.1 → 30.2 | 11362 → 1822 | 60.8 → 26.6 |
| 20 / 10×20 / 20 | 385.2 → 70.9 | 306.8 → 29.3 | 19802 → 2267 | 90.9 → 24.1 |
| 20 / 11×20 / 20 | 416.8 → 76.2 | 303.1 → 30.7 | 21490 → 2356 | 107.3 → 25.4 |
| 32 / 1×32 / 32 | 174.3 → 46.9 | 139.2 → 25.1 | 10004 → 1892 | 36.3 → 24.7 |
| 5 / 11×2 / 5 | 23.1 → 20.7 | 29.6 → 32.4 | 1306 → 1306 | 27.1 → 19.7 |

Для `20 / 10×20 / 20` готовність усієї geometry/схеми в цьому запуску — **1006.9 → 404.9 мс**; для `20 / 11×20 / 20` — **1093.3 → 426.5 мс**. Перший rAF не означає завершений розрахунок чи presentation compositor. Main-thread long tasks у цих двох reference-серіях — по 18, candidate — по 1; у чотирьох інших candidate-серіях — 0. На малих SVG-сценах виграш невеликий або відсутній у частині метрик. Виходи **кожного з усіх 12 arm/case** звірені з незалежною числовою рекуренцією, phase — ready/partial, page errors — 0. Окремий browser-сценарій перевіряє 20-output MSE та 12 viewport steps з активним MSE. Це чутливіший UI у виміряних сценаріях, не підтвердження 60 FPS або глобального PERF/O-04.

Diagnostic script/results `matched-perf.mjs/json` і повні логи збережені поза Git у `~/.local/state/courses-tools-c1-physical-20261105/`. Browser fixtures і тривалі регресії збережені в `test/browser/network-performance.check.mjs`, unit lifecycle/math/wire — у `test/unit/diagram-performance.test.ts`. Свіжі root `npm test` — **4 server + 512 unit/integration**, fail/cancelled/skipped=0; `npm run build` із typecheck — pass. Фінальний `node --test --test-concurrency=4 tools/neural-network-lab/test/browser/*.check.mjs` — **294/294**, fail/cancelled/skipped=0, **184.704 с**. Усі 7 production JS/CSS/Worker assets і 126 source-файлів лишилися незмінними протягом gate; screenshots переглянуто. Clean runtime checkpoint наведений нижче.

Телефони/touchscreen не тестувалися за актуальним рішенням користувача. Нові зміни перевірені агентом; старий фізичний JSON на `f9611ed` не є їхнім прийманням. Усі 17 reports зберігаються поза Git. Production B/waiting, історичний no-go reserve 200% і глобальні PERF/O-04 лишаються без нового висновку.

### Clean runtime після C1-PERF

На чистому `262e24bac077493c1abf1471e8ef1c4e583774f1` виконано обидва абсолютні entrypoints із `/tmp`: `start-server.sh` і `start-harness.sh`, з установленими залежностями, Node 24.22.2 та `npm_config_offline=true`, registry `http://127.0.0.1:9`. Кожний процес був новим, порти 3000/4173 до запуску вільні; served `nnlab-build`/`physical-build` збіглися з HEAD. Усі **7** JS/CSS/Worker assets основної збірки побайтово відповідають фінальному browser gate.

Chrome 157 реально виконав compute Worker і новий diagram Worker в обох entrypoints: на main спершу `x²`, на harness C1-виходи **6/3**, потім через UI створено/змінено мережу **20 / 10×20 / 20**, отримано актуальний PNG **1320×1450** і 240 vector nodes. На harness перевірено поділені LINK-select й область виходів. Через LAN `http://192.168.0.135:4173` повторено реальну browser-перевірку C1 та великої схеми з обома Worker; `http://192.168.0.23:4173` і loopback також дали актуальний HTTP/build. Це локальна перевірка LAN-адрес, не другий фізичний комп’ютер.

Обидва власні процеси зупинено SIGINT, порти закрито, нових temporary physical builds не залишилося. Всі **17 reports** побайтово незмінні. Доказ `perf-cycle1-launches.json`, логи й screenshots збережено в зазначеному каталозі поза Git. Після doc-only запису обидва `.sh` фактично повторно запущено з чистого `a1eaddc84db15636a678494f93b26e8d8ddfb5b6`: served SHA збіглися, усі 7 assets відповідають gate; compute/diagram Worker і велика мережа перевірені на main, harness та LAN, усі 17 reports незмінні. Доказ — `perf-cycle2-launches.json`. Обидва процеси зупинено, порти закрито, temporary builds видалено. Відновлення користувачем — тими самими `.sh`, без діагностичних scripts.

Повторно переданий текст доручення побайтово збігається з початковим; користувач окремо підтвердив, що скасування touchscreen залишається чинним. Повторна звірка поточного checkout підтвердила незмінність 126 source-файлів і 7 assets щодо фінального gate та checksums усіх 17 reports. Тому наявні результати застосовні без повторного повного browser gate. Прогалини фізичного покриття, зазначені в аналізі desktop, лишаються відкритими; нове фізичне приймання після C1-PERF не приписується старому JSON. Цей запис уточнює документацію, не змінює код або критерії продукту; P4 не почато.
