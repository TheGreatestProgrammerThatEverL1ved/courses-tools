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
