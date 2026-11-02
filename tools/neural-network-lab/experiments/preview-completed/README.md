# G1: preview із завершених результатів під час жесту

**Рішення: функціональна можливість доведена; no-go за performance gate поточного варіанта.** [Повні результати та межі](RESULTS.md), [контракт і передвизначений бюджет](METHOD.md). Production B незмінний. Це новий ізольований дослід; H/C та PC1–PC4 не продовжуються.

Використано production scheduler, compute Worker, sampler і mountPlotBoard. `controller.ts` тримає одну B-базу, один completed visual origin і latest pending target. `lane.ts` спостерігає реальний транспорт; test-only metrics adapter знімає observations перед protocol guard. Повні Worker replies залишаються єдиними математичними deliveries. Instrumentation transform повторно використано як utility з L1; H-код, speculative lane та старі runners тут не запускаються.

Node 24.x, запуск із кореня репозиторію, послідовно без інших performance-процесів:

```sh
node tools/neural-network-lab/experiments/preview-completed/run.mjs --functional > /tmp/G1-functional.json
node tools/neural-network-lab/experiments/preview-completed/run.mjs --checks > /tmp/G1-checks.json
node tools/neural-network-lab/experiments/preview-completed/audit.mjs /tmp/G1-functional.json /tmp/G1-checks.json
node tools/neural-network-lab/experiments/preview-completed/run.mjs --null > /tmp/G1-null.json
node tools/neural-network-lab/experiments/preview-completed/summarize.mjs /tmp/G1-null.json > /tmp/G1-null-summary.json
node tools/neural-network-lab/experiments/preview-completed/run.mjs --final --control /tmp/G1-null-summary.json > /tmp/G1-final.json
node tools/neural-network-lab/experiments/preview-completed/summarize.mjs /tmp/G1-final.json
node tools/neural-network-lab/experiments/preview-completed/audit.mjs /tmp/G1-final.json
```

Фактично виконано один null і одну дозволену ним final серію, по 96 measured trials. Null пройшов; final x² порушив median last-input latency й tail. Це інструкції відтворення, не пропозиція повторювати серії до pass. `--lifecycle` запускає лише ownership/fence probes; `--checks` — lifecycle, special cases та production isolation. `--functional` додатково містить чотири B/G1 sequences та окремі PNG. `NNLAB_CHROMIUM` перевизначає executable; raw PNG і runner lock живуть поза Git, temporary Vite build видаляється у finally.

`audit.mjs` незалежно перевіряє послідовні far-origin pairs, B union, dispatch останнього input, finish fence й ledger actual deliveries. Функціональні numerical oracles виконуються після final, screenshots — окремим replay probe поза timing. rAF/renderer commit не є підтвердженим paint. Recorder зберігає QA snapshots окремо від двох visual bases; peak heap/RSS не виміряні. Це automation із програмними viewport inputs, без native gesture UI або нового фізичного приймання.
