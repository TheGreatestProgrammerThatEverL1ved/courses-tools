# P7 — інтерактивний навчальний матеріал і локальна бібліотека

Початкова база: `00907b7410d27b5b9c8f597a0ef0d8212dace010`, `plan/neural-network-lab`; local і origin збігалися. P6 використано після зовнішнього review, як повідомив користувач. Реалізація й тестові сценарії: `11e9467e584c8551240aac5c8fb8d0295ef0434e`; цей звіт і посібник записано наступним документаційним комітом. [Посібник](USER_GUIDE.md#інтерактивна-демонстрація-та-бібліотека-p7) · [формат](FILE_FORMAT.md#інтерактивні-матеріали-p7) · [один фізичний C2](C2_ACCEPTANCE.md).
## Реалізація й трасування

| E-ID | Реалізація | Доказ |
| --- | --- | --- |
| E8.1 | `src/resources/{bytes,store,images,ImageControls}` і `src/plot/ImageLayer.tsx`: PNG/JPEG/WebP, центр, масштаб, поворот, прозорість; paste/duplicate, ресурсні Undo/Redo. | [Unit](../test/unit/p7-images.test.ts): підписи, EXIF/анімація, межі, SHA-256/decode/cancel/close; [browser](../test/browser/p7-graph-export.check.mjs): три codecs, invalid MIME, байти, реальні leases і cleanup, epoch/unmount, clean import. |
| E8.2 | `src/interaction/{slider-animation,playback}`: цикл/один прохід/реверс, актуальні залежні межі, явний запуск і пауза. | [Unit](../test/unit/p7-interaction.test.ts): крайові значення й одноразове завершення, старий кадр, 75 мс затримки в обох каналах; browser: залежні межі, обмеження черги і пауза під час очікування. |
| E8.3 | `src/interaction/actions.ts` обчислює лише дозволені числові присвоєння; store публікує всю зміну один раз. | Точка `(2,4)` після дії `a += 1`; незалежний pre-frame oracle, цикли/невалідні цілі/одночасна зміна межі, одне Undo/Redo; пізніший MathLive source збережено. |
| E8.4 | `src/interaction/playback.ts`: один timeout, без backlog, справедливий вибір при конфлікті ticker/слайдерів. | Керований годинник і доставлені пізні callbacks; [реальний UI](../test/browser/p7-interaction.check.mjs) з очікуванням реального Worker, без доганяння пропущених кроків. |
| E8.5 | `src/interaction/audio.ts`: осцилятор, короткі краї огинаючої, generation fence, закриття контексту. | Offline AudioContext 48 kHz: 400 Гц, sine peak 0.2, відношення гармонік для чотирьох форм, gain 0.1/0.2, 250 мс і тиша поза інтервалом; native start/stop і stop/import до завершення resume. |
| E8.6 | `boundary.ts`, `controller.ts`, epoch і file markers; [початковий матеріал C2](../test/fixtures/persistence/c2-interactive.nnlab.json). | Збір сцени через UI → export → clean import → export: точні bytes, settings, current source, sample без повторного draw; з `a` і середнім збереженої вибірки звірено незалежну геометрію. |
| E9.10 | `src/plot/export.ts`, `PlotPanel.tsx`: захоплення лише поточного прийнятого кадру, статичний SVG зі вбудованими bytes і PNG. | Справжні downloads відкрито в offline Chromium; пікселі й матриці, обидві теми, стилі, полігон, гістограма, вісь, буквальні підписи; нуль stale downloads після import/unmount, числова відмова для `1e100`/`1e308`. |
| E9.11 | `src/persistence/{local-library,Library,FileControls}`: явні іменовані знімки IndexedDB з bounded metadata list. | [Стенд IDB](../test/browser/p7-library.check.mjs) і штатний App: reopen, інжекції quota/disabled, транзакційний rollback; файловий export залишається доступним. |
| E9.12 | `copy-work.ts`: внутрішні та службові ID, bindings, ресурси, realized keys; покомпонентне оновлення назви/колекції. | [Unit](../test/unit/p7-library-copy.test.ts): 2300 shuffle keys без збільшення бюджету, жива вкладена гілка й залежна пряма, мережеві/табличні references; browser: дві вкладки, незалежна копія та reopening. |
| E9.13 | CAS head + незмінні ревізії; restore лише додає знімок; open відокремлено й проходить єдиний import. | Browser: відновлення №1 як №3, старі байти незмінні, cancel dirty replace, конфлікт між вкладками та відмова на пошкодженій ревізії. |
| E10.1 | [Рішення O-01 для розгляду](O01_CLOUD_PROPOSAL.md): Frankfurt, auth, обмеження, резервні копії, альтернативи й кошторис. | Офіційні джерела 21.11.2026. SearXNG search повернув 403; discovery через Exa, факти — з офіційних сторінок. Нічого не provision/deploy. |
## Внутрішнє незалежне review

`nn-review-high` перевірив інтегрований код без записів. Відтворені контрприклади: пізній MathLive source проти старого Undo/Redo; голодування слайдера з max `abs(m)` на тлі ticker і кадру через 75 мс; розростання ключів `R=random(2300)`/`shuffle(R)` при заміні короткого ID; втрата незалежних rename/move між вкладками. Виправлення зберігають source, справедливо планують конфліктні кроки, не змінюють бюджет shuffle та записують тільки змінене поле з CAS. Перевірено також незалежну живу гілку і пряму `y=x+2`.

Графічний review виявив пізнє завантаження старого PNG, приймання неперевіреного `put-image`, відсутність сумарної межі декодування, історію поза спільним бюджетом та скінченну в JS, але непридатну для SVG матрицю. Виправлено: epoch/abort і release URL, перевірена upload-ідентичність, 32 MP розміщених растрових ресурсів, 64 MiB current+history та локальна числова відмова. Підміна валідного Blob чужої роботи, rollback IDB, reentrant pause під час публікації tone-start і dirty savepoint перевірені окремими негативними сценаріями.
## Маршрути й витрати

OpenCode V2.3.2; runtime підтвердив parent `nn-route` та `nn-work-high`/`nn-review-high` на `openai/gpt-6.2-sol#high`. Два workers у власних нативно прив’язаних Location від початкового SHA; інтеграція послідовна (`e40422cb8f08` — бібліотека, `48d2440652de` — графіка, локальні worker SHA). Окремий read-only `nn-review-flash` (`opencode/deepseek-v4.1-flash-free#default`) дослідив офіційні умови O-01. Medium і Strata не викликались. Після відмови ліміту користувач відновив квоту; графіку й High review продовжено в тих самих сесіях, без downgrade. Проведено первинний і два цільові review-проходи, виправлення та повтор тільки зачеплених перевірок.

Знімок metadata `session.message.list` (`type=assistant`, сторінки до 100) до фінальних перевірок. `input`/`output`/`reasoning`/`cache read` — окремі поля runtime; це не сума billable токенів. `cache write` у цих записах — 0. Parent elapsed — настінний час на момент знімка (близько двох годин **із** паузою квоти); точний час активної генерації parent недоступний.

| Роль | Input / output / reasoning | Cache read | Elapsed з metadata |
| --- | ---: | ---: | --- |
| Parent, контракти/інтеграція/перевірки | 974 251 / 72 406 / 24 323 | 25 005 568 | ≈ 2 год до знімка |
| Flash, офіційний пошук | 85 942 / 4 942 / 7 177 | 512 640 | 2 хв 2 с |
| High worker, IDB/копії | 178 524 / 25 420 / 7 668 | 3 678 720 | 17 хв 26 с busy→idle |
| High worker, растр/експорт | 395 377 / 35 627 / 15 339 | 11 635 712 | останнє продовження 8 хв 32 с |
| High reviewer, інваріанти | 380 983 / 10 034 / 10 205 | 5 464 576 | останній follow-up 1 хв 33 с |

Sol використовував ChatGPT allowance. Метадані не дають остаточного використання квоти, грошової оцінки чи повної тривалості активної генерації.
## Перевірки

Linux, Node.js `24.22.2`, Chrome `158.0.8127.36` (`NNLAB_CHROMIUM=/usr/bin/google-chrome`). Команди виконано з кореня репозиторію; нижче `T=tools/neural-network-lab/test`. Прогони виконувалися послідовно на інтегрованому робочому дереві; у записах, створених до коміту, `build` позначає початковий Git HEAD, а не незмінений код P6.

| Команда | Результат і межа |
| --- | --- |
| `npm test` | **841/841** (4 server + 837 workspace). Після уточнення діагностики PNG контрольний `node --test --test-concurrency=1 "$T"/unit/{p7-images,persistence,p5-analysis,p5-worker-integration}.test.ts` — **52/52**. P5: `0.5000002`, `−46/3`, та відмова без зайвої проби після вичерпання бюджету. Пороги й арифметику не змінено. |
| `npm run build` | Exit 0; перевірено TS для App, Worker і tools, зібрано production assets. Лишилися попередження про JSXGraph `eval`, динамічні імпорти й розмір чанків. |
| `node --test --test-concurrency=1 "$T"/browser/{p7-interaction,p7-graph-export,p7-library}.check.mjs` | **10/10**; зміни крайньої проєкції, light raster і перевірок чужого `documentId` охоплено фінальним цільовим прогоном нижче. |
| `node --test --test-concurrency=1 "$T"/browser/{origins,persistence,p4-plane,p4-presentation,p4-slider-bounds,p4-tables,p4-generators,p4-generic-features,p5-analysis,p5-analysis-concurrent,p6-statistics,plot-preview,fit-curve,workspace}.check.mjs` | Початково **64/69**: persistence очікував повідомлення про декодування PNG, хоча рання перевірка відхилила пошкоджені блоки; workspace мав стару послідовність Tab і лічильник підписок. Інші suites — зелені, включно з P4/P5/P6, HTTP/LAN, прийнятим кадром і Fit. |
| `node --test --test-concurrency=1 "$T"/browser/{persistence,workspace,p7-interaction,p7-graph-export}.check.mjs` | **23/23** після виправлень. Нова діагностика пояснює відмову декодування; Tab проходить нові контролі, а unmount, як і раніше, звільняє всі підписки. Разом із незачепленими результатами — **69/69** регресій та **10/10** P7, не один суцільний фінальний прогін. Візуально переглянуто screenshots обох тем та зразки завантажених графіків. |
| `npm run test:manual -w @courses-tools/neural-network-lab` | **3/4** у першому прогоні: C1 fixture передує extended-real capability, тому importer додає `legacySyntax`. Fixture й поведінку не змінено; oracle тепер вимагає цієї ознаки. `node --test --test-name-pattern='C1 prepared scene' "$T"/diagnostics/physical-harness.test.mjs` — **1/1**. Сукупно **4/4** автоматизовані сценарії. |
| `unshare -Urn bash -c 'ip link set lo up && exec node "$1"' _ "$PWD/$T/browser/p7-launchers.mjs"` | Exit 0. З окремого каталогу, лише loopback, з уже встановленими залежностями: два запуски `start-server.sh`, C1 і C2 через `start-harness.sh`. Справжній імпорт → paused start (0 `AudioContext.resume`) → експорт з ідентичним JSON; передані C1/C2 fixture, свіжий build, SIGINT → `ECONNREFUSED` → новий PID на тому самому порту (44805/42461). Не звертався до зовнішніх ресурсів. |

C2 fixture SHA-256: `3a20437603b938c53466c96998c1adde398f7d15757927ecad6d218a70366b51`. Ізольований **автоматизований** запис `74524162585fdb5a6658b80d9ea012ac8cb8a66226858791bcf44550fde02e35` байт-у-байт зберігся після переходу C1 → C2; тимчасовий каталог прибрано, наявні фізичні записи не зачеплено.
## Межі доказів

Немає фізичного слухання, другого фізичного ПК або нового підтвердження C1. Локальний IndexedDB прив’язаний до профілю й origin; квоту відмови інжектовано, диск не заповнювали. Немає autosave чи cloud runtime. Не закрито touch, глобальні PERF/O-04, O-01 та зовнішнє review P7. Автоматизація не вимірює час до фізичного paint, не гарантує продуктивність на навчальному ноутбуці й не підміняє акустичне спостереження.
