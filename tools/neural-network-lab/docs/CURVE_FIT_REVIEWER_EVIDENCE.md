# Curve-fit: reviewer evidence de885af, продовження E2.9d.2i

Це класифікація наданого reviewer-прогону, а не новий browser run або приймання `23b4ba5`. Продовження почато з чистого tracked-стану `23b4ba564b0eb8dae718fa9b5c8b2cc67839e6f7` на `plan/neural-network-lab`, який збігався з remote. Користувацький вхідний `courses-tools-reviewer-evidence-de885af.txt` лишається незмінним у корені; [копію пакета](evidence/curve-fit-reviewer-de885af.txt) збережено тут побітово тотожною для відтворюваного review.

[Контракт і таблиця незалежних oracle](CURVE_FIT_CONTRACT.md#контрольні-приклади), [сукупні авторські докази i](../README.md#сукупний-доказ-e29d2i) та критерії [E2.9d.2i](../IMPLEMENTATION_PLAN.md#curve-fit-steps) збережені. Продуктовий код, тести, залежності, timeouts/budgets та паралельність у цьому продовженні не змінюються. E2.9d.2i/E2.9d.2 залишаються відкритими через конкретні невирішені технічні відмови нижче; відсутність історичних метрик сама по собі не є блокером цього документаційного результату.
## Походження та цілісність

- Review head: `de885afd3b7a1814ed0f7329828703d0ef787797`. Пакет явно не є прийманням наступного `23b4ba5`.
- SHA-256 усього пакета: `f0f2a8d1eeff2dd560bb8a1b8423f0513725b47e9ccb5591f3db174b028ec28e`.
- SHA-256 raw log: **`75349a75d2b63c7376efe88f737e914794040bd870ee1b7e415a8746513a30d6`**, збігається з metadata. Перевірено bytes між рядком `BEGIN ORIGINAL RAW REVIEWER LOG (UTF-8, unchanged bytes)` і відокремлювальним LF перед `END ORIGINAL RAW REVIEWER LOG`; LF обгортки не є частиною raw log. ANSI-послідовності й вихідні переводи рядків у копії збережені.
- Для читання створено лише тимчасову копію без ANSI; класифікаційний підрахунок — `/tmp/nnlab-i-reviewer-audit.json`. Він звіряє сирий checksum, тотожність копії, 139 child + 8 parent pass, 13 child failures і 7 parent non-pass з підсумком **167 / 147 / 17 / 3**. Це перевірка доказу, не повтор runtime-тестів.
- Build-попередження про JessieCode `eval`, розмір chunks і plugin timings та npm notices не є додатковими failed tests. Пакет не містить timestamps усіх подій, failure-state JSON або повної fit-response з `diagnostic`; порядок блоків різних test-файлів не використовується як глобальна хронологія.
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
| [fit-scheduler:156](evidence/curve-fit-reviewer-de885af.txt#L531) | Після explicit restart helper:20 очікував `estimated`, отримав **`preparation-failed`**; виклик:163 | Первинна невідповідність очікуваному outcome. Попередні перевірки `done.status==='current'` та `isFitResponse` пройшли. Typed diagnostic і часові стадії відсутні; це конкретний fit-блокер нижче. |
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
## Залишковий технічний блокер і потрібна перевірка

**Для fit-приймання першочерговий блокер — причина `preparation-failed` у `fit-scheduler:163` після explicit restart для authoritative `2x+1`, де потрібен `estimated` з незалежним range `[-3,5]`.** Це не транспортна відмова: [helper `estimated`](../test/browser/fit-scheduler.check.mjs) уже прийняв `current` і wire guard, але не вивів `p.result.diagnostic` перед assertion. Без цього не розрізнити штатне вичерпання чинного deadline від parser/runtime/recovery дефекту. Пакет дозволив уточнити блокер; повторно запитувати надану команду/середовище або недоступну історичну утилізацію не потрібно.

[Fit evaluator](../src/workers/fit-evaluate.ts) фіксує один deadline, робить task yield, перевіряє час до preparation й повертає `preparation-failed/time-budget`, якщо він уже вичерпаний. Preparation також може повернути іншу typed diagnostic. Чинні повні limits запиту — sampling `maxTimeMs=1500`, real preparation `maxTimeMs=1000`, document `maxDocumentTimeMs=5000`, звужені залишком спільного deadline. Тому wall-clock затримка на yield/підготовці є **можливим механізмом**, не встановленою причиною reviewer-відмови. Підвищувати limits або вважати такий outcome успіхом не можна. Те, що default factory та f.1 на цьому ж reviewer-прогоні пройшли, не замінює failed restart-сценарій.

**Потрібна наступна вузька перевірка, ще не виконана:**

1. Для точного `bounded hang replay, error latch та explicit restart` на тому самому reviewer binary/distribution й чинних limits захопити при першій відмові **повний `done.publication.result.diagnostic`**, request/session/intent, source/rows/limits і scheduler recovery/Worker-generation events. Збір має бути bounded/read-only, з одним початковим action та тим самим assertion/error; не retry і не нова доставка. Окремо зафіксувати час start → initial task yield → preparation result та snapshot чинної cgroup-конфігурації для цього нового вимірювання. Це пропозиція діагностичної перевірки, не вже виконане виправлення або новий позитивний доказ.
2. Якщо diagnostic — `time-budget`, звірити саме нову трасу elapsed/deadline і перехід поколінь Worker; перевірити атомарну відмову без history/viewport commit. `time-budget` сам по собі ще не доводить ресурсний тиск чи причину всіх інших timeout. Інша diagnostic або чужий snapshot — конкретний контрприклад для окремого продуктового `/goal`, без зміни математики/fences тут.
3. Для g-ready захопити поточний source, accepted publication, phase, фактичний extent та Worker failure до parent cleanup; для h використати вже наявний collector `23b4ba5` на стадії click. Для screenshot/fonts та click/load/pong потрібні відповідні нові action/font/readiness стани, а не спроба реконструювати старі. У разі порівняння двох browser distributions зберігати однакові source/limits/assertions і фіксувати лише виміряну різницю; зараз причинного такого порівняння немає.

Це потреба в нових цільових failure-state доказах, а не в недоступних історичних CPU/RAM метриках. У цьому продовженні немає релевантної зміни runtime або тесту для нового повного gate; **повний gate, targeted browser runs, npm test/build не повторювалися**. Наявний авторський **167/167** зберігає свою застосовність, але не пояснює reviewer-відмови. Screenshot regression, themes/narrow, point-fit **9/9** та f.1 **5/5** у reviewer log пройшли; ці успіхи також не маскують failed f.2/g або інші первинні symptoms.

Для закриття сукупного приймання лишаються конкретні failure-state перевірки вище та узгодження результату без послаблення критеріїв. Повний A-02 залежить від E2.11/E11.1; E2.9d/E2.9, глобальні PERF/O-04 відкриті. E2.9e та наступні етапи не починаються; результат цього продовження — reviewable класифікація й документована наступна перевірка.
