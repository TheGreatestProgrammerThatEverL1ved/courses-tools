# G1-R: ізольований UI-пілот

E2.7c/preview-coverage-reported, reviewed HEAD `952e2c2a9acce912d779cd438bb1713d1c39f8fe`. Пряме доручення користувача дозволяє test-only інтеграцію та один комплексний порівняльний сеанс. Історичні G1/G1-R performance no-go зберігаються; нових null/final benchmark-серій немає. Production defaults, P1–P6, 180 ms і sampling/transport/watchdog budgets незмінні.
## Ізоляція та gates

Vite plugin застосовує fail-closed вставки лише до тестової збірки справжніх session/physical fixture. App, MathLive, store/history, input controllers, Worker/scheduler, renderer, labels/controls спільні. Production files не редагуються. Точні final publications проходять оригінальні `accept`/Fit gates; full intermediate results можуть тільки оновити visual-only preview. Точки й ordinary keyboard/button navigation використовують B.

Adapter використовує поточний post-reference-fix `CompletedGesture`. Необов'язковий аргумент versions у його input передає справжні document versions; без аргументу старий isolated harness зберігає попередню семантику. UI consumer не утримує експериментальну QA history jobs/commits/publications; recorder окремий і bounded. Finish зберігає derived arrays/provenance без full origin, latest submit має пріоритет, final/fences звільняють references. Extra geometry має compatibility та scales gates; B не втрачається.

Режим початково B, не persisted. Перемикання дозволене лише без coordinator reservation/gesture і store transaction; воно відкликає callbacks/references і перебудовує той самий target через production retry без document/history writes. Реальний coordinator визначає begin/finish/cancel; touch 1↔2 rebase не завершує token, wheel зберігає 180 ms. Styles/visibility/labels беруться з актуального store й того самого snapshot.
## Перевірки перед фізичним сеансом

Обидва режими через UI: mouse/wheel, touch/pinch і 1↔2, far origins, finish continuity/latest final, Undo/Redo, lock/cancel, source/extent ABA, стилі/видимість/підписи, point↔curve, empty/domain/partial. Незалежні numerical/gap/B expectations, queued/settled/new-gesture stale rejection, light/dark/narrow й cleanup. Окрема ordinary build inspection підтверджує відсутність pilot assets/selector/adapter і B; повний browser gate/E0/crash не повторюється.
## Один запис та аналіз

Використовується чинний physical recorder з test-only mode/build/policy/renderer observations. Build містить HEAD і SHA-256 source manifest; mode changes однозначні. Наявні duration/event/state/upload limits збережені, dropped/incomplete markers не приховуються. Policy visual observations семплюються не частіше 10 Hz, lifecycle/mode boundaries і перший final після gesture — без цього пропуску; це явно записано в report, а не приховані dropped events. Renderer observations через store застосовуються симетрично в B/G1-R до 10 Hz; boundaries мають окремі observations. Діапазони кожного реального numeric segment і truncation flags зберігаються. Окремий bounded debug trace не є recorder. Truncated geometry позначається; renderer commit/rAF/replay не прирівнюються до фізичного paint/UX.

Після автоматичної готовності — одна перевірена локальна/LAN адреса, та сама крива й подібний тривалий pan/zoom у B/G1-R, вигляд у русі й після відпускання, звичні Undo/Redo/lock/edit у довільному порядку. Потрібні один filename і спостереження користувача; циклічних сканувань каталогу немає. Фізичне походження підтверджує користувач. Аналіз перевіряє checksum, build/modes, completeness, lifecycle/history/доступну geometry та окремо UX-відгук. Після аналізу власний сервер/build прибираються; користувацькі записи лишаються незмінними поза Git. Факти й питання — у канонічних RESULTS/плані, потім commit/push/SHA та зупинка для review.

## G2: наступний test-only дослід

За прямим дорученням на reviewed `1254c741` додані G2×2/G2×3. [Канонічна семантика centered spans/extent, fallback, lifecycle та зафіксована матриця](../METHOD.md#g2-method); [результати, G1-R zero-net counterexample та обмеження](../RESULTS.md#g2-coverage). B/G1-R — незмінені контролі; лише G2 має захист exact final після no-change commit. Нового фізичного приймання не потрібно. Production/performance no-go збережено.

`runner.mjs` володіє server/build до browser launch і прибирає server/build/browser у finally, зберігаючи primary startup error. `cleanup.check.mjs` перевіряє справжню збірку, навмисний launch failure та успішний real browser path. `check.mjs --g2` запускає тільки змінені G2 UI-шляхи; `sampling.check.mjs` окремо перевіряє повні expanded payloads, provenance/scales, recovery та cleanup. `study.mjs --prepare` — functional підготовка; без прапора — одна компактна descriptive матриця. Main timing включає diagnostic overhead і не є performance qualification.

## G1-R: correctness та minimal/full діагностика

Після G2 no-go нове доручення виправило no-change finish також у G1-R. [Актуальна канонічна методика, certificate/commit observation, baseline та 24-trial матриця](../METHOD.md#g1-light-method); [докази й висновок](../RESULTS.md#g1-light). Старий G1/G2 control збережений у frozen sources та git history; наведені вище твердження про G2-only fix описують той історичний етап.

Тестовий pilot тепер типово має minimal diagnostics. `?diagnostics=full` явно вмикає geometry/union/halo/byte QA і detailed trace; це режим `check.mjs`/`sampling.check.mjs`. Default B та mode-switch gates незмінні. `diagnostics.check.mjs` порівнює full/min за контрольованої доставки NativeWorker, включно з actual numeric renderer, accepted metadata, history, touch/pinch, current styles/labels/visibility, ABA, rollback/recovery/dispose. Geometry/store snapshots не зберігаються в minimal trace. `check.mjs --finish-only` повторює лише сильні shared finish/cleanup probes. Для G2 це functional regression, не продовження overscan досліду.

Correctness baseline `17655e7d18c24d645a90f81ef61cf69593644744` відтворюється option `baselineRef` через adapter/controller source override; production файли та observer спільні. Build manifest містить effective source hashes. `study.mjs --g1-light --baseline-ref <SHA>` повторно використовує існуючий runner; в усіх G1 trials sampling factor 1, жодного G2 arm. `--prepare` — окрема functional підготовка, не measured серія. Lifecycle resource owner прибирає обидва build/server variants і browser навіть за startup/run failure.
