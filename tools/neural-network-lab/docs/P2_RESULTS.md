# Результати package/P2

Пакет E3.1–E3.6 та E4.1–E4.5 реалізовано в окремому worktree `courses-tools-p2`, гілка `feat/neural-network-lab-p2`, від заданої бази P1 `e3ed1fe699154b41842fbe2b76f78c5b5fc9003c`. Початковий основний worktree `plan/neural-network-lab` на `7240cf46480ad9c0de25441324150c4fd9141df5` та сторонній `nnlab-comprehensive-1793642880505.json` не змінювались. Технічні перевірки завершено; приймання користувачем не проведене. Адресний розбір reviewer P1 ZIP залишається незавершеним через відсутність архіву (нижче).
## Реалізований контракт

- `src/network/model.ts`: повнозв'язний feed-forward DAG зі stable UUID для мережі, входів, шарів, нейронів і кожного weight/bias. Вхід містить лише своє числове значення. Resize зберігає префікс входів і нейронів кожного вцілілого шару, префікс прихованих шарів та окремо вихідний шар. Вага зберігається лише між тими самими суміжними endpoints. Нові inputs/biases = 0, weights = 1; видалені UUID не перевикористовуються. Undo відновлює точні старі ID; нове розширення після скорочення створює нові ID.
- `forward.ts` виконується у чинному interactive Worker через той самий реєстр Identity/Sigmoid/ReLU, що й калькулятор. Float64, без проміжного округлення/clamp; nonfinite product/sum/z/a дає явний результат помилки, включно перед Sigmoid.
- Пульт задає inputs, окремі hidden sizes (порожній список дозволяє direct input→output), outputs, layer/output activations, поточні входи й змінний вхід зрізу. Інспектор нейрона/ребра показує endpoints, точні weights/bias, z/a та підстановку. Числові чернетки локальні; exact input приймає довільне скінченне число поза slider range. Min/max/step редагуються окремо й не змінюють параметр. Один slider gesture — одна history-транзакція, Escape/blur/epoch/unmount переривають хвіст.
- Пресети `1–2–1`, `1–2–2–1` та контрольний навчальний приклад. Нова мережа має новий network ID; попередні linked-рядки зберігають походження й стають missing-source. Рандомізація запускається лише явною дією, має незалежні Uniform/Normal, scale та offset для weights/biases; входи й активації зберігаються.
- Linked z/a рядки з назвою hidden h або output y використовують звичайні item styles/labels/visibility та shared selection. Видалення джерела дає локальний missing-source, не переприв'язує його. O-03 погоджено в [LINK-04](../REQUIREMENTS.md#звязок-графіків-із-нейромережею): незалежна копія розгортає DAG і поточні fixed inputs у звичайний редагований вираз.
- Worker отримує повну модель та список явно доданих bindings. Внутрішні залежності не стають calculator rows або drawable slots. Ліміт P1 **8 графічних рядків, включно з прихованими**, збережено. Поточний marker є частиною linked-кривої, не окремим математичним рядком. Додавання понад cap дає явну діагностику для всієї геометрії; визначення й модель зберігаються.
- Для linked-кривої використовується той самий адаптивний numerical sampler із propagation діапазонів і secant slopes через DAG. Поточний forward не підміняється семплами. Multi-input slice явно називає sweep-input та всі fixed inputs; можна одночасно показати кілька outputs.
- Один interactive scheduler публікує calculator result + network formulas/forward/current points + geometry однією immutable publication. Один active/один latest pending, кооперативне cancel із task yields, watchdog/recovery та full-snapshot restart. Перевіряються session/request/epoch/revisions, row sources/IDs, network/forward IDs, відповідність marker поточним inputs і forward. Під час оновлення попередній frame позначений як попередній і приглушений; видалені binding sources/інший epoch не отримують попередньої геометрії.

Технічні запобіжники P2: до 32 inputs, 0–11 hidden layers, 1–64 neurons/layer, сумарно 20 000 weights+biases. Це локальні work guards, **не погоджене O-04 і не гарантія продуктивності**. Старі sampling/wire/source budgets не підняті. Розгорнута незалежна копія може досягти чинного source/AST budget; замість часткової копії показується помилка. Fit linked-кривої не передає службовий source у parser: для fit потрібно створити незалежну копію. Ordinary P1 selected fit зберігається.
## Перевірки

Середовище 03.11.2026: Node **24.22.2**, npm з цього Node, Chrome **156.0.8078.79** headless (`/opt/google/chrome/chrome`); Linux Mint **22.1 Xia**, kernel **7.0.0-42-generic**, x86_64; **AMD Ryzen 9 3900X**, 12 cores/24 logical CPUs, RAM **67 357 429 760 bytes** (приблизно 62.7 GiB). `os.availableParallelism()` = 24. Це авторський стенд, він відрізняється від reviewer Node24.22.1/Chrome153/8CPU/8GiB; узгоджений навчальний пристрій O-04 не встановлено.

Команди з кореня цього worktree, префікс середовища для Node24:

```sh
export PATH=/home/olexandr/.nvm/versions/node/v24.22.2/bin:$PATH
npm ci
npm test
npm run build
npm run test:browser -w @courses-tools/neural-network-lab
```

`npm run build` включає всі три typecheck-конфігурації та Vite production build усіх workspaces. Нових залежностей немає. Відомі JSXGraph direct-eval і chunk-size build warnings збережені.

