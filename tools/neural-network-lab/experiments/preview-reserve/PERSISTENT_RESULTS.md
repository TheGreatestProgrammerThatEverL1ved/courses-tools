# H у довгоживучій Worker-сесії: результат L1

**Рішення: H — inconclusive; production B зберігається.** Єдиний передвизначений null control з однаковим B порушив tail-поріг. Фінальна B/H performance-серія не запускалася; нової методики або повтору контролю до pass немає. Функціональна користь готового H під час руху підтверджена, але прийнятну performance-ціну не доведено. Це результат E2.7c/preview-coverage-reported для review, без дозволу production implementation. C лишається історично inconclusive; PC1 зупинений, PC2–PC4 не запускаються.

Reviewed і початковий HEAD: `9828b82b35c93d5b9cef0d65ba6d7508b6b20a55`, чиста `plan/neural-network-lab`. Node 24.22.2, headless Chrome 156.0.8078.79, AMD Ryzen 9 3900X, sampler extent 800×600 CSS px. [Методика й бюджет L1](PERSISTENT_METHOD.md) записані до measured запуску; [K1](CALIBRATION_RESULTS.md) та [історичні H/C](RESULTS.md) збережені без переписування.
## Lifecycle та межі відповідності production

Старий trial створював main і reserve Worker заново, включно з B, послідовно чекав H та не мав production latest-only черги. L1 використовує справжні production `createComputationScheduler` і `compute.worker.ts`. У null одна main Worker generation живе від першої history до останнього target: 364 фактичних evaluate/final (history, warm-up і measured разом), один init/ready, жодного restart/recovery, нуль speculative Workers. Створення→ready 362.9 ms припало на discarded warm-up. Terminate 16413.3 ms — cleanup після останнього commit, не розрив сесії.

Input негайно показує projection B+сумісний готовий H; main submit coalesce-иться через rAF. Supersession використовує справжній cooperative cancel й latest pending; final не чекає іншого rAF або H. H має lazy speculative scheduler, один unfinished job і один retained halo. Новий input синхронно terminate-ить unfinished H до main submit, готовий halo зберігається лише за compatibility/scales. Hard fence очищує cache/generation та restart-ить speculative scheduler, включно з його `previous`. B не створює speculative Worker; на переході з H він може прибрати попередню speculative lane.

Після null додано H-specific функціональне уточнення: також після target-final стартує наступний halo; його submit і наступне переривання обліковуються, final не утримується. Ці доповнення не змінюють шляху null B; їх перевірено functional, performance-висновку щодо них немає. Ready history явно чекає підготовку H з обліком повного wall time, без додаткової idle-паузи. Безперервні сценарії нижче не чекають H на новому input.

Harness повторює coalescing, publication fences та числовий render без React/MathLive/pointer controllers/layout effects/labels/notice. Compatibility/generation тут належать окремому дослідному consumer, а не H у production session. Справжню production session/store перевірено окремим isolation probe. Витрати JS trace/утримання сирих rows є instrumentation overhead, не resident reserve. Test-only transform fail-closed додає Worker observations і знімає їх adapter-ом перед незмінною protocol validation; transport/policy/budgets у продукті не змінювалися.
## Єдиний null control

24 discarded warm-up trial, 144 measured trial = 6 сценаріїв × 12 matched пар × 2 мітки. Обидві мітки виконували actualMode=B; BH/HB чергувалися, кожна мітка шість разів перша й шість разів друга. Scenario identity, repeats, позиції, однакові history/target, timestamps, main lifetime, numerical/domain guards та lost B=0 пройшли. Перед запуском не було конкурентних headless/performance-процесів; functional і null виконувались послідовно. Немає відфільтрованих або повторно виміряних пар.

| Сценарій | Median Δreceipt ms | Max Δreceipt ms | Median Δcommit ms | Max Δcommit ms | Median Δmain ms | Провал |
| --- | --- | --- | --- | --- | --- | --- |
| line/mediumPan | −0.55 | 6.70 | −0.65 | 6.60 | −0.15 | — |
| line/zoomIn | −0.30 | 13.90 | −0.05 | 14.20 | 0.20 | receipt/commit tail |
| square/Yexpand | 1.10 | 5.70 | 0.90 | 6.40 | −0.10 | — |
| pole/zoomOut | 0.20 | 9.90 | 0.30 | 10.50 | 0.20 | — |
| sigmoid/mediumPan | −0.45 | 6.20 | −0.35 | 6.50 | 0.05 | — |
| sigmoid/return | 0.05 | 4.90 | −0.35 | 4.80 | 0.00 | — |

