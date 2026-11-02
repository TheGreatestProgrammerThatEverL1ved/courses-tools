# G1: preview із завершених результатів під час жесту

**Історичний G1:** функціональна можливість доведена; no-go за performance gate у `10a9d64`. Поточний ізольований **G1-R** зберігає visual frame на finish, submit-ить latest до візуальної роботи та кешує byte accounting immutable об’єктів. [Повні результати та межі](RESULTS.md), [контракт і передвизначений бюджет](METHOD.md). Production B незмінний. G1-R — refinement цього ізольованого досліду; H/C та PC1–PC4 не продовжуються.

Використано production scheduler, compute Worker, sampler і mountPlotBoard. `controller.ts` тримає одну B-базу, один completed visual origin і latest pending target. `lane.ts` спостерігає реальний транспорт; test-only metrics adapter знімає observations перед protocol guard. Повні Worker replies залишаються єдиними математичними deliveries. Instrumentation transform повторно використано як utility з L1; H-код, speculative lane та старі runners тут не запускаються.

Node 24.x, запуск із кореня репозиторію, послідовно без інших performance-процесів:

```sh
node tools/neural-network-lab/experiments/preview-completed/run.mjs --functional > /tmp/G1-functional.json
node tools/neural-network-lab/experiments/preview-completed/run.mjs --checks > /tmp/G1-checks.json
node tools/neural-network-lab/experiments/preview-completed/audit.mjs /tmp/G1-functional.json /tmp/G1-checks.json
node tools/neural-network-lab/experiments/preview-completed/run.mjs --null > /tmp/G1-null.json
node tools/neural-network-lab/experiments/preview-completed/summarize.mjs /tmp/G1-null.json > /tmp/G1-null-summary.json
# Лише за suitable=true та незмінного sourceHash:
node tools/neural-network-lab/experiments/preview-completed/run.mjs --final --control /tmp/G1-null-summary.json > /tmp/G1-final.json
node tools/neural-network-lab/experiments/preview-completed/summarize.mjs /tmp/G1-final.json
node tools/neural-network-lab/experiments/preview-completed/audit.mjs /tmp/G1-final.json
```

Історичний G1 виконав один null і одну дозволену ним final серію, по 96 measured trials: null пройшов; final x² порушив median last-input latency й tail. G1-R виконав один придатний null 96+16 і одну final 96+16: **no-go** через square tail і sigmoid medians. Подальший reference fix перевірено функціонально (≤2 bases), exact post-fix latency не виміряна; measured sources збережені окремо. Повні результати й історичні raw збережені. Це інструкції відтворення, не пропозиція повторювати серії до pass. `--retention` окремо перевіряє settled far-origin bounded references; `--lifecycle` запускає лише ownership/fence probes; `--checks` — 17 lifecycle, 14 finishing/accounting probes, special cases та production isolation. `--functional` додатково містить чотири B/G1 sequences та окремі B/gesture/finish/reference-final PNG. Finishing regression перевіряє справжні SVG paths до finish і через delivery; PNG replay-ить записаний кадр окремо від timing. `NNLAB_CHROMIUM` перевизначає executable; raw PNG, source provenance та runner lock живуть у `~/.local/state/courses-tools-preview-completed-refined/` поза Git, temporary Vite build видаляється у finally.

`audit.mjs` незалежно перевіряє послідовні far-origin pairs, B union, dispatch останнього input, finish priority/static snapshot fence й ledger actual deliveries. Final gate приймає тільки придатний G1-R null із тим самим sourceHash; попередній G1 control не підходить. 96 measured і 16 discarded warm-up identities записуються окремо. Main work = повні controller callback spans + receive handlers; деталізовані spans перекриваються й не сумуються повторно. Функціональні numerical oracles виконуються після final, screenshots — окремим replay probe поза timing. rAF/renderer commit не є підтвердженим paint. Recorder зберігає QA snapshots окремо від двох visual bases; peak heap/RSS не виміряні. Це automation із програмними viewport inputs, без native gesture UI або нового фізичного приймання.
