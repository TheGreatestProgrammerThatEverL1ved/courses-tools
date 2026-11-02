# Результат альтернатив H/C, 02.11.2026

**Історичний звіт b031d77. Актуальне рішення після [калібрування](CALIBRATION_RESULTS.md): H/C inconclusive; benchmark недостатньо надійний для рішення.** Числа й початковий висновок нижче збережені.

**Рекомендація: no-go для production H і C за наперед визначеними критеріями; зберегти B.** Покриття покращується, але обидва кандидати порушили пороги final commit. Це не доказ принципової непридатності cache/halo: мала серія і фаза rAF не дозволяють встановити причинність кожного tail. Пороги після вимірювання не послаблювалися. PC2–PC4 прогресивного варіанта не запускаються; E2.9i/E2.9 відкриті.

База `3f2b49aaa9c11279284c7e600cff1aa728d089ad`, Node 24.22.2, Chrome 156.0.8078.79 headless, Ryzen 9 3900X. [Критерії](CRITERIA.md), [відтворення](README.md), [дослідні контракти й можливий scope](CONTRACT.md). 29 сценаріїв × 4 paired повтори × B/H/C = 348 measured jobs після discarded warm-ups; чергування порядку. Exit 0, незалежні numerical/domain assertions пройшли. Production src і транспорт не змінювалися.
## Користь та витрати

H дав median приріст видимого X-покриття ≥0.20 у line/mediumPan (0.217), line/zoomOut (0.333), pole/mediumPan (0.410), pole/zoomOut (0.342), sigmoid/mediumPan (0.400), sigmoid/zoomOut (0.333). C відновив 100% final X-покриття при return усіх чотирьох функцій. За відсутності історії C не будує нові ділянки. H не відновлює довільний Y expansion: для square заданий резерв не містить весь новий Y. Zoom-in із більшими scales відхиляє додаткові дані. Великі стрибки лишаються без резерву.

Максимальна арифметична різниця B union проти його включення в preview — 1.11e−16 world units (округлення сум), жодної геометричної втрати: B буквально включений у кожний кандидат. Чверті хорд доданої geometry перевірено незалежними формулами при target scale з допуском 0.505 px; жодна хорда 1/x не перетинає нуль. Це sampled oracle, не загальний математичний доказ функцій.

Resident accounting maxima H/C: 13 778 / 12 622 bytes; cap 2 MB не досягнуто. Median main validation+clipping+renderer B/H/C: 2.55 / 2.70 / 2.80 ms (описові сукупні medians, paired gates — нижче). H reserve preparation median 103.4 ms, maximum 134.9 ms; включає доставку й startup окремого Worker на історію. Додаткові evaluations median 329, max 669; найбільший reserve final payload 14 740 accounting bytes. Ця робота виконується додатково, навіть якщо резерв згодом не використано. Accounting часто нижче точності clock; cache insertion утримує frozen references без явного clone. Transport clone не відокремлено від arrival. Bytes — UTF-16 JSON, не wire/heap/RSS; Float64 lower bound і vertices записані окремо. Peak memory/physical device SLA не заявляються.

Arrival — отримання й перевірка response у consumer; renderer commit — завершення render, rAF — callback можливого кадру. Screenshots у timing відсутні, final не утримувався. rAF не доводить paint. Порушення commit thresholds можуть залежати від фази кадру; вони все одно рахуються як провал заданого gate. Cold/in-flight доповнення після серії: 4 paired B/H, warmed speculative Worker, terminate до target submit; усі 4 reserves cancelled. Paired arrival Δ H−B: +2.6,+0.3,+5.4,−3.8 ms; commit: +2.4,−0.1,+5.4,−3.9 ms. Тут commit негайний, без rAF, тому він не підміняє основну таблицю.
## Повна таблиця paired результатів

Gain — median приросту union X / final union; Δ — paired median H/C мінус B, ms. Max Δcommit — найбільша парна різниця. Порожній стовпець gate означає проходження числових порогів цього сценарію, не загальний go.

