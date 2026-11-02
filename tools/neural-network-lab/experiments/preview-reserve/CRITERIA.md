# Альтернативи після PC1: передвизначений експеримент

E2.7c/preview-coverage-reported. Методика записана до measured запусків. Усі наведені caps і критерії — дослідні пропозиції для review, не production SLA. Production B і транспорт не змінюються; PC2–PC4 прогресивного варіанта не запускаються.
## Кандидати та відкинуті варіанти

Два кандидати: H — один попередньо обчислений X/Y halo; C — не більше трьох сумісних accepted наборів (включно з останнім). Комбінацію H+C не прототипуємо: спершу необхідно відокремити ціну додаткового sampling від користі повторного використання. Непридатні екстраполяція хорд, заповнення gaps, необмежений cache та розширення bounds зі старим pixel extent: останнє послаблює sampling accuracy.

H: після прийняття target обчислити окремий резерв із подвоєними spans X/Y та подвоєними width/height. Центр незмінний; scales залишаються точними origin scales. Якщо збільшений extent не проходить чинний isViewport — резерв пропускається. Результат має provenance speculative-reserve, не accepted. Один додатковий job на accepted target із чинними sampling limits; без повторних спроб. Новий target відкликає незавершений резерв; для прототипу окремий Worker terminate-иться до submit актуального запиту. Завершений резерв лишається лише за сумісності. Окремо виміряти холодний резерв, готовий резерв і навігацію під час його обчислення: готовий резерв не може приховати вартість підготовки.

C: зберігати тільки валідовані accepted origin geometry, без повторного sampling; FIFO eviction найстарішого набору, максимум три та 2 000 000 accounting bytes сукупно. H: одна geometry до 2 000 000 accounting bytes. Latest B зберігається окремо як незмінний fallback. Резерв, який перевищує cap, відкидається. Копії для вимірювання не вважати частиною resident cache.

Ключ сумісності обох: session generation, source, documentEpoch, mathRevision, inputRevision, фактичні width/height площини, policy/limits identity. Origin містить request ID, bounds, sampling extent і scales. Для показу додаткової geometry обидва target scales мають бути не більшими за origin sampling scales; zoom-in із недостатньою точністю використовує тільки чинний B і явно рахується як відмова резерву. Не заявляємо точність чинного B у такому zoom-in. C кліпує окремі сегменти без зшивання; дублікати/overlap мають бути усунуті або враховані як render overhead, а B-покриття не можна втрачати.

Source/epoch/math/input/extent, cancel/error/restart/dispose синхронно очищують cache і generation. Доставка звіряє живий request і generation; старе повідомлення не відновлює резерв навіть після повернення до того самого тексту або extent. Target viewport та accepted publication залишаються незалежними від резерву. Fit/history/export не отримують доступу до cache.
## Серія та метрики

Одна browser page, справжній module Worker, sampler і числовий mountPlotBoard. Для кожного сценарію один discarded warm-up для B/H/C, далі чотири matched трійки в порядку B,H,C / C,H,B / B,H,C / C,H,B. Однакові origin, попередня історія і target у кожній трійці. Сирі JSON і PNG поза Git. Timing не затримує final і не виконує screenshots.

Сценарії для x−12, x², 1/x і sigmoid(1000000(x−0.123456789)): малий pan (0.1 span), середній pan (0.4 span), zoom-out ×1.5, zoom-in ÷1.5, повернення до відвіданої області, pan на 2 spans (вичерпання), великий стрибок на 8 spans. Окремий x² Y expansion [−1,1]×[0,0.25] → [−1,1]×[0,1]. Історія для return має включати неперекривну область, щоб останній B не створював хибного доказу користі cache.

Рахувати видимі X-інтервали фактичних clipped хорд, їх union length, порожній preview, втрату B union і непокриту частку final union. Остання — відносна до доставленого final, не доказ повноти математичної кривої. Blank duration закінчується першим nonempty renderer commit. Окремі final arrival, renderer commit, унікальні rAF timestamps; rAF не називається підтвердженим paint.

Витрати: підготовка runtime, reserve sampling wall time/evaluations, structured copy, byte accounting, validation/freeze, clipping/selection і renderer; cache resident accounting bytes, сума переданих payload bytes, vertex counts і нижня Float64 оцінка. JSON UTF-16 bytes не є wire size, JS heap або peak RSS. Receiver deserialization/paint не оголошуються окремо виміряними. Підготовку резерву подавати окремо та в сумарній вартості історії, а не виносити з порівняння без звіту.
## Рішення та функціональні gates

Go для кандидата лише за нульової втрати B, проходження numerical/domain/fence/cleanup перевірок і median приросту покриття ≥0.20 хоча б у двох передвизначених сценаріях; для C один із них — return, для H — pan або Y expansion. Median paired final arrival/commit regression ≤max(3 ms,10% B), жодна пара >max(12 ms,25% B). Median додаткових main-thread copy/validation/clipping/render витрат ≤3 ms/target. Для H окремо обов'язкова перевірка переривання незавершеного резерву й звіт усіх додаткових evaluations; витрати не приховувати idle-паузою. Пороги не змінювати після перегляду результатів; провал означає no-go або окремо названий майбутній дослід.

Незалежні очікування: y=x−12, y=x², y=1/x та логістична функція у вершинах і чвертях хорд; похибка доданої geometry ≤0.505 target px. Для 1/x жодна хорда не перетинає нуль. Додатково перевірити offscreen/unresolved gaps, empty result, cap rejection/eviction, source/epoch/extent round trips, cancel/stale delivery і dispose. Окремі screenshots підтверджують paint резерву й final, не timing. Структурну відсутність Fit/history/export в harness чесно відрізняти від майбутніх production integration regressions.

Поки результати відсутні, рекомендація go/no-go не визначена. E2.9i/E2.9 залишаються відкритими.