| Перевірка | Фактичний результат |
| --- | --- |
| Незалежні network numerical/model/store/Worker тести | 12/12; x=0/2/4 з abs≤1e-8, Identity=10, direct 2x−3, незалежні параметри, resize/IDs, random invariants, missing/Undo/copy, 2×2, overflow/cancel; справжня calculator-копія зі scientific literals, repeated selection, independent overflow |
| Network scheduler adversarial | 4/4; altered/missing frame/IDs/inputs/markers, metadata/out-of-order/duplicates, burst 40 edits, epoch/cancel/restart/dispose |
| `npm test` після інтеграції | 4 server + 476 unit/integration, pass |
| `npm run build` | pass, включно з typecheck |
| Цільовий `node --test tools/neural-network-lab/test/browser/network.check.mjs` | 8/8 після selector fixes; наступний повний gate включає stale-frame presentation; фінальний цільовий UI/display прогін наведено нижче |
| Повний штатний browser gate | **261/261**, 0 fail/cancelled/skipped, 111.795 с; штатні 26 файлів, 23 одночасні test-file processes підтверджено через PID/PPID |

`node --test tools/neural-network-lab/test/diagnostics/sampling-diagnostics.test.mjs` — 3/3: test-only transform зберігає clocks/yields/budgets та відмовляє при невідомому anchor.

Нові тести: `test/unit/network.test.ts`, `network-scheduler.test.ts`, `test/browser/network.check.mjs`. Browser використовує реальний App/store/Worker/JSXGraph, окремий production smoke, числові oracles для renderer vertices/markers, keyboard/slider/history, slice, linked removal/Undo/copy, delayed/duplicate/epoch/dispose, світлу тему й 390×844 dark. Screenshots перевіряються окремо від математичних oracles.

Повний інтеграційний browser-прогін №1: **242 pass / 3 fail / 0 cancelled**, 110.381 с. Два первинні симптоми: fixture build відмовився через старий точний anchor `if (!snapshot.plot) return { result };` після додавання network outcome; theme-контраст шукав видалений порожній placeholder у пульті. Третя відмова — parent theme suite, не окремий симптом. Sampling subtests не стартували; каскадних browser closures і parent timeouts у цьому прогоні немає. Оновлено test-only anchor зі збереженням оригінальної гілки/clock/yield/budget та selector актуального тексту пульта зі збереженням contrast assertions. Повний прогін №2 **261/261** після цих виправлень, без підбору повторів і без зміни timeout/caps/assertions. Це не діагноз відсутнього reviewer ZIP.

Після повного gate змінено лише відображення: SVG-підписи чисел до 6 значущих цифр, зміщення edge captions і зрозуміла назва linked-джерела з UUID у розгортаних деталях. Довгі Float64 записи не перекриваються у вузькій схемі. Точні числа інспектора, параметри, Worker і математика не змінені. Build/typecheck повторено; фінальний цільовий browser UI/display gate — **8/8**, 11.347 с, включно з реальним epoch interruption pointer-tail та числовою незмінністю calculator-копії після видалення мережі. Додаткова незалежна Normal fixture перевіряє ненульові scale/offset; цільові numerical/model тести — 12/12. Попередній повний gate застосовується до незміненої інтеграції/математики/lifecycle; це не новий повний повтор після форматування.

Перший цільовий browser-прогін: 5 leaf pass, 2 leaf fail (разом із parent — 5/3). Обидві відмови — нові selectors: неоднозначний `data-item-id` одночасно на row і SVG path; exact-label `Тема` не відповідав доступній назві select. Уточнено scope до `.calculator-item` та `.theme-control select`, assertions не послаблені. Наступний цільовий прогін 8/8. Перший unit-прогін мав одну стару exact-session fixture без нового `selectedNetworkId`; очікування схеми розширено, history/epoch assertions збережено; наступний повний unit pass.
## Reviewer P1 і межі доказів

За повідомленням користувача reviewer підтвердив P1 460 unit/integration, 4 server, build/typecheck, окремо browser P1 10/10, activations 4/4, fit-scheduler 8/8. Його повний gate Node24.22.1/Chrome153/Linux/8CPU/8GiB: **139 pass / 94 fail / 8 cancelled**. Це окремий невдалий gate; авторські P1 253/253 його не скасовують.

У фактично доступному attachment-каталозі цього доручення є лише `pasted-text-1.txt`. `courses-tools-p1-review-e3ed1fe.zip`, індекс відмов і typed diagnostic не знайдені серед attachments/робочих каталогів/Downloads; запитано шлях. Тому **первинні симптоми, каскади й parent timeouts саме тих 94 відмов не класифіковано**. Повідомлення про startup/page/publication timeouts не доводить причини. Поточний gate дає новий доказ лише для наведеного авторського середовища; діагноз reviewer-прогону не вигадується.

Production preview **B** збережено. E2.9i/E2.9, G1/G2 no-go, глобальні PERF/O-04 та інші непокриті вимоги відкриті. Фізичний manual-сеанс не запитувався: комплексний C1 після P3, mouse/trackpad разом, touchscreen окремо. P3, persistence/import/export, cloud, training/backpropagation і довільне formula→network не реалізовувались. Merge в main, force-push і deployment не виконувались.

## Стан передачі

Перед commit перевірено staged diff і локальні Markdown file links (609 посилань без відсутніх файлів), `git diff --check`; transient logs/diagnostic dumps/ZIP не включаються в Git. Фінальні SHA та статус push наведено в повідомленні передачі, щоб не створювати самопосилальний commit у цьому звіті. Реалізація P2 готова до review; повне доручення не оголошено завершеним, поки немає reviewer P1 архіву для адресної класифікації відмов.