| Сценарій | Arm | Gain | Δarrival | Δcommit | Max Δcommit | Провал gate |
| --- | --- | --- | --- | --- | --- | --- |
| line/smallPan | H | 0.100 | 0.35 | 1.20 | 6.80 |  |
| line/smallPan | C | 0.000 | 0.80 | 4.75 | 10.10 | commit-median |
| line/mediumPan | H | 0.217 | 0.70 | -3.55 | 1.20 |  |
| line/mediumPan | C | 0.000 | 1.10 | 0.40 | 14.60 | commit-tail |
| line/zoomOut | H | 0.333 | -0.80 | -0.35 | 5.20 |  |
| line/zoomOut | C | 0.000 | -0.55 | -4.80 | -2.00 |  |
| line/zoomIn | H | 0.000 | 2.80 | 4.90 | 15.60 | commit-median, commit-tail |
| line/zoomIn | C | 0.000 | 0.95 | 3.65 | 6.30 |  |
| line/return | H | 0.000 | 0.30 | -6.05 | 10.10 |  |
| line/return | C | 1.000 | -0.10 | -5.20 | 0.90 |  |
| line/exhaust | H | 0.000 | 0.35 | -1.70 | 1.20 |  |
| line/exhaust | C | 0.000 | 0.70 | -9.70 | -5.00 |  |
| line/jump | H | 0.000 | -0.60 | -0.40 | 6.80 |  |
| line/jump | C | 0.000 | -0.90 | -0.90 | 1.20 |  |
| square/smallPan | H | 0.000 | 0.50 | 6.90 | 10.30 | commit-median |
| square/smallPan | C | 0.000 | -1.70 | 4.60 | 10.00 |  |
| square/mediumPan | H | 0.000 | 0.85 | -0.40 | 6.40 |  |
| square/mediumPan | C | 0.000 | -0.25 | 2.60 | 15.70 | commit-tail |
| square/zoomOut | H | 0.106 | 1.85 | 2.55 | 24.50 | commit-tail |
| square/zoomOut | C | 0.000 | 0.65 | 5.95 | 13.00 | commit-median, commit-tail |
| square/zoomIn | H | 0.000 | 0.40 | 0.55 | 8.00 |  |
| square/zoomIn | C | 0.000 | 0.80 | 3.30 | 11.50 |  |
| square/return | H | 0.000 | -0.35 | -2.90 | 0.20 |  |
| square/return | C | 1.000 | -0.30 | -0.25 | 13.20 |  |
| square/exhaust | H | 0.000 | 0.70 | 0.60 | 8.30 |  |
| square/exhaust | C | 0.000 | -0.40 | 5.50 | 7.00 | commit-median |
| square/jump | H | 0.000 | 0.25 | -3.60 | -0.60 |  |
| square/jump | C | 0.000 | 0.40 | -5.30 | -1.50 |  |
| square/Yexpand | H | 0.109 | 0.75 | -1.00 | 12.20 |  |
| square/Yexpand | C | 0.000 | -0.45 | 2.20 | 3.30 |  |
| pole/smallPan | H | 0.103 | 1.05 | -1.60 | 7.60 |  |
| pole/smallPan | C | 0.000 | 0.30 | 0.10 | 0.60 |  |
| pole/mediumPan | H | 0.410 | 0.65 | -7.80 | 3.60 |  |
| pole/mediumPan | C | 0.000 | 0.30 | 0.70 | 5.20 |  |
| pole/zoomOut | H | 0.342 | 0.25 | -1.40 | 10.70 |  |
| pole/zoomOut | C | 0.000 | -0.50 | -3.85 | 2.60 |  |
| pole/zoomIn | H | 0.000 | -1.10 | -7.50 | 7.80 |  |
| pole/zoomIn | C | 0.000 | -1.25 | -1.00 | 5.10 |  |
| pole/return | H | 0.000 | 0.00 | 2.60 | 3.50 |  |
| pole/return | C | 1.000 | 0.05 | -4.25 | 12.40 |  |
| pole/exhaust | H | 0.000 | 0.15 | -4.85 | 3.00 |  |
| pole/exhaust | C | 0.000 | -0.25 | -1.30 | 10.00 |  |
| pole/jump | H | 0.000 | 0.75 | 3.25 | 11.50 | commit-median |
| pole/jump | C | 0.000 | 0.40 | -3.75 | -0.10 |  |
| sigmoid/smallPan | H | 0.100 | 2.20 | 9.10 | 13.30 | commit-median |
| sigmoid/smallPan | C | 0.000 | 0.85 | 4.85 | 8.30 |  |
| sigmoid/mediumPan | H | 0.400 | 1.30 | 0.05 | 1.70 |  |
| sigmoid/mediumPan | C | 0.000 | -0.25 | -1.20 | 5.30 |  |
| sigmoid/zoomOut | H | 0.333 | 1.55 | 2.10 | 6.80 |  |
| sigmoid/zoomOut | C | 0.000 | 0.05 | -4.65 | -0.40 |  |
| sigmoid/zoomIn | H | 0.000 | 1.00 | 12.95 | 13.50 | commit-median, commit-tail |
| sigmoid/zoomIn | C | 0.000 | 0.70 | 9.85 | 13.10 | commit-median, commit-tail |
| sigmoid/return | H | 0.000 | -0.70 | -3.50 | 7.50 |  |
| sigmoid/return | C | 1.000 | 1.40 | -3.35 | 10.80 |  |
| sigmoid/exhaust | H | 0.000 | 0.45 | -7.55 | -1.20 |  |
| sigmoid/exhaust | C | 0.000 | -0.15 | -0.35 | 10.80 |  |
| sigmoid/jump | H | 0.000 | 1.15 | 1.65 | 10.70 |  |
| sigmoid/jump | C | 0.000 | 0.75 | -1.00 | 0.60 |  |

