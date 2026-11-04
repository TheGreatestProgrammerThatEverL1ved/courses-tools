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
