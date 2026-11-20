# P5 — математичний аналіз і підбір моделей

Початковий local/origin HEAD — `958119b1dd173baa2df3f1fb0abeaeb591891d28`, гілка `plan/neural-network-lab`. Зміни закомічено як проміжний checkpoint пакета й передано на зовнішній review; сторонні файли не належать пакету. Обсяг: E7.5–E7.10 і E7.22–E7.25. Немає нової preview-політики, сторонніх залежностей, зміни форматів source/geometry caps, статистики P6, cloud або touch-проходу. C1, C2, глобальні PERF та фізичне приймання не оголошуються завершеними.
## Покриття критеріїв

| ID | Перевірений еталон / поведінка | Доказ |
| --- | --- | --- |
| E7.5 | Перевірено session/job/epoch/всі revisions, exact wire, accessors/proxy/cycle, чужі й повторні відповіді, watchdog і обмежений retry, hard cancel/dispose/restart. У браузері новий `x₁=2` дав відображений NN-вихід `0.9866142981514304` (еталон `σ(5)−σ(−5)`), коли справжній long-sum Worker уже надіслав `started`, але ще не повернув `result`. Старе `10` не було видимим. Скасування реального інтеграла завершило Worker без result чи history-команди. | `test/unit/p5-analysis-scheduler.test.ts`, `test/browser/p5-analysis-concurrent.check.mjs` |
| E7.6 | `f(x)=x²`, `f'(2)=4` точно; numeric `x²` у `2` узгоджений з 4 у межах `2e-7`. `(x+1)²` у `2` → `6`, `a=f'(2)` → `a²=16`. `abs(x)` у 0 → `derivative-undefined`, залежний рядок → `dependency-error`. Готуються `f'` і `d/dx x²` як функції. | `test/unit/p5-analysis.test.ts` |
| E7.7 | `x²` на `[0,1]` → `0.33333333333333337`, оцінка похибки `≈1.19e-15`; незалежно `1/3`. Обернені межі → `−1/3`; збіжний хвіст `exp(−x)` → `1.0000000000000784 ± 1.95e-11`, незалежно `1`. Нульова ширина, `1/x` із полюсом/незбіжним хвостом, відмова plain scalar та явні проєкції перевірені. | `test/unit/p5-analysis.test.ts`, обидва P5 browser checks |
| E7.8 | Сума `10`, добуток `24`, вкладене `Σ[n+Σk] → 30`, зовнішнє `n=9` незмінне; порожні `0/1`, неціла межа, overflow/budget відхиляються. Велика сума `Σ(n+1)²` звірена з `(N+1)(N+2)(2N+3)/6−1`. | `test/unit/p5-analysis.test.ts`, concurrency browser |
| E7.9 | Native таблиця → `m≈2`, `b≈1` (≤`1e-8`). Для `x=[−1,0,1]`, `y=[0,2,2]`: залишки `[-1/3,2/3,-1/3]`, RMSE `√2/3`, R² `3/4`. Недостатній ранг відхиляється, сталий відгук дає `R²=null`. У браузері зміна list data → `m:2→3→2→3` при edit/Undo/Redo; залежна лінія, residuals, file та подальше редагування. | `test/unit/p5-analysis.test.ts`, `test/browser/p5-analysis.check.mjs` |
| E7.10 | `2·exp(0.5x)` → `a≈1.9999999999948954`, `b≈0.5000000000009344`, максимальний залишок `<6e-12`; незалежно `2`/`0.5` та нульові залишки. Відмови: ранг, сталий відгук, незбіжність; cancellation fences спільні з E7.5. | `test/unit/p5-analysis.test.ts`, наскрізний browser, E7.5 scheduler checks |
| E7.22 | `x+1 with x=2 → 3`, вкладені різні binders, аргумент багатопараметрової функції/умова, зовнішній `a=9` лишається `9`; missing/cycle/capture → локальні відмови. | `test/unit/p5-analysis.test.ts` |
| E7.23 | Authored `cases` + self-call: `p(5)=120`, `F(40)=165580141` для `F(0)=F(1)=1`; no-base/cycle/depth/steps/overflow діагностуються, залежне `p(5)+1=121`. Fibonacci обчислюється реальним module Worker та після імпорту. | `test/unit/p5-{analysis,portability}.test.ts`, наскрізний browser |
| E7.24 | `i²=(-1,0)`, `1/i=(0,-1)`, `conj(1+i)=(1,-1)`, `Re=Im=1`, `abs(3+4i)=5`, `arg(i)=π/2`, `sqrt(-1)=i`, `root(-8,3)=1+√3i`, `ln(-1)=iπ`, `exp(iπ)≈−1`, `arg(0)` / nonfinite / real-mode → контрольована відмова. | `test/unit/p5-analysis.test.ts` |
| E7.25 | `1+i` → `(1,1)` при нерівних span/extent і в production bundle; `−1+i` з log X лишається числом `−1+i`, але дає `complex-log-axis` без побудови. Режим через клавіатуру, Undo/Redo, export/import без derived geometry; невідомі та пропущені markers відхиляються. | `test/unit/p5-{analysis,portability}.test.ts`, наскрізний browser |
## Відтворення

Команди з `tools/neural-network-lab/`:

```sh
npm run typecheck
npm test
npm run build
node --test test/browser/p5-analysis.check.mjs
node --test test/browser/p5-analysis-concurrent.check.mjs
node --test --test-concurrency=1 test/browser/p5-analysis.check.mjs test/browser/p4-tables.check.mjs test/browser/plot-preview.check.mjs
```

Фінальний unit gate: **719/719**; окремий P5 unit gate: **14/14**. `typecheck` і `build` успішні. Обидва P5 browser checks пройшли послідовно. Додатково послідовна група P5, native tables і preview: **14/14**, зокрема accepted swap із затриманими відповідями звичайної черги. Build повідомляє попередження Vite про спільний dynamic/static import, vendor `eval` у JSXGraph та великі chunks; це не зміна loader або твердження про performance budget. Кореневий `npm test` не запускався: спільні scripts і сервер не змінювалися.

Початкові перевірки знайшли відмови типізації wire, помилковий розбір незгрупованої багатозначної верхньої межі, `operation-budget` замість діагностики непідтвердженого improper хвоста й неоднозначну діагностику втрати рангу в solver. Браузер спочатку повертав `task-error`: analysis Worker передав цілий viewport у копіювач, який приймає лише `{width,height}`. Також початковий concurrency observer пропускав реальний проміжок між `started` і завершенням, якщо NN DOM уже оновився до останньої mutation-події. Виправлений observer незалежно перевіряє DOM, поточні ревізії та `started` без `result`; відкладені відповіді й синтетичні затримки не використовуються.
## Межі доказу

- [Профіль синтаксису](SYNTAX.md#профіль-аналізу-p5), [числові методи](../src/math/analysis/README.md), [черга](../src/workers/README.md#analysis-lane-e75) та [файл](FILE_FORMAT.md#аналіз-і-комплексний-режим-p5) описують фактичні межі. Допуски перевірені на зазначених еталонах; оцінка похибки не є універсальним математичним сертифікатом.
- Браузерна перевірка спостерігала accepted Worker frame і його видимий DOM-вихід, а не фізичний paint trace чи цільовий latency p95. Вона не доводить глобальні PERF-01–04 або приймання на фізичному пристрої.
