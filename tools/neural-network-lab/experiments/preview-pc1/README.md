# PC1: ізольований прогресивний Worker preview

Відтворюваний дослід користі й витрат для [канонічної пропозиції та результатів](../../src/plot/README.md#pc1-results). Це окремий browser harness без продуктового UI, store, Fit або history. Він не входить до production build чи штатного test gate.
<a id="refinement"></a>
## Refinement: attempts і справжній renderer

[Критерії та порядок, зафіксовані до measured серії](CRITERIA.md). [Канонічні результати refinement](../../src/plot/README.md#pc1-refinement-results).

```sh
node tools/neural-network-lab/experiments/preview-pc1/refinement-run.mjs > /tmp/pc1-refinement.json
node tools/neural-network-lab/experiments/preview-pc1/refinement-summary.mjs /tmp/pc1-refinement.json
```

`PC1_ARTIFACT_DIR` може вказувати вже створену директорію **поза Git** для чотирьох функціональних PNG. Вони знімаються після timing, з held final тільки для функціонального paint-доказу. Без змінної PNG декодуються в пам'яті й не записуються. Runner перевіряє червоні pixels біля незалежного world witness `(103,91)` лінії x−12: B blank → 0; progress/final → ненульова кількість. Capture не є timing-метрикою. Результати JSON та PNG зберігаються поза Git; тимчасовий Vite build видаляється.

`refinement.ts` coalesce-ить progress/final до одного застосування на rAF; final замінює ще не committed progress, ACK видається після validation/freeze, не після paint. Кожен timestamp у timing реєструється один раз через Set. Поля `events` містять arrival й завершені renderer commits; `frames` містять лише унікальні rAF timestamps із committed geometry. Screenshot є підтвердженим paint тільки у функціональному запиті. React/labels, OS display scanout та природний paint кожного timing кадру не виміряні.

`costs` включає validation/freeze для progress і final, усі main-thread clipping, swap checks та renderer calls, включно з початковим B. Worker metrics включають preparation, snapshot copy, accounting, post та coverage gate. Сума цих витрат не відокремлює receiver deserialization і внутрішній browser paint; ціни транспорту видно також у arrival/final commit. Частина витрат нижче точності clock може бути нульовою. Додаткові oracle перевірки виконуються після final commit, поза timed window. Збережені snapshots та результати спотворюють endpoint heap як і раніше; нового висновку про peak memory немає.

Worker тепер рахує `callbacks/attempts/copies/accountingAttempts/emissions/rejections/coverageRejections/disabledSkips`. `attemptCap` незалежний від emission cap, типово 4; byte rejection terminal, подальші yields тільки збільшують disabledSkips без копіювання/JSON. Coverage rejection також terminal: вже оброблений DFS gap пізніше не заповнюється. Дешевий cursor prefilter не створює масивів geometry; перевірка coverage та копіювання можливі лише всередині attempt. Після byte rejection не використовується припущення про точну монотонність JSON bytes: це консервативна політика відмови від подальшого preview, final продовжується.

Малий cap: 1 byte дає 1 rejected attempt/0 emissions; 2000 bytes для control — рівно 2 copies/accountings, 1 emission, 1 rejection і подальші disabledSkips. Для coverage може бути одна більша rejected порція. Ці assertions виконуються на реальному Worker. Held ACK і late ACK з key попереднього запиту не відкривають другий слот, final завершується; guards перевіряють old key/duplicate/settled. Є п'ять cooperative supersessions із шостим terminal final. Prefix/numeric/domain oracle спільний з PC1, винесений у `fixtures.ts`; accepted publication/Fit/history відсутні в ізольованому harness.

Попередній `run.mjs` збережено для порівняння без renderer; після refinement він також використовує bounded worker. Для **точного історичного** алгоритму PC1 без attempt cap джерело — reviewed commit `ebaef44`, а числа нижче й у канонічному звіті історичні. Refinement control повторює початкову emission/swap policy, але з тим самим новим attempt bound, що й coverage arm; це явно відрізняється від unbounded історичного PC1.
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
