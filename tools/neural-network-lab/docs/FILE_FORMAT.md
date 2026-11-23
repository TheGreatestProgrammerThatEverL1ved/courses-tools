# Переносний файл NN Lab v1

Перший продуктовий формат P3 — один UTF-8 JSON-файл `<назва>.nnlab.json`. Він не є форматом дослідницьких E0/R5 fixtures: попереднього продуктового файлового релізу не було. Немає заявленої сумісності з E0 або файлами Desmos. [STATE-01–04](../REQUIREMENTS.md#збереження-стану-доступність-і-надійність) залишаються нормативними вимогами.
## Envelope і дані

| Поле | Значення / контракт v1 |
| --- | --- |
| `format` | `courses-tools/neural-network-lab` |
| `schemaVersion`, `mathSemanticsVersion` | Схема 1; математична семантика 1 (до P6) або 2 (P6); невідомі значення відхиляються |
| `requiredCapabilities` | Унікальні підтримані можливості; для наявних даних обов'язкові відповідні capabilities |
| `metadata` | Stable `documentId`, непорожня `title` до 200 символів |
| `document` | `entities`, `items`, `viewport`, `initialization`, необов'язкові `network`, `complexMode:true` |
| `selection` | `selectedEntityId`, `selectedItemId`, `selectedNetworkId`, `numericDraft` (кожен nullable) |
| `workspace` | Три додатні normalized `columns`, `networkRatio` між 0 і 1 |
| `bindingStates` | Для кожного linked item: `itemId` та явний `live` або `missing-source` |
| `resourceIds`, `resources` | Точний manifest усіх байтів, що належать цій демонстрації; пропуск/дублювання відхиляється |

Capabilities: `calculator.items.v1`, `network.feedforward.v1`, `initialization.v1`, `resources.png.v1`, а для параметричних bindings — `network.parameter-slice.v1`. Unknown required capability відхиляється. Unknown fields також відхиляються: нова семантика не губиться через нормалізацію.

Math items зберігають source, stable ID/parentId, порядок у масиві, styles, labels, visibility, необов'язкові slider settings та binding `{networkId,neuronId,quantity}`. Folder/note — буквальний текст. Source linked item відповідає binding token, а формула відновлюється з мережі. Видалений source дозволений тільки з явним `missing-source`; імпорт не переприв'язує ID. Звичайний некоректний математичний source (наприклад `1+`) є допустимою чернеткою й отримує локальну діагностику після ізольованої перевірки.

C1-LINK додає до v1 capability `network.parameter-slice.v1`, обов’язкову тільки за наявності такого binding. Звичайний input-зріз лишається `{networkId,neuronId,quantity:'z'|'a'}`. Параметр→нейрон: `{networkId,neuronId,quantity:'a',parameterId}`; параметр→MSE: `{networkId,quantity:'loss',parameterId,targets:[{neuronId,value},…]}` без `neuronId` верхнього рівня. `parameterId` посилається тільки на вагу/bias, targets мають унікальні ID й скінченні значення (1–64); живий loss містить рівно всі актуальні виходи. `source` — канонічний `bindingSource()` token. При видаленому параметрі/нейроні або іншому наборі виходів потрібний `missing-source`. Старі readers відхиляють нову required capability; новий reader читає старі v1 без міграції. Targets копіюються й заморожуються; current входи та інші параметри беруться з network. Обчислені криві/значення MSE у файл не потрапляють.

Network зберігає всі actual stable IDs, independent weights/biases, input values, activations і sweepInputId; fixed inputs — інші current input values, visible outputs — linked items та їхня visibility. `initialization` — прийняті незалежні distribution/scale/offset weights/biases. Зміна локальних незавершених полів UI не змінює прийнятих налаштувань; явна рандомізація атомарно фіксує налаштування й фактичні параметри. Import не робить нового draw. Ініціалізація ваг і bias не має seed; [вибірки формул P6](#статистика-й-вибірки-p6) — окрема можливість.

Локальні незавершені exact-number drafts інспектора не підміняють збережені скінченні параметри. Legacy numeric entity draft має явний текстовий запис у selection; математичні source drafts зберігаються в items. Worker jobs, computed frames, AST/cache, object URLs, undo history, playback flags та тема не входять до файла.
## Підтримуваний origin і stable IDs

Калькулятор, мережа та файл **без media** працюють також через звичайний HTTP/LAN. Нові сутності отримують UUIDv4 єдиним `createUuid`: native `randomUUID` за наявності, інакше CSPRNG `getRandomValues` із version/variant bits. Weak random/time/index fallback немає. Import не перегенеровує ID. Явне створення копії змінює ID і переписує внутрішні посилання; для коротких історичних ID копія використовує короткі ідентифікатори в межах нової роботи, щоб не роздувати ключі збереженого shuffle. Доступність API: [randomUUID — secure context](https://developer.mozilla.org/en-US/docs/Web/API/Crypto/randomUUID), [getRandomValues — також insecure context](https://developer.mozilla.org/en-US/docs/Web/API/Crypto/getRandomValues).

## Ресурси та обмеження

Resource record: `{id,mediaType,byteLength,sha256,encoding:"base64",data}`. P3 ввів PNG byte depot; [P7](#інтерактивні-матеріали-p7) використовує той самий manifest для PNG/JPEG/WebP. Для попереднього PNG MIME/signature/IHDR і pixel budget перевіряються до decode, SHA-256 — до приймання, decoded dimensions мають збігатися з header. Object URLs не є переносними ресурсами. HTML/JS/SVG не приймаються як зображення, нотатки/підписи залишаються текстом.

Guards: 32 MiB файла перед читанням, 8 MiB одного ресурсу, 20 MiB усіх raw bytes, 16 000 000 пікселів одного растра, 32 000 000 пікселів усіх ресурсів із розміщенням (спільний `resourceId` враховується раз), до 128 ресурсів, 400 000 JSON nodes, depth 96. Документ разом із його Undo/Redo утримує до 64 MiB різних стиснених Blob; за потреби редактор відпускає найстаріший префікс Undo. Interactive sampling/wire/source caps не підняті. JSON/base64 додає приблизно третину до media bytes; це не O-04 гарантія peak memory.

Parsing, migration, structure/ID/reference validation, SHA-256, decode та candidate trial CE/forward виконуються окремим короткоживучим module Worker. Для SHA-256 ресурсів використовується browser SubtleCrypto; потрібний secure context (localhost або HTTPS). За його відсутності шлях із media повертає явну capability-помилку з пропозицією HTTPS/localhost до заміни роботи. Відсутній API не називається пошкодженим файлом; hash не пропускається. Ця вимога не блокує файл без media через HTTP/LAN. API: [digest](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/digest), [Worker createImageBitmap](https://developer.mozilla.org/en-US/docs/Web/API/WorkerGlobalScope/createImageBitmap), [URL revokeObjectURL](https://developer.mozilla.org/en-US/docs/Web/API/URL/revokeObjectURL_static). Object URLs і decoded handles не є файловими посиланнями.
## Import, export і міграції

Експорт захоплює одну узгоджену роботу з назвою й ресурсами. Пізніші правки не додаються до вже запущеного download і залишаються dirty. Підготовка кандидата не змінює поточний store. File-picker cancel, validation failure та cancel імпорту не змінюють document/resources/workspace/selection/history. Застаріла Worker-відповідь не застосовується.

Після validation dirty-стан оцінюється знову. Для dirty роботи відкривається modal з «Експортувати поточну», «Замінити», «Скасувати». Експорт не дає автоматичної згоди на заміну. Успіх `replaceWork` публікує всі поля одним snapshot, збільшує epoch, завершує жест і очищує history; interactive/fit sessions відкидають старі jobs. Editors/parameter controls перемонтовуються з унікальними epoch keys; native MathLive undo та локальні незавершені поля починаються заново, queued callbacks не повертають дані старої роботи. Computed data відновлюються з source/параметрів.

`migrateReleased` приймає лише випущену v1. Чистий `runMigrations` працює над копією, вимагає рівно один перехід `N → N+1`, перевіряє результат кожного кроку й завершується повним structural/resource/runtime validation. Наразі production registry переходів порожній. Test fixture з переходами 1→2→3 є **синтетичним тестом механізму**, не заявою про випущені v2/v3. Невідоме майбутнє, невідома семантика й відсутній ланцюжок відхиляються без зміни роботи.

## Розширення P4 у v1

`plane.coordinates.v1` потрібна за наявності `viewport.coordinates`: осі x/y мають `scale` (linear/log), `visible`, `label`, `step` (додатне число або null для auto); спільні `grid` (none/cartesian/polar) та `angle` (radians/degrees). Log-bounds мають бути додатними, polar grid потребує linear axes. Відсутність налаштувань зберігає released bounds/default axes.

Новий exporter позначає math items capability `calculator.extended-real.v1`; нові readers підтримують scalar/trig/conditions/implicit/inequality/parametric/polar source, старі readers відхиляють marker. Released v1 без marker імпортується зі збереженим `legacySyntax:true` у math items: authored tau залишається старим добутком t·a·u, r=... — scalar-визначенням, буквальний старий source/IDs не переписуються. Legacy flag переноситься наступним export і потребує marker; інші значення flag відхиляються. Це нормалізація профілю всередині schema v1, не вигаданий schema v2 migration.

`parameterBounds:{min,max}` у math item містить два source-рядки по 1–1000 символів, вимагає `plot.parameter-bounds.v1` і перевіряється разом із dependencies. Обчислений інтервал, vertices, features, Worker jobs та кеші не серіалізуються. Обидві версії envelope лишаються 1; розширення явно маркуються capabilities. Усі нові P4 типи мають завершити portability gate до фінального review пакета.

## Залежні межі слайдера P4

Math item може містити `sliderBounds:{min,max,step}` — три непорожні source strings до 1000 символів кожна. Це поле взаємовиключне зі статичним числовим `slider`; його source входить до загального source budget документа. Поле потребує `calculator.slider-bounds.v1`. Некоректна математична формула межі зберігається як authored draft і після import знову дає локальну діагностику. Обчислені числа, dependencies і slider diagnostics у файл не входять. Старі документи зі статичним `slider` читаються без зміни значень.

## Typed values P4

Modern mathematical items у новому export мають `calculator.values.v1` разом із `calculator.extended-real.v1`. Це явний marker семантичного покоління, а не heuristic пошук назви функції в source. Він покриває typed points/polygons у змінних і викликах; форму document item не замінено. Reader вимагає marker для modern math; released v1 без extended-real marker далі нормалізується до legacySyntax. Вкладені legacy tuples не набувають нової семантики. Point drag зберігає нові authored координати/спільні значення в тих самих stable source IDs; gesture ownership, jobs, derived values і geometry не серіалізуються.

### Збережені shuffle outcomes P4

Optional `MathItem.shuffleOrders` — масив `{site,order}`: site є шляхом операції у raw AST, order — фактична перестановка stable element keys. Для різних наборів аргументів одного site допустимі окремі записи; повторення того самого key set, duplicate keys, sparse/getter fields і надмірні масиви відхиляються. Ліміти: 32 записи, 4096 ключів у permutation, 4096 UTF-16 units у ключі та 100000 units усіх site/keys одного item; записи входять до спільного source/metadata budget документа. Поле потребує `calculator.shuffle.v1`. Seed замість outcome не зберігається; import відновлює той самий порядок, без draw. Обчислені lists/point sets/branch AST/geometry у файл не входять.

### З’єднання наборів P4

Optional `MathItem.connectPoints:true` потребує `plot.point-connections.v1`. Відсутність поля означає лише маркери. Інші значення відхиляються; явна команда вимкнення прибирає поле. Налаштування змінює math revision і має спільний Undo/Redo. Похідні `connectionSegments` і `branchKeys` належать тільки Worker geometry, у portable file їх немає.

### Generator source P4

`calculator.generators.v1` потрібна за наявності modern `for`/ellipsis range source в item або його parameter/slider bounds. Marker охоплює також invalid draft; released legacy source не отримує нової семантики. Зберігається authored source, а не матеріалізовані результати. Composite `G` element keys у realized shuffle є length-prefixed namespaces/inputs і відтворюються після import; duplicate переписує лише локальні owner IDs.
## Живі характерні точки P4

Optional `MathItem.featureBinding` вимагає `plot.live-features.v1`. Trace binding: `{kind:'trace',symbol,sources:[curveId],x}`. Інші види: `{kind:'root'|'intersection'|'minimum'|'maximum',symbol,sources,interval:[min,max],ordinal,expectedCount}`. Intersection має два різні source IDs, решта — один. `symbol` — canonical point identifier; interval скінченний min < max, `0≤ordinal<expectedCount≤64`. Поля, типи, кількість джерел, sparse/accessor arrays та діапазони строго перевіряються й копіюються. Математичний результат не серіалізується.

Source live item — канонічний `featureSource(binding)` token, який у редакторі показується readonly. У Worker descriptor перетворюється на поточне point value до обчислення залежних формул. Source/IDs оригіналу повертаються у публікації; provisional значення для аналізу source dependencies не публікуються. Cyclic/missing/changed-branch та budget failures мають діагностику, а не fallback coordinate. Порядкова гілка визначається в збереженому інтервалі; зміна її кількості або partial search не дозволяє непомітно переприв’язати точку.

Незалежна копія — звичайний mathematical item із числовим point source без `featureBinding`. Порядок/Undo/Redo/labels/styles спільні з іншими items. Duplicate папки переписує лише source IDs у скопійованому піддереві, зовнішні references лишаються зовнішніми. Missing source ID зберігається й після import дає діагностику; `bindingStates` лишається manifest мережевих bindings, feature descriptor не підмінюється координатами. Старий reader відхиляє required capability, а не губить live-семантику.

## Таблиці P4

`kind:"table"` потребує `calculator.tables.v1`, `calculator.extended-real.v1` і `calculator.values.v1`. Table item містить `id`, `parentId`, впорядковані `rowIds` та `columns`. Кожний стовпець містить `id`, `plotId`, canonical `symbol`, `formula:null|string`, `cells:[{id,source}]`, `visible`, `connectPoints`, `curveStyle` і `pointStyle`. Довжини всіх cells дорівнюють кількості authored rowIds; ID власника, рядків, стовпців, серій і комірок унікальні в усьому документі. Перестановка рядків переносить відповідні cell IDs, а duplicate створює нові IDs. Symbol definitions при duplicate зберігаються за тим самим правилом, що й у звичайних math items; конфлікт імен має явну діагностику.

`formula:null` вибирає ввідні комірки. String formula, включно з некоректною чернеткою, вибирає readonly обчислений стовпець; попередні cells зберігаються для повернення до ручного вводу. Для generator source у formula/cells додатково потрібна `calculator.generators.v1`. Ліміти: 2–32 стовпці таблиці, 1–4096 authored rows, сумарно до 4096 збережених комірок і 4096 стовпців документа; джерела входять у спільний source budget. Порожні та математично некоректні cells допустимі як чернетки.

Computed values, додаткові рядки зовнішніх списків, фізичні slot positions, локальні diagnostics, helper definitions і point geometry не серіалізуються. Вони відновлюються чинними parser/resolver/Worker. Невідомі capabilities/fields, неузгоджена форма та повторені IDs відхиляються до заміни документа. Старі файли без table items читаються своїм попереднім шляхом.

## Колір і залежний вигляд P4

Color source у modern формулі або в `presentation` потребує `calculator.colors.v1`; marker охоплює некоректні drafts. Обчислені кольори не серіалізуються. `MathItem.presentation` та `TableColumn.presentation` — optional об’єкти з authored source strings, що потребують `plot.dependent-presentation.v1`. Поля: `curveColor`, `pointColor`, `curveWidth`, `curveOpacity`, `curveLine`, `pointSize`, `pointOpacity`, `pointFilled`, `visible`, `curveLabel`, `pointLabel`, `curveLabelVisible`, `pointLabelVisible`. Типи, невідомі поля, getters і source budgets перевіряються до зміни документа. Обчислені `presentationResult`, dependencies, styles і labels існують тільки у Worker publication.

Optional `TableItem.shuffleOrders:[{rowId,orders}]` зберігає фактичні outcomes для formulas/cells/series presentation і потребує `calculator.shuffle.v1`. `rowId` має належати column/cell/plot цієї таблиці; повтори й чужі owners заборонені. Shapes і budgets кожного `orders` такі самі, як у MathItem. Редактор видаляє outcomes лише разом із їхнім власником; duplicate переписує локальні owner/row/namespace keys. Перемішування є однією явною history-командою. Seed або новий random draw під час import не замінює збережений порядок.

Worker-owned `tableExpression` є лише похідною пропозицією source для перетворення придатної scalar-кривої. У файл входять створені authored формули стовпців і комірки; classification plan, обчислені значення й геометрія не серіалізуються. Формула з `for` автоматично потребує `calculator.generators.v1`.


## Параметричні й мережеві характерні точки P4

`featureBinding.parameter:true` потребує `plot.parameter-features.v1` разом із `plot.live-features.v1`. Для trace поле `x` тоді зберігає native t/θ, а не Cartesian X. Для root/intersection/minimum/maximum `interval` та `ordinal` належать native параметру; ordinal визначається в порядку параметра, `expectedCount` зберігає вимогу повноти. Search interval перетинається з чинними bounds кривої. Зміна типу джерела на непараметричний не переінтерпретує descriptor: показується діагностика. Flag дозволений лише як true; невідомі поля й getters відхиляються. Без нього зберігається попередня scalar-X семантика.

Жива точка, серед source IDs якої є збережений network binding, додатково потребує `plot.network-features.v1`. Source IDs і модель зберігаються звичайними model/binding полями; розгорнута формула мережі або обчислена feature coordinate не підміняє рецепт. Обидва нові markers перевіряються до атомарного відкриття документа. Старі descriptors без цих розширень читаються своїм попереднім шляхом.

## Характерні точки сімейств і неявних кривих P4

`featureBinding.branches` — масив ключів елементів, узгоджений із `sources`: string позначає stable list key, null — scalar source. Принаймні один ключ має бути string; довжина ключа до 4096, sources — один або два. Marker `plot.family-features.v1` обов’язковий. Ordinal/count належать обраному ключу та kind, а не всьому сімейству. Duplicate переписує локальні source IDs і structured namespaces ключів; зовнішні references зберігаються.

Неперервний генератор використовує поєднання `branches` та `parameter:true`: ключ належить оригінальному runtime елементу, інтервал — native параметру. Окремого generated flag немає. `branches` також сумісний із `spatial` для перетину сімейства з неявною кривою; `spatial` і `parameter` одночасно не дозволені. Якщо два source мають native параметри, додається `secondInterval`. Export вимагає всі відповідні capability markers; координати й тимчасові proof metadata не підміняють рецепт.

`featureBinding.spatial:[yMin,yMax]` потребує `plot.implicit-features.v1` та зберігає скінченний Y-інтервал неявного дослідження. Для trace додаються обов’язкові `ordinal`/`expectedCount` у порядку Y при збереженому X. Для root/intersection чинні `interval`/`ordinal`/`expectedCount` визначають X-пошук; `spatial` визначає другий вимір implicit/implicit intersection. Зміна типу джерела не переінтерпретує recipe. Неявний перетин із параметричною кривою використовує native parameter descriptor.

`featureBinding.secondInterval:[min,max]` дозволений лише для `kind:intersection` разом із `parameter:true`; потрібний додатковий `plot.paired-features.v1`. Перший `interval` належить першому source, `secondInterval` — другому. Обидва перетинаються з чинними source bounds; гілки впорядковуються за першим, потім другим native параметром. Обчислені координати, proof boxes та runtime trace metadata не серіалізуються.

Усі markers перевіряються до атомарного відкриття. Нові intervals/keys мають data-only validation; невідомі поля, getters, несумісні простори та недопустимі ordinal/count відхиляються.
## Аналіз і комплексний режим P5

`calculator.analysis.v1` потрібна за наявності [синтаксису аналізу](SYNTAX.md#профіль-аналізу-p5). Перевіряються source math items, формули стовпців і комірок, parameter/slider bounds та вирази presentation, включно з чернетками. У шаблоні підпису аналізуються лише інтерполяції `${…}`, не буквальний текст. `calculator.complex.v1` потрібна за наявності `document.complexMode:true` або явних complex-викликів у modern source. Для файлів із математичними рядками або таблицями P5 markers потребують `calculator.extended-real.v1`, щоб імпорт не переосмислив формули як legacy. Якщо збережено лише режим без математичних рядків і таблиць, `calculator.extended-real.v1` не потрібна. Відсутність `complexMode` означає дійсний режим; `false`, `null` та інші значення поля відхиляються. Команда перемикача входить до Undo/Redo й змінює `mathRevision`. У разі відсутності необхідного marker імпорт відмовляє без заміни роботи.

Немає полів для Measurement, regression-параметрів, залишків, метрик, recursion memo, job identity, analysis projection чи комплексної геометрії. Відновлюються authored source, list/table data і режим. Після застосування кандидата новий epoch відгороджує попередні результати; окремий Worker обчислює нові значення. У файлах P5 обидві версії envelope — `1`; старі readers відхиляють нові обов’язкові markers, не втрачають нову семантику мовчки.
## Статистика й вибірки P6

`schemaVersion` лишається `1`. Статистичний source, збережені випадкові результати або рядки з `preStatistics:true` потребують `mathSemanticsVersion:2` і `calculator.extended-real.v1`. `calculator.statistics.v1` обов’язкова для P6 source (включно з чернетками) та `preStatistics:true`; `calculator.random-samples.v1` — за наявності матеріалізованих значень, навіть коли їхній старий виклик більш не активний. [Синтаксис P6](SYNTAX.md#статистика-розподіли-й-випадковість-p6) описано окремо.

Версія 1 не переінтерпретовує попередні колізійні токени: наприклад, старе `mean(2)` може бути `m·e·a·n·2`. Колізійний authored рядок, стовпець, його presentation або комірка отримує `preStatistics:true`, який зберігає попередній розбір без заміни source. Для нового статистичного виразу використовуйте новий рядок. У версії 2 видалення обов’язкової capability відхиляється до заміни роботи. Підміна версії разом із видаленням усіх ознак P6 із файла без вибірок може зробити його нерозрізненним від старого; це не підтриманий спосіб конвертації.

- `MathItem.randomSamples:[{site,recipe,scalar,values}]`: `site` — шлях authored вузла, `recipe` — запис його authored AST. `scalar` має відповідати формі виклику, числова константа кількості — довжині списку. Значення — однорідні скінченні числа, точки `{kind:"point",coordinates:[x,y]}` або кольори `{kind:"color",rgb:[r,g,b]}`; для `random` — лише числа з `[0,1)`. Signed zero канонізується до `0`. Стан має до 64 sites і сумарно 4096 значень на власника в межах чинного бюджету документа.
- `TableItem.randomSamples:[{rowId,samples}]` належить конкретним власникам у таблиці; чужі, дубльовані та вилучені IDs не можуть випадково переприв’язати результат. Дублювання переносить фактичні значення під нові локальні ID, видалення власника прибирає його стан. Невідомі поля, getters, sparse arrays і нечислові/nonfinite компоненти відхиляються.
- Команда створення вибірки приймає одну поточну пропозицію Worker історією одним кроком. Undo/Redo відновлює точні значення. Worker restart, рендер, область огляду, resize, вибір рядка, тема, export та import не запускають генератор. Необов’язковий seed є частиною source; зовнішнього безперервного PRNG-стану немає. Ознака recipe не дозволяє підставити старе значення іншого виклику.
- Типізовані підсумки `Statistics`, `Distribution`, `TestResult`, інтервали, числова геометрія й незавершені proposals — похідні результати, не поля файла. Зберігаються source, стилі/підписи, табличні дані та прийняті фактичні вибірки.
## Інтерактивні матеріали P7

- `document.images:[{id,resourceId,x,y,width,height,rotation,opacity}]` потребує `plot.images.v1`. ID розміщення унікальний, ресурс мусить бути в manifest. `x,y` — центр у координатах площини; додатні `width,height` вимірюються в одиницях відображуваних осей (`log10` для log-осі); rotation — візуальні градуси, opacity — 0…1. Розміщення можуть посилатися на той самий незмінний ресурс усередині роботи.
- `mediaType` дозволяє `image/png`, `image/jpeg`, `image/webp`; non-PNG вимагає `resources.raster.v1` на додачу до `resources.png.v1`, який зберігає сумісність manifest. SVG/HTML, remote URLs, MIME mismatch, недекодовні або надмірні ресурси відхиляються. Розміщення статичні: анімовані WebP/APNG та EXIF-орієнтація, відмінна від 1, не підтримуються. Для повороту такого файла спочатку збережіть звичайний растровий кадр. Базова версія envelope не змінюється.
- `document.interaction:{animations,actions,ticker,tone}` потребує `calculator.interaction.v1`. `animations:[{itemId,mode,stepsPerSecond}]`, `actions:[{id,label,assignments:[{targetId,operation,operand}]}]`, `ticker:null|{actionId,intervalMs}`, `tone:null|{waveform,frequency,volume,duration}`. Конкретні режими й величини — у [синтаксичному контракті](SYNTAX.md#інтерактивні-команди-p7). Поля `playing`, черги, напрямок bounce, таймери й AudioContext відсутні та відхиляються; поточне число лишається в authored scalar source. При відкритті всі playback-канали на паузі.
- Необов’язкове `actions[].clickSource:{kind:"plot"|"image",id}` потребує `plot.click-actions.v1`. Одне джерело належить не більше ніж одній дії; наявний ID має відповідати типу. Вилучене джерело лишається неактивним посиланням, відновлюється з тим самим ID при Undo; незалежна копія переназначає живі та відсутні ID. SVG і PNG не містять інтерактивних прив’язок.
- `tone.frequencyItemId` і `tone.volumeItemId` — необов’язкові окремі ID числових рядків; будь-яке з цих полів потребує `calculator.tone-binding.v1`. Наявні числові `frequency`/`volume` лишаються налаштуваннями для режиму без прив’язки; відсутнє джерело не підміняється цим числом. Стабільний ID зберігається при reorder та відновленні рядка; незалежна копія переназначає його, навіть якщо джерело вже видалене. Жоден поточний аудіовузол чи кешована частота не переноситься. Файли зі сталим Tone не отримують нової capability.
- Немає командного коду у файлі. Необрана або вилучена ціль може лишитися як ID/null у чернетці дії/ticker: ніякого пошуку «схожого» рядка або неявного переприв’язування. Цілі та залежності перевіряються перед запуском із поточного обчисленого кадру; невалідна дія не змінює жодного значення. Жодні URL, HTML або JS як operand не підтримуються.
- Локальна бібліотека зберігає перевірені `.nnlab.json` знімки. Імена/колекції та індекс локальних ревізій не входять у файл; відкриття застосовує поточну назву зі списку, не переписуючи давні байти. Історія роботи в IndexedDB відокремлена від Undo/Redo документа.
