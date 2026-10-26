# Curve-fit: reviewer evidence de885af, продовження E2.9d.2i

Класифікацію `b86ffa5` прийнято незалежним review за повідомленням користувача. Це продовження E2.9d.2i почато з `b86ffa528fd25ecddff42fa8444ca6c351ee22a5` на `plan/neural-network-lab`: tracked-стан чистий, local/remote HEAD збігалися. Два користувацькі вхідні `.txt` у корені збережені незмінними та не включені до commit; [перший пакет](evidence/curve-fit-reviewer-de885af.txt) і [оригінальний fit-scheduler JSON](evidence/fit-scheduler-reviewer-de885af.json) доступні тут як незмінні копії доказів.

[Контракт і таблиця незалежних oracle](CURVE_FIT_CONTRACT.md#контрольні-приклади), [сукупні авторські докази i](../README.md#сукупний-доказ-e29d2i) та критерії [E2.9d.2i](../IMPLEMENTATION_PLAN.md#curve-fit-steps) збережені. Продуктовий код, залежності, математика, limits/timeouts, fences і history semantics незмінні. У поточному продовженні додано лише вузький детермінований regression та повідомлення assertion у browser-helper; перевірки й актуальний висновок наведені нижче. Це не новий повний browser run і не закриття E2.9d.2i/E2.9d.2.
## Походження та цілісність

- Review head: `de885afd3b7a1814ed0f7329828703d0ef787797`. Пакет явно не є прийманням наступного `23b4ba5`.
- SHA-256 усього пакета: `f0f2a8d1eeff2dd560bb8a1b8423f0513725b47e9ccb5591f3db174b028ec28e`.
- SHA-256 raw log: **`75349a75d2b63c7376efe88f737e914794040bd870ee1b7e415a8746513a30d6`**, збігається з metadata. Перевірено bytes між рядком `BEGIN ORIGINAL RAW REVIEWER LOG (UTF-8, unchanged bytes)` і відокремлювальним LF перед `END ORIGINAL RAW REVIEWER LOG`; LF обгортки не є частиною raw log. ANSI-послідовності й вихідні переводи рядків у копії збережені.
- Для читання створено лише тимчасову копію без ANSI; класифікаційний підрахунок — `/tmp/nnlab-i-reviewer-audit.json`. Він звіряє сирий checksum, тотожність копії, 139 child + 8 parent pass, 13 child failures і 7 parent non-pass з підсумком **167 / 147 / 17 / 3**. Це перевірка доказу, не повтор runtime-тестів.
- Build-попередження про JessieCode `eval`, розмір chunks і plugin timings та npm notices не є додатковими failed tests. Перший пакет не містив повної fit-response з `diagnostic`; згодом її знайдено в збереженому оригінальному JSON того самого прогону, [розібраному нижче](#збережений-json-typed-preparation-timeout). Timestamps усіх стадій немає; порядок блоків різних test-файлів не використовується як глобальна хронологія.
## Середовища та команди

Reviewer metadata зчитані **після** failed run, `2026-10-25T19:11:58.865195+00:00`. Авторські OS/CPU/RAM у попередньому i також описують зафіксовану конфігурацію, а не історичну утилізацію. Нижче розрізнено ідентифікацію executable та післяпрогоновий опис середовища.

| Параметр | Авторський i, наявний успішний доказ | Reviewer de885af, наданий пакет |
| --- | --- | --- |
| Browser distribution/version | **Google Chrome for Testing 153.0.8010.0**, headless | **`@sparticuz/chromium` 153.0.0**, headless binary **Chromium 153.0.8010.0**; це інший distribution |
| Executable SHA-256 | `3e74f12a575ae5c43203f01dfb6068a9283f34cabc9ba880383505197658ef58` | `53a15d6c3a3d27dfb54c4ba60278b1683136f70cf1e67e989da7dfbd3d451ef0` за metadata; executable у пакеті відсутній, його bytes тут повторно не хешували |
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

Кожне посилання нижче веде на початок відповідної відмови в незміненому пакеті. Номери `test/browser/...:N` — рядки review head `de885af`, а не нова нумерація після refinement i.

| Тест review head | Невдала операція | Класифікація та межа доказу |
| --- | --- | --- |
| [activations:139](evidence/curve-fit-reviewer-de885af.txt#L448) | `page.screenshot`, 5000 мс; `waiting for fonts to load` у screenshot helper:61, виклик:179 | Первинний screenshot/font-wait symptom. Немає доказу math або fit дефекту; конкретний font request/state не збережено. |
| [curve-fit-session:135](evidence/curve-fit-reviewer-de885af.txt#L462) | `ready()` → `window.__curveFit.canFit()`, 10000 мс; `create`:63, цикл:144 | Відмова **до start fit** у одному з п'яти source-випадків. Log не називає поточний source/phase/publication. Назва тесту не доводить, що відмовив preparation guard. Parent g також вичерпав 90000 мс; причинний порядок за цим log не відновлюється. |
| [fit-curve:212](evidence/curve-fit-reviewer-de885af.txt#L516), `-(5+5)` | `locator.click`, 15000 мс, рядок:215; кнопка знайдена, `aria-disabled=false`, остання стадія — `visible, enabled and stable` | Первинний actionability wait **до fit dispatch**, не estimator/constant-window failure. Click не дійшов до зафіксованої стадії `performing click action`. `23b4ba5` уже додає read-only collector до цієї відмови; failed-state для старого прогону не реконструюється. |
| [fit-scheduler:156](evidence/curve-fit-reviewer-de885af.txt#L531) | Після explicit restart helper:20 очікував `estimated`, отримав **`preparation-failed`**; виклик:163 | Первинна невідповідність очікуваному outcome. Попередні перевірки `done.status==='current'` та `isFitResponse` пройшли. У raw log typed diagnostic не виведено; [оригінальний JSON](#збережений-json-typed-preparation-timeout) тепер підтверджує `time-budget` з правильною identity. Часові стадії лишаються невідомими. |
| [focus:91](evidence/curve-fit-reviewer-de885af.txt#L553) | Inspector `locator.click`, 5000 мс; opener visible/enabled/stable, scroll завершено, остання стадія `performing click action` | Первинний click completion timeout. Механізм відрізняється від h actionability wait; не можна звести їх до одного доведеного тригера. |
| [focus:121](evidence/curve-fit-reviewer-de885af.txt#L572) | `page.goto`, 5000 мс, `waiting until load`, `open`:87 | Первинний navigation/load timeout. Це не assertion keyboard navigation. |
| [focus:158](evidence/curve-fit-reviewer-de885af.txt#L585) | Та сама `page.goto`/load стадія, 5000 мс | Окремий невдалий child; спільна причина з попереднім не доведена. |
| [focus:277](evidence/curve-fit-reviewer-de885af.txt#L598) | `waitForPong` у `worker-observer.mjs:21`, 5000 мс; `open`:87 | Worker readiness timeout до перевірки довгого inspector content. Parent E1.5 теж має timeout; вплив parent deadline на симптом не виключений. |
| [keyboard-pan:19](evidence/curve-fit-reviewer-de885af.txt#L613) | Redo `locator.click`, 15000 мс, рядок:42; scroll завершено, `performing click action` | Первинний click completion timeout. Не доказ невірних viewport/history чисел; вони не є assertion, що відмовив. |
## Parent та child-каскади

| Результат | Доказ | Класифікація |
| --- | --- | --- |
| Parent g, `curve-fit-session:23` | [timeout 90000 мс](evidence/curve-fit-reviewer-de885af.txt#L500); parent cleanup закриває browser | **Cancelled parent**. Перед ним у сценаріях є ready timeout, але log без часової траси не встановлює, що саме спричинило загальне перевищення. |
| g children:153, :169, :187 | [три `browser.newPage` closed-target](evidence/curve-fit-reviewer-de885af.txt#L473); тривалості приблизно 7.0 / 1.3 / 4.5 мс | **3 child fail каскади**, не три невдалі перевірки stale/dispose assertions: сторінки навіть не створені. |
| Parent E2.2, `editor:27` | [timeout 90000 мс](evidence/curve-fit-reviewer-de885af.txt#L512); cleanup закриває browser | **Cancelled parent**. Причина витрати всього parent budget не встановлена. |
| Editor child:229 | [closed-target на `keyboard.press`:309](evidence/curve-fit-reviewer-de885af.txt#L504) | **1 child fail каскад** під час teardown. Без попередньої часової траси точку початку затримки не встановлено. |
| Parent E1.5, `focus:56` | [timeout 90000 мс](evidence/curve-fit-reviewer-de885af.txt#L609) | **Cancelled parent**; preceding click/load/readiness symptoms наведені окремо. |
| Parents E2.6, h, f.2, E2.9c.2 | [E2.6](evidence/curve-fit-reviewer-de885af.txt#L88), [h](evidence/curve-fit-reviewer-de885af.txt#L173), [f.2](evidence/curve-fit-reviewer-de885af.txt#L220), [keyboard pan](evidence/curve-fit-reviewer-de885af.txt#L283) | **4 fail-зведення**, кожне має один невдалий child; власного parent timeout у log немає. |

Три g closed-target і один editor closed-target узгоджені з parent timeout та чинним `t.after → browser.close()`. Це класифікація каскадів за log і cleanup-кодом, а не твердження про виміряний момент browser crash або повну глобальну хронологію. Рядки durations показують тривалість тестів, а не зайнятий CPU час.
## Збережений JSON: typed preparation timeout

`courses-tools-reviewer-fit-scheduler-de885af.txt` містить раніше збережений `fit-scheduler-browser.json` **того самого** reviewer gate `de885af` (147/17/3), а не результат нового запуску. Шлях у reviewer workspace: `/workspace/scratch/bedae36c2e8e/review-de-full/fit-scheduler-browser.json`. SHA-256 пакета — `55b0913514da4fed042e85975d4557a034d8055d04f4660bda10bade47311506`; SHA-256 [оригінальних JSON bytes](evidence/fit-scheduler-reviewer-de885af.json) — **`620a2d3287880bc2a4991f7f6c3d11b7bfd353ea5acf88b08a505c19f8023301`**, звірений з дорученням і metadata. LF обгортки перед `END ORIGINAL fit-scheduler-browser.json` відокремлено; сам JSON збережено побітово тотожно. Associated gate log має попередній checksum `75349a75d2b63c7376efe88f737e914794040bd870ee1b7e415a8746513a30d6`.

Для scenario `bounded hang replay, error latch та explicit restart`, `records[2]` (третій Worker), самостійно повторно перевірено **чинними** `isFitResponse` і `matchesFitRequest`, а також прямим порівнянням даних:

- `sessionId=fit-1:3`, `requestId=fit-1/3`, `intentId=intent-fit-1`, versions `1/2/3/4`, source `2x+1`, `rows=[]`;
- exact echoed snapshot, включно з viewport `[-2,2]×[-1,1]`, extent `800×600`, accuracy та всіма початковими preparation/sampling limits;
- `result={status:'preparation-failed', diagnostic:{code:'time-budget', message:'Перевищено час обчислення.'}}`, без підміни на estimated;
- у записі третього Worker: init → ready → request → result з відповідним requestId; усі **три** Workers terminated, усі listener counts **0** після cleanup.

Отже, твердження, що typed diagnostic ще потрібно захопити, більше не актуальне. Не зафіксовано чужої generation, неправильного snapshot або витоку цих Workers/listeners. JSON не має монотонних stage timings: elapsed, залишок перед preparation, scheduling delay та історичне навантаження не реконструюються.
## Preparation deadline після restart

[Чинний контракт f.1](../src/workers/README.md#fit-worker-e29d2f1) і [evaluator](../src/workers/fit-evaluate.ts) задають **окремий startTime для кожного виклику/job**, перед initial task yield. Deadline — захоплений `sampling.maxTimeMs=1500`; preparation отримує `min(власний cap, floor(залишок))` для real/document time. Початкові caps у snapshot — real `1000` мс і document `5000` мс. Час preparation входить у той самий fit deadline; перед bounds він не поновлюється. Restart створює нову Worker session; наступний запит виконує новий evaluator job, зберігаючи чинні recovery limits.

Знайдене повідомлення **«Перевищено час обчислення.»** повернене typed diagnostic усередині виклику preparation. Воно відрізняється від явної ранньої гілки evaluator **«Вичерпано час fit до підготовки.»**, коли залишок вичерпано ще перед preparation. Конкретний внутрішній gate/операцію, її elapsed і співвідношення з total deadline артефакт не показує; їх не можна вивести лише з однакового code `time-budget`.

За [контрактом f.2](../src/workers/README.md#fit-scheduler-e29d2f2) така matched `preparation-failed` є завершеним **current outcome**, не transport fault, не підстава для автоматичного recovery й не дозвіл змінити viewport. Наступний явний submit може завершитися з власним deadline. Це штатна budget-відмова за чинним API; сама її поява після restart **не є доведеним дефектом restart**. Сам `time-budget` також не доводить ресурсного тиску. Строгий browser assertion, який у цьому сценарії очікує `estimated`, залишається невиконаним у reviewer run; контрактне пояснення не перетворює gate на успішний.
## Детерміноване покриття й діагностика assertion

| Потрібний доказ | Наявне покриття та реальна прогалина |
| --- | --- |
| Спільний deadline і caps preparation | [fit-worker.test.ts](../test/unit/fit-worker.test.ts), `f.1: єдиний deadline звужує preparation й не поновлюється перед c`: fake clock, точний залишок 35 мс із 40, час до preparation та після неї; expiration не стає estimated. |
| Математичні failure не спричиняють transport recovery | [fit-scheduler.test.ts](../test/unit/fit-scheduler.test.ts), `f.2: mathematical outcomes залишаються current без transport recovery`: справжні preparation/empty/budget outcomes; `bounded replay…` і `cancel/restart/dispose…` окремо перевіряють restart, identity, timers та stale callbacks. |
| **Timeout саме всередині preparation після restart → новий успішний job** | Цієї композиції раніше не було. Додано **один** regression `i: preparation deadline після restart…` у [fit-scheduler.test.ts](../test/unit/fit-scheduler.test.ts): справжні scheduler → executor → evaluator → calculator через fake transport/tasks і монотонний fake clock. Після реального parsing clock проходить real cap; чинний gate породжує точну typed diagnostic. Перевірено matched identity/snapshot, caps `1000/1495`, нуль point evaluation при failure, current без recovery/зайвого Worker, наступний job уже пізніше за весь deadline попереднього з незалежним `[-3,5]`, ігнорування old/duplicate result та cleanup. Це контрольований boundary-case, не реконструкція timing reviewer-прогону. |
| Повний контекст наступної browser assertion failure | У [helper `estimated`](../test/browser/fit-scheduler.check.mjs) strict assertion лишається `status==='estimated'`, але message тепер `JSON.stringify(publication)`: повний result/diagnostic, identity, snapshot. Action і response не повторюються. Ізольований виклик **того самого helper** на оригінальній matched failure підтвердив один `ERR_ASSERTION`, actual `preparation-failed`, expected `estimated` і повну publication у message; на збереженому estimated `[-3,5]` success path збережено. |

Фактичні перевірки 26.10.2026, Node **24.22.1**, npm **11.19.1**:

- Новий regression окремо — **1/1**, `/tmp/nnlab-i-preparation-regression.log`; це розробницька перевірка до остаточного цільового набору.
- Остаточний `node --test tools/neural-network-lab/test/unit/fit-worker.test.ts tools/neural-network-lab/test/unit/fit-scheduler.test.ts` — **43/43**, без fail/cancel/skip, `/tmp/nnlab-i-preparation-unit-final.log`. PATH — наявний `/tmp/nnlab-h-invalidation/node/node-v24.22.1-linux-x64/bin/`; продуктові caps не змінювалися, штучний час належить лише тесту.
- `npm run typecheck -w @courses-tools/neural-network-lab` — успішний, `/tmp/nnlab-i-preparation-typecheck.log`. Новий regression входить до TypeScript перевірки.
- SHA-256 original JSON і пакета, точна відповідність selected request/result metadata, actual wire/request guards, snapshot, cleanup та diagnostic/helper assertion перевірені без нового browser run.
- `git diff --check` та **426 локальних файлових посилань/anchors**, включно з 18 точними посиланнями на рядки первинного raw log, перевірено.

Повний browser gate та npm test/build **не повторювалися**: продукт незмінний, browser-зміна стосується лише message assertion; її перевірено на самому artifact, а новий scheduler regression — цільовими unit/integration і typecheck. Попередній авторський **167/167** зберігає свої межі застосовності; це не новий повний gate оновлених тестів.
## Залишковий технічний блокер і потрібна перевірка

Прогалину **«невідома typed diagnostic f.2 після restart» закрито** оригінальним артефактом. Підтверджений результат — дозволена контрактом preparation budget-відмова з правильною identity й cleanup. **Підтвердженого продуктового контрприкладу restart/deadline/fences серед цих доказів немає.** Це висновок про наявні докази, не універсальна гарантія відсутності дефектів.

З дев'яти первинних child-симптомів один тепер ідентифіковано як `preparation-failed/time-budget`; підрахунок **147 pass / 17 fail / 3 cancelled** не змінюється. Решта **вісім** симптомів лишаються причинно невирішеними: g-ready, h `-(5+5)` actionability до fit, screenshot/font wait, inspector click, два navigation/load waits, Worker pong і keyboard-pan redo click. Три parent timeout та чотири closed-target каскади зберігають попередню класифікацію. Відмови не доводять неправильні математичні числа, history commit чи stale-result acceptance: відповідні assertions не є зафіксованою причиною падіння.

Перед сукупним прийманням потрібен конкретний технічний розбір цих восьми симптомів. Для g-ready — поточний source/phase/publication/extent/Worker failure до cleanup; для h — наявний collector `23b4ba5` при click; для font/load/pong/click — стани відповідної невдалої операції. За потреби нового цільового порівняння distributions слід зберегти ті самі source/limits/assertions і зафіксувати нові вимірювання. Це потрібні майбутні failure-state перевірки, **не повторне добування вже знайденої diagnostic, не повтор повного gate до green і не вимога недоступної історичної телеметрії**. Жодну з цих майбутніх перевірок тут не оголошено виконаною.

Авторський **167/167** та reviewer passing screenshot regression/themes/narrow/point-fit/f.1 не підміняють незелений reviewer gate. E2.9d.2i/E2.9d.2 залишаються відкритими для review оновленого висновку; повний A-02 залежить від E2.11/E11.1, E2.9d/E2.9 і глобальні PERF/O-04 відкриті. E2.9e та наступні етапи не починаються.