Усі median thresholds пройдені: paired receipt/commit ≤max(3 ms,10% median B), додаткові main costs ≤3 ms. Одна з 72 matched пар (line/zoomIn, repeat=7, нумерація від нуля) не пройшла незмінний per-pair ≤max(12 ms,25% B): receipt B=16.1 / умовний H=30.0, commit B=16.9 / умовний H=31.1 ms; обидва допуски 12 ms. Отже контроль непридатний навіть за доброї решти вибірки. Runner exit 0 означає завершення досліду, не pass suitability.

Негативний запуск `--final --control null-summary.json` завершився `unsuitable L1 null control` до build/browser. Заплановані 696 measured B/H trial не починалися. Пороги й benefit gate не послаблено.
## Доступні складові затримки

Receipt і commit L1 рахуються від input, включно з реальним coalescing до submit. K1 починав після rAF; пряме порівняння абсолютних latency між ними некоректне. rAF timestamp, фактичний entry і completion continuation — окремі моменти.

| Компонент null | Median ms | Max ms |
| --- | --- | --- |
| rAF timestamp→callback entry | 0.20 | 3.00 |
| input→callback entry | 9.10 | 15.00 |
| callback entry→evaluate post | 0.10 | 0.50 |
| post→receipt | 38.40 | 53.00 |
| Worker evaluate wall | 38.05 | 52.40 |
| preparePlot усередині evaluate | 0.30 | 0.80 |
| post→receipt мінус evaluate wall | 0.30 | 0.70 |
| scheduler message handler | 0.30 | 0.70 |
| handler end→continuation | 0.00 | 0.00 |
| final clipping | 0.00 | 0.10 |
| final renderer work | 1.30 | 2.00 |
| main costs, initial+final+submit+handler | 2.80 | 4.10 |

У невдалій парі input→callback становив 1.0 ms у B проти 13.0 ms у мітки H; callback→post 0.1/0.1, post→receipt 15.0/16.9, Worker evaluate 14.8/16.8, handler 0.1/0.2, final renderer 0.7/0.9 ms. Так доступні spans локалізують 12 ms різниці до очікування callback, ще 1.9 ms — до post→receipt. Водночас timestamp→entry був **2.8/0.2 ms**: його не можна підставити замість input→entry або назвати доведеною причиною цієї регресії.

Причину різниці input→callback (фаза попередньої history, browser scheduling чи інші системні фактори) не встановлено. Evaluate wall включає реальні yield waits; це не чистий CPU sampling. Залишок post→receipt мінус evaluate включає delivery/scheduling, Worker response validation/post та receiver deserialization; він не відокремлює їхні внески. Scheduler handler включає protocol guards, freeze/publication та можливий dispatch; це не окремий таймер чистої validation. Нульові короткі spans обмежені роздільністю годинника. Ні GC, ні OS jitter, ні paint причиною не оголошуються. Нового циклу підбору методики немає.
## Функціональність, рух і paint

Окремий functional sweep пройшов усі 29 історичних сценаріїв по одному B/H, без performance-вердикту. Нуль втрати B (max absolute roundoff union-обчислення 1.11×10⁻¹⁶ world units). Додані H vertices і чверті/середини хорд перевірено незалежними формулами x−12, x², 1/x та logistic при ≤0.505 target px. Zoom-in відхиляє H за scales; exhaustion/jump не екстраполюють halo. Приклади gain: line/mediumPan 0.21739, line/zoomOut 0.33333, pole/mediumPan 0.41026, sigmoid/mediumPan 0.4. Це функціональні одиничні значення; початковий критерій **median gain ≥0.20 у двох сценаріях, один pan/Y expansion** не вважається пройденим measured gate.

Continuous automation: 24 inputs із pan на 0.15 world units/update та чергуванням spans ×1/×1.02, новий input щокадру, без утримання finals. Exhaustion переносить одночасно X/Y на >2 origin spans, щоб крива лишалася математично видимою. У кожній сесії main Worker одна; trace містить input, preview, submit/post, cancel/cancelled/receipt, ticket completion та final renderer commit. Ticket `current`, який уже втратив local serial/generation, не стає final display.

| Умова | Updates з додатковим X-покриттям понад B | Main cancel posts | Final display commits | Receipt/commit останнього target ms |
| --- | --- | --- | --- | --- |
| Готовий H | 24/24 | 23 | 1 | 37.70 / 38.90 |
| Input під час підготовки H | 0/24 | 22 | 1 | 37.60 / 38.90 |
| Вичерпаний H, нова видима область | 0/24 | 23 | 1 | 34.40 / 35.30 |

