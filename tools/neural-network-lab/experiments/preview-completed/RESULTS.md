# G1: придатність completed-origin preview

Поточний refinement описано в [G1-R нижче](#g1-r-finish-continuity). Попередні розділи до нього зберігають контракт, measured provenance та no-go початкового G1; вони не описують змінену finish-поведінку G1-R.

**Історичне рішення G1 (`10a9d64`): основну функціональну можливість підтверджено для всіх чотирьох функцій; поточний прототип — no-go за передвизначеним performance gate.** Єдиний null control пройшов. У єдиній B/G1 серії x² порушив median last-input→receipt/commit та per-pair tail. Пороги й порядок не змінювалися, нових повторів до pass немає. Production implementation не дозволена; чинний B зберігається.

E2.7c/preview-coverage-reported. Початковий/reviewed HEAD `903ca4198e939c386bbf20e15c9d07a3c14d2e3a`, чиста `plan/neural-network-lab`. [L1](../preview-reserve/PERSISTENT_RESULTS.md) прийнято користувачем як завершений H inconclusive; H/C, їхнє калібрування та PC1–PC4 не продовжувалися. [Контракт і бюджет G1](METHOD.md) зафіксовано до коду/measured запусків. Node 24.22.2, headless Chrome 156.0.8078.79, Ryzen 9 3900X, числова площина 800×600 CSS px.
## Реалізований ізольований контракт

Під час явного gesture token G1 утримує один поточний повний job до завершення й лише найновіший pending viewport. Live work identity, token, generation, compatibility, request/session та scheduler publication gates визначають право завершення оновити один visual origin. Наступним submit-иться останній pending, без черги всіх input. Один довгоживучий Worker, без speculative/coarse/progress роботи. Worker, sampler, transport і production scheduler не змінено: політика G1 — ізольований consumer wrapper навколо наявного scheduler.

Accepted slot відкликається на input; під час G1-жесту foreign-viewport publication може бути тільки visual origin. B додається незмінно, новий origin замінює попередній. Segment clipping не зшиває gaps, не екстраполює й не перетворює derived arrays на новий origin. Source/epoch/math/input/extent, request/session/generation/token збережені в provenance. Extra допускається лише при обох target scales ≤ origin scales; B після zoom-in не отримує нової гарантії точності.

Finish відразу закриває token, прибирає extra origin з display й повертає B до exact final. Старий active job кооперативно cancel-иться через звичайний latest-only submit; точний already-active target може завершитися тим самим ticket. Немає terminate/restart або очікування старого G1 completion на finish. Поза жестом працює B-політика. Source/math/input/epoch/extent, cancel/rollback, error/recovery/restart/dispose відкликають усі visual/accepted owners; hard lifecycle може використовувати звичайний hard cancel/restart, finish — ні.

Retained slots: одна B-база й один completed origin, без visual history. Scheduler `previous/current` теж включено до resident accounting за унікальністю geometry references; steady retained bases ≤2 у всіх measured commits. Production cap 2 000 000 accounting bytes застосовується до числової geometry, metadata/full envelope додаються окремо. Working delivery/validation, SVG, JS heap і QA recorder не є цим resident cap. Recorder для oracles зберігає snapshots у пам'яті: для необмеженого recording він сам не bounded; це не обіцянка bounded peak heap майбутнього UI.
## Функціональний доказ під час руху

У кожній основній sequence — 64 input frames, pan на 3 початкові X-spans та alternating zoom ×1/×1.02, без пауз для geometry. Line переносить X/Y уздовж x−12; square переносить Y-центр за X-центром²; pole/sigmoid — X при сталому Y-центрі. Inputs подаються через rAF незалежно від Worker completions. У sigmoid far-області включають plateau; це не окреме приймання вузького zoom навколо transition.

Початковий independent functional audit повторно обчислив X-union фактичних extra segments поза initial bounds і 2× halo, перевірив **сусідні** origin completions (не лише загальну кількість). Усі ці origin commits відбулися під одним незавершеним gesture token:

| Функція | Completed rebase commits | Різні origins з доданими far-хордами | Послідовні qualifying pairs | Перший приклад request IDs |
| --- | --- | --- | --- | --- |
| x−12 | 57 | 26 | 4 | 1/78 → 1/79 |
| x² | 44 | 26 | 14 | 1/199 → 1/200 |
| 1/x | 56 | 29 | 7 | 1/327 → 1/328 |
| steep sigmoid | 39 | 24 | 12 | 1/433 → 1/434 |

Vertices і quarter/midpoint хорд перевірено незалежними x−12, x², 1/x, logistic та sqrt oracles при ≤0.505 target px. Нуль втрати B union у functional і всіх measured trials (допуск roundoff 10⁻¹⁰ world units). Gaps не перетинаються доданими хордами; 1/x не з'єднується через 0. Actual partial/domain finals мали status `budget-exhausted` зі збереженими gaps; empty offscreen final повністю замінив preview порожньою accepted geometry.

Окремі special sequences: стрибок на 8 spans дав нові completed origins; недостатні scales відхилили extra; pan по 1.5 span/frame дав **24/24 порожніх input-preview і жодного far-origin gain**, хоча jobs завершувалися. Це відтворена межа швидкості стратегії: попередній completed viewport може вже не перетинатися з поточним. Старі extra areas можуть зникати при заміні одного origin; обов'язкове збереження стосується B, а не необмеженої історії G1.

17 типів lifecycle перевірок пройшли: finish під старим active job; finish точного active target без resubmit/restart; новий gesture до старого completion, також **без нового viewport input перед finish**; source/math/input/epoch/extent ABA; rollback/restart/dispose; cancel після rebase; settled callback до consumer continuation для cancel і нового gesture; duplicate/stale real message і callback уже знятого listener; error/recovery fence та явне відновлення. Source/extent ABA використовували реальні Worker jobs, settled probes — синхронний scheduler observer перед Promise continuation. Fault ін'єктований тільки в окремому функціональному probe, не timing.

В усіх core traces кожен dispatch використовував останній input serial, жоден origin не публікувався після finish, жоден Worker не terminate-ився в navigation→final interval. Real production session/store isolation зберегла object identities document/history, accepted publication і Fit capability під час окремого G1 consumer. Waiting preview не дозволив Fit. Document serialization не містить geometry; повного product export ще немає. Це структурна ізоляція, не реалізована G1 інтеграція у Fit/history/export.

PNG oracle replay-ить записаний під час жесту числовий rebase frame поза timing. Line witness `(20.65625,8.65625)` лежить правіше initial 2× halo (`xMax=20`); B/G1/reference-final дали **0/22/22 red pixels**, зображення переглянуто візуально. Reference-final окремо обчислений справжнім Worker для witness viewport `[10.4375,22.4375]×[−3.5625,12.4375]`. Жодної затримки timing final заради screenshot немає. PNG доводить paint цього replay frame; rAF та renderer commit не доводять paint кожного оригінального moving frame.
## Єдиний null control та performance-серія

Один null: 4 функції × 12 matched пар B/G1-label з actualMode=B = **96 measured trials**, 16 discarded warm-up trials. Один final: той самий бюджет, order BG/GB, по 6 first/second позицій на arm; actual B/G1. На кожний trial однакова origin history та 64 viewport inputs. Обидві серії послідовні, без конкурентних performance-процесів. Один init/ready/Worker на серію, нуль recovery. Cold main startup 364.2/366.4 ms припав на discarded warm-up, не перезапускався між trials.

Null matching, case identity, source/input history, timestamps, bounded queue/retention та numerical gates пройшли. Усі чотири latency metrics і main work пройшли незмінні пороги; tail-відмов немає:

| Null, умовний G1−B | Median Δfinish→commit ms | Max paired Δfinish→commit ms | Median Δmain work ms/input |
| --- | --- | --- | --- |
| line | −0.25 | 1.10 | −0.007 |
| square | −1.80 | 2.60 | −0.014 |
| pole | −0.35 | 3.90 | −0.016 |
| sigmoid | 0.65 | 3.00 | −0.011 |

За придатного контролю виконано одну final серію. Далі **paired deltas median**; для кожної latency median ≤max(3 ms,10% median B), кожна пара ≤max(12 ms,25% B пари); main work ≤3 ms/input. Total main work включає всі origin rebases/submit/receiver handler/clipping/renderer/accounting між begin і final, не лише input callback:

| G1−B | Δlast-input→receipt / commit ms | Δfinish→receipt / commit ms | Max Δfinish→commit ms | Δmain ms/input | Gate |
| --- | --- | --- | --- | --- | --- |
| line | −5.90 / −5.95 | −6.10 / −6.15 | 4.00 | 0.820 | pass |
| square | 3.20 / 3.20 | 2.90 / 2.80 | 13.40 | 0.852 | median last-input, tail |
| pole | −5.50 / −5.55 | −5.65 / −5.70 | 0.20 | 0.874 | pass |
| sigmoid | 0.60 / 0.50 | 0.20 / 0.20 | 9.80 | 0.794 | pass |

Square median last-input regression 3.2 ms перевищила 3 ms. Одна matched пара, repeat=9 (від нуля), дала last-input receipt/commit Δ13.9/13.9 і finish receipt/commit Δ13.4/13.4 ms при всіх допусках 12 ms. Finish→commit B=21.8, G1=35.2 ms. Розклад цієї пари: finish→evaluate post 1.0/3.4 ms; post→receipt 19.8/30.8; Worker evaluate wall 19.7/30.5; receiver handler 0.3/0.2; final renderer 0.7/0.8 ms. Cooperative cancellation підтверджена trace, finish не чекав natural completion старого job. Відмінність evaluate wall не відокремлює sampling CPU від yield waits; конкретний GC/OS/jitter механізм не встановлений. Це no-go за придатним control у локальному досліді, не загальне твердження про кожен браузер чи пристрій.
## Покриття та повна видима ціна

Нижче median на 12 trials кожного arm у final серії. Visible fraction — середній X-union / поточний X-span на **input-preview commits**, не duration-weighted painted coverage. Для pole domain/offscreen gaps закономірно зменшують union. Values B/G1:

| Функція | Visible fraction % | Порожні input-preview з 64 | Last-input→final commit ms | Finish→final commit ms | Total main work ms |
| --- | --- | --- | --- | --- | --- |
| line | 15.90 / 85.16 | 43 / 4 | 25.95 / 19.00 | 25.45 / 18.15 | 60.50 / 114.40 |
| square | 15.90 / 71.51 | 43 / 10 | 24.25 / 27.40 | 23.80 / 26.65 | 61.70 / 115.85 |
| pole | 13.93 / 79.61 | 43 / 5 | 25.50 / 20.30 | 24.75 / 19.45 | 73.25 / 128.00 |
| sigmoid | 15.90 / 73.22 | 43 / 8 | 21.90 / 22.65 | 21.15 / 21.50 | 69.60 / 119.10 |

| Функція | Submitted jobs B/G1 | Full deliveries B/G1 | Evaluations у full deliveries B/G1 | Payload accounting bytes B/G1 | Max retained accounting bytes B/G1 |
| --- | --- | --- | --- | --- | --- |
| line | 64 / 63 | 60 / 62 | 7 973 / 8 247 | 174 476 / 180 598 | 5 118 / 4 504 |
| square | 64 / 49 | 1 / 48.5 | 129 / 6 327 | 3 220 / 152 265 | 1 850 / 5 086 |
| pole | 64 / 59 | 51 / 58 | 6 737 / 8 589 | 174 022 / 232 894 | 14 190 / 20 002 |
| sigmoid | 64 / 46 | 2 / 46 | 258 / 6 847 | 4 857 / 128 256 | 5 704 / 12 108 |

Medians submitted/full deliveries обчислені незалежно, тому різниця medians не завжди дорівнює median незавершених jobs. За request/result ID ledger median jobs **без full delivery**: B/G1 line 4/1, square 63/1, pole 13/1, sigmoid 62/1. Їхні evaluations невідомі й не прирівняні до нуля; наведені evaluations — нижня межа фактичної всієї роботи. G1 не створює додаткової lane, але дозволяє завершувати більше sampling, передавати більше повних payloads і частіше рендерити. Зменшення кількості submitted jobs не означає менший CPU cost. Accounting bytes — JSON UTF-16, не wire size/heap/RSS; structured clone/deserialization, working heap і peak memory окремо не виміряні. Handler span включає validation/freeze/publication/dispatch та adapter overhead; окремої чистої validation метрики немає.

Сусідні qualifying far-origin pairs у повторній final серії: line **10/12 trials** (0–6 pairs), square/pole/sigmoid 12/12 (9–12 / 4–12 / 6–9). Отже початковий required functional proof існує для кожної функції, але довільна фаза alternating zoom/scales не гарантує такий самий сусідній успіх у кожному повторі. Це додаткова межа надійності покриття, не прихований pass для всіх gestures.
## Можливий наступний scope та перевірки

Production G1 автоматично не починається. Можливий окремий scope **лише після нового рішення користувача**: провести gesture token/finish/cancel з чинного coordinator до session; реалізувати active-completion/latest-pending policy без зміни sampler/transport/watchdog; додати typed completed-origin provenance, compatibility/scales і bounded cleanup; передати один derived snapshot у board/labels/notice з поточними styles/visibility; зберегти accepted/Fit/history/export та atomic final/empty swap. До приймання належать actual source/extent/epoch ABA, queued/settled/new-gesture fences, finish без restart, partial/domain/scales, positive paint та відповідні production integration regressions. Це опис можливого scope для review, не доручення на нього.

До такого рішення поточний no-go має лишатися явним: latency budget для square не пройдено, total extra CPU не встановлений, precision rejection і fast motion дають holes. Цей goal не запускає нову оптимізацію, нову калібрацію або інший кандидат. P1–P6, 180 ms, залежності й sampling/transport budgets незмінні.

Фактично виконано: functional B/G1 4×2 core sequences, 17 lifecycle cases, jump/fast/scales/partial/domain/empty та real production isolation; окремі PNG; один null 96+16 і один final 96+16; independent audits exact matching/latest serial/B union/consecutive origins/delivery IDs/retained count; isolated Vite builds, syntax checks. Негативний final gate відхилив непридатний control до build/runner lock. 704 локальні посилання/якорі шести змінених документів і `git diff --check` пройшли. Числові oracles виконувалися після final, screenshots — окремо; їх не включали у performance latency. Full product gate, E0, crash-дослідження та нові manual-сеанси не запускалися.

Після measured серій уточнено звітне зіставлення stats: superseded ticket може все ж отримати повний Worker result. Старе raw поле `unknownEvaluations` рахувало відсутні **ticket completion stats**, тому могло завищувати кількість jobs без отриманих stats; canonical `audit.mjs` звіряє actual receipt IDs. Evaluations/bytes sums уже враховували всі full deliveries й не змінювалися. Mapper виправлено після final timestamps, перевірено на чотирьох real Worker traces; часові межі/thresholds не змінено й серії не повторювалися.

Фінальний code review також знайшов ownership edge: новий gesture міг початися/завершитися без нового input, а старий active job мав той самий target object. Finish тепер reuse-ить exact job лише за тим самим owner token, інакше force-submit-ить latest через cooperative policy; foreign-owner completion не може стати accepted. Новий probe підтвердив superseded old ticket, новий final ticket і відсутність cold restart; весь актуальний `--checks` пройшов. Цей edge відсутній у виміряних 64-input sequences (один begin, далі нові inputs), їхні контроль/пороги не перекалібровувалися. Окремої performance-оцінки no-input edge після fix немає. Measured versions controller/checks/page/summarizer та source SHA manifest збережені поза Git для provenance; no-go не замінено твердженням про оптимізацію.

Raw: `~/.local/state/courses-tools-preview-completed/` — functional/checks, null/final, компактні summaries/ledger, PNG і source manifest; без Git. Тимчасові builds/runner lock прибрано штатно. Початкові користувацькі записи збережено. Результат готовий до review; E2.9i/E2.9, coverage B й глобальні PERF залишаються відкритими.

<a id="g1-r-finish-continuity"></a>
## G1-R: безперервний кадр на finish та пріоритет latest

Пряме доручення на refinement, reviewed/start HEAD `10a9d64e1147b1073042aa0363945bedee8dcab0`, чиста `plan/neural-network-lab`. За повідомленням користувача незалежний reviewer підтвердив G1 functional/audit, 17 lifecycle cases та pixel oracle, але виявив render→submit на finish і втрату всього доданого покриття в чотирьох cases. Це **не встановлена причина** історичного performance no-go. [Контракт G1-R і методику](METHOD.md#g1-r-контракт-refinement-перед-реалізацією-та-measured-запусками) записано до реалізації й measured запусків.

Finish синхронно закриває gesture token, скасовує queued frame й відразу reuse-ить exact active job за target/versions/generation/compatibility/owner gates або force-submit-ить latest. Submit/cooperative cancel передують optional visual snapshot bookkeeping. Foreign-owner no-input fix збережено. Немає clipping, renderer або byte traversal на finish; обидва arms зберігають уже показаний кадр. G1-R посилається на ті самі immutable derived arrays із provenance без full-origin reference як visual-only snapshot до exact final; старі callbacks не можуть оновити origin чи кадр. Новий ordinary input повертається до B/latest-only, новий gesture отримує новий owner. Final/empty/domain/partial атомарно замінює кадр. Усі fences відкликають snapshot, а final/fence звільняє його active references.

Нових bases/caps немає: під gesture B + один origin; після finish лишаються derived snapshot та B/scheduler publication без full-origin reference зі snapshot. Scheduler previous/current враховано за geometry identity; steady максимум дві bases. WeakMap містить лише перевірені byte sizes, не окремі geometry values; immutable origin/publication серіалізуються для accounting один раз при появі, cache hits повторно використовують результат. Production guard/caps не обходяться. QA history, working delivery/validation, renderer/heap залишаються поза обіцянкою steady base accounting.

Baseline звірено з production `session.refresh()`/`viewport-gesture.finish()`: commit незмінного target key не створює повторного render/submit. Додаткова real-session regression підтвердила це. Отже зайвий finish render прибрано **симетрично** у B та G1-R. Main work тепер повніше: wall spans усіх controller callbacks (nested один раз) + actual receive handlers, включно з validation, clipping/render, bookkeeping і заміною origins. Деталізовані spans перекриваються й не сумуються вдруге. Поріг ≤3 ms/input незмінний; старі total main values не порівнюються з новими як доказ прискорення, бо спосіб обліку уточнено для обох arms. Жодну потрібну роботу не перенесено за latency boundary.

Актуальний functional run пройшов чотири B/G1 sequences: сусідні qualifying far-origin pairs line/square/pole/sigmoid **4/14/4/11**. Independent vertex/chord ≤0.505 px, gaps/pole та B union guards пройшли. На finish збережено останнє фактичне покриття: **10.4325 / 1.73875 / 1.8525 / 0.92625** world X-units відповідно, без додаткового render. Це не гарантія покриття на будь-якій швидкості: fast probe знову дав 24/24 empty inputs і нуль far gains, scale rejection лишається чинним.

17 попередніх lifecycle cases і **14 finishing/accounting probes** пройшли: far-origin з нульовим B, submit перед visual bookkeeping, actual SVG paths без змін від finish через receive до final; queued frame та real duplicate/stale deliveries; ordinary input і новий gesture до final; source/extent ABA; rollback/restart/dispose; invalid data; error/recovery; settled-before-consumer finish; empty swap/release; 100 byte cache hits без нової серіалізації; settled far-origin retention (опис нижче). Exact active reuse та foreign-owner no-input finish залишились у попередніх 17. Real store/history/publication/Fit/document serialization isolation пройшло; продуктову G1 інтеграцію чи відсутній product export це не доводить.

Finishing witness: B=0, held X coverage **11.115**, один actual red SVG path, snapshot незмінний до final через **32.4 ms**. Trace: finish/submit `20994.8`, snapshot event `20995.0`, final `21027.2` ms page clock. PNG окремо replay-ить записаний кадр і Worker reference для того самого viewport: B/gesture/finish/reference-final **0/23/23/23** red pixels біля `(22.685,10.685)`, поза initial halo xMax=20. Finish PNG переглянуто візуально. PNG підтверджує replay paint; реальну continuity доводить незмінність SVG geometry у live probe, а не затримка timing final чи припущення rAF=paint.

Під час підготовки перший unmeasured checks probe помилково назвав empty viewport, що включав точку x−12 на границі. Fixture зміщено вище кривої; актуальний повний functional run та empty final/release пройшли. Це виправлення очікування тесту до measured, не production fix чи повтор performance до pass.

### Контроль і єдина measured серія G1-R

По одному null і final: **96 measured +16 discarded warm-up trials** кожний, 4×12 matched пар, BG/GB по 6 first/second на arm, ті самі source/history/64 inputs. Один warm main Worker на серію, жодного restart/recovery у measured intervals; cold startup 380.6/362.2 ms потрапив у warm-up. Процеси послідовні; нуль filtering/retries/перекалібрацій. Node 24.22.2, Chrome 156.0.8078.79, Ryzen 9 3900X. Контроль пройшов усі чотири latency thresholds, main work, matching та structural/ledger audits:

| Null G1-label−B | Median Δinput receipt / commit ms | Median Δfinish receipt / commit ms | Max Δfinish commit ms | Δmain ms/input |
| --- | --- | --- | --- | --- |
| line | 0.05 / -0.05 | 0.15 / 0.00 | 10.20 | 0.010 |
| square | 1.45 / 1.55 | 1.40 / 1.50 | 5.00 | 0.040 |
| pole | -0.05 / 0.10 | -0.10 / 0.05 | 11.60 | 0.014 |
| sigmoid | -0.05 / 0.05 | 0.15 / 0.20 | 1.50 | -0.041 |

**Рішення measured G1-R: no-go.** За придатного null запущено лише одну final серію. Незмінні limits: median paired ≤max(3 ms,10% median B), кожна пара ≤max(12 ms,25% B пари), median extra main ≤3 ms/input.

| G1-R−B | Median Δinput receipt / commit ms | Median Δfinish receipt / commit ms | Max Δfinish commit ms | Δmain ms/input | Gate |
| --- | --- | --- | --- | --- | --- |
| line | -8.90 / -8.85 | -9.15 / -9.10 | 3.00 | 0.867 | pass |
| square | 1.15 / 0.95 | 0.70 / 0.55 | 11.70 | 0.866 | inputReceipt tail; inputCommit tail |
| pole | -6.75 / -6.60 | -6.85 / -6.70 | 8.70 | 0.875 | pass |
| sigmoid | 4.00 / 4.10 | 3.90 / 4.00 | 8.90 | 0.782 | inputReceipt median; inputCommit median; finishReceipt median; finishCommit median |

Square repeat=2 (від нуля) порушив last-input receipt/commit tail: **+12.3/+12.2 ms** при limit 12; finish tail +11.8/+11.7 ms не перевищив 12. Sigmoid порушив усі чотири median gates: **+4.0/+4.1 ms input**, **+3.9/+4.0 ms finish**, limit 3. Main delta пройшов у всіх cases. Medians paired deltas не дорівнюють різниці незалежних arm medians. Причину latency відмов не встановлено; сам finish не render-ив і latest submit відбувся до snapshot event. Зміни no-go cases між історичним G1 та G1-R не доводять конкретний GC/OS/sampling механізм.

Повна видима ціна нижче — незалежні medians arm, B/G1-R; input coverage — X-union/spans на input commits, не painted/time-weighted:

| Функція | Visible % | Empty inputs /64 | Input→commit ms | Finish→commit ms | Total main ms |
| --- | --- | --- | --- | --- | --- |
| line | 15.90 / 84.56 | 43.0 / 4.0 | 27.45 / 19.30 | 26.90 / 18.40 | 65.80 / 119.35 |
| square | 15.90 / 69.03 | 43.0 / 11.5 | 24.90 / 25.75 | 24.35 / 24.80 | 72.10 / 125.35 |
| pole | 13.93 / 80.40 | 43.0 / 4.0 | 26.70 / 19.20 | 25.75 / 18.10 | 79.50 / 134.30 |
| sigmoid | 15.90 / 70.88 | 43.0 / 9.0 | 22.80 / 25.85 | 21.90 / 24.75 | 73.35 / 123.00 |

| Функція | Jobs | Full deliveries | Full evaluations | Payload bytes | Max steady accounting bytes |
| --- | --- | --- | --- | --- | --- |
| line | 64 / 62 | 58.5 / 61 | 7773.5 / 8115 | 169301 / 177574 | 5118 / 4502 |
| square | 64 / 47 | 1 / 46 | 129 / 6005 | 3220 / 144535 | 1850 / 4716 |
| pole | 64 / 58.5 | 50 / 57.5 | 6557 / 8475.5 | 170096 / 228871 | 14190 / 20002 |
| sigmoid | 64 / 45 | 1 / 44 | 129 / 6612 | 2447 / 123771 | 5704 / 12108 |

Jobs без full delivery, median B/G1-R: line 5.5/1, square 63/1, pole 14/1, sigmoid 63/1. Їхні evaluations невідомі; наведені evaluations — нижня межа всієї роботи. Bytes — JSON UTF-16 accounting, не wire/heap/RSS. Max resident column — максимум recorded steady preview accounting у серії; це не sampled peak у кожному handler або оцінка working heap. Full origins завершуються й рендеряться частіше, тому менше submits не означає менше загального CPU. Unknown cancel CPU, clone/heap та реальний paint кожного moving frame не виміряні.

Consecutive qualifying pairs у final G1-R: line **9/12 trials**, range 0–7; square/pole/sigmoid 12/12, ranges 11–13 / 2–11 / 7–11. Отже functional proof не означає надійний far gain у кожному gesture; fast/scales limits збережено. Snapshot зберігає саме останній уже показаний кадр, а не відновлює geometry, відсутню на останньому input.

### Post-measure reference fix і межі provenance

Фінальний review додав окремий settled far-origin probe: scheduler уже опублікував новий повний result, але consumer continuation ще queued, а latest target новіший. Finish правильно submit-ив latest, проте observation row утримував full old origin разом із B і новою scheduler previous — **3 bases після старої continuation**. Red probe відтворив саме `finishing retained bases after settled old continuation: 3`.

Виправлено активні references: finishing snapshot містить лише вже показані derived arrays і lightweight provenance, без full old origin; `displayed` вказує на цей snapshot. QA commit history лишається окремим recorder. Green актуального повного functional run підтвердив **2 bases**, ті самі SVG paths до final та звільнення references. 17 lifecycle +14 finishing/accounting, four B/G1 core, special numerical/gaps/B/scales/empty/domain/partial, isolation та PNG після fix пройшли. Caps/geometry не збільшено.

**Measured таблиці вище належать frozen версії до цього reference fix.** Її 95-file source manifest має SHA-256 aggregate `102fe45976f871d63915e10de07608649ef817dca5638d2954d1a88a9cb481ac`, однаковий у null/final. У `measured-source/` збережено experiment sources/METHOD; production source відтворюється з reviewed HEAD. Raw містять повний manifest source/package/lock SHA. Поточний controller/checks/runner/auditor відрізняється через reference fix/probe; latency чи pass для поточного exact source не заявляються. Нової performance серії немає, no-go не замінено на go. Source mismatch gate відхилив спробу використати старий null для поточного коду **до build/lock/browser**; так само відхилено unsuitable та старий G1 control. Початковий functional-current manifest від measured відрізнявся лише доданим final-actualMode guard у summarizer; його runtime controller/fixtures ідентичні measured версії.

Raw: `~/.local/state/courses-tools-preview-completed-refined/` — pre/post-fix functional traces і summaries, один null/final +ledgers, актуальні PNG, measured-source та компактний red/green evidence; поза Git. Попередній `courses-tools-preview-completed/` і користувацькі записи не змінено. Непотрібні проміжні повторні traces/empty outputs видалено, builds/locks прибрано finally.

Подальший scope лише за новим дорученням: оцінити непройдені latency gates й точний post-fix source; production інтеграція не дозволена. Чинний B, sampler/transport/watchdog budgets, залежності, accepted/Fit/history/export, P1–P6 та 180 ms незмінні. H/C, PC1–PC4, manual/full product/E0/crash не продовжувалися. Історичний G1 no-go і цей no-go залишаються явними; фінальний результат зупиняється для review.

Фінальна перевірка: isolated Vite/real Worker functional й незалежні audits; 17 lifecycle +14 finishing/accounting; один null/final по 96+16; три negative control gates; syntax 3/3; 706 локальних Markdown targets/anchors шести змінених документів, без помилок; source/package/lock і measured snapshots SHA звірено, `git diff --check` пройшов. Після останнього functional змінено лише коментар empty probe та документацію; runtime controller і перевірки не змінювалися. Повний product gate й нові manual-сеанси не запускалися.

<a id="g1r-ui-pilot"></a>
## G1-R: test-only UI-пілот

Пряме доручення користувача після review `952e2c2a9acce912d779cd438bb1713d1c39f8fe`; початкове дерево чисте. [Scope та методика](ui-pilot/METHOD.md). Production реалізація не дозволена: стандартна збірка й default B незмінні, історичні G1/G1-R performance no-go збережені. Жодних нових null/final серій не запускалося.

Test-only Vite plugin додає fail-closed hooks у справжню session і physical fixture. Використовуються ті самі App, MathLive, store/history, gesture controllers/coordinator, scheduler/Worker, numeric renderer, labels і controls. Точні final publications проходять незмінені production accepted/Fit gates. G1-R state machine повторно використано із post-reference-fix; її input може отримувати справжні document versions, без аргументу старий isolated harness зберігає семантику. Експериментальні jobs/commits не накопичуються в UI consumer; diagnostic recorder окремий та bounded.

Початковий режим B; перемикач доступний лише без coordinator reservation/gesture та store transaction. Перемикання відкликає consumer authority/callbacks і викликає чинний retry того самого target, без document/history/versions writes. Воно може створювати cold Worker startup; це межа test-only перемикача, не performance-вимірювання політики. Режим не persisted, reload повертає B. Точки та ordinary keyboard/button navigation лишаються на B; G1-R вмикається лише після валідного accepted curve baseline за тією самою compatibility. Якщо такого baseline ще немає, діє B до готовності.

Реальний coordinator визначає lifecycle; wheel лишається 180 ms, touch 1↔2 не завершує gesture. Preview має typed provenance із фактичними request/session/viewport/versions, consumer generation/owner, baseline provenance і policy/scale identity. Finish закриває ownership, надає latest submit/cooperative cancel пріоритет і лишає ті самі derived arrays visual-only до exact final, без full old origin reference. Source/math/input/epoch/extent/cancel/recovery/dispose fences відкликають references. Styles/visibility/labels надходять із актуального store; Fit під preview недоступний, geometry не додається до document/history/export.

Автоматично пройдено **10 комплексних UI-сценаріїв** без page errors: B/G1-R mouse/far coverage/finish/history/wheel; B/G1-R native CDP touch/pinch/1↔2/lock/cancel; B/G1-R styles/visibility/labels, point↔curve, partial/domain/empty; square/steep sigmoid numerical gestures; delayed/settled source/extent ABA та cleanup; new gesture/mode до old final і settled lock fence; обидві теми/narrow та recorder build/mode plumbing. G1-R finishing style/visibility/label edits зберегли числовий snapshot, math versions і disabled Fit, final узяв актуальне оформлення.

Незалежні actual-renderer vertex/quarter-chord oracles ≤0.505 px, pole/gap guards та аналітична втрата B для x−12 пройшли. Far origins із новою geometry поза initial halo підтверджені у справжньому UI. Typed origin versions/viewport звірено з реальними Worker requests. Actual SVG/числа на finish збереглися до held final; held deliveries застосовані тільки в automation, не для фізичного сеансу чи latency pass. Ordinary build із незміненим config: 6 text assets без pilot markers, немає selector/API/physical fixture, native B waiting preview зберіг accepted origin. Додатково пройшли **17+14 core lifecycle/finishing** (сумісність optional versions) і **3 shared physical-harness tests**. Full browser gate/E0/crash не повторювалися.

Під час підготовки automation знайшла й перевірила виправлення: entry hook Vite має бути pre HTML transform; selector має реагувати на commit store transaction; новий gesture до старого final використовує begin/finish owner gates зі збереженням latest, а не trial-reset із live work. Тогочасний click→finish probe підтвердив незмінність versions/history/SVG. Його твердження про свіжий UI ticket було надмірним: пізніший G2 audit виявив слабкий assert (`undefined !== oldTicket`); чинний G1-R wrapper може fence-ити no-change finish. Це відокремлено від правильного core-controller owner fix; подробиці й сильніша G2 regression наведені нижче в розділі G2. Останнє виправлення не перезапускає Worker: наступний submit supersede-ить його через звичайну cooperative політику. Усі guard-regressions пройшли. Неточні test expectations для CSS color transition і pole viewport виправлено за фактичним DOM/числами, без зміни продукту чи budgets. Finish-continuity fixture блокує deliveries до читання перед-release snapshot і використовує цілі pointer coordinates, щоб законний rebase чи новий input на pointerup не підміняли перевірку самого finish.

Recorder розширено лише test-only: HEAD/source manifest, initial mode, mode changes із before/after store, typed geometry observations і real renderer/labels. Візуальні observations через store семплюються симетрично до 10 Hz; mode/lifecycle boundaries і перший accepted після finish зберігаються окремо. Sample/truncation markers явні, чинні duration/event/state/upload caps не змінено. Renderer/rAF snapshots та policy callbacks не є physical paint; debug trace окремий. Автоматично збережений plumbing record явно позначено **NOT PHYSICAL**; він не є сеансом користувача.

Поточна протестована збірка: base HEAD `952e2c2a9acce912d779cd438bb1713d1c39f8fe`, source SHA-256 `bdbb2c6a0f7c718785fd1b417d9ba5f591bfed356037f8dbe39e5985cee099bd`. Manifest і frozen sources зберігаються поза Git у `~/.local/state/courses-tools-preview-ui/`; automation/core/ordinary-build/recorder analysis та screenshots там само. Надано один фізичний G1-R запис із відгуком (нижче); у файлі немає B або mode changes. Користувач уточнив, що порівнював із попереднім станом до цих змін і підтвердив коректність такого опису. Це якісний UX-висновок щодо покращення; відсутність записаного B/mode changes збережена як межа доказів, без повторного фізичного сеансу. Результат готовий до review після фінальних commit/push.

### Фізичний запис Phone1: факти та межі

Користувач надав `nnlab-comprehensive-1793642880505.json` у корені репозиторію. Оригінал не змінено й не додається до Git; byte-identical копія збережена поза Git у `~/.local/share/courses-tools/nnlab-e29i-sessions/`. Розмір **13 111 152 bytes**, SHA-256 `840d14767b365cbd18f48772a9592bbd3cd4cdc6e09212a80b2921157c5134ae`. Metadata: Phone1, Pixel9a, Android 17, touchscreen; Chrome 156 mobile, page zoom 100% за введенням користувача. Це user-provided фізичне походження, не висновок з isTrusted/CDP.

Сеанс 02.11.2026 **18:06:01.159–18:06:42.529 UTC**, 41.37 s, завершено `operator`. Build HEAD/source manifest точно відповідають протестованій збірці `952e2c2` / `bdbb2c6a…099bd`. Усі 108 source hashes збігаються з frozen manifest. 3 043 events, 1 417 states, dropped events/states **0/0**, incomplete marker відсутній, final transaction неактивна, display `ready`. Початковий і фінальний режими **G1-R**, mode changes **0**; B у цьому записі не зафіксований, тому записаного фізичного B/G1-R порівняння немає. Не відновлюємо B-трасу з automation або припущення про дії до Start.

Відгук користувача в notes:

> Під час pan/zoom промальовування присутнє, вже краще, але все ще видно обрізки, де кривої немає. Можливо варто промальовувати більшу частину кривої(типу 200-300%). Змін окрім промальовування кривої під час zoom/pan не побачив

Це підтверджує сприйняте покращення промальовування та залишкові holes. Користувач окремо уточнив: «Порівнював "вже краще" з минулим станом(до цих змін) - тому все accurate». Отже порівняння стосується попереднього UX, а не одночасно записаних arms B/G1-R; воно не перетворюється на matched trial або performance pass. Пропозиція користувача **200–300% покриття** збережена біля coverage результату як можлива наступна гіпотеза. Її не реалізовано; новий scope потребує окремого доручення та оцінки ціни full jobs/precision/retention. H/C і PC1–PC4 не відновлюються автоматично.

Доступна числова geometry:

| Перевірка | Спостереження |
| --- | --- |
| Real renderer observations | 117 у G1-R, 0 у B; curve ranges не truncated |
| Математично видима x−12 | 113 observations; ще 4 порожні коректно offscreen |
| Неповне / порожнє покриття видимої кривої | 86 / 16 із 113 |
| Median видимого X-union / повного видимого x−12 | 97.74%, без time weighting |
| Policy geometry samples | 126 complete, 0 truncated; vertex violations 0, B coverage loss 0 |
| Extra scale gates | 105 origins перевірено, 0 невідповідностей; 10 baseline-only не трактуються як extra |
| Extra scale rejection | 23 зафіксовані visual samples |
| Recorded far gains | 27 visual samples із новим покриттям поза initial halo |
| Curve label anchor | 97 actual-frame checks, 0 відхилень >1 px; max 0.911 px |

Coverage обчислено незалежно для прямої: видимий інтервал — перетин X bounds із `[yMin+12,yMax+12]`, покриття — union реальних numeric segment ranges. Це підтверджує holes у sampled geometry, але не означає «86/113 часу» чи painted frames. Порівняльного B denominator немає. Усі перевірені policy vertices finite/у target bounds і на x−12; extra scales зіставлено з origin, а не з fallback B. 23 scale rejections і рух показують чинні обмеження стратегії, але не встановлюють причину кожного окремого пропуску.

8 gesture begins: **5 finishes і 3 coordinator revocations**. Перші два revocations збігаються з додатковим контактом поза board, третій — із третім контактом; capture відпущено, history відкотилася без нового undo-кроку. У gesture owner 6 контактна послідовність **1→2→1→2→1→2→1→0** зберегла один owner і лише один finish. П'ять завершених gestures дали п'ять history-кроків; два Undo та два Redo повернули undoDepth 3, потім останні два gestures — фінальний depth 5. Кліки lock/unlock зафіксовані. Source весь час x−12: редагування source, точки та інші функції цим фізичним записом не доведено, їх покриває automation.

У всіх 1 417 state snapshots retained bases ≤2, experiment events/jobs/commits =0; у п'яти finishing events немає full-origin reference. Непорожній finishing coverage збережений. Finish→наступний validated accepted callback: **24.4–32.9 ms** (26.1, 32.9, 24.4, 31.8, 26.2). Це consumer callbacks, не receipt/paint latency і не новий benchmark. Final geometry/viewport відповідають поточному target; full exact-current/Fit guards додатково доведені automation. Найбільші переміщення label відбулися разом зі зміною viewport; окремого дефекту anchor у 97 доступних observations не знайдено, що не гарантує відсутності perceptual jumps між samples.

209 inversions порядку event array — тільки deferred native input records після pilot/renderer entries, max 26.6 ms; їхні capture timestamps збережені, lifecycle аналіз відсортовано за `at`. Це наслідок чинного next-task finalize passive recorder, не dropped observations. Offline analyzer виправлено: Start запису може бути вже у G1-R після попереднього вибору, хоча нова page стартує B. Неправильний initial-mode assert не є дефектом пілота. Після запису змінено тільки offline analysis helper/документацію; UI/Worker source залишився тим самим. Frozen manifest/початкову версію analyzer збережено, нового фізичного runtime/performance pass не заявлено.

### Підсумок UI-пілота та відкриті межі

Test-only інтеграцію, automation і один наданий фізичний сеанс проаналізовано. Користувач підтвердив покращення промальовування щодо стану до змін; лишилися обрізки. Поточний запис не містить B або mode changes, тому кількісний фізичний B/G1-R висновок недоступний. Реальні mouse/wheel, touch/pinch, history/fences/styles/labels/empty/domain/partial перевірені automation; фізично підтверджено touchscreen x−12, native 1↔2, п'ять commits, Undo/Redo/lock і залишкові holes. Source editing, point/інші functions та stationary label behavior між samples залишаються поза фізичним доказом.

Integration risks збережені: fast motion/scales можуть лишати holes; новий baseline має спочатку бути accepted, інакше діє B; selector може давати cold retry; instrumentation/renderer snapshots не є чистою оцінкою CPU/paint; exact UI-source performance не кваліфіковано. Пропозиція 200–300% — наступна можлива тема лише за новим дорученням. Production B/default build, accepted/Fit/history/export, 180 ms, P1–P6, sampling/transport/watchdog budgets і залежності незмінні. G1-R не оголошено production-ready; E2.9i/E2.9 і глобальні PERF лишаються відкритими.

Після аналізу власний LAN server зупинено, його temporary Vite build видалено через штатний close. Непотрібні власні проміжні artifacts прибрано; frozen provenance, результати автоматизації/аналізу та user JSON збережено поза Git. Оригінал user JSON у корені repo залишено незмінним/untracked, до коміту він не належить.

Фінально перевірено: 713 локальних Markdown targets/anchors шести документів, syntax 5/5 pilot scripts, staged/diff whitespace, незмінність user JSON і його позарепозиторної копії, frozen 108-file provenance та звільнення власного temporary build. Повні успішні 10 UI /17+14 core /3 recorder перевірки повторно не запускалися після змін лише offline analyzer/документації; analyzer окремо перевірено на реальному initial G1-R та автоматизованому initial B записах.

<a id="g2-coverage"></a>
## G2: centered spans ×2/×3 — test-only no-go

Reviewed база **`1254c7416cbe9ed2f3549be38137576fb65ffa0a`**, гілка `plan/neural-network-lab`; сторонній user JSON лишився untracked. [Передвизначений контракт і матриця](METHOD.md#g2-method). Пряме доручення дозволило дослід ширшого покриття та cleanup runner, без production інтеграції. Результат: **×2 дає локальну, недостатню для інтеграції користь за суттєво більшої Worker роботи; ×3 не має стабільної переваги й погіршує sigmoid. No-go для просування цих варіантів; qualified performance висновок лишається inconclusive.** Історичні G1/G1-R no-go не знято.

### Реалізація та exact-current authority

Режими B/G1-R зберегли свої sampling/lifecycle правила; додані G2×2/G2×3 лише у Vite-only UI adapter. Для G2 world bounds центровано розширено по **обох осях** ×2/×3, площа ×4/×9; width/height також ×2/×3. Px/world і tolerance 0.5 px не погіршуються через саме розширення. Це дорожче 1D sampling тієї самої функції, не 4/9 разів гарантованих vertices/evaluations. Sampler має ті самі budgets і може повернути partial. Розширення лише bounds за старого extent відхилено як нерівноцінне за точністю.

Typed `SamplingPlan` розділяє display target і фактичний sampling viewport, requested/effective factor, scale policy та fallback reason. Origin provenance містить обидва viewports, реальні bounds/extent, versions, request/session, generation/owner і baseline. Чинний `isViewport`/maxDimension 16384 і незменшений px/world перевіряються до submit. Numeric/dimension failure або scale-roundoff → явний factor 1 із причиною; caps/clamp, прихованого меншого overscan чи збільшення budgets немає. У measured trace dimension failure не було; він окремо перевірений. Float64 scale-roundoff fallback: **26/467** requested jobs для ×2, **66/281** для ×3; фактично expanded **441/215**. Не підміняємо requested extent доставленою geometry.

Один production Worker/scheduler, latest pending і completed-job policy того самого gesture. Expanded publication лише visual-only; accepted/Fit/history/export guards production не редагувалися. Controller зберігає sampling viewport у work; finish reuse можливий лише за його точної рівності latest display viewport. Інакше exact-current submit має пріоритет через чинний cooperative cancel, без restart. Finishing snapshot лишається тим самим derived кадром без full origin; exact final замінює його через незмінений accept. Source/epoch/math/input/extent, rollback/lock, recovery/dispose, queued/settled/ABA ownership fences збережено. Нової Worker lane, FIFO/cache, progressive protocol, H/C або PC немає.

Підготовка знайшла **окремий reviewed G1-R UI-wrapper defect**: zero-net wheel zoom commit повертає `false`, і wrapper помилково виконує `finish-rollback` fence. Exact reply приходить із правильними versions/bounds, але display лишається waiting. G1-R залишено незміненим контролем із цією відмовою. **Лише G2** дозволяє вже виданому exact final завершитись після no-change commit за тотожних target/versions/compatibility, закритої transaction, відсутності lock/dispose/reentrancy; справжній rollback лишається fence. Це явна lifecycle відмінність, а не приховане покращення контролю. Ordinary B/production source не змінено.

### Походження, порядок та межі вимірів

Одна послідовна diagnostic серія: **4 discarded warm-ups +32 trials**, 4 функції ×4 arms ×2 repeats. Warm-up B/G2×2/G2×3 пройшли; G1-R відтворив відомий zero-net failure. Trial order для кожної функції: B→G1-R→×2→×3, потім ×3→×2→G1-R→B. Без null/final qualification, filtering, retries чи повтору measured серії. Матриця, траєкторії, sources та source manifest збережені **до** warm-up у `measured/study-plan.json`; exact runner і 116 source files frozen у `measured/frozen-source/`.

Build source SHA-256 **`fcd34707bd4d297c312337e82e523b4b30170595e0ae353f5ebae6c1fa9bb35e`**, HEAD `1254c741…0a`. Node **24.22.2**, Linux `7.0.0-42-generic`, AMD Ryzen 9 3900X, headless Chrome **156.0.8078.79**, page 1440×1100; actual plot 694×756. Native module Worker, справжні App/MathLive/store/coordinator/renderer. Після measured runtime не змінювався: додано лише окрему sampling/recovery перевірку й документацію. Усі 116 frozen source hashes звірено з поточними файлами; новий verification script не входив у measured manifest.

Кожний trial мав accepted baseline, settled mode retry поза вікном і ту саму траєкторію: 32 long-pan inputs на 1.2 X-span, 8 fast inputs ще на 1.4, 16 reversal inputs назад на 1.4; release, exact final; потім 8 wheel −55 і 8 +55 з чинним 180 ms finish. Для x−12 Y рухається разом із прямою; решта функцій мають сталий Y під час pan. Після кожного input береться actual renderer numeric snapshot. Long/reversal та wheel мають minimum 12 ms wait і rAF; fast — без цього wait. Фактична median pan cadence **33.3–49.6 ms**, max до 54.2 ms: однакові параметри trace не означають однаковий wall-time. Це desktop automation із checkpoint overhead, не фізична швидкість чи підтримка довільного руху.

Common refresh/render та NativeWorker handler/payload probes симетричні; G-controller окремо має clipping/accounting spans і policy diagnostics. Renderer/React snapshots не є paint. Main wall spans містять instrumentation; controller/refresh/handler можуть перетинатися й **не сумуються** в total CPU. B clipping входить у inclusive refresh, окремого B clipping timer немає; нуль у G-controller fields для B означає відсутність цього consumer, не безкоштовне clipping. Чистий paired CPU/performance gate цими даними не доведено. Evaluations/elapsed є лише для delivered completions; скасовані jobs мають невідому виконану роботу.

### Доставлене numeric coverage

Незалежний denominator — математично видимий X-інтервал для кожної функції (аналітичні line/square/reciprocal/logistic inverse), numerator — union фактичних numeric segments у тому самому renderer viewport. У таблиці **mean coverage; empty samples / visible samples**, два repeats разом. Це samples, не time weighting/paint. По 144 checkpoints на arm/function; у sigmoid 22 математично offscreen snapshots, denominator 122.

| Функція | B | G1-R | G2×2 | G2×3 |
| --- | --- | --- | --- | --- |
| x−12 | 78.30%; 16/144 | 79.14%; 15/144 | 81.33%; 16/144 | 84.51%; 12/144 |
| x² | 74.68%; 17/144 | 87.33%; 8/144 | 91.15%; 9/144 | 94.48%; 4/144 |
| 1/x | 82.37%; 9/144 | 89.84%; 5/144 | 92.33%; 6/144 | 92.58%; 6/144 |
| steep sigmoid | 58.00%; 16/122 | 86.41%; 3/122 | 90.01%; 6/122 | **84.75%; 10/122** |

Відносно G1-R ×2 додає **2.19/3.82/2.49/3.59 pp**, але empty samples не зменшує в жодній функції. ×3 додає **5.37/7.15/2.74 pp** першим трьом, для sigmoid **−1.67 pp**. Контрприклад non-monotonic coverage: sigmoid reversal mean **83.51% G1-R →81.25% ×2 →66.64% ×3**, empty **3→6→10** із 32. Для x² fast mean навпаки **45.24%→69.40%→93.53%**, empty **4→4→0** із 16. Отже більший rectangle інколи корисний, але довший completed job, scale gates і зміна напрямку лишають holes; причинний внесок кожного чинника не ізольовано двома повторами.

### Worker робота, payload та main thread

Суми за **8 trials на arm**, включно з доставленими exact replies G1-R, які його wrapper відхилив; warm-up виключено. Поле completed означає delivered result, а не accepted capability.

| Arm | Submit / completed | Known evaluations | Σ sampler elapsed, ms | Delivered payload accounting bytes |
| --- | --- | --- | --- | --- |
| B | 576 /484 | 65 029 | 3 882.4 | 1 994 250 |
| G1-R | 561 /559 | 80 001 | 5 598.3 | 2 368 270 |
| G2×2 | 483 /475 | 134 271 | 13 184.7 | 3 214 612 |
| G2×3 | 297 /287 | 133 971 | 17 271.0 | 2 958 510 |

×2/×3 мають приблизно **1.68× known evaluations** G1-R, **2.36×/3.09× sampler elapsed**, але **15%/49% менше completed jobs**. Менша сумарна передача ×3 відносно ×2 не є меншою ціною job: завершень набагато менше. Peak одного geometry accounting payload: **10 482 /10 482 /16 214 /23 194 bytes** для B/G1-R/×2/×3. Serialized accounting — `JSON.length×2`, як у чинному contract; це не фізичні bytes structured clone чи heap. Unknown work у недоставлених jobs: **92/2/8/10** відповідно, не зараховано як нуль.

Partial outcomes тільки для 1/x: **25/26/27/26 budget-exhausted results**, зі збереженими offscreen/depth gaps; решта delivered results sampled. Це чинний depth budget, не збільшені ліміти чи гарантоване повне покриття rectangle. Expanded overscan не отримав права стати final навіть за sampled status.

| Mean на trial, ms | B | G1-R | ×2 | ×3 |
| --- | --- | --- | --- | --- |
| Numeric renderer | 155.50 | 203.41 | 187.87 | 162.49 |
| Inclusive refresh | 4.76 | 10.91 | 11.59 | 12.80 |
| NativeWorker receive handler | 9.76 | 10.48 | 13.00 | 11.79 |
| Observer payload accounting | 1.49 | 1.50 | 1.89 | 1.61 |
| G-controller inclusive callbacks | — | 32.08 | 30.05 | 25.75 |
| G clipping / accounting components | — | 6.66 /5.67 | 6.76 /5.60 | 6.45 /4.80 |

Менше render/controller work у ×3 частково супроводжує меншу частоту completions/rebases; ці inclusive spans не доводять швидший UX. Source/geometry serialization і diagnostics входять у observed роботу; окремий renderer ефект виконується пізніше show. Без чистого null та matching actual cadence performance verdict — inconclusive.

Valid **pan finish→exact accepted callbacks**: B **14.0–19.9 ms**, G1-R **12.6–21.1 ms**, ×2 **27.3–36.3 ms**, ×3 **27.7–40.3 ms**. Для wheel B exact вже готовий за **128.3–152.0 ms до** gesture finish; G1-R **8/8 failures accepted display**, хоча exact reply є. У G2 wheel callbacks **14.4–23.7 /15.7–24.7 ms** після finish, exact bounds/extent/versions/source збігаються з document. Загалом trials: B **8/8**, G1-R **0/8** через цей один повторений defect, G2 **16/16** пройшли. Порівняльна G1-R wheel latency відсутня, не imputed. Ці callback timestamps — не receipt, paint чи qualified latency gate.

### Retention, незалежні перевірки та cleanup

Full geometry bases у всіх actual checkpoints **≤2**; controller QA events/jobs/commits не накопичуються. Для G1-R/×2/×3 observed peak resident accounting **22 052 /27 796 /34 780 bytes**, derived serialized frame **12 486 /12 620 /12 750 bytes**. Для B ці G-consumer поля не застосовні; симетричний actual renderer peak vertices **95/191/193/195**, тобто лише координатний raw lower bound **1 520/3 056/3 088/3 120 bytes** без JS objects/SVG/copies. Не оголошуємо це heap budget proof.

Структурні межі також збережені: кожна sampled base ≤8192 vertices і ≤2 000 000 geometry accounting bytes. Clip кожного chord дає ≤2 vertices, отже B+extra derived має грубий bound **32 768 vertices**, до **524 288 raw coordinate bytes**, плюс segment/Point objects, serialized spelling і renderer copies. Finishing snapshot розділяє вже наявні arrays, не додає третьої full base; weak byte-size map не утримує старих origins. Delivery/validation working payload і transient copies рахуються окремо від resident bases; чинний wire limit 8 000 000 не змінено.

Debug recorder лишився **2000 rows**, geometry probe максимум 512 vertices/row із truncation marker: максимум 1 024 000 діагностичних point references плюс metadata/arrays, а не лише «дві bases». Actual peak diagnostic JSON **178 282 /1 419 728 /1 291 752 /1 092 050 bytes**, rows **63/755/751/628**, dropped 0. Це помітна test-only ціна й не production geometry cache. Study observer зберігає scalar replies/plans лише для скінченного 72-input trial; повні payloads не накопичує. Functional Worker observer окремий, короткий та звільняється з page. Загальний heap/clone/DOM peak не виміряно — ресурсна межа висновку збережена.

Фактичні перевірки:

- Початкові **20 UI сценаріїв** B/G1-R/G2: mouse/far/finish/history/wheel, native touch/pinch/1↔2, points/empty/domain/partial, styles/visibility/labels, numerical square/sigmoid, delayed/settled source/extent ABA, new gesture/mode/dispose. Після G2 no-change fix — **12 цільових G2 regressions**, зокрема fresh no-input final ticket, zero-net wheel exact final, lock/rollback, narrow light/dark; screenshots обох themes оглянуто. Попередній G1-R no-input assertion виявився слабким (`undefined !== oldTicket`), для G2 додано існування свіжого work.
- **8 full expanded-payload cases**, G2×2/×3 ×4 functions: 53 completed expanded replies, незалежні finite vertex/quarter-chord ≤0.505 px (max **0.371373**), відсутність pole/declared-gap bridges, actual bounds/extent/px-world, typed provenance/real request/versions та **124 scale checks**. Actual final renderer точно відповідає publication. Native Worker error injection очистив work/origin/derived; explicit selector retry відновив exact baseline, unmount звільнив policy для кожного case. Перша версія recovery probe помилково чекала `phase=fenced` після pointerup, який законно закриває gesture; очікування перенесено до pointerup, runtime не змінено.
- Measured actual-renderer max error **0.372426 px**, extra-only max **0.045508 px**, pole bridges 0. Незалежний B union: **225/242/242/242 aligned waiting checks**, loss 0; решта snapshots не підміняються цим denominator. Внутрішній B-union assert виконується на кожному G preview. Чинні scale rejection спостереження G1-R/×2/×3 **147/202/162**.
- **17 lifecycle +14 finishing/accounting core probes**, special cases/isolation після загального work sampling field; **3 physical-harness tests** після cleanup API; full typecheck на Node 24; ordinary unchanged-config build, 6 text assets без pilot markers та real B smoke. Production source/default config/package/lock/budgets без змін. Початкові 20 UI/core/перша cleanup перевірка виконані системним Node 22.23.4; final G2/full-payload/cleanup/typecheck і всі measured trials — Node 24.22.2. Не приписуємо раннім перевіркам іншу версію середовища.
- Startup failure після реального build: первинний Error object збережений, callback run не викликано, server listening false / fetch failed, temporary build ENOENT. Успішний шлях із реальним browser/page перевіряє те саме. `withPilot` володіє harness до launch, finally прибирає обидва ресурси незалежно; secondary cleanup errors не приховують primary. Harness close видаляє build у finally. Повтор цієї цільової перевірки на final Node 24 пройшов.

Preflight failures збережено: спершу oracle використовував стару B-базу під wheel, далі помилково вимагав accepted callback після finish і завжди два history-кроки. Після виправлення цих очікувань окремо встановлено справжній G1-R zero-net defect; G2 fix перевірений до єдиної measured серії. Це не повтори до performance pass. Всі raw/manifests/frozen sources/summary/PNG та failure logs — **`~/.local/state/courses-tools-preview-g2/`**, основна серія в `measured/`, verification у `g2-regression/` та `sampling-checks.json`; попередні архіви й user JSON не видаляються.

Власні browsers/servers завершено через cleanup; власні temporary builds прибрано, зайвих raw у Git немає. Кореневий `nnlab-comprehensive-1793642880505.json` і його позарепозиторна копія незмінні (SHA-256 `840d14767b365cbd18f48772a9592bbd3cd4cdc6e09212a80b2921157c5134ae`). Нового фізичного приймання, великої null/final серії, product gate/E0/crash досліду не запускалося. E2.9i/E2.9, глобальні PERF/O-04, H/C і PC1–PC4 залишаються відкритими/зупиненими відповідно. Наступний напрям чи production інтеграція цим дослідом не дозволяються.

Фінальна звірка G2: 116 frozen sources без drift, 85 production/config/package files byte-identical reviewed базі; 721 локальне Markdown target/anchor без помилок, syntax усіх pilot .mjs/.js, diff whitespace. Власних live task processes і temporary physical builds не лишилося.

<a id="g1-light"></a>
## G1-R: виправлення finish та мінімальна діагностика

Нове доручення на reviewed `36fdec83555d78c2b9ce8c47c565aea22660a1ed`, E2.7c/preview-coverage-reported. [Контракт](METHOD.md#g1-light-method). Production інтеграції немає; G2/H/C/PC не продовжуються, історичні no-go чинні.

Перший correctness етап: замість здогадки за `false` test-only wrapper спостерігає реальний store commit/cancel. Це важливо для lock→unlock під час cleanup: фінальний lock=false і незмінні bounds ще не означають commit. Перед збереженням final authority перевіряється certificate generation/latest/target/versions/compatibility/current owner і відсутність lock/reentrancy. Сам coordinator та production store/API не редагувалися. Forced exact job отримує явний closed owner; no-input assertion вимагає реального ticket, owner і accepted display після release керованої доставки.

Пройдено **26 реальних UI сценаріїв** на Node 24.22.2 / Chrome 156: B/G1-R плюс shared G2 lifecycle, незалежна geometry, mouse/wheel, touch/pinch/1↔2, far coverage, finish continuity, history/styles/labels, points/empty/domain/partial, source/extent ABA, queued/settled callbacks, no-input fresh final, zero-net wheel. Додані cleanup lock pulse та foreign transaction в усіх трьох G arms: справжній rollback fences final навіть після повернення тих самих bounds, чужа transaction збережена. G2 performance-матриця не повторюється.

Після додавання final owner пройшли також **17 lifecycle +14 finishing/accounting core probes**, special/isolation. Correctness UI source hash `455c3a50b5d8e6ce00697fedbef520c5b346b5c18ff25fc652aed412e4763191`; raw — `~/.local/state/courses-tools-preview-g1-light/correctness/`. Це baseline до оптимізації, не новий performance pass.

### Оптимізація після correctness baseline

Baseline commit **`17655e7d18c24d645a90f81ef61cf69593644744`** створено до оптимізації, frozen sources/raw збережені. Потім додано простий explicit diagnostics gate: pilot типово minimal, `?diagnostics=full` вмикає старі geometry/union/halo/byte QA. Default isolated core лишається detailed, щоб старі mathematical/lifecycle probes не втратили coverage. Sampling/clipping/scale/compatibility, protocol validation, retention та accepted/Fit guards не вимикалися.

Підтверджені усунені витрати: у minimal режимі не виконуються union/halo summaries та byte-size QA для publication/origin, не серіалізується derived frame для diagnostics, не будуються sampled geometry entries; finishing не рахує QA coverage/sample. Для цього не змінено mathematical segments, show чи renderer. B+extra лишаються тією самою immutable concatenation, bounded-bases assert виконується в обох режимах. Числовий QA B-union лишився full-mode перевіркою та незалежним observer oracle. Geometry cache, FIFO, dedup за неперевіреним збігом, нових renderer skip rules чи sampling policies немає. Повторне clipping і renderer copies не оптимізувалися: еквівалентність їхнього пропуску не доведена.

Common minimal recorder зберігає тільки whitelist scalar metadata/viewport, без geometry/gaps/store snapshots. Для чистоти нового порівняння його застосовано **до обох G1 builds і B**: fixed baseline далі обчислює старі QA/sample objects, але observer не утримує ці references; optimized не обчислює їх узагалі. Отже 24-trial memory numbers не порівнюються зі старим full-recorder архівом як чисте зменшення heap. Структурне скорочення QA allocations відокремлено від спільної мінімізації diagnostic retention.

### Поточні functional докази

Optimized source пройшов **26 UI сценаріїв**; після посилення owner equality ще **9 цільових finish regressions** для трьох G1/G2 режимів: new gesture/no-input fresh ticket, zero-net wheel, cleanup lock pulse/foreign transaction. Ticket ID реально існує, `finalOwner` дорівнює closed controller owner, `finalCoordinatorOwner` — фактичному coordinator owner; після controlled release exact payload переходить у accepted display. Відмова rollback/lock не підміняється no-change success, queued/settled callbacks не відновлюють стару authority. Це shared G2 correctness regression, не продовження його performance досліду.

**Full/min equivalence:** 4 функції ×2 diagnostics modes, по **14 однакових контрольованих станів** на функцію. NativeWorker deliveries утримуються лише у functional probe, не у measured trials. Числа/SVG paths, viewport, документ, versions/history, phase та final gaps deep-equal: B preview, два completed origins, finishing continuity, новий click до old final, accepted result, current styles/label/visibility, native touch/pinch 1→2→1, source/extent ABA, rollback, explicit recovery; dispose звільняє policy. У minimal trace немає geometry або store snapshots. Full/min trace rows у цій самій програмі **134/54** для кожної функції, без твердження про heap. Незалежний numerical/B oracle використано поза timing, actual final renderer точно зіставлено з real publication/versions.

Обидва core прогони, після correctness та після diagnostic gate, дали **17 lifecycle +14 finishing/accounting**, special/isolation; full QA шлях не послаблено. Node 24 typecheck пройшов. Ordinary незмінений config build: 6 text assets без pilot markers, default B/API absence і real B smoke. Startup launch failure після real build зберіг первинний Error, закрив server і видалив temporary build; успішний real browser path зробив те саме. Production/config/package/lock/budgets не змінені. Full product gate/E0/старий crash не повторювалися.

Preparation failures збережено окремо: source ABA probe спершу повторював x² як той самий source, а pinch probe помилково вимагав непорожню криву після законного zoom у порожню область. Обидва очікування виправлено до measured серії: alternate source реально інший; exact acceptance перевіряється за phase/source/bounds/extent/versions і допускає математично порожню geometry. Runtime не змінювався заради цих probe expectations.

### Єдина компактна серія: identity та метод

**3 discarded warm-up +24 trials**, без failures/page errors, retries/filtering чи повтору measured серії. Всі три warm-ups також пройшли. Порядок для кожної з чотирьох functions: B→G1-fixed→G1-optimized, потім зворотний. Обидва G1 — factor **1**, ті самі sampling/lifecycle rules; fixed adapter/controller взяті через source override із correctness commit, решта build/observer спільні. Порівняння з історичним instrumented G1/G2 архівом як speedup не виконувалося.

Source identities:

| Build | Effective source SHA-256 |
| --- | --- |
| Current B /G1-optimized | `2349046ed703e3789b5965f38252a716957d54e5cd13b6a2c59664de12c8437a` |
| Correctness G1-fixed +same observer | `8d52a3b0f9afbb55b8f714ff925d8623d70eae4023796f808aa66081289875e0` |

У кожному manifest **118 files**; effective differences рівно **adapter.ts/controller.ts**. Matrix/observer/source hashes записано до warm-up у `measured/study-plan.json`; обидва 118-file frozen trees звірено з manifest. Node **24.22.2**, Linux **7.0.0-42-generic**, AMD Ryzen 9 3900X, headless Chrome **156.0.8078.79**, page 1440×1100, actual plot 694×756. Після серії runtime не змінювався; лише offline summary позначає невиміряні scale-rejection counters як `null`, а не initialized zero. Frozen початковий summarizer збережений.

Повторно використано чинний runner/trajectories: 32 long-pan inputs на 1.2 spans, 8 fast ще на 1.4, 16 reversal назад на 1.4, release/final; потім 8 wheel −55 та 8 +55, незмінний 180 ms finish. Initial accepted baseline і settled mode retry поза вікном. Один active Worker на page, послідовні trials. Worker observer зберігає scalar metadata/stats/vertices і cancellation commands, без full geometry/додаткової payload serialization. Спільний wrapper лічить уже наявні main-thread stringify calls; actual renderer checkpoint робить незалежний numeric oracle і повертає scalars, не geometry history.

Median input cadence у G1-fixed **33.3–33.6 ms**, optimized **33.3–33.7 ms**, B **33.3–49.7 ms**; max до **53.0 ms**. Checkpoints і rAF мають власну ціну; однакові input parameters не гарантують однакових actual dispatch/completion timestamps. Це descriptive desktop automation, не фізична швидкість/paint і не qualified performance gate.

### Observed synchronous work та виконані jobs

Суми за **8 measured trials на arm**, warm-up виключено. Cancel — actual outgoing cancellation commands; недоставлена робота має невідомі evaluations, не нуль.

| Arm | Jobs /delivered results | Cancel commands | Known evaluations | Σ sampler elapsed, ms | Geometry stringify calls |
| --- | --- | --- | --- | --- | --- |
| B | 576 /482 | 100 | 64 545 | 3 900.0 | 1 446 |
| G1-fixed | 562 /562 | 0 | 80 378 | 5 555.2 | 3 835 |
| G1-optimized | 562 /562 | 0 | 80 387 | 5 636.6 | 1 686 |

У цій траєкторії всі G1 active jobs устигли settled до finish; cooperative cancel за unfinished work доведений functional held-delivery probes, а не нульовим counter тут. B має 94 jobs без delivered result; їхній evaluation cost невідомий. Partial тільки для 1/x: **24/26/26 budget-exhausted** results у B/fixed/optimized, з чинними offscreen/depth gaps; решта sampled. Budgets/transport не змінено.

Optimized geometry serialization має **3×562 calls**, що узгоджується з незміненими protocol validation paths; зайві consumer QA serialization зникли: **3835→1686, −56.0%**. Загальні main stringify calls **30 767→28 511**, сумарний observed stringify wall span **74.3→36.0 ms** за 8 trials. Це нове порівняння з однаковим wrapper, а не зі старим archive. Instrumentation timer overhead лишається всередині цих observations.

| Mean на trial, ms | B | G1-fixed | G1-optimized |
| --- | --- | --- | --- |
| Controller inclusive callbacks | — | 31.30 | **24.01** |
| Clipping component | — | 5.98 | 6.26 |
| QA/accounting component | — | 5.95 | **0.88** |
| Inclusive refresh | 5.15 | 10.54 | **8.29** |
| Numeric renderer | 160.85 | 203.86 | **206.95** |
| NativeWorker receive handler | 10.44 | 10.95 | 11.67 |
| Minimal observer accounting | 0.45 | 0.49 | 0.50 |

Controller work зменшився на **7.29 ms/trial (~23.3%, ~0.10 ms/input)**. Всі 8 observed controller pairs менші у optimized, що узгоджується зі структурним вилученням QA. Renderer не прискорився; його виклики: fixed **1138**, optimized **1138**, B **864**. Clipping і renderer allocations лишились. Controller/refresh/handler spans можуть перекриватися; вони не сумуються в total CPU. Зокрема wrapper finish/proxy cleanup поза controller timer не є повністю профільованою main-thread роботою. Структурне зменшення витрат підтверджене, загальний end-to-end speedup не доведений.

### Coverage, exact final та counterexamples

Mean actual numeric union /математично видимий X-інтервал; після крапки з комою — empty/visible samples, два repeats разом. У sigmoid 22/144 snapshots математично offscreen, denominator **122**; інші — **144**. Це sampled geometry, не time-weighted coverage/paint.

| Function | B | G1-fixed | G1-optimized |
| --- | --- | --- | --- |
| x−12 | 76.96%; 13/144 | 77.29%; 16/144 | 78.79%; 16/144 |
| x² | 70.63%; 18/144 | 87.54%; 8/144 | 88.48%; 6/144 |
| 1/x | 81.24%; 9/144 | 90.30%; 4/144 | **89.37%; 6/144** |
| steep sigmoid | 60.80%; 18/122 | 84.09%; 7/122 | 84.36%; 7/122 |

Зміни optimized проти fixed **+1.50/+0.95/−0.92/+0.26 pp** не є універсальним coverage improvement; 1/x лишив гірший sampled випадок. Mathematical policy не змінювалась, але actual scheduling/cadence може змінити доставлені origins. Full/min deterministic functional equivalence не перетворює два timed repeats на причинний proof якості руху.

Усі **24/24 trials**, включно з zero-net wheel, дійшли до exact **accepted display**, не лише правильного reply: bounds/extent/source/versions звірені з document; history delta відповідає фактичному net viewport change. No-change не додає Undo, net-change gesture — один крок. Жодного measured Worker restart, нових errors чи утриманого full finishing origin немає.

| Finish→exact accepted callback | B | G1-fixed | G1-optimized |
| --- | --- | --- | --- |
| Pan range, ms | −3.7…22.2 (2 already exact) | 15.8…25.1 | 15.7…21.4 |
| Pan median, ms | 19.10 | 16.80 | 16.10 |
| Wheel range, ms | −151.9…−129.2 (8 already exact) | 15.5…23.3 | **15.4…35.5** |
| Wheel median, ms | −147.55 | 18.40 | 18.05 |

Від'ємний B callback — exact був готовий до gesture finish, не негативна latency. **Counterexample:** sigmoid wheel repeat 0 optimized **35.5 ms** проти fixed **22.3 ms**; його не прибрано й не повторено. Callbacks не є receipt/paint; старі performance thresholds не перекалібровувалися і цими даними не знімаються. Кращий mean controller span не доводить кращі всі tails.

Незалежний actual-renderer vertex/quarter-chord max error **0.372426 px**, extra-only **0.045508 px**; pole bridges 0. B-union незалежно перевірено у **224/242/242 aligned waiting snapshots** B/fixed/optimized, loss 0. Інші snapshots не підміняються цим denominator. Scale/compatibility gates залишилися тим самим кодом і доведені functional full/min probes; minimal timing observer окремий rejection count не знімав (`null` у summary).

### Allocations, retention і висновок

Всі checkpoints мали **≤2 full bases**. Protocol maxGeometryBytes 2 000 000 /maxVertices 8192 та всі чинні limits збережено. Peak delivered vertices **65/100/100**, actual displayed derived vertices **95/191/191** для B/fixed/optimized: лише raw coordinate lower bounds **1520/3056/3056 bytes**, плюс Point/segment objects, X/Y renderer copies, SVG/DOM і transient validation/clone payload. Немає заяви, що allocations усієї mathematical geometry чи total heap зменшились.

Common minimal trace peak **69/24/24 rows**, serialized scalar metadata **26 914/5 762/5 802 bytes**; full geometry references у ньому **0** для всіх arms. Цю мінімізацію observer застосовано симетрично, тому не приписуємо ці малі цифри лише optimized controller. Окремий full mode лишає чинний bound 2000 rows ×512 sampled vertices/row (до 1 024 000 point references плюс metadata); його треба вмикати явно. Derived concat та renderer copies рахуються окремо від двох bases. Scalar study history bounded скінченними 72 inputs/trial, не є geometry cache. Heap/GC/structured-clone peak не профільовано.

**Висновок:** correctness fix доведений сильними owner/accepted/history/rollback regressions; структурне усунення зайвих QA traversals/serializations і diagnostic geometry allocation у minimal режимі доведене; у цій єдиній серії measured controller work нижчий. При цьому mathematical/renderer allocation не скорочена, coverage не монотонно кращий і є гірший wheel tail. Optimized test-only варіант лишається для review; **production readiness/performance inconclusive**, історичні no-go чинні. Production B, E2.9i/E2.9, глобальні PERF/O-04 не закрито; G2/H/C/PC не продовжуються, нового фізичного приймання немає.

Raw/manifests/two frozen trees/summary/PNG та preparation failures — `~/.local/state/courses-tools-preview-g1-light/`, основна серія `measured/`. Старі user JSON і G1/G2 архіви незмінні поза Git. Власні servers/browser/build resources закриваються через guaranteed cleanup; після фінального cleanup live processes/temporary builds перевіряються окремо.

Фінальна звірка: обидва 118-file frozen manifests valid; runtime source drift 0 (лише названий offline summary update). 85 production/config/package files byte-identical reviewed базі, 729 локальних Markdown targets/anchors без помилок, syntax pilot .mjs/.js та diff whitespace пройшли. Власних live task processes/temporary physical builds немає; тимчасові логи після збереження прибрано. User JSON у repo та позарепозиторна копія мають незмінний SHA-256 `840d14767b365cbd18f48772a9592bbd3cd4cdc6e09212a80b2921157c5134ae`; до Git не додані.

## C1: 200% reserve під контрольованою затримкою — no-go

[Контракт перед реалізацією](METHOD.md#c1-bounded-reserve-із-контрольованою-доставкою-перед-реалізацією). Це нова скінченна перевірка необхідної умови безшовності, без повтору старих benchmark G1/G2/H/C/PC. Кандидат оптимістично має повний запас до початку руху: загальний span кожної осі ×2 і extent ×2, ті самі px/world, площа ×4. Один production scheduler/module Worker на arm, чинні sampling/transport budgets, result delivery +200 мс. Поточний B відтворено його алгоритмом exact-origin→clip; кандидат — таким самим replay зі справжньою розширеною Worker geometry. Це ізольований visual replay, а не інтеграція нового accepted consumer у App чи performance qualification.

У двох arms однакові шість viewport-кроків, по PNG після rAF; незалежний X-union і raster red-column oracle збігаються в усіх **12 збережених кадрах**. Вони не оголошуються записом кожного проміжного кадру браузера. Одного painted контрприкладу достатньо для no-go:

| Крок | B, red columns /800 | Reserve 200%, /800 |
| --- | --- | --- |
| Початковий вид | 800 | 800 |
| Pan +0.4 world units | 640 | 800 |
| Pan +0.8 | 480 | 800 |
| Pan +1.2 | 320 | 720 |
| Різкий pan +2.8 (1.4 початкового span) | 0 | **80** |
| Різкий zoom-out ×4, X=[−4,4] | 200 | **400** |

Пряма y=0 визначена на всьому видимому X: порожні колонки не є domain/offscreen gaps. Початковий B/резерв: **129/257 evaluations, 33/65 vertices**; geometry accounting нижче 2 000 000 на origin, без збільшення budgets. Elapsed із цього інструментованого replay не використовується як latency-порівняння. Зміна source на y=0.5 під час pending негайно очищує geometry; старий completion її не повертає, exact final має тільки y=0.5 в обох arms. Renderer screenshots переглянуто; raw/result/PNG — `~/.local/state/courses-tools-c1-coverage/`, поза Git. Відтворення: Node24 `node --test tools/neural-network-lab/experiments/preview-completed/c1-coverage/check.mjs`, потім `python3 tools/neural-network-lab/experiments/preview-completed/c1-coverage/raster.py` (Pillow).

**Кандидат не пройшов необхідну умову; production B і затемнення/повідомлення stale залишені.** Поточний goal дозволяє цей fallback. Безшовність не заявлена, accepted/Fit/history/export не розширені новою authority. Наступне рішення щодо іншої стратегії preview потребує окремого review; історичні no-go та глобальний PERF/O-04 відкриті.
