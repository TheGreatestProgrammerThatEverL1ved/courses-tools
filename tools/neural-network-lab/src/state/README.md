# Document store E1.2 та компонування E1.3

Публічний API — [index.ts](index.ts); ядро не залежить від React. [Тести](../../test/unit/store.test.ts) перевіряють спільну роботу команд, history, selectors і метаданих Worker через цей вхід.
## Підтримані дані

`LabDocument` містить єдиний авторитетний `items` зі stable IDs, числові записи `NumericEntity` (`parameter`/`input`) та прямокутний `viewport`. Mathematical item зберігає source, незалежні стилі/підписи/видимість і необов'язкові статичні bounds слайдера; папка й нотатка — буквальний текст. `parentId` посилається лише на папку, без циклів. Копіювання на межі store ізолює mutable вхідні дані. Необов’язкова `network` P2 зберігає модель, параметри та sweep-input; canonical `initialization` зберігає прийняті RandomSettings; [файловий формат P3](../../docs/FILE_FORMAT.md) переносить ці дані. `NumericEntity.label` не є математичним символом.

Старі single-row construction patches нормалізуються один раз у `copyDocument()`. `expressionSource`/`expressionVisible`/styles/labels на snapshot — non-enumerable read views першого math item, без незалежного збереження. JSON/structuredClone містять `items`, `entities`, `viewport`, `initialization` та необов’язкову `network`; нові споживачі читають items за ID. `setItemSource(id,source)` зберігає native MathLive undo; `setExpressionSource()` — сумісний alias першого math item. `selectItem()`/`selectMathItem()` працюють з окремим `session.selectedItemId`.