Усі 23 попередні tickets у кожній послідовності superseded, останній current. Кожна сесія мала 24 записані rAF opportunities; у exhausted preview порожній, final має X-union 12.24 world units. У ready додатковий union виріс від 0.15 до 2.16 world units; останній final union 10.68. Це реальне нове покриття, не лише число дубльованих vertices. Готовий initial H коштував 257 evaluations у ready й exhausted. У preparing main history+spec startup тривали 774.2 ms до навігації; unfinished reserve перервано після 354.6 ms його wall time, cancel API span <0.1 ms у роздільності цього запису. Цей wall не є sampling CPU і не є затримкою нового target. Новий target не чекав завершення H; після останнього final наступний speculative job також прибрано cleanup (його evaluations невідомі).

Ready H дає нове покриття **під час руху**, поки main jobs supersede-яться. Без готового резерву швидка навігація не дає H завершитись; новий target не чекає на нього. Поза halo H не створює нових ділянок, навіть коли після припинення input main доставляє непорожню криву. Скінченний halo не розв'язує довільний стрибок або тривалий рух без нових accepted finals.

Source/math/input/epoch/extent та A→B→A, cancel/restart/dispose відхилили replay справжніх завершених reserve deliveries. Окремий fence у speculative publication callback відхилив **settled ticket до consumer continuation**. Перевірені cap=1 rejection, scale/no-extrapolation, відсутність retained speculative `previous` після hard fence, cleanup unfinished jobs, наступний main final після cancel/restart. Domain probe `\sqrt{x}` зберіг domain/depth gaps і не намалював x<0; `1/x` зберіг offscreen/depth gaps без хорд через 0 чи задекларовані gaps. Empty offscreen final замінив preview порожньою accepted geometry.

Real production session/store isolation probe зберіг object identity store/history/document, accepted scheduler publication та Fit capability під час незалежної H підготовки/projection. Waiting preview не дозволив Fit точки/кривої. Document JSON не містить segments/reserve. Це перевірка структурної ізоляції: H не підключений до production session, повноцінного product export ще немає; майбутні integration regressions цим не закриваються.

Окремі PNG B/H/final для x−12 у target `[6.8,18.8]×[−12,4]`: незалежний witness `(15,3)` поза B (`xMax=14`) дав **0/22/22 red pixels**. H screenshot переглянуто візуально. Screenshots не входять у timing. Renderer commit доводить завершення виклику render; rAF callbacks — можливість кадру. PNG підтверджує painted ділянку тільки в окремому screenshot probe, не paint кожного timing/continuous update.
## Повна додаткова ціна H та межі обліку

H додає окремий Worker/runtime, sampling з тим самим tolerance/limits при подвоєних bounds **і** width/height, delivery/clone, protocol validation/freeze, JSON accounting, projection/overlap vertices, renderer work, а при перериванні — terminate і майбутній cold startup. B-крива додається незмінно; overlap малюється повторно й враховується. Вставка cache не викликає structuredClone (`copyMs=0`), але це не безкоштовний transport. Speculative submit/handler/insertion/accounting і followup submit виділені в main costs; main history та READY wall записані окремо.

У фінальному functional sweep на 29 H histories завершено **33 додаткові halo jobs, 12 268 evaluations**, 0–669 на job. Чотири додаткові history jobs походять із return-сценаріїв. Далі median за jobs/сценаріями, без performance-порівняння:

| Джерело | Halo jobs | Додаткові завершені evaluations | Median halo wall ms | Median history B/H ms | Max resident reserve bytes |
| --- | --- | --- | --- | --- | --- |
| x−12 | 8 | 1 852 | 421.05 | 32.50 / 453.10 | 2 360 |
| x² | 9 | 2 636 | 451.50 | 47.25 / 505.85 | 4 966 |
| 1/x | 8 | 4 940 | 467.05 | 54.80 / 520.10 | 14 258 |
| sigmoid | 8 | 2 840 | 481.50 | 59.20 / 536.00 | 4 614 |

Це ціна histories з hard fence між trial: main лишається теплим, speculative runtime на новій semantic history стартує холодним. Для цих 29 histories spec created→ready median 347.70 [340.50–355.10] ms; createSnapshotEvaluator median 65.40 [62.70–67.70] ms; preparePlot median 13.50 [0.40–16.40] ms. Halo wall median 452.70 [20.50–489.90] ms включає startup для 29 перших history jobs. Чотири повторні jobs у тій самій return-history використовують готовий Worker: wall 20.5, 24.8, 32.5, 56.6 ms. Не можна переносити cold history median на кожен viewport-only update у незмінній сесії. Main cold created→ready 360.2 ms, runtime 69.1 ms, перший history final commit 420.6 ms записані окремо.

Завершені H deliveries у цих 33 jobs: сукупно 216 672 accounting bytes, median 5 024, max 14 992; retained entry max 14 258. Spec submit median/max 0.20/0.30 ms, handler 0.30/0.70, insertion+accounting 0/0.10 ms (сукупно 1.0 ms), без explicit insertion clone. Main target+allocated preparation costs median B/H 2.8/3.7 ms, **не paired regression gate**. Max derived preview B/H — 84/200 vertices, 4 454/10 758 accounting bytes; Float64 lower bounds 1 344/3 200 bytes. Cache cap лишився 2 000 000 bytes.

