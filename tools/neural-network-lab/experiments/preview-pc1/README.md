# PC1: ізольований прогресивний Worker preview

Відтворюваний дослід користі й витрат для [канонічної пропозиції та результатів](../../src/plot/README.md#pc1-results). Це окремий browser harness без продуктового UI, store, Fit або history. Він не входить до production build чи штатного test gate.
## Запуск

З кореня репозиторію, Node 24.x і встановлені залежності workspace:

```sh
node tools/neural-network-lab/experiments/preview-pc1/run.mjs > /tmp/pc1-results.json
node tools/neural-network-lab/experiments/preview-pc1/summarize.mjs /tmp/pc1-results.json
```

Chrome типово `/opt/google/chrome/chrome`; інший executable задається `NNLAB_CHROMIUM`. Скрипт збирає ізольований entrypoint через Vite у тимчасову директорію, запускає loopback HTTP і справжній module Worker, закриває browser/server і видаляє build у `finally`. Сирий JSON лишається поза Git. Немає штучного held final у timing прогонах.
## Відмінності від B та production

`transform.mjs` застосовується лише до тимчасової збірки та fail-closed перевіряє єдиність двох місць інструментування: preparation навколо `preparePlot` у реальному evaluate та callback перед чинним cooperative yield sampler. Математичні критерії, порядок DFS, budgets і deadline не змінені. Baseline cap=0 використовує ті самі інструментовані модулі, preparation clock та no-op progress callback; prototype cap=4 додає snapshots. Це ізоляція incremental витрат, а не timing незмінного production bundle.

`worker.ts` — дослідний transport навколо справжнього `createSnapshotEvaluator`, не копія production scheduler. Він обслуговує одну роботу, ACK і кооперативний cancel; final проходить `isComputeResponse`. Немає startup handshake/recovery/watchdog чи продуктового acceptance. Повний ключ з metadata передається JSON-string в окремому `key`; production-shaped validation envelope має короткий requestId `pc1-final`/`progress` і фіксовані версії. Це адаптер для використання реального validator, а не запропонований production requestId.

`page.ts` перевіряє production-shaped progress, freeze, increasing sequence/current key, clipping, незалежні чверті хорд (0.505 px), відсутність мостів `1/x` через нуль. Після final кожен збережений progress segment має бути точним підмасивом final segment: відкритий segment копіюється до наступного доповнення sampler. Незалежний числовий oracle виконується після фіксації final arrival, поза timing; фактичні protocol validation/freeze/clipping і ACK є всередині вимірюваного шляху. Final stats не порівнюються побітово через час/yields.

Повідомлення progress не викликають scheduler publication і взагалі не мають доступу до accepted/Fit/history. Це структурна ізоляція досліду; production integration fences залишаються критеріями PC2/PC3. Перевірка stale/duplicate/settled — функція приймання дослідного consumer, не доказ чинного scheduler для нового message type.
## Передвизначений дизайн

Один browser/page/Worker без CPU throttling. По одному discarded B/P warm-up на кожен із п'яти fixtures; шість paired повторів, порядок B,P для пар 0/2/4 та P,B для 1/3/5, fixtures у порядку `page.ts`. Origin для B семплюється один раз на fixture, переноситься через реальний `clipSegments`. Timed targets однакові для B/P. Показано median і min–max, без статистичної значущості на шести парах.

Додатковий cap sweep — sigmoid, caps 1/2/4 × geometry bytes 2000/2 000 000, три повтори в записаному порядку (без paired причинного висновку). Два held-ACK запити з final без очікування й wrong-key ACK; старий key не звільняє слот нового запиту. Шість послідовних pan/zoom targets sigmoid: перші п'ять superseded через 5 ms, новий запит стартує після cancelled старого, останній завершується. Це bounded одноактивна послідовність із latest target, без моделювання input/rAF coalescing production scheduler. Latency cancel — від main-thread post cancel до надходження cancelled, включає транспорт і поточний cooperative chunk. Explicit cancel використовує той самий Worker flag тільки в досліді; у production scheduler він terminate-ить Worker.

`first` — надходження першої видимої хорди, не гарантовано корисна заміна B. `safeSwap` — перша порція, діапазони видимих хорд якої покривають всі діапазони видимих хорд B. `framesBeforeFinal` — кількість rAF callbacks після progress до final arrival; це можливість показу без DOM/renderer/paint, не кількість фізично намальованих кадрів. Сумарна validation включає guard і freeze, не незалежний oracle. `snapshot` — explicit structuredClone; `post` — синхронний postMessage (serialization/enqueue), не окремо receiver deserialization. Час нижче 0.1 ms може округлитися до нуля.

`geometryBytes` = сума `JSON.stringify(geometry).length*2`, як чинний geometry cap. `envelopeBytes` включає key, sequence, provenance й необроблений хвіст; фінальний payload рахується окремо `finalBytes`. Це UTF-16 accounting, не фізичний structured-clone wire size/RSS; ACK/request overhead не входить у ці payload counters. Число Worker→main повідомлень — emissions+1 final, main→Worker — один request плюс по ACK на progress (у cancel сценарії ще cancel). `performance.memory` дає лише неточні endpoint heap браузерної сторінки без GC, Worker heap і peak/RSS; harness додатково утримує snapshots до final для prefix oracle та масив результатів, висновок про memory SLA з нього неможливий.
