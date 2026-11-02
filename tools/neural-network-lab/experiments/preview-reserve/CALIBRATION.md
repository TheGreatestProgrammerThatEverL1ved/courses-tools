# Калібрування benchmark H/C

Методику зафіксовано до нових measured запусків на базі b031d77. Історичні CRITERIA/RESULTS зберігаються. Алгоритми H/C, sampling, caps і fences не змінюються.
## Часові межі

Production session coalesce-ить submit через rAF, а PlotPanel рендерить publication у useLayoutEffect; окремого обов'язкового наступного rAF для final renderer немає. Старий harness починав target після history у довільній фазі, робив preview render і submit, після validation/clipping безумовно чекав rAF для final. Старе arrival фактично включало validation й promise continuation. Тому commit залежав також від фази після history, а H завжди займав другу позицію. Reviewer повідомив 3/6 хибних commit-tail відмов у null B; це зовнішній сигнал, не встановлена причина авторських відхилень.

Нова instrumentation: receipt timestamp у message callback після key check/clearTimeout, до geometry guards; validation/freeze окремо; validated timestamp і continuation; final clipping; render begin/end; final rAF wait. Receipt не відокремлює browser deserialization. Негайний renderer commit — proxy числового render без React scheduling, не повний production latency. rAF timestamp не є paint. Frames збираються як раніше без screenshots.
## Один заздалегідь обраний варіант K1

Другого варіанта в цьому goal не планується; запуск до pass заборонений. Після всієї незміненої history preparation target start переноситься в найближчий rAF callback (без штучної затримки final). Записуються timestamp і фактичне відхилення callback start від timestamp. Preview render і target post залишаються послідовними як у попередньому harness. Final render відбувається негайно після validation/clipping; rAF wait=0. Це усуває нав'язаний harness кадр; зберігаються реальні renderer costs.

Одна page/browser, Workers створюються за старим алгоритмом кожного trial. Перед кожним сценарієм шість discarded трійок: BHC, HCB, CBH, BCH, CHB, HBC. Measured 12 трійок: ті самі шість перестановок двічі. Кожен arm по чотири рази в кожній позиції; порядок сценаріїв фіксований. History та її вартість записуються, ніяких додаткових пауз після final. Один процес калібрування; одночасні browser/performance експерименти не запускаються.

Null control: шість сценаріїв line/mediumPan, line/zoomIn, square/Yexpand, pole/zoomOut, sigmoid/mediumPan, sigmoid/return. Усі мітки B/H/C викликають той самий trial(mode='B', timing='K1'), включно з history, без H preparation/cache. 216 measured jobs і 108 discarded warm-up jobs. Null не моделює H preparation: у фінальній серії вона лишається фактичною й видимою. Контроль перевіряє, чи сам benchmark дає false regressions для однакової роботи.

Придатність: усі 12 порівнянь (6 сценаріїв × 2 мітки) мають пройти незмінні median final receipt/commit ≤max(3 ms,10% B), кожна matched пара ≤max(12 ms,25% B), median додаткових main costs ≤3 ms. Додатково start lag ≤3 ms у кожному measured job; більший lag робить контроль непридатним, без відкидання jobs. Усі numerical/domain/coverage guards обов'язкові. Будь-який провал означає «benchmark недостатньо надійний для рішення», H/C inconclusive, B зберігається; фінальна серія не запускається.

Лише за придатного контролю — одна фінальна серія на всіх попередніх 29 сценаріях, ті самі warm-up/12 трійок/порядок/часові межі (1044 measured jobs). Пороги витрат і користі з CRITERIA не послаблюються. Рішення окремо для H/C. Go означає тільки перехід до review. E2.9i/E2.9, фізичні прогалини та production implementation лишаються відкритими.
