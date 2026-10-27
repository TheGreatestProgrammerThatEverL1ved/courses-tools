# Curve-fit: reviewer evidence de885af, продовження E2.9d.2i

Це основне місце довготривалих reviewer-висновків E2.9d.2i. Класифікацію `b86ffa5`, refinement `2934fbb` (43/43 Worker/scheduler tests, typecheck, preparation deadline після restart, stale rejection, cleanup і строгий browser assertion) та документаційне очищення `7d9feaf` прийнято незалежним review за повідомленням користувача. Це прийняття конкретних результатів, не всього незеленого reviewer gate.

[Контракт і незалежні oracle](CURVE_FIT_CONTRACT.md#контрольні-приклади) лишаються основним місцем правил fit, [план](../IMPLEMENTATION_PLAN.md#curve-fit-steps) — критеріїв E2.9d.2i. **Reviewer gate 147 pass / 17 fail / 3 cancelled залишається незеленим; E2.9d.2i/E2.9d.2 відкриті.** Історичні факти нижче відділено від [нової цільової перевірки g-ready](#діагностика-g-ready-у-test-harness). Документаційне очищення від `2934fbbfbb0ade803929cc97bb10f1047b564365` саме по собі не було новим прогоном або продуктовою перевіркою.
## Походження та цілісність

Review head — `de885afd3b7a1814ed0f7329828703d0ef787797`. Повний log і пізніше знайдений fit-scheduler JSON походили **з того самого** failed reviewer run у `/workspace/scratch/bedae36c2e8e/review`; додатковий пакет не був новим запуском. Наведені SHA-256 звірено з metadata до очищення:

| Історичне джерело | SHA-256 |
| --- | --- |
| `courses-tools-reviewer-evidence-de885af.txt`, перший пакет | `f0f2a8d1eeff2dd560bb8a1b8423f0513725b47e9ccb5591f3db174b028ec28e` |
| `review-de-full.log`, original raw log | `75349a75d2b63c7376efe88f737e914794040bd870ee1b7e415a8746513a30d6` |
| `courses-tools-reviewer-fit-scheduler-de885af.txt`, додатковий пакет | `55b0913514da4fed042e85975d4557a034d8055d04f4660bda10bade47311506` |
| `fit-scheduler-browser.json`, original JSON | `620a2d3287880bc2a4991f7f6c3d11b7bfd353ea5acf88b08a505c19f8023301` |

При виділенні raw log/JSON відокремлювали тільки LF обгортки перед `END ORIGINAL…`; checksum самих original bytes збігався. Дві вхідні копії в корені, дві tracked копії в `docs/evidence/` та непотрібну одноразову JSON-витяжку з `/tmp` видалено після збереження висновків. Це не постійні test fixtures; runtime та тести їх не імпортують. Наведені імена, SHA й початкові шляхи — provenance, не посилання на потрібні для читання документа файли.

Класифікацію звірено з усіма 167 результатами; її арифметика, конкретні невдалі операції та межі висновків збережені нижче. Build-попередження про JessieCode `eval`, chunks/plugin timings і npm notices не є додатковими failed tests. Log не містив timestamps усіх стадій; порядок блоків різних test-файлів не використовувався як глобальна хронологія. Typed diagnostic згодом підтвердив оригінальний JSON — її факти збережені в [окремому розділі](#typed-preparation-diagnostic).
## Середовища та команди

Reviewer metadata зчитані **після** failed run, `2026-10-25T19:11:58.865195+00:00`. Авторські OS/CPU/RAM у попередньому i також описують зафіксовану конфігурацію, а не історичну утилізацію. Нижче розрізнено ідентифікацію executable та післяпрогоновий опис середовища.

| Параметр | Авторський i, наявний успішний доказ | Reviewer de885af, наданий пакет |
| --- | --- | --- |
| Browser distribution/version | **Google Chrome for Testing 153.0.8010.0**, headless | **`@sparticuz/chromium` 153.0.0**, headless binary **Chromium 153.0.8010.0**; це інший distribution |
| Executable SHA-256 | `3e74f12a575ae5c43203f01dfb6068a9283f34cabc9ba880383505197658ef58` | `53a15d6c3a3d27dfb54c4ba60278b1683136f70cf1e67e989da7dfbd3d451ef0` за metadata; executable у наданому пакеті не було, його bytes під час аналізу повторно не хешували |
| Playwright | **1.63.0** | **1.63.0** |
| Node/npm | **24.22.1 / 11.19.1** | **24.22.1 / 11.9.0** |
| OS/kernel | Linux Mint **22.1 Xia**, Linux **7.0.0-38-generic**, x86_64 | Ubuntu **24.04.3 LTS**, Linux **6.18.55**, x86_64; KVM |
| CPU | AMD Ryzen 9 **3900X**, 12 cores / 24 logical CPU | Intel Xeon Platinum **8573C**; 9 visible logical CPU; `cpuset.cpus.effective=0-8`; Node `cpus=9`, `availableParallelism=8` після прогону |
| RAM | MemTotal **67 357 429 760 bytes**, swap 0 | MemTotal **10 206 480 kB**, swap 0; це не доступна пам'ять під час відмови |
| Cgroup limits | У попередньому i не записані | Після прогону: `memory.max=8589934592` (**8 GiB**), `cpu.max=800000 100000` (**8 CPU-time quota**) |
| Запуск | Штатний `node --test test/browser/*.check.mjs`, без concurrency override | Той самий npm script; без retries/skips/timeout/budget/concurrency overrides за metadata |
| Підсумок | **167 pass / 0 fail / 0 cancelled**, 125080.516597 мс, exit 0 | **147 pass / 17 fail / 3 cancelled**, 209238.129619 мс, exit 1 |

Точна reviewer-команда, cwd **`/workspace/scratch/bedae36c2e8e/review`**:

```sh
NNLAB_CHROMIUM=/workspace/scratch/bedae36c2e8e/browser-chromium NNLAB_ARTIFACTS=/workspace/scratch/bedae36c2e8e/review-de-full npm run test:browser -w @courses-tools/neural-network-lab > /workspace/scratch/bedae36c2e8e/review-de-full.log 2>&1
```

Точна попередня авторська команда, cwd — корінь цього репозиторію:

```sh
PATH=/tmp/nnlab-h-invalidation/node/node-v24.22.1-linux-x64/bin:$PATH \
NNLAB_CHROMIUM=/tmp/nnlab-h-invalidation/chrome153-0/chrome-linux64/chrome \
NNLAB_ARTIFACTS=/tmp/nnlab-i/full-final \
npm run test:browser -w @courses-tools/neural-network-lab > /tmp/nnlab-i-browser-full-final.log 2>&1
```

Зафіксований у попередньому авторському i production `dist/index.html` має SHA-256 `e9ab47aa3d9982c22b5d1062ef1d6aa5a6afc8705b99ed1f232607b0c6fc8a1b`; продуктовий код і dependencies від успішного build незмінні. Нового build для цього розбору немає.

Однакові browser version і npm script **не доводять однакове середовище**: distributions/hashes різні, конфігурації CPU/RAM і cgroup обмеження відрізняються. Metadata не фіксують ефективну паралельність процесів під час failed run або сталість післяпрогонових limits упродовж нього. Історичні CPU load, peak RSS, throttling, OOM та доступна RAM під час відмов не записані й не реконструюються. Ресурсний тиск, browser-specific поведінка або спільний stall лишаються гіпотезами; самі різні durations і cgroup limits не встановлюють причинність.
## Облік усіх 167 результатів

**Виправлення попередньої невизначеності:** три `cancelled` — батьківські тести **g, E2.2 та E1.5** із власним timeout 90000 мс. Це не три cancelled children. Чотири наступні closed-target помилки є child **fail**. Перевірено також реалізацію вбудованого test runner Node **24.22.1**: `testTimeoutFailure` викликає cancel; лічильник спочатку перевіряє `test.cancelled`, потім failed. `subtestsFailed` зводить відмови дочірніх тестів у parent fail.

| Категорія | Fail | Cancelled | Значення |
| --- | --- | --- | --- |
| Первинні child-симптоми | **9** | 0 | Конкретний невдалий action/стан до каскадного closed-target. Це не дев'ять доведених незалежних root causes. Для g-ready та focus-pong вплив parent deadline окремо не виключений. |
| Child closed-target каскади | **4** | 0 | 3 наступні `browser.newPage` у g та 1 `keyboard.press` у editor після parent timeout/закриття. Не чотири нові математичні чи lifecycle-дефекти. |
| Parent зведення child failures | **4** | 0 | E2.6, h, f.2, E2.9c.2; додаткових незалежних причин не додають. |
| Власні parent timeouts | 0 | **3** | g, E2.2, E1.5 — по 90000 мс; можуть спричиняти teardown і подальші закриття. |
| **Разом неуспішних** | **17** | **3** | 20 результатів, а не 20 окремих продуктових дефектів. |

Окремо **139 child + 8 parent = 147 pass**. `147+17+3=167`, skipped 0. Це повна арифметична звірка log; первинний симптом не прирівнюється до встановленої причини.
## Первинні child-симптоми

Нижче наведено збережені операції й повідомлення для всіх дев'яти первинних child-симптомів. Ідентифікатори `test/browser/...:N` — рядки review head `de885af`, а не поточна нумерація. Для розуміння класифікації видалений log не потрібний; причини, яких він не встановив, не домислюються.

| Тест review head | Невдала операція | Класифікація та межа доказу |
| --- | --- | --- |
| `activations.check.mjs:139` | `page.screenshot`, 5000 мс; `waiting for fonts to load` у screenshot helper:61, виклик:179 | Первинний screenshot/font-wait symptom. Немає доказу math або fit дефекту; конкретний font request/state не збережено. |
| `curve-fit-session.check.mjs:135` | `ready()` → `window.__curveFit.canFit()`, 10000 мс; `create`:63, цикл:144 | Відмова **до start fit** у одному з п'яти source-випадків. Log не називає поточний source/phase/publication. Назва тесту не доводить, що відмовив preparation guard. Parent g також вичерпав 90000 мс; причинний порядок за цим log не відновлюється. |
| `fit-curve.check.mjs:212`, `-(5+5)` | `locator.click`, 15000 мс, рядок:215; кнопка знайдена, `aria-disabled=false`, остання стадія — `visible, enabled and stable` | Первинний actionability wait **до fit dispatch**, не estimator/constant-window failure. Click не дійшов до зафіксованої стадії `performing click action`. `23b4ba5` уже додає read-only collector до цієї відмови; failed-state для старого прогону не реконструюється. |
| `fit-scheduler.check.mjs:156` | Після explicit restart helper:20 очікував `estimated`, отримав **`preparation-failed`**; виклик:163 | Первинна невідповідність очікуваному outcome. Попередні перевірки `done.status==='current'` та `isFitResponse` пройшли. У raw log typed diagnostic не виведено; [збережені факти JSON](#typed-preparation-diagnostic) підтверджують `time-budget` з правильною identity. Часові стадії лишаються невідомими. |
| `focus.check.mjs:91` | Inspector `locator.click`, 5000 мс; opener visible/enabled/stable, scroll завершено, остання стадія `performing click action` | Первинний click completion timeout. Механізм відрізняється від h actionability wait; не можна звести їх до одного доведеного тригера. |
| `focus.check.mjs:121` | `page.goto`, 5000 мс, `waiting until load`, `open`:87 | Первинний navigation/load timeout. Це не assertion keyboard navigation. |
| `focus.check.mjs:158` | Та сама `page.goto`/load стадія, 5000 мс | Окремий невдалий child; спільна причина з попереднім не доведена. |
| `focus.check.mjs:277` | `waitForPong` у `worker-observer.mjs:21`, 5000 мс; `open`:87 | Worker readiness timeout до перевірки довгого inspector content. Parent E1.5 теж має timeout; вплив parent deadline на симптом не виключений. |
| `keyboard-pan.check.mjs:19` | Redo `locator.click`, 15000 мс, рядок:42; scroll завершено, `performing click action` | Первинний click completion timeout. Не доказ невірних viewport/history чисел; вони не є assertion, що відмовив. |
## Parent та child-каскади

| Результат | Доказ | Класифікація |
| --- | --- | --- |
| Parent g, `curve-fit-session.check.mjs:23` | `timeout 90000 мс`; parent cleanup закриває browser | **Cancelled parent**. Перед ним у сценаріях є ready timeout, але log без часової траси не встановлює, що саме спричинило загальне перевищення. |
| g children:153, :169, :187 | три повідомлення `browser.newPage: Target page, context or browser has been closed`; тривалості приблизно 7.0 / 1.3 / 4.5 мс | **3 child fail каскади**, не три невдалі перевірки stale/dispose assertions: сторінки навіть не створені. |
| Parent E2.2, `editor.check.mjs:27` | `timeout 90000 мс`; cleanup закриває browser | **Cancelled parent**. Причина витрати всього parent budget не встановлена. |
| Editor child:229 | `keyboard.press`: target closed, рядок 309 | **1 child fail каскад** під час teardown. Без попередньої часової траси точку початку затримки не встановлено. |
| Parent E1.5, `focus.check.mjs:56` | `timeout 90000 мс` | **Cancelled parent**; preceding click/load/readiness symptoms наведені окремо. |
| Parents E2.6, h, f.2, E2.9c.2 | `E2.6`, `h`, `f.2`, `keyboard pan` | **4 fail-зведення**, кожне має один невдалий child; власного parent timeout у log немає. |

Три g closed-target і один editor closed-target узгоджені з parent timeout та чинним `t.after → browser.close()`. Це класифікація каскадів за log і cleanup-кодом, а не твердження про виміряний момент browser crash або повну глобальну хронологію. Рядки durations показують тривалість тестів, а не зайнятий CPU час.
## Typed preparation diagnostic

Факти взято з original `fit-scheduler-browser.json` за reviewer-шляхом `/workspace/scratch/bedae36c2e8e/review-de-full/fit-scheduler-browser.json` (SHA вище), scenario **`bounded hang replay, error latch та explicit restart`**, `records[2]` — третій Worker. У попередньому аналізі перевірено `isFitResponse`, `matchesFitRequest`, пряме порівняння snapshot і cleanup. Для довготривалого доказу потрібні такі дані:

| Поле | Підтверджене значення |
| --- | --- |
| Request/response | `fit-request` → `fit-result`, `protocol=1`, `purpose=fit` |
| Session/request/intent | `sessionId=fit-1:3`, `requestId=fit-1/3`, `intentId=intent-fit-1` |
| Document versions | `documentEpoch=1`, `mathRevision=2`, `inputRevision=3`, `viewportRevision=4` |
| Curve/context | `curve.id=curve`, `source=2x+1`, `rows=[]` |
| Viewport/interval/extent | X `[-2,2]`, Y `[-1,1]`, interval `[-2,2]`, extent `800×600` |
| Accuracy | `absoluteTolerance=0.1`, `relativeTolerance=0` |
| Time caps у captured snapshot | preparation real `1000` мс, document `5000` мс; sampling `1500` мс; решта — повні чинні caps review head, без override |
| Outcome | `status=preparation-failed` |
| Diagnostic | `code=time-budget`, **`message=«Перевищено час обчислення.»`** |
| Належність відповіді | Повна identity й echoed snapshot точно збігалися з request, guards пройшли; outcome не підмінено на estimated |
| Події третього Worker | init → ready → request → result з відповідним requestId |
| Cleanup | Усі **три** Workers terminated; listener counts усіх трьох — **0** |

Typed diagnostic встановлена; повторно захоплювати її не потрібно. Не зафіксовано чужої generation, неправильного snapshot або витоку цих Workers/listeners. У failure немає монотонної часової траси: elapsed, залишок перед preparation, scheduling delay та історичне навантаження не реконструюються. Повні JSON інших scenarios для цього висновку не потрібні.
## Preparation deadline після restart

[Чинний контракт f.1](../src/workers/README.md#fit-worker-e29d2f1) і [evaluator](../src/workers/fit-evaluate.ts) задають **окремий startTime для кожного виклику/job**, перед initial task yield. Deadline — захоплений `sampling.maxTimeMs=1500`; preparation отримує `min(власний cap, floor(залишок))` для real/document time. Початкові caps у snapshot — real `1000` мс і document `5000` мс. Час preparation входить у той самий fit deadline; перед bounds він не поновлюється. Restart створює нову Worker session; наступний запит виконує новий evaluator job, зберігаючи чинні recovery limits.

Знайдене повідомлення **«Перевищено час обчислення.»** повернене typed diagnostic усередині виклику preparation. Воно відрізняється від явної ранньої гілки evaluator **«Вичерпано час fit до підготовки.»**, коли залишок вичерпано ще перед preparation. Конкретний внутрішній gate/операцію, її elapsed і співвідношення з total deadline артефакт не показує; їх не можна вивести лише з однакового code `time-budget`.

За [контрактом f.2](../src/workers/README.md#fit-scheduler-e29d2f2) така matched `preparation-failed` є завершеним **current outcome**, не transport fault, не підстава для автоматичного recovery й не дозвіл змінити viewport. Наступний явний submit може завершитися з власним deadline. Це штатна budget-відмова за чинним API; сама її поява після restart **не є доведеним дефектом restart**. Сам `time-budget` також не доводить ресурсного тиску. Строгий browser assertion, який у цьому сценарії очікує `estimated`, залишається невиконаним у reviewer run; контрактне пояснення не перетворює gate на успішний.
## Детерміноване покриття й діагностика assertion

| Потрібний доказ | Наявне покриття та реальна прогалина |
| --- | --- |
| Спільний deadline і caps preparation | [fit-worker.test.ts](../test/unit/fit-worker.test.ts), `f.1: єдиний deadline звужує preparation й не поновлюється перед c`: fake clock, точний залишок 35 мс із 40, час до preparation та після неї; expiration не стає estimated. |
| Математичні failure не спричиняють transport recovery | [fit-scheduler.test.ts](../test/unit/fit-scheduler.test.ts), `f.2: mathematical outcomes залишаються current без transport recovery`: справжні preparation/empty/budget outcomes; `bounded replay…` і `cancel/restart/dispose…` окремо перевіряють restart, identity, timers та stale callbacks. |
| **Timeout саме всередині preparation після restart → новий успішний job** | Цієї композиції раніше не було. У `2934fbb` додано **один** regression `i: preparation deadline після restart…` у [fit-scheduler.test.ts](../test/unit/fit-scheduler.test.ts): справжні scheduler → executor → evaluator → calculator через fake transport/tasks і монотонний fake clock. Після реального parsing clock проходить real cap; чинний gate породжує точну typed diagnostic. Перевірено matched identity/snapshot, caps `1000/1495`, нуль point evaluation при failure, current без recovery/зайвого Worker, наступний job уже пізніше за весь deadline попереднього з незалежним `[-3,5]`, ігнорування old/duplicate result та cleanup. Це контрольований boundary-case, не реконструкція timing reviewer-прогону. |
| Повний контекст наступної browser assertion failure | У [helper `estimated`](../test/browser/fit-scheduler.check.mjs) strict assertion лишається `status==='estimated'`, але message тепер `JSON.stringify(publication)`: повний result/diagnostic, identity, snapshot. Action і response не повторюються. Ізольований виклик **того самого helper** на оригінальній matched failure підтвердив один `ERR_ASSERTION`, actual `preparation-failed`, expected `estimated` і повну publication у message; на збереженому estimated `[-3,5]` success path збережено. |

Історичні перевірки refinement `2934fbb`, виконані 26.10.2026, Node **24.22.1**, npm **11.19.1**:

- Тодішній остаточний `node --test tools/neural-network-lab/test/unit/fit-worker.test.ts tools/neural-network-lab/test/unit/fit-scheduler.test.ts` — **43/43**, без fail/cancel/skip. PATH — наявний `/tmp/nnlab-h-invalidation/node/node-v24.22.1-linux-x64/bin/`; продуктові caps не змінювалися, штучний час належить лише тесту.
- `npm run typecheck -w @courses-tools/neural-network-lab` — успішний. Новий regression входить до TypeScript перевірки.
- SHA-256 original JSON і пакета, точна відповідність selected request/result metadata, actual wire/request guards, snapshot, cleanup та diagnostic/helper assertion перевірені без нового browser run під час того refinement.

Під час refinement `2934fbb` повний browser gate та npm test/build **не повторювалися**: продукт був незмінним, browser-зміна стосувалася лише message assertion; її перевірили на artifact, а scheduler regression — цільовими unit/integration і typecheck. Авторський **167/167** лишається попереднім доказом, не новим повним gate оновлених тестів. Під час документаційного очищення `7d9feaf` runtime-перевірок також не було; постійні тести та fixtures збережені.
## Діагностика g-ready у test harness

Зміна від бази `7d9feafd452bfa0c45503cf43f1dc1f3c9bd2fdc`, гілка `plan/neural-network-lab`, 26–27.10.2026. У [g runner](../test/browser/curve-fit-session.check.mjs) первинна відмова `ready()` тепер перед dispose/page.close/browser.close викликає наявний [bounded collector](../test/browser/fit-diagnostics.mjs). [Координатор cleanup](../test/browser/curve-fit-readiness.mjs) також збирає стан, якщо parent cancellation починає cleanup під час незавершеного ready. Для сторінки виконується одна collection; її читання й запис мають спільний deadline **1000 мс**, abort запису та заборону починати запис після запізнілого читання. Collector повертає ту саму початкову помилку; cleanup намагається виконати всі дії, записує свої помилки окремо й не підміняє первинну. Без первинної відмови cleanup assertion продовжує провалювати тест.

Знімок містить scenario, requested source та індекс create-випадку **від нуля**, фактичний source/versions/viewport, DOM і session extent, останні display phase/message, interactive phase/current або previous publication з identity/result/diagnostic/failure/recovery, accepted key/target/publication та окремі canFit guard checks. Геометрія зберігає діагностики й агрегати без масиву sampled vertices: до 8 кривих, до 16 diagnostics/gaps кожної. Спільна траса обмежена **256** подіями з `performance.now()`, reader registry — останніми 4 sessions; додані create/display/ResizeObserver та native Worker post/message/error/messageerror/terminate. Worker observer зберігає native доставку й видаляє власні listeners під час terminate. Читач не викликає submit/retry/fit.

Доступ до приватного session стану додає `fitDiagnosticsPlugin({ readiness: true })` лише до Vite-збірки fixture g; точний anchor перевіряє актуальність guard-виразу `currentCurve`. Production `src`, API, Vite config, dependencies і lockfile не змінені; продуктова збірка plugin не підключає. Вісім початкових scenario bodies/assertions збережені без змін, що також звірено з базою; parent **90000 мс**, page **10000 мс**, launch **15000 мс** і продуктові budgets не змінені. Новий дев'ятий child — контроль failure-path, не retry початкового сценарію.

[Три нові coordinator regressions](../test/diagnostics/curve-fit-readiness.test.mjs) перевіряють правильний поточний case/source, порядок read → write → dispose → close, identity primary error при cleanup errors, parent cancellation із завислим читанням і незамасковану cleanup assertion без primary failure. Наявні сім [collector regressions](../test/diagnostics/fit-diagnostics.test.mjs) використані повторно, без дублювання їхніх перевірок у новому файлі.

Контрольований browser-сценарій створює **`x+q`**, очікує справжній interactive Worker result, потім ін'єктує sentinel Error у ready action. Це **не природний timeout**. Остаточний JSON до cleanup підтвердив:

- case **0**, versions epoch/math/input/viewport **0/0/0/0**, X `[-2,2]`, Y `[100,200]`, DOM/session/readExtent **800×600**;
- display **error**, message **«Символ не визначено.»**, interactive **current**, session **`1:2`**, request **`1/1`**, curve `x+q` із **`unknown-symbol`**, `symbol=q`;
- `canFit=false`, відсутні accepted curve/target/publication; blocked guards — acceptedCurve/acceptedKey/acceptedPublication; решта guards пройшли, session ще не disposed;
- **18** монотонних подій, один `evaluate`, без fit dispatch та `g-dispose` на час знімка; reader зберіг reference/data store snapshot і JSON-представлення траси. Початковий sentinel Error зберіг identity. У всьому targeted run **33** fit Worker records завершилися terminated з нулем listeners; cleanupErrors порожній.

Перевірки у фактичному середовищі **Node 24.22.0**, **npm 10.9.9**, **Playwright 1.63.0**, системний **Google Chrome 156.0.8078.47**, headless, `/opt/google/chrome/chrome`. Це інше середовище за історичний reviewer distribution. Команди з кореня репозиторію:

```sh
export PATH=/home/olexandr/.npm/_npx/17533ff5f2b7389f/node_modules/node/bin:$PATH
node --test tools/neural-network-lab/test/diagnostics/fit-diagnostics.test.mjs tools/neural-network-lab/test/diagnostics/curve-fit-readiness.test.mjs
npm run typecheck -w @courses-tools/neural-network-lab
NNLAB_CHROMIUM=/opt/google/chrome/chrome NNLAB_ARTIFACTS=/tmp/nnlab-g-ready-xtan4X/final-artifacts node --test tools/neural-network-lab/test/browser/curve-fit-session.check.mjs > /tmp/nnlab-g-ready-xtan4X/browser-final.log 2>&1
```

Diagnostic regressions — **10/10**, typecheck — успішний; результати exact-anchor transforms чотирьох модулів для fixture також пройшли TypeScript syntax stripping. Фінальний browser run після останньої правки — **10/10** (9 children + parent), **29771.563433 мс**, exit **0**, без fail/cancel/skip. Перед ним був один development run тієї самої browser-команди з `NNLAB_ARTIFACTS=/tmp/nnlab-g-ready-xtan4X/artifacts`, log `browser.log`: **8 pass / 2 fail / 0 cancelled**, **30292.505229 мс**, exit **1**. Усі вісім початкових children пройшли; впали новий child і parent summary через хибне порівняння JSON без undefined-полів із прямою browser-відповіддю. Виправлено лише новий assertion: обидві траси порівнюються в JSON-представленні. Фінальний повтор був потрібний через цю правку; assertions початкових сценаріїв не послаблено.

**Історичний g-ready timeout не відтворився в жодному з цих двох запусків.** Контрольована відмова перевіряє діагностичний шлях, не встановлює причину reviewer timeout і не доводить його виправлення. Зависання/недоступність діагностики перевірені fake transport/clock у regressions, не природним browser stall. Повний browser gate, npm test/build та повтор preparation diagnostic не запускалися. Довготривалі факти перенесено сюди; під час завершальної перевірки одноразові logs/JSON і сам `/tmp/nnlab-g-ready-xtan4X` уже відсутні, у Git їх немає. Це не потрібні fixtures; збережені вище шляхи описують виконані команди, а не доступні артефакти. Поточний refinement очікує review.
## Залишковий технічний блокер і потрібна перевірка

Прогалину **«невідома typed diagnostic f.2 після restart» закрито** оригінальним артефактом. Підтверджений результат — дозволена контрактом preparation budget-відмова з правильною identity й cleanup. **Підтвердженого продуктового контрприкладу restart/deadline/fences серед цих доказів немає.** Це висновок про наявні докази, не універсальна гарантія відсутності дефектів.

З дев'яти первинних child-симптомів один тепер ідентифіковано як `preparation-failed/time-budget`; підрахунок **147 pass / 17 fail / 3 cancelled** не змінюється. Решта **вісім** симптомів лишаються причинно невирішеними: g-ready, h `-(5+5)` actionability до fit, screenshot/font wait, inspector click, два navigation/load waits, Worker pong і keyboard-pan redo click. Три parent timeout та чотири closed-target каскади зберігають попередню класифікацію. Відмови не доводять неправильні математичні числа, history commit чи stale-result acceptance: відповідні assertions не є зафіксованою причиною падіння.

Перед сукупним прийманням потрібен конкретний технічний розбір цих восьми симптомів. Для g-ready тепер є [перевірений контрольованою помилкою collector](#діагностика-g-ready-у-test-harness), але failed-state природного timeout досі відсутній; для h — наявний collector `23b4ba5` при click; для font/load/pong/click — потрібні стани відповідної невдалої операції. За потреби нового цільового порівняння distributions слід зберегти ті самі source/limits/assertions і зафіксувати нові вимірювання. Це потрібні майбутні failure-state перевірки, **не повторне добування вже знайденої diagnostic, не повтор повного gate до green і не вимога недоступної історичної телеметрії**. Новий цільовий g run не розв'язує історичні причини.

Авторський **167/167** та reviewer passing screenshot regression/themes/narrow/point-fit/f.1 не підміняють незелений reviewer gate. E2.9d.2i/E2.9d.2 залишаються відкритими; документаційне очищення й новий g-ready diagnostic coverage не закривають приймання; повний A-02 залежить від E2.11/E11.1, E2.9d/E2.9 і глобальні PERF/O-04 відкриті. E2.9e та наступні етапи не починаються.