`createNumericEntity({ kind, label, value })` створює UUID один раз; порядок, значення, назва й history його не генерують заново. `createEmptyDocument()` задає один порожній mathematical item `editor-expression`, порожній список числових сутностей та область `[-10, 10] × [-10, 10]` зі спільного frozen `defaultViewport`. Це також ціль кнопки [«Початковий вид» E2.9b](../plot/README.md#початковий-вид-e29b), яка використовує чинну `set-viewport`/history/no-op без окремої команди. Store копіює вхідні дані й повертає глибоко незмінні snapshots (`readonly` і `Object.freeze`), не заморожуючи об'єкти caller.

`StoreSnapshot` відділяє авторитетний `document`, службові `versions`, `session` (selection і одна активна числова чернетка), `workspace` (бажані пропорції панелей) та стан history. Обчислених значень, кривих, кешів і задач Worker у документі немає; scheduler реалізовано окремо від store в E2.5–E2.7c. `work` містить stable documentId і назву, `resources` — immutable Blob assets без object URLs. Selection/workspace входять у переносний стан P3.
## API

| Виклик | Поведінка |
| --- | --- |
| `createDocumentStore(initialDocument?)` | Перевірений початковий документ, нульові версії, порожня history. Один екземпляр є власником поточної роботи. |
| `setWorkspaceLayout(layout)` | Перевірені пропорції панелей; без document history та математичних ревізій. [Політика E1.3](#компонування-e13). |
| `setExpressionSource(source)` | Source LaTeX одного MathLive-рядка в документі; без числової history; з E2.7c збільшує `mathRevision`. Активний MathLive керує undo/redo редагування. |
| `getSnapshot()` | Стабільне посилання до наступної публікації. |
| `isNotifying()` | Read-only guard: `true` лише всередині синхронної публікації. Lifecycle відкликає ownership одразу, а rollback планує після сповіщення. Не є identity транзакції чи дозволом запису зі слухача. |
| `subscribe(listener)` | Синхронне повідомлення після узгодженого commit; аргумент і `getSnapshot()` — той самий snapshot. Повертає ідемпотентну відписку; початкового виклику немає. |
| `dispatch(command)` | `add`, `delete`, `set-values`, `rename`, `set-visible`, `reorder`, `set-viewport`, `set-curve-style`, `set-point-style`, `set-expression-visible`, `set-point-label`, `set-curve-label`. `set-values` атомарно змінює кілька записів. `reorder.ids` — точна перестановка всіх ID. |
| `beginTransaction()` → `updateTransaction(command)` → `commitTransaction()` / `cancelTransaction()` | Один жест, описаний нижче. |
| `undo()` / `redo()` | Попередні/наступні дані з новими службовими ревізіями. |
| `replaceDocument(document)` | Внутрішній wrapper: новий epoch, нова work metadata, порожні resources/selection/history; поточний workspace зберігається. |
| `replaceWork({document,workspace,work,resources,selection})` | Повна validation перед однією атомарною публікацією, новий epoch і порожня history, припинення старої транзакції. |
| `setWorkTitle(title)` | Валідована назва без математичної ревізії чи document undo-запису. |
| `select(id \| null)` | Вибір існуючої сутності або очищення selection, без undo-запису. |
| `setNumericDraft(id, text)` / `commitNumericDraft()` / `cancelNumericDraft()` | Текст окремо від останнього коректного значення. |

Кнопки undo/redo у видимості, стилі кривої та стилі точки керують **однією хронологічною history документа**, незалежно від секції, у якій розташовані. Усі мають aria-label і title «Скасувати останню зміну документа» / «Повторити останню зміну документа»; видимі компактні позначення — ↶/↷ біля видимості й «Скасувати»/«Повторити» у стилях. Наприклад, приховування → товщина 2→6 → undo спершу повертає товщину 2 зі збереженням приховування; наступний undo показує графік. Окремих чи вибіркових стеків немає; MathLive зберігає незалежну history формули. Disabled-стани усіх кнопок визначають спільні `selectCanUndo`/`selectCanRedo`.

`dispatch`/`updateTransaction` повертають `true` лише за фактичної зміни документа; no-op зберігає сам snapshot, history, redo, ревізії й не сповіщає підписки. `undo`/`redo` повертають `false`, якщо переходу немає. `commitTransaction` повертає ознаку підсумкової зміни. `commitNumericDraft` повертає ознаку **прийнятого вводу**, навіть якщо число не змінилося; тоді очищується лише чернетка. Інші session-методи повертають ознаку зміни сесії.

Невірний ID, дубль ID, нескінченне значення, неправильні межі чи режим транзакції дають виняток до публікації. Зі слухача можна читати й відписуватись; синхронні зміни store заборонені, їх треба виконати після повідомлення. Помилка слухача потрапляє в `console.error`, решта слухачів отримує стан, а завершена команда не стає відхиленою.

Selectors: `selectDocument`, `selectEntity`, `selectSelectedEntity`, `selectNumericDraft`, `selectVersions`, `selectCanUndo`, `selectCanRedo`. Відсутня сутність повертає `undefined`; draft — `null`, якщо редагування не триває. Selectors читають snapshot без побічних дій.

```ts
import { createDocumentStore, createNumericEntity } from './index.ts';

const store = createDocumentStore();
const weight = createNumericEntity({ kind: 'parameter', label: 'w', value: 2 });
store.dispatch({ type: 'add', entity: weight });
store.beginTransaction();
store.updateTransaction({ type: 'set-values', values: [{ id: weight.id, value: 3 }] });
store.updateTransaction({ type: 'set-values', values: [{ id: weight.id, value: 4 }] });
store.commitTransaction();
store.undo(); // w = 2, той самий weight.id
```
## Команди списку та source-history

`add-items`, `delete-item`, `duplicate-item`, `reorder-items`, `update-item`, `set-slider`, `set-item-value` та `batch` створюють/перевіряють повний кандидат до однієї публікації. Папки копіюються/видаляються разом із піддеревом. `batch` — один history step, навіть для заміни source порожнього item плюс вставлення кількох інших.

History зберігає IDs source, які саме ця команда змінює (paste/slider). Undo/Redo таких команд відновлюють ці source; common IDs сторонніх MathLive-редакторів зберігають актуальні чернетки. Видалений item при Undo відновлює власний source й ID. `beginTransaction([id])` групує scalar gesture; `beginTransaction()` для viewport зберігає всі актуальні source при cancel. Opaque `getTransactionToken()` відділяє callbacks різних власників. Source-ввід у scalar item скасовує його активний gesture до нового source; чужі рядки не відкочуються.

## Ревізії

Правила [§W](../../docs/IMPLEMENTATION_REFERENCE.md#workers) реалізовані для наявних типів:

| Версія | Коли змінюється |
| --- | --- |
| `documentEpoch` | Починається з 0; кожна успішна заміна додає 1, навіть для однакових даних. |
| `mathRevision` | Зміна непорожніх `[item.id, source]`, додавання/видалення параметра або зміна його значення; reorder/presentation не впливають. |
| `inputRevision` | Додавання/видалення запису поточного входу або зміна його значення. Це не команда зміни архітектури мережі. |
| `viewportRevision` | Зміна області семплювання `viewport`. |

Одна опублікована зміна збільшує кожну зачеплену ревізію рівно на 1. Кілька параметрів у `set-values` — один приріст `mathRevision`; параметр та поточний вхід разом змінюють обидві ревізії. Перестановка, підпис, видимість, selection, чернетка й саме завершення транзакції не змінюють версії. З E2.7c зміна `expressionSource` збільшує `mathRevision` рівно на 1; [plot session](../plot/README.md) надсилає цей source у Worker. Тема E1.4 зберігається окремо від store й не публікує його snapshots; [поведінка та перевірки](../../README.md#теми-e14).

Undo, redo й cancel порівнюють поточні та відновлювані дані й **збільшують** відповідні ревізії, а не повертають старі. На заміні документа три ревізії починаються з 0 у новому epoch: порівнювати їх без epoch не можна. Лічильники не обертаються при переповненні — перехід відхиляється. [protocol.ts](../workers/protocol.ts) надає `DocumentVersions` і `ComputationMetadata` (+ `requestId`); приймання відповідей, черги й бюджети належать E2.5. ID запиту й epoch мають контекст конкретного store/обчислювальної сесії.
## Транзакції та сесія редагування

Дозволена одна активна транзакція. Проміжні оновлення одразу видимі з новими ревізіями, але без undo-записів. Commit додає лише початковий документ до history; нова завершена зміна відкидає redo-гілку. Порожній жест і повернення до початкових даних зберігають history та redo. Вже опубліковані ревізії при цьому не зменшуються. Cancel повертає початковий документ **і сесію**, без нового запису undo. Помилка update залишає попередній коректний крок жесту; його можна продовжити або скасувати.

Під час жесту звичайний `dispatch`, вкладений `begin`, undo/redo й підтвердження числової чернетки відхиляються; selection, текст чернетки та `expressionSource` можна змінювати. Commit/cancel числового жесту і числові undo/redo зберігають найновіший source MathLive; зміна самого source не створює числового undo-запису. Успішна `replaceDocument` завершує жест і очищує обидві гілки history, selection та чернетку; невдала заміна зберігає все, включно з незавершеним жестом. History зараз зберігає snapshots у пам'яті без обрізання; performance-бюджети великих документів не перевірені.

Selection не є undo-дією: звичайні зміни й undo/redo зберігають поточний вибір, поки ID існує. Видалення вибраної сутності очищує вибір; її undo не відновлює фокус автоматично. Чернетка очищується після зміни значення її цілі, видалення цілі та успішного undo/redo. Редагування іншої сутності, reorder і зміни відображення зберігають чернетку. Cancel транзакції відновлює selection і чернетку її початку.

Числове підтвердження приймає лише скінченний десятковий literal із необов'язковою експонентою (`-2.5e+1`, `.5`); крайні пробіли дозволені. `''`, `-`, `1.`, `1e-`, `NaN` чи нескінченність лишаються текстом без зміни числа, history й ревізій. Cancel відкидає текст; коректне підтвердження очищує його й за потреби створює одну звичайну команду. Це механізм числового вводу, не синтаксичний профіль редактора формул O-02.
## Компонування E1.3

`StoreSnapshot.workspace: WorkspaceLayout` — частина того самого store, окрема від `LabDocument.viewport` та сесії числового вводу. `columns` — три додатні частки із сумою 1 (функції, графіки, права колонка); `networkRatio` — частка висоти мережі у правій колонці, строго між 0 та 1. Початкові значення: `[0.22, 0.5, 0.28]` і `0.58`. Об'єкт і tuple копіюються та заморожуються. Некоректний макет відхиляється до публікації; повтор того самого значення — no-op.

**Політика history:** `setWorkspaceLayout` змінює лише `workspace`, зберігаючи посилання на `document`, `session` і `versions`. Resize не створює undo-записів, не обрізає redo і не перериває математичну транзакцію. Undo/redo та commit/cancel математичної транзакції не повертають старих розмірів панелей. `replaceDocument` також зберігає поточне компонування; `replaceWork` P3 відновлює переданий workspace атомарно з усією демонстрацією. Перевірки політики — у [workspace.test.ts](../../test/unit/workspace.test.ts) та [браузерному fixture](../../test/browser/workspace.check.mjs).

UI відображає бажані пропорції з мінімальними розмірами, не записуючи тимчасову проєкцію назад у store. Перехід на вузький екран не змінює workspace. Явний resize записує нові пропорції; Escape, `pointercancel`, втрата захоплення, зміна розміру робочої області під час жесту чи unmount повертають пропорції початку жесту. Це локальне скасування UI, а не document undo-транзакція. Поведінка клавіш і розміри описані в [README тулу](../../README.md#робочий-простір-e13).

Workspace живе в пам’яті та переноситься у файлі P3. Автовідновлення після перезавантаження та згортання панелей не реалізовані. E1.3 покриває компонування; повний перенос наявних типів додає P3.
## Стиль кривої E2.8b

`LabDocument.curveStyle` — обов'язкові валідовані/скопійовані/frozen дані одного виразу. Точна схема, defaults та допустимі межі визначені в [plot/styles.ts](../plot/styles.ts) і описані в [контракті renderer](../plot/README.md#статичний-стиль-явної-кривої-e28b). `createEmptyDocument` задає типовий стиль. Некоректний стиль у команді або `replaceDocument` відхиляється до публікації документа, history, версій чи session.

`dispatch({ type: 'set-curve-style', style })` атомарно встановлює весь стиль, створює одну звичайну undo-дію та відкидає redo за правилами інших document-команд. Повтор того самого нормалізованого значення — no-op. `compareDocuments` враховує стиль як зміну документа, але виключає його з math/input/viewport-проєкцій: усі версії лишаються тим самим об'єктом. Style undo/redo зберігає найновіший `expressionSource`; MathLive сам керує undo формули. Чернетка та її числове значення під час style dispatch не змінюються; undo/redo має чинну загальну політику очищення числової чернетки.

Звичайний style dispatch під час активної числової транзакції відхиляється за наявним контрактом, UI вимкнене до її завершення. Проміжні числові значення, commit/cancel й числові undo/redo зберігають стиль у звичайному порядку document history. Редагування source не скидає стиль і не очищує redo-гілку document-команд. Перехід крива → точка → крива зберігає стиль; для точки він не застосовується. Тема лишається поза документом: `theme` — вибір семантичного кольору, custom hex не змінюється зі зміною теми.
## Стиль точки E2.8c

`LabDocument.pointStyle` — окремі обов'язкові валідовані/скопійовані/frozen дані. Схема, defaults і технічні діапазони — у [контракті renderer](../plot/README.md#статичний-стиль-точки-e28c). `createEmptyDocument` задає типовий стиль; неправильна команда чи заміна документа відхиляється атомарно.

`dispatch({ type: 'set-point-style', style })` використовує ту саму history й політику no-op/redo/транзакцій, що й [стиль кривої](#стиль-кривої-e28b). Math/input/viewport-проєкції його не містять: style-only dispatch/undo/redo зберігає об'єкт `versions` і найновіший MathLive-source. Обидва стилі незалежні й переживають редагування source, invalid → valid та криву → точку → криву. Numeric commands/commit/cancel лишаються у спільній history; стильові controls вимкнені під час активної транзакції. [Тести](../../test/unit/point-styles.test.ts) перевіряють валідацію, snapshot isolation, history та змішані транзакції. Persistence E5 не додано.
## Видимість редакторного виразу E2.8d

`LabDocument.expressionVisible` — обов'язкове boolean-поле, типово `true`. Воно стосується геометрії поточного `expressionSource` (кривої або точки) й незалежне від `NumericEntity.visible`, opacity та обох стилів. Внутрішні create/replace/command boundaries перевіряють точний boolean до публікації; `undefined`, числа, рядки й об'єкти не перетворюються на boolean. Схему файла E5 не додано.

`dispatch({ type: 'set-expression-visible', visible })` створює одну document undo-дію, без зміни source, entities, viewport, стилів або об'єкта `versions`. No-op зберігає snapshot, підписки, history та redo. Undo/redo зберігає найновіший MathLive-source; формула має власну MathLive history. Звичайна команда під час активної числової транзакції відхиляється; checkbox і кнопки history вимкнені. Numeric update/commit/cancel та undo/redo зберігають видимість за спільним порядком history.

Приховування не видаляє source чи визначення: [plot session](../plot/README.md#видимість-геометрії-e28d) продовжує звичайні обчислення після математичних змін і тримає чинні stale fences. [Тести store/renderer](../../test/unit/expression-visibility.test.ts), [session](../../test/unit/plot-renderer.test.ts). Повний UI A-03 із кількома визначеннями чекає списку E2.11.
## Статичний підпис точки E2.8e

`LabDocument.pointLabel: { text: string; visible: boolean }` — обов'язкові дані документа, окремі від `pointStyle`, `expressionVisible` та назв числових сутностей. Схема й технічна межа визначені в [point-label.ts](../plot/point-label.ts), [обґрунтування та відображення](../plot/README.md#статичний-підпис-точки-e28e). Default — порожній текст, `visible:true`; порожній текст нічого не малює.

`dispatch({ type: 'set-point-label', label })` атомарно перевіряє обидва поля, копіює та заморожує їх. Некоректна команда, початковий документ або `replaceDocument` відхиляються до публікації, зміни history/session/версій. Повтор тих самих text/visible — no-op зі збереженням snapshot, redo й підписок. Текст не обрізається, не trim-иться й не нормалізується; Unicode, пробіли та HTML-подібні рядки зберігаються буквально.

Підпис проходить спільну хронологічну document history: undo/redo з controls видимості або будь-якого стилю скасовують також останню зміну підпису. Зберігається найновіший MathLive-source; жодна label-only дія не змінює math/input/viewport ревізій, координат або стилів. Звичайний dispatch під час числової транзакції відхиляється; спільний fieldset вимкнений. Числові commit/cancel/undo/redo та зміни source зберігають підпис за чинними правилами документа. Серіалізація/імпорт/експорт E5 не додаються. [Перевірки state/history](../../test/unit/point-labels.test.ts).
## Статичний підпис кривої E2.8f

`LabDocument.curveLabel: { text: string; visible: boolean }` — обов’язкові дані, незалежні від `pointLabel`, стилів, `expressionVisible` і назв сутностей. Типово `{ text: '', visible: true }`. [curve-label.ts](../plot/curve-label.ts) перевіряє точні типи й рівно ці два власні поля; технічна межа **120 одиниць UTF-16**, без trim/нормалізації/мовчазного обрізання. [Відображення та обґрунтування межі](../plot/README.md#статичний-підпис-кривої-e28f).

`dispatch({ type: 'set-curve-label', label })` атомарно копіює й заморожує дані до публікації; невалідні create/replace/command не змінюють snapshot, history, session або versions. Повтор text/visible — no-op зі збереженням snapshot/redo/підписок. Зміни підпису проходять спільну document history, включно з чергуванням із підписом точки, стилями й видимістю. Undo/redo зберігає найновіший MathLive-source та не змінює його власної history. Label-only дії зберігають об’єкт mathematical versions, геометрію й стилі.

Під час активної числової транзакції звичайний dispatch відхиляється, controls вимкнені; numeric update/commit/cancel та undo/redo застосовують чинний спільний порядок. Source/крива/точка переходи не скидають жодного підпису. Цей підкрок E2.8f не додавав файлової схеми; поточний перенос реалізовано в [P3](../../docs/FILE_FORMAT.md). [State/history tests](../../test/unit/curve-labels.test.ts), [session tests](../../test/unit/plot-renderer.test.ts).

## Мережа package/P2

`set-network`, `resize-network`, `network-value`, `network-slider`, `network-activation`, `network-sweep` та `copy-linked` використовують ту саму document history й token-owned транзакції. `MathItem.binding` зберігає network/neuron IDs і quantity z/a; source живого рядка не редагується через MathLive. `selectNetwork()` і `selectItem()` узгоджують `session.selectedNetworkId` із linked selection, включно з повторним вибором активного рядка після ребра. Видалений source не переприв'язується. Сама selection не є математичною зміною.

Зміна sweep-input value збільшує inputRevision; fixed inputs, architecture, parameters, activations або вибір sweep-input — mathRevision. Slider bounds/step є presentation/document history. Повна політика resize та linked-copy — у [P2_RESULTS](../../docs/P2_RESULTS.md#реалізований-контракт); обчислені frame залишаються поза документом.

## Межа epoch і файловий стан P3

`network-initialization` — валідована document-команда без mathRevision; UI атомарно поєднує її з фактичними randomized параметрами. Незавершені поля distribution/scale/offset локальні. Import зберігає actual values без нового draw.

File controller тримає primitive savepoint stamp поза document/history, keyed by store; remount UI не робить правки clean й не утримує bytes старих ресурсів. Dirty охоплює всі переносні поля. Export захоплює одну coherent snapshot; пізніші правки залишаються dirty.

Новий epoch перемонтовує editors/parameter controls, скидає native MathLive undo/local drafts і припиняє старі transactions/jobs. Queued editor saves мають epoch fence; range updates потребують owned pointer/keyboard transaction. `replaceWork` не публікує проміжний workspace, resources чи selection. Невдала structural validation зберігає попередній snapshot і gesture. Формат/resource guards і compatibility мають одне основне місце — [FILE_FORMAT](../../docs/FILE_FORMAT.md).