## Порожнє покриття й складові витрат

Описові medians по 116 jobs кожного arm, не заміна paired критеріїв. Blank завершується першим непорожнім render commit; природно порожні target також можуть залишатися порожніми після final. Missing fraction рахується лише для непорожнього final union.

| Arm | Blank ms | Missing final fraction | Validation ms | Clipping ms | Render ms | Final payload max bytes |
| --- | --- | --- | --- | --- | --- | --- |
| B | 1.500 | 0.342 | 0.200 | 0.000 | 2.300 | 13286 |
| H | 2.000 | 0.000 | 0.200 | 0.100 | 2.400 | 13288 |
| C | 1.600 | 0.105 | 0.200 | 0.050 | 2.500 | 13286 |

Raw frames містять унікальні timestamps до final commit; це можливості показу, не підтверджений paint. Copy explicit=0 для reference cache; no-op PC1 progress не копіює snapshot. Фактичні transport allocations не виведені з цього нуля.
## Функціональні докази й межі

Окремий `--functional` завершився exit 0: FIFO, cap=1 rejection, scale rejection, no extrapolation, generation ABA, replay справжніх Worker-відповідей після source/epoch/extent/cancel/restart/dispose, terminate in-flight reserve й наступний final. Cleanup закриває Workers, cache, browser/server і тимчасову збірку. Consumer у harness не має доступу до Fit/history/export або production publication; це структурна ізоляція, не новий integration pass. Чинний B зберігає ці fences; майбутні регресії перелічено в контракті.

Screenshot witness (15,3) лінії x−12 у target [6.8,18.8]×[−12,4]: B 0 red pixels, H 22, C-return 23, final 23. H і C також переглянуто візуально. Цей paint доводить додану ділянку поза B, не природний кадр timing-серії. PNG/JSON лишаються поза Git. Попередній process/output зник після зміни середовища; він не використаний як доказ. Збережена повна серія не повторювалася заради pass.

Немає нового production впровадження, повного gate, старих crash-досліджень або фізичного приймання. Рішення для користувацького review: прийняти дослід і залишити B. Якщо згодом обирати новий дослід, cache має меншу обчислювальну ціну, але нинішній результат не дає go. Нові caps, окремий Worker і integration scope залишаються пропозиціями, автоматично не реалізуються.
