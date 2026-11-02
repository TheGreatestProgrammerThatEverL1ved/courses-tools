# Дослід bounded reserve після PC1

**Актуальне рішення: H/C inconclusive, зберегти B.** [Калібрування та висновки](CALIBRATION_RESULTS.md); [історичні результати](RESULTS.md). [Передвизначені критерії](CRITERIA.md).

```sh
node tools/neural-network-lab/experiments/preview-reserve/run.mjs > /tmp/preview-reserve-results.json
node tools/neural-network-lab/experiments/preview-reserve/summarize.mjs /tmp/preview-reserve-results.json
```

Runner збирає тимчасовий ізольований Vite entrypoint, використовує Chrome/Playwright і видаляє build у finally. `NNLAB_CHROMIUM` перевизначає executable. Імпортується реальний sampler через наявний експериментальний Worker PC1 з cap=0: прогресивні повідомлення не створюються. Instrumentation лише вимірює preparation і викликає вимкнений progress hook; production файли не редагуються. Renderer — справжній mountPlotBoard/JSXGraph.

C утримує до трьох origin-наборів; H — один завершений halo, отриманий окремим Worker. У timing обох candidates B додається незмінно; overlapping segments не зшиваються та можуть малюватися повторно. Їхня ціна входить у renderer costs і vertex count. Це свідомо проста реалізація кандидатів, а не готовий production алгоритм усунення дублікатів.

Основна серія вимірює готовий резерв; підготовка записується окремо. `node tools/neural-network-lab/experiments/preview-reserve/run.mjs --functional` виконує cache guards, replay справжніх Worker-відповідей після fences, terminate незавершеного резерву, paired in-flight порівняння й окремі PNG pixel oracles B/H/C/final. Межі memory/copy metrics описані в [контракті](CONTRACT.md) і [результатах](RESULTS.md).

Cache наразі отримує ключ від harness; у timing незмінні session/versions/extent. Production-shaped compatibility metadata і accepted publication не реалізовано. Відсутність Fit/history/export у harness є структурною ізоляцією, а не доказом майбутньої production інтеграції.

## Функціональний запуск 02.11.2026

Node 24.22.2, Chrome 156.0.8078.79 headless, Ryzen 9 3900X. Exit 0: FIFO трьох наборів, cap=1 rejection, scale rejection, відсутність екстраполяції, ABA generation fence; збережені справжні Worker-відповіді відхилено після source/epoch/extent/cancel/restart/dispose. Це перевірка дослідного consumer, не нового production scheduler. Незавершений speculative Worker terminate-нуто до target submit; target завершився. Cold cancel-to-final 477.8 ms включає startup Worker, не є paired regression або cancellation latency sampler.

Halo x−12 намальований у target [6.8,18.8]×[−12,4]. Незалежний witness (15,3) дав 22 червоні pixels у PNG; зображення також переглянуте візуально. Це функціональний paint після завершення reserve, поза timing. Наступний розширений запуск підтвердив також cache-return і final paint; див. канонічні результати.

Попередній timing process handle і його /tmp output зникли після зміни середовища; його результат не зараховано. Актуальна серія зберігається поза Git у ~/.local/state/courses-tools-preview-reserve/. Повтор зумовлений відсутністю результату та доданими metrics, а не відбором успішного результату.

## Відтворення калібрування

Потрібен Node 24.x. Запуски послідовні, без конкурентних performance/browser експериментів. [Умови придатності та незмінні пороги](CALIBRATION.md).

```sh
node tools/neural-network-lab/experiments/preview-reserve/run.mjs --null > /tmp/null-k1.json
node tools/neural-network-lab/experiments/preview-reserve/summarize.mjs /tmp/null-k1.json > /tmp/null-summary.json
```

`--calibrated --control /tmp/null-summary.json` дозволяє єдину фінальну серію лише за придатного контролю. Поточний контроль непридатний: фінальний запуск не виконували. `--functional` додатково перевіряє K1 H/C smoke без performance-вердикту. Без нових flags runner зберігає історичний режим; для точного історичного вимірювача використовуйте b031d77.