Крім READY history, 29 H target-finals запустили 29 наступних jobs (`followup`); submit median/max 0.10/0.20 ms, їхні повні sampling stats не очікувалися. Наступний semantic trial/cleanup перериває їх. Це повна явна структура додаткової роботи для цих 29 targets: 33 завершені history jobs **плюс** 29 розпочатих followup jobs з невідомими evaluations, а не лише 33 jobs. Окремі lifecycle/domain/isolation probes також роблять додаткові запити; вони не включені в ресурсну таблицю 29 сценаріїв.

Усі оцінки ресурсів тут — descriptive functional observations після непридатного null, без paired performance-рішення. Runtime initialization duration у повідомленнях повторюється як metadata одного Worker; її не слід сумувати для кожного result. Created→ready включає завантаження/parse/runtime, runtimeMs вимірює лише createSnapshotEvaluator; preparePlot входить у evaluate wall, а не додається до нього вдруге.

На кожному accepted target також запускається наступний halo без очікування; його submit видно як `followup`. Перервані наступним input/hard fence/cleanup jobs перелічені окремо з `evaluations=null`. **Повну кількість їхніх evaluations, CPU time і peak memory встановити неможливо з terminate без завершеної доставки**; її не прирівняно до нуля й не заявлено повного числового total для всіх перерваних робіт. Це суттєва межа оцінки ціни H, а не прихована економія. Warm main latest-only cancellation також може мати невідому незавершену роботу.

JSON UTF-16 accounting bytes і numeric Float64 lower bound не є wire size/heap/RSS. Browser structured clone/deserialization, Worker working heap, SVG/JS overhead та peak RSS окремо не виміряні. Bounded cache cap 2 000 000 bytes обмежує тільки retained representation; observation rows/trace зберігаються окремо. Залежності, sampling/transport caps, P1–P6, 180 ms, accepted/Fit/history/export та чинний B не змінено.
## Відтворення й фактичні перевірки

Команди з кореня репозиторію, Node 24.x, послідовно; raw поза Git:

```sh
node tools/neural-network-lab/experiments/preview-reserve/persistent-run.mjs --functional > /tmp/L1-functional.json
node tools/neural-network-lab/experiments/preview-reserve/persistent-run.mjs --null > /tmp/L1-null.json
node tools/neural-network-lab/experiments/preview-reserve/persistent-summarize.mjs /tmp/L1-null.json > /tmp/L1-null-summary.json
node tools/neural-network-lab/experiments/preview-reserve/persistent-run.mjs --details > /tmp/L1-details.json
```

Фактично: один null, успішні functional/details/navigation probes, окремі PNG; isolated Vite builds і fail-closed instrumentation; syntax runner/transform/summarizer; повторний аналіз того самого null після уточнення структурної перевірки cleanup; негативний final gate. Навмисна невідповідність independent oracle (`x^3`) відхилила functional promise з `numeric error`, без зависання. Початкова functional спроба на системному Node 22 зупинилася на непідключеному metrics adapter у production isolation; адаптер виправлено й використано наявний Node 24. Domain probe спершу отримав непідтриманий plaintext `sqrt(x)`; джерело виправлено на канонічний LaTeX. Це functional setup failures, не втрачені measured jobs і не причина повтору null. H-specific accounting/cleanup уточнення перевірено повторно лише функціонально; пізніший reject-handler змінює поширення помилок oracle, не часові межі вимірювання.

Підсумковий raw audit звірив 144 null rows, 58 functional B/H rows, три continuous послідовності, paint та 33 завершені/29 followup jobs; 336 локальних посилань/якорів п'яти змінених документів і `git diff --check` пройшли. Початкова перевірка roundoff як точного нуля в audit була надто строгою; її звірено з уже чинним допуском interval union 10⁻¹⁰, без зміни experiment thresholds або сирих даних.

Raw JSON/PNG: `~/.local/state/courses-tools-preview-persistent/` (null.json, null-summary.json, functional.json, details.json та L1-B/H/final.png). Після закріплення фактів проміжні власні functional/navigation outputs прибрано; користувацькі записи не змінювалися. Temporary Vite builds і runner lock прибрані штатним finally. Повний product gate, E0, crash-дослідження та фізичні Pixel-сеанси не повторювалися. Залишаються відкритими performance-придатність H, обмежене покриття production B, E2.9i/E2.9 та наявні фізичні прогалини. Наступні реалізації чи досліди цим результатом не запускаються.
