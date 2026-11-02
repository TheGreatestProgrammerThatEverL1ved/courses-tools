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

## Test-only UI-пілот

[Методика](ui-pilot/METHOD.md) і [поточні результати](RESULTS.md#g1r-ui-pilot). Пілот повторно використовує справжній App/MathLive/coordinator/session/Worker/renderer, стартує в B і має непостійний перемикач поза gesture/transaction. Звичайна production збірка його не містить. Performance no-go залишається чинним.

```sh
node tools/neural-network-lab/experiments/preview-completed/ui-pilot/check.mjs
node tools/neural-network-lab/experiments/preview-completed/ui-pilot/production-check.mjs
node tools/neural-network-lab/experiments/preview-completed/ui-pilot/serve.mjs
node tools/neural-network-lab/experiments/preview-completed/ui-pilot/analyze.mjs SESSION.json frozen-build.json
```

`check.mjs` — automation, не фізичне приймання. `serve.mjs` типово слухає loopback:4175; `NNLAB_PHYSICAL_HOST/PORT/ARTIFACTS` задають явний локальний/LAN запуск і каталог записів. Використовується чинний physical recorder; користувач виконує один вільний B/G1-R сеанс і передає один filename та спостереження. Нові benchmark null/final не запускаються.

Фактично виконано 10 UI-сценаріїв, 17+14 core checks, 3 recorder tests та ordinary build inspection. Один фізичний G1-R запис Phone1 підтвердив покращення щодо попереднього UX і залишкові holes; B/mode changes не записані. [Аналіз, checksum і межі](RESULTS.md#g1r-ui-pilot). Сервер цього сеансу закрито; користувацький JSON не комітиться.

## G2: ширше completed-origin покриття

Test-only centered world spans і sampling extent ×2/×3 (area ×4/×9), B/G1-R контролі. **No-go для просування:** ×2 має обмежену користь за більшої Worker роботи/довшого exact final, ×3 не стабільно кращий і погіршує sigmoid. [Точна методика](METHOD.md#g2-method), [32-trial результати, витрати, failure control та межі](RESULTS.md#g2-coverage). Qualified performance лишається inconclusive; історичні no-go чинні. Production і фізичне приймання не змінюються.

Node 24.x, із кореня, команди відтворення (не доручення повторювати measured серію):

```sh
node tools/neural-network-lab/experiments/preview-completed/ui-pilot/overscan.check.mjs
node tools/neural-network-lab/experiments/preview-completed/ui-pilot/cleanup.check.mjs
node tools/neural-network-lab/experiments/preview-completed/ui-pilot/check.mjs --g2
node tools/neural-network-lab/experiments/preview-completed/ui-pilot/sampling.check.mjs
# Одна передвизначена серія, без конкурентних timing-процесів:
NNLAB_G2_ARTIFACTS="$HOME/.local/state/courses-tools-preview-g2/measured" node tools/neural-network-lab/experiments/preview-completed/ui-pilot/study.mjs
node tools/neural-network-lab/experiments/preview-completed/ui-pilot/summarize-study.mjs "$HOME/.local/state/courses-tools-preview-g2/measured/study.json"
```

`NNLAB_G2_ARTIFACTS` дозволяє окрему папку evidence; старі архіви зберігаються. `NNLAB_CHROMIUM` у спільному runner задає executable (типово `/opt/google/chrome/chrome`). Server/browser/build належать `withPilot` навіть за startup failure; ordinary production config не використовує plugin. UI menu починається з B, не persisted; G2 так само недоступний для switch у reservation/transaction. Немає автоматичного переходу до H/C, PC чи наступної продуктової задачі.

## G1-R після G2: finish correctness і діагностика

Новий factor-1 дослід має окремий [контракт](METHOD.md#g1-light-method) і [результати](RESULTS.md#g1-light). Correctness baseline — `17655e7d18c24d645a90f81ef61cf69593644744`; мінімальна й повна діагностика функціонально зіставляються, production лишається B. G2/H/C/PC та старі performance gates не відновлюються. Node 24.x, запуск із кореня:

```sh
NNLAB_G2_ARTIFACTS="$HOME/.local/state/courses-tools-preview-g1-light/verification" node tools/neural-network-lab/experiments/preview-completed/ui-pilot/check.mjs
NNLAB_G2_ARTIFACTS="$HOME/.local/state/courses-tools-preview-g1-light/equivalence" node tools/neural-network-lab/experiments/preview-completed/ui-pilot/diagnostics.check.mjs
# Єдина компактна серія для відтворення, не повтор до pass:
NNLAB_G2_ARTIFACTS="$HOME/.local/state/courses-tools-preview-g1-light/measured" node tools/neural-network-lab/experiments/preview-completed/ui-pilot/study.mjs --g1-light --baseline-ref 17655e7d18c24d645a90f81ef61cf69593644744
node tools/neural-network-lab/experiments/preview-completed/ui-pilot/summarize-study.mjs "$HOME/.local/state/courses-tools-preview-g1-light/measured/study.json"
```

Змінна `NNLAB_G2_ARTIFACTS` збережена як сумісний recorder/runner path override; назва не означає G2 sampling у цій серії. Звичайний pilot root — minimal observer/QA; `?diagnostics=full` — явна повна діагностика. Сирі JSON/source manifests/PNG зберігаються поза Git, історичні архіви незмінні.
