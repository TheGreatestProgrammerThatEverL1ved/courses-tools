# Результат калібрування K1

**Benchmark недостатньо надійний для рішення. H — inconclusive; C — inconclusive. Production залишається на B.** Одна заздалегідь визначена калібрація дала false tail regressions на однаковому B; другу калібрацію або фінальну серію не запускали. Попереднє no-go з b031d77 залишається історичним висновком за некаліброваним вимірюванням і не доводить performance-регресії кандидатів.

База b031d77a4c4ff912316b052b7a6bac42cc45171c; Node 24.22.2, Chrome 156.0.8078.79 headless, AMD Ryzen 9 3900X. [Передвизначена методика K1](CALIBRATION.md). Шість сценаріїв, 6 discarded warm-up трійок і 12 measured matched трійок кожен: 108 warm-up і 216 measured jobs. Усі умовні мітки B/H/C виконували **actualMode=B**, включно з історією. Позиції кожного arm: по 4 jobs на позиції 0/1/2 в кожному сценарії; усі шість перестановок повторено двічі. Автоматична перевірка matched repeats/позицій/actualMode пройшла. Runner exit 0; це успішне виконання досліду, а не pass suitability.

Перед запуском перевірено відсутність конкурентних headless/browser/performance експериментів; null і functional виконувалися послідовно. Raw JSON зберігаються поза Git у `~/.local/state/courses-tools-preview-calibration/`. Збоїв або відкинутих measured jobs немає; контроль не перезапускався заради pass.
## Null control

10/12 порівнянь пройшли числові performance-пороги, 2/12 порушили arrival-tail і commit-tail. Median thresholds і median додаткових main costs пройшли всі 12. Непридатність зберігається навіть без додаткового phase gate. Усі пороги незмінні: median ≤max(3 ms,10% B); кожна пара ≤max(12 ms,25% B); додаткові main costs median ≤3 ms.

| Сценарій | Умовний arm | Δreceipt median ms | Max Δreceipt ms | Δcommit median ms | Max Δcommit ms | Δmain costs median ms | Провал |
| --- | --- | --- | --- | --- | --- | --- | --- |
| line/mediumPan | H | -0.30 | 4.30 | -0.25 | 4.90 | 0.20 | — |
| line/mediumPan | C | -1.00 | 3.50 | -0.95 | 3.40 | 0.05 | — |
| line/zoomIn | H | 0.45 | 5.00 | 0.25 | 4.80 | 0.10 | — |
| line/zoomIn | C | -0.60 | 7.70 | -0.40 | 6.80 | 0.00 | — |
| square/Yexpand | H | -0.20 | 10.40 | -0.40 | 9.20 | 0.00 | — |
| square/Yexpand | C | 1.40 | 4.60 | 0.30 | 4.50 | 0.05 | — |
| pole/zoomOut | H | 0.90 | 5.10 | 1.00 | 5.20 | 0.05 | — |
| pole/zoomOut | C | 0.95 | 6.60 | 0.85 | 6.60 | -0.10 | — |
| sigmoid/mediumPan | H | -1.70 | 9.00 | -1.30 | 9.40 | -0.20 | — |
| sigmoid/mediumPan | C | 2.60 | 33.70 | 2.50 | 33.90 | -0.25 | arrival-tail, commit-tail |
| sigmoid/return | H | -0.80 | 18.80 | -0.70 | 19.50 | 0.10 | arrival-tail, commit-tail |
| sigmoid/return | C | -0.45 | 18.40 | -0.60 | 18.30 | 0.00 | — |

179/216 starts перевищили передвизначений phase lag 3 ms; median lag 8.55 ms, maximum 16.30 ms. Lag — різниця performance.now на початку trial після rAF promise та callback timestamp. Сам виклик rAF не гарантував заданого допуску. Jobs не відфільтровано. Це спостереження про scheduling цього harness; причина системного jitter не встановлена.
## Часові межі й вплив методики

Production session submits через rAF, accept відбувається в completion continuation, а PlotPanel викликає числовий renderer з useLayoutEffect із чинним snapshot. Старий harness починав target після історії в довільній фазі та **додавав наступний rAF перед final renderer**. У K1 target починається після rAF, final малюється без такого очікування. Це ближчий proxy числового render, але React scheduling/paint/scanout тут не виміряні. Новий receipt фіксується після key check/clearTimeout, до geometry guards; validated — після validation/freeze; continuation, readyToRender, renderBegin і commit — окремі timestamps. Історичне arrival включало validation/continuation; його не порівнюємо напряму з новим receipt.

У null: receipt→validated median/max 0.30/1.90 ms; validated→continuation 0/0.10 ms; final renderer work 2.10/4.50 ms; readyToRender→renderBegin 0/0.10 ms. Останнє поле `rafWait` у K1 містить лише overhead між timestamps: жодного await-rAF там немає. Main costs включають initial і final renderer (median 4.20 ms), clipping (0.10 ms), validation (0.30 ms). Receiver deserialization включена в receipt, окремо не виміряна. rAF не є paint.

Обидві false tail regressions залишились після усунення нав'язаного final rAF. Тому їх не можна пояснити тільки тим очікуванням або H preparation: алгоритм скрізь B. Збалансовані позиції усунули постійну другу позицію H. Однакові історії готувалися заново на кожний trial; startup/JIT/runtime/GC ефекти не вилучені з реальної роботи й можуть переноситися в target. Фазу контролювали після історії; виміряний lag показує, що заданий phase control не забезпечений. Це не дозволяє встановити внесок кожного джерела шуму або перенести причину reviewer EPYC/Chromium відхилень на це середовище.
## Coverage, функціональність та межі рішення

Cache/halo/sampler алгоритми, compatibility, caps, gaps і production транспорт не змінено. K1 змінює тільки часові межі/порядок і додає timestamps; numerical/domain/B-coverage assertions лишилися чинними в кожному job. Для H preparation та обмеження C щодо невідвіданих областей залишаються чинними [історичні вимірювання](RESULTS.md) і [контракт](CONTRACT.md): H витрачає окремий sampling наперед, C повторно показує тільки відвідані сумісні дані. Ця калібрація не є новим порівнянням їхньої користі.

Фінальна серія на 29 сценаріях × 12 трійок не запускається за правилом непридатного контролю. H/C не отримують ні go, ні доказового performance no-go. Для наступного review пропонується прийняти inconclusive та збереження B. Production implementation не дозволена; E2.9i/E2.9 й фізичні прогалини відкриті. Нових caps, залежностей, P1–P6/180 ms/Fit/history/export змін немає.

Окремий актуальний `--functional` після null завершився exit 0: FIFO/cap/ABA/scale/no-extrapolation, source/epoch/extent/cancel/restart/dispose stale delivery, in-flight terminate і наступний final. K1 smoke H medium-pan мав gain 0.21739, C-return — 1.0, обидва lostBaseline=0; чинні незалежні numerical/domain assertions пройшли. Paint oracle B/H/C/final дав 0/22/23/23 red pixels. Це перевірка збереження функціонального шляху після зміни timing, не performance-порівняння. Production gate і старе crash-дослідження не запускалися.

Фінальні перевірки: syntax runner/summarizer, local document links, diff whitespace та порядок timestamps/нульова втрата B для всіх 216 rows пройшли. Негативна перевірка `--calibrated --control` із непридатним summary очікувано завершилася `unsuitable null control` до build/browser; фінальна серія фактично не починалася. Тимчасові builds очищені runner; raw JSON і функціональні PNG поза Git.
