# Результати package/P1

Пакет охоплює залишок статичних E2.8–E2.11 за [основним планом](../IMPLEMENTATION_PLAN.md#product-packages); [фактичні дії UI й limits](../README.md#package-p1) описані в README. Робота виконана в окремому worktree `courses-tools-p1`, гілка `feat/neural-network-lab-p1`, база `7240cf46480ad9c0de25441324150c4fd9141df5`. Review користувача ще не виконане.
## Перевірені сценарії

- A-02/03: одночасні `f(x)=x²`, `g(x)=2x+1`, `(2,4)`; `f` прихована, `g(x)=f(x)+1` лишається коректною. Styles/labels/visibility/reorder зберігають математичні requests/publication та незалежність items.
- `a=2`, `y=ax`, `(a,a²)`: keyboard/pointer slider, exact `-3`, незалежні числа `y(2)=-6`, точка `(-3,9)`. Bounds/step, invalid exact, один Undo/Redo; Escape rollback і старий pointer tail після source interruption не підміняють документ.
- `f(3)=9` до/після reorder; видалення/Undo визначення, duplicate definitions, cycles, локальні errors зі збереженням незалежного `7`.
- Add/delete/duplicate/reorder, folder subtree, collapse без втрати формул, notes як plain text, clipboard copy, whole-wrapper/multiline fraction та atomic multi paste. Invalid payload не змінює жодного source/history; один Undo прибирає весь paste зі збереженням сторонньої source-чернетки.
- A-09: `1/x` не має хорди через полюс і містить gap біля нуля; `sqrt(-1)` локально помилкова; `sigmoid(1000)=1`, `sigmoid(-1000)=0`. Скінченні числові oracles й попередні sampling/domain regressions збережено.
- Burst/out-of-order/duplicate, source/extent ABA, selection/delete, recovery/dispose та fit intent. Fit selected unary-function отримує shared context; reorder зберігає intent, selection/delete скасовують його без revival.
- Native MathLive undo/redo, Ctrl+Enter, Tab/Shift+Tab, shared touch keyboard між двома рядками; дві теми, 1366×768 та 390×844. PNG переглянуті, narrow не має horizontal overflow; довгий список має доступний внутрішній scroll.

Нові докази — `test/unit/items.test.ts`, доповнення `sampling-scheduler.test.ts`/`curve-fit-session.test.ts` і `test/browser/items.check.mjs`. Старі fixtures переведені на canonical items та актуальний tab order; числові, geometry, lifecycle й history assertions збережені. Read-only fit diagnostics адаптовані до accepted mathematical document з per-row errors та selected drawable target.
## Команди й результати

Середовище: Node 24.22.2, pinned залежності lockfile; Chrome 156.0.8078.79 headless зі штатного browser harness. Реалізація package/P1 завершена; фінальний review користувача очікується. Фактично виконано:

| Перевірка | Результат |
| --- | --- |
| `npm run typecheck -w @courses-tools/neural-network-lab` | Усі три TS-конфігурації, exit 0 |
| `npm run build` у workspace тулу | Typecheck + production Vite, exit 0 |
| `npm test` з кореня | 4 серверні + 460 unit/integration, усі pass |
| Цільові session/point/preview/renderer після фінального уточнення статусів | 80/80 pass; додатково selected-function fit із незалежними Y-bounds — 43/43 |
| `npm run test:browser -w @courses-tools/neural-network-lab` | **253/253**, без skips/retries, фінальний повний прогін 112.99 с |
| Локальні Markdown links/anchors | 920 посилань; 47/47 старих anchors; 187/187 E-ID table rows у тому самому порядку |

Перші інтеграційні прогони виявили старі однорядкові fixtures/tab order/diagnostic hooks, ownership shared keyboard і slider tail, а також point/notice presentation. Усе виправлено й перевірено. Окремий wheel fixture спочатку доставив події через межу 180 мс як два gestures; прибрано observation round trips між native input і явно перевірено інтервал. Narrow outside-scroll regression та desktop page-edge control зберігають незалежні bounds/one-Undo assertions. Відомі build-попередження JSXGraph про direct eval та великий chunk залишаються; CSP browser regression перевіряє виконання без unsafe-eval.
## Межі та майбутній C1

C1 відбувається **після P3**, одним комплексним прийманням. Теми: редагування shared context і list history; slider та точний ввід; незалежне оформлення й selected fit; MathLive/focus/clipboard на реальному touchscreen; pan/wheel/pinch/lock у поєднанні з майбутньою мережею.

Фізичні S2–S5/outside-active/blink/preview прогалини з попередніх записів не закриті цим automation. Повні E2.9/D-04/A-02 і глобальні PERF/O-04 лишаються відкритими. Production preview B незмінний; G1-R/G2/H/C не вмикались і не були передумовою. Нова фізична JSON-сесія не запитувалась. Сирі користувацькі записи та історичні архіви не змінені.

Поза пакетом: P2–P11, повний `.nnlab.json`/cloud, залежні кольори/підписи E7.4, slider bounds E6.15, рухомі точки й animation E8.2. Вбудовані limits чинні; більш ніж 8 графічних рядків потребують зменшення списку або майбутнього окремого рішення, без мовчазного пропускання.

<a id="reviewer-gate-e3ed1fe"></a>
## Історичний незалежний gate e3ed1fe: архів перевірено в P3

03.11.2026 користувач надав `courses-tools-p1-review-e3ed1fe.zip` поза Git. SHA-256 архіву `a36fa5fc2f0dab9f95bc5608d428131788bfe5633927a8f8d41fd1e758c5de0b`; усі 7 файлів manifest перевірено за розміром і SHA-256, розбіжностей немає. Прочитано REVIEW, повний reporter output, failure-index, typed diagnostic constant `20-30` та підсумки трьох quiet-прогонів. На той момент архів і користувацькі записи збережено без змін; raw logs/dumps не комітяться. 04.11.2026 тимчасовий reviewer ZIP видалено за прямим дорученням користувача після перенесення висновків; фізичні записи та native archives збережено.

Reviewer-середовище: Node **24.22.1**, Chrome for Testing headless shell **153.0.8010.12**, Linux **6.18.57 x86_64**, `availableParallelism=8`, `cpu.max=800000 100000`, `memory.max=8589934592`. Команда: `NNLAB_CHROMIUM=/tmp/p1-verified-chrome/chrome-headless-shell-linux64/chrome-headless-shell NNLAB_ARTIFACTS=/tmp/p1-review-final-artifacts npm run test:browser -w @courses-tools/neural-network-lab`. Підсумок reporter: **139 pass / 94 fail / 8 cancelled**, 241 зареєстрований результат, 371133.23 ms, exit 1. Цей невдалий gate не замінено авторськими або quiet pass.

Failure-index містить **96 надрукованих блоків**, а не список 96 незалежних дефектів; parent/child reporter blocks не тотожні підсумковим counters:

| Клас спостереження | Блоків | Конкретні джерела й межі висновку |
| --- | --- | --- |
| Parent timeout | 8 | 90 s: curve-fit-session, focus, plot-preview, sampling, scheduler; 180 s: fit-curve, plot, touch-navigation. Це aggregate deadlines, не окремі числові помилки. |
| Закритий target | 63 | 59 `browser.newPage`, 3 `page.waitForFunction`, 1 `page.evaluate`: target/context/browser already closed. Подальші children після teardown є каскадними симптомами; архів не доводить одну причину для кожного closure. |
| Відсутній context | 1 | focus: `Browser.setDownloadBehavior` не знаходить context ID; lifecycle/teardown symptom, не доказ неправильного стану документа. |
| Локальний timeout | 22 | 3 navigation, 12 publication/condition waits, 3 locator visibility, 3 fill/click, 1 screenshot. Activations та editor зупиняються до UI assertions; items: slider bounds, list/current publication й A09; fit/keyboard/preview/lock: очікування чинної geometry або UI. Не називати всі ці waits математичними відмовами. |
| Assertion через Worker startup | 1 | fit-scheduler repeated cancel/restart/dispose очікував current, отримав контрольований `failure.code=startup-timeout`; причина затримки запуску не встановлена. |
| Читання відсутньої publication | 1 | plot production/CSP: `Cannot read properties of undefined (reading 'geometry')`. Це відсутня очікувана publication у test observation; без неї немає доказу хибної числової geometry або обходу CSP. |

Typed diagnostic `20-30`: поточний interactive frame ready; fit lane waiting/recovery `startup-timeout`, один pending intent, restart count 1, нова session ще не ready. Worker2 init at2666.3 ms, terminate at30338.3, restart init at30347.0; capture at30382.7 ms. Немає доказу `preparation-failed` або хибного результату −10. Відхилений `index-…js` request має `net::ERR_ABORTED`; його причинний зв'язок із fit startup не встановлено.

Quiet-прогони після завершення full gate, по одному файлу без конкурентних прогонів: activations **4/4**, fit-scheduler **8/8**, items **10/10**. Reviewer спостерігав memory.current близько 7.79 GB у full run та 1.58 GB у quiet, oom=0/oom_kill=0. Залежність від навантаження — можлива інтерпретація, **не доведена причина**. Setup EACCES від неповного browser archive був виправлений до валідного gate й не входить до продуктових відмов.

За архівом не встановлено нового math/data-loss/accepted/stale/history дефекту, який вимагав би зміни production до P3. Авторський P2 full **261/261**, незалежний P2 review із доручення P3 (476 unit/integration, 4 server, build/typecheck, 51 послідовний browser pass Chrome156, 1080 numerical comparisons і 360 interval checks) — окремі докази на інших умовах; вони не закривають історичний reviewer gate або PERF/O-04. Непідтверджена причина лишається невідомою, timeout/assertion/caps не послаблюються.
