# Переносний файл NN Lab v1

Перший продуктовий формат P3 — один UTF-8 JSON-файл `<назва>.nnlab.json`. Він не є форматом дослідницьких E0/R5 fixtures: попереднього продуктового файлового релізу не було. Немає заявленої сумісності з E0 або файлами Desmos. [STATE-01–04](../REQUIREMENTS.md#збереження-стану-доступність-і-надійність) залишаються нормативними вимогами.
## Envelope і дані

| Поле | Значення / контракт v1 |
| --- | --- |
| `format` | `courses-tools/neural-network-lab` |
| `schemaVersion`, `mathSemanticsVersion` | Обидві 1; невідомі значення відхиляються |
| `requiredCapabilities` | Унікальні підтримані можливості; для наявних даних обов'язкові відповідні capabilities |
| `metadata` | Stable `documentId`, непорожня `title` до 200 символів |
| `document` | `entities`, `items`, `viewport`, `initialization`, необов'язкова `network` |
| `selection` | `selectedEntityId`, `selectedItemId`, `selectedNetworkId`, `numericDraft` (кожен nullable) |
| `workspace` | Три додатні normalized `columns`, `networkRatio` між 0 і 1 |
| `bindingStates` | Для кожного linked item: `itemId` та явний `live` або `missing-source` |
| `resourceIds`, `resources` | Точний manifest усіх байтів, що належать цій демонстрації; пропуск/дублювання відхиляється |

Capabilities: `calculator.items.v1`, `network.feedforward.v1`, `initialization.v1`, `resources.png.v1`, а для параметричних bindings — `network.parameter-slice.v1`. Unknown required capability відхиляється. Unknown fields також відхиляються: нова семантика не губиться через нормалізацію.

Math items зберігають source, stable ID/parentId, порядок у масиві, styles, labels, visibility, необов'язкові slider settings та binding `{networkId,neuronId,quantity}`. Folder/note — буквальний текст. Source linked item відповідає binding token, а формула відновлюється з мережі. Видалений source дозволений тільки з явним `missing-source`; імпорт не переприв'язує ID. Звичайний некоректний математичний source (наприклад `1+`) є допустимою чернеткою й отримує локальну діагностику після ізольованої перевірки.

C1-LINK додає до v1 capability `network.parameter-slice.v1`, обов’язкову тільки за наявності такого binding. Звичайний input-зріз лишається `{networkId,neuronId,quantity:'z'|'a'}`. Параметр→нейрон: `{networkId,neuronId,quantity:'a',parameterId}`; параметр→MSE: `{networkId,quantity:'loss',parameterId,targets:[{neuronId,value},…]}` без `neuronId` верхнього рівня. `parameterId` посилається тільки на вагу/bias, targets мають унікальні ID й скінченні значення (1–64); живий loss містить рівно всі актуальні виходи. `source` — канонічний `bindingSource()` token. При видаленому параметрі/нейроні або іншому наборі виходів потрібний `missing-source`. Старі readers відхиляють нову required capability; новий reader читає старі v1 без міграції. Targets копіюються й заморожуються; current входи та інші параметри беруться з network. Обчислені криві/значення MSE у файл не потрапляють.

Network зберігає всі actual stable IDs, independent weights/biases, input values, activations і sweepInputId; fixed inputs — інші current input values, visible outputs — linked items та їхня visibility. `initialization` — прийняті незалежні distribution/scale/offset weights/biases. Зміна локальних незавершених полів UI не змінює прийнятих налаштувань; явна рандомізація атомарно фіксує налаштування й фактичні параметри. Import не робить нового draw. Seed у поточному продукті не підтримується й не вигадується.

Локальні незавершені exact-number drafts інспектора не підміняють збережені скінченні параметри. Legacy numeric entity draft має явний текстовий запис у selection; математичні source drafts зберігаються в items. Worker jobs, computed frames, AST/cache, object URLs, undo history та тема не входять до файла. Наявних playback-типів у E1–E4 немає; майбутні типи отримають власну capability, paused import і fixtures до появи в UI.
## Підтримуваний origin і stable IDs

Калькулятор, мережа та файл **без media** працюють також через звичайний HTTP/LAN. Нові сутності отримують UUIDv4 єдиним `createUuid`: native `randomUUID` за наявності, інакше CSPRNG `getRandomValues` із version/variant bits. Weak random/time/index fallback немає. Import/copy validation не генерує IDs заново; duplicate створює нові IDs і переписує внутрішні references. Доступність API: [randomUUID — secure context](https://developer.mozilla.org/en-US/docs/Web/API/Crypto/randomUUID), [getRandomValues — також insecure context](https://developer.mozilla.org/en-US/docs/Web/API/Crypto/getRandomValues).

## Ресурси та обмеження

Resource record: `{id,mediaType:"image/png",byteLength,sha256,encoding:"base64",data}`. P3 має перевірений PNG byte depot; image-placement UI E8.1, інші codecs та зовнішні URL не входять до цього формату. MIME/signature/IHDR і pixel budget перевіряються до decode, SHA-256 — до приймання, decoded dimensions мають збігатися з header. Усі ImageBitmap handles закриваються у finally; object URLs — окремі leases, що відкликаються при заміні ресурсів або dispose. HTML/JS/SVG не приймаються як PNG, нотатки/підписи залишаються текстом.

Guards: 32 MiB файла перед читанням, 8 MiB одного ресурсу, 20 MiB усіх raw bytes, 16 000 000 pixels одного PNG, до 128 ресурсів, 400 000 JSON nodes, depth 96. Interactive sampling/wire/source caps не підняті. JSON/base64 додає приблизно третину до media bytes; вимір одного bounded roundtrip не є O-04 гарантією peak memory.

Parsing, migration, structure/ID/reference validation, SHA-256, decode та candidate trial CE/forward виконуються окремим короткоживучим module Worker. Для PNG SHA-256 використовується browser SubtleCrypto; потрібний secure context (localhost або HTTPS). За його відсутності import/export PNG повертає явну capability-помилку з пропозицією HTTPS/localhost до заміни роботи. Відсутній API не називається пошкодженим файлом; hash не пропускається. Ця вимога не блокує файл без media через HTTP/LAN. API: [digest](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/digest), [Worker createImageBitmap](https://developer.mozilla.org/en-US/docs/Web/API/WorkerGlobalScope/createImageBitmap), [URL revokeObjectURL](https://developer.mozilla.org/en-US/docs/Web/API/URL/revokeObjectURL_static). Object URLs і decoded handles не є файловими посиланнями.
## Import, export і міграції

Експорт захоплює одну узгоджену роботу з назвою й ресурсами. Пізніші правки не додаються до вже запущеного download і залишаються dirty. Підготовка кандидата не змінює поточний store. File-picker cancel, validation failure та cancel імпорту не змінюють document/resources/workspace/selection/history. Застаріла Worker-відповідь не застосовується.

Після validation dirty-стан оцінюється знову. Для dirty роботи відкривається modal з «Експортувати поточну», «Замінити», «Скасувати». Експорт не дає автоматичної згоди на заміну. Успіх `replaceWork` публікує всі поля одним snapshot, збільшує epoch, завершує жест і очищує history; interactive/fit sessions відкидають старі jobs. Editors/parameter controls перемонтовуються з унікальними epoch keys; native MathLive undo та локальні незавершені поля починаються заново, queued callbacks не повертають дані старої роботи. Computed data відновлюються з source/параметрів.

`migrateReleased` приймає лише випущену v1. Чистий `runMigrations` працює над копією, вимагає рівно один перехід `N → N+1`, перевіряє результат кожного кроку й завершується повним structural/resource/runtime validation. Наразі production registry переходів порожній. Test fixture з переходами 1→2→3 є **синтетичним тестом механізму**, не заявою про випущені v2/v3. Невідоме майбутнє, невідома семантика й відсутній ланцюжок відхиляються без зміни роботи.
