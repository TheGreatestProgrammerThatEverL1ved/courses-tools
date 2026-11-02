# Дослідні контракти H/C

Пропозиції для review, не зміни production. Рекомендація залежить від результатів [критеріїв](CRITERIA.md). Обидва кандидати зберігають target viewport, accepted publication та чинний B.
## Походження й точність

H отримує тільки завершений результат окремого speculative job. Bounds охоплюють подвоєні spans навколо origin; width/height також подвоєні, тому обидва sampling scales незмінні. Це не дозвіл показувати резерв при zoom-in: target scales перевіряються до projection. Неможливість створити валідний збільшений extent вимикає резерв без зміни target. Резерв не є результатом target-запиту, навіть якщо bounds згодом збігаються.

C використовує тільки незмінні завершені accepted origin-набори. Для кожного зберігаються bounds, sampling extent, request ID, segments, gaps, status і provenance. Часткові результати допустимі лише зі своїми gaps; bounding rectangle не означає повне покриття. Повторне використання не повторює acceptance й не вмикає Fit.

Обидва кандидати порівнюють source, documentEpoch, mathRevision, inputRevision, фактичний extent, session generation та identity policy/limits. Viewport-only зміна допускає reuse за достатніх X/Y scales; clipped arrays не стають новим origin. Нові математичні залежності мають увійти в ключ до дозволу reuse. Renderer отримує тільки готові числа. Кожен сегмент кліпується незалежно; немає екстраполяції чи зшивання через gaps. У прототипі overlap може повторно малюватися: час і число vertices враховують цю ціну.
## Обмеження ресурсів

H — один retained reserve, один додатковий job на accepted target без retries, незмінні sampling limits. Новий target terminate-ить speculative lane до submit; незавершене обчислення не публікується. Затримки основного job або очікування резерву заборонені. Це пропозиція окремої lane, не зміна production transport.

C — FIFO максимум три набори та сумарно 2 000 000 UTF-16 JSON accounting bytes; oversized entry не додається. H має той самий byte cap для одного набору. Це дослідні caps. Latest B існує окремо; при невдалому додаванні зберігається B. Обидва мають один derived visual frame; cache не зберігається в document/history/export. JSON accounting — обмеження серіалізованого представлення, не твердження про фізичний heap. Worker working memory обмежена чинними sampler budgets; transport clone, renderer/SVG і JS overhead потребують окремої оцінки.

Cache передає immutable references, тому явного structuredClone при insertion немає: copyMs=0 описує відсутність цієї операції, не безкоштовний transport. Receiver structured clone не відокремлений від arrival; validation/freeze вимірюються після доставки. Clipping створює derived arrays, їхня ціна входить у clipping costs. Accounting часу не входить у final target latency, коли виконується під час підготовки; показувати також повну вартість історії.
## Lifecycle та acceptance

Hard fences source/math/input/epoch/extent, invalid viewport, empty source, cancel/error/recovery/restart/retry/dispose очищують усі bases і збільшують generation до наступного paint. Same-text/extent A→B→A не відновлює попередню generation. Запізнілий reserve final має звіряти request/session/generation, compatibility та живий owner перед записом; callbacks після dispose не мають effects.

Фінальний target проходить чинні scheduler request/session/revisions/latest й session publication identity gates. Preview не змінює watchdog, не завершує ticket і не відновлює pending Fit intent. Accepted final, включно з empty/partial, замінює visual frame цілком. Fit читає тільки чинні accepted slots. Theme/style/visibility/labels читаються актуальні, labels використовують той самий derived snapshot. Busy/notice чесно позначають попередні числа й обмежене покриття.
## Можливий наскрізний обсяг реалізації

Лише після позитивного рішення й окремого доручення: один scope від ownership cache/speculative lane до session fences, renderer/labels і регресій. До нього належать provenance та ключі, eviction/caps, припинення зайвої роботи, lifetime cleanup, пріоритет target, status/notice і accepted swap. Не включає нові типи кривих, persistence або новий mathematical sampling policy.

Регресії мають охопити source/epoch/input/math/extent ABA, queued і settled stale callbacks, error/recovery/retry/cancel/dispose, повторні viewport-only переходи, partial/empty/domain finals, scale rejection, cap exhaustion/eviction, overlap, числову точність і gaps. Реальна інтеграція має підтвердити disabled Fit під час preview (також при return), незмінні history/export та latest target, styles/labels/visibility, screenshots у світлій/темній темі й cleanup board. Поточний ізольований дослід не доводить цих майбутніх інтеграційних властивостей.

Скінченний резерв не покриває довільного стрибка. Якщо критерії не пройдені, production залишається на B; цей scope не є автоматично дозволеною реалізацією. E2.9i/E2.9 відкриті.
