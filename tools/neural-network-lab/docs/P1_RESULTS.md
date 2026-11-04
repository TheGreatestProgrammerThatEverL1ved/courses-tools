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
