# OpenCode V2: запуск, делегування й перевірка

[Маршрутизація](OPENCODE_ROUTING.md) завантажується з [`opencode.jsonc`](../opencode.jsonc) на додаток до [AGENTS.md](../AGENTS.md). Цей посібник не змінює стан продуктового приймання.
## Запуск

На desktop і laptop — з кореня checkout на `plan/neural-network-lab`:

```sh
opencode --version
opencode api get /api/info
opencode .
# У новій TUI-сесії:
# /nn-execute <текст одного погодженого reviewer goal>
# /nn-execute-medium <текст одного зрозумілого погодженого goal>
```

Потрібен сумісний runtime OpenCode V2 (перевірено на 2.3.2). Не перезапускай чужих сесій; для перечитування конфігу використовуй `/reload` або `opencode reload`. Для OpenAI: `/connect` → **Sign in with ChatGPT**, не API key. `default_agent` для нової сесії — `nn-route` з Sol High; наявна сесія може мати окремо збережену модель. `/nn-execute` явно вибирає Sol High навіть після Flash. Повний паралельний цикл перевірено через `run` **без** `--standalone`, а не через TUI.

Неінтерактивний запуск на **спільному локальному сервісі**, з кореня checkout (не вставляй `/nn-execute` як текст звичайного `run`):

```sh
opencode run --agent nn-route --model 'openai/gpt-6.2-sol#high' 'Текст одного погодженого reviewer goal'
opencode run --agent nn-route --model 'openai/gpt-6.2-sol#medium' 'Текст одного зрозумілого погодженого goal'
```

Якщо спільний сервіс недоступний або не проходить перевірку runtime нижче, `opencode --standalone .` або той самий `run` із `--standalone` — fallback для послідовної роботи. Standalone створює приватний runtime: окремий `opencode api --standalone` не під’єднується до нього, а API без прапора може піти до спільного сервісу. Не шукай порт чи credentials навмання і не використовуй API children у цьому режимі без окремо підтвердженого доступу саме до runtime parent.

`/review-flash <обмежений diff або питання>` і `/design-hard <конкретний інваріант чи архітектурне питання>` відкривають review child; не змінюють модель parent і не є зовнішнім прийманням.
## Маршрути

| Пакет | Desktop | Laptop | Модель / effort / fallback |
| --- | --- | --- | --- |
| Orchestration | `nn-route` | так само | `openai/gpt-6.2-sol#high`; явно `#medium` для зрозумілого goal; без OpenAI — блокер, не автоматичний downgrade |
| Короткий lookup | `nn-local-lookup`, тільки healthy/idle; інакше `nn-review-flash` | `nn-review-flash` | `strata/qwen3.8-flash-next-iq3_xxs`, preset `hackathon-256k`, або cloud |
| Проста реалізація; пошук / попереднє review | `nn-work-flash`; `nn-review-flash` | так само | `opencode/deepseek-v4.1-flash-free`, effort `default`; без Flash — відповідний Sol Medium |
| Відомий контракт, звичайна інтеграція; read-only fallback | `nn-work-medium`; `nn-review-medium` | так само | `openai/gpt-6.2-sol#medium`; суперечність інваріанта → High |
| Math, Worker/state/persistence; незалежний ризиковий review | `nn-work-high`; `nn-review-high` | так само | `openai/gpt-6.2-sol#high`; без OpenAI — блокер High pass |

Усі Sol-запити використовують ChatGPT allowance. SearXNG — типовий пошук, тільки з research reviewer, якщо tool видимий і працює саме в child. За недоступності/збою — Exa, потім `webfetch` відомого офіційного URL. На desktop чинний SearXNG збережено в локальному `.opencode/opencode.jsonc` (виключено через `.git/info/exclude`), Exa — у глобальному приватному конфігу. У reviewer з `execute: deny` потрібен **прямий** MCP tool (`codemode: false`). Для research у новій Location перевір, що там завантажився приватний override. Не копіюй desktop bridge/transport навмання. `opencode mcp list` не доводить успішний виклик із reviewer.

На desktop `curl -fsS --max-time 2 http://127.0.0.1:8081/v1/models` перевіряє endpoint, але не tool calling. Локальний профіль вмикай лише після перевірки wire ID, preset, короткого read-only проходу без MCP і часу з повним входом (із системними інструкціями й tools). Орієнтир: два короткі уривки, не весь goal. Усі сесії workflow мають координувати один локальний слот, без черги; якщо немає підтвердження, що слот вільний, пропусти Strata. Це не runtime cap. Спільний профіль `title` використовує Flash, а не локальну модель. Не додавай Strata на laptop.
## Делегування й worktree

**Стабільні файли або єдиний writer.** `subagent` запускає child у Location parent, передаючи лише brief. Запиши повернений ID; паралельно роби незалежну роботу. Не опитуй child до сповіщення `<subagent>`. Follow-up через той самий `sessionID`; не починай дубль. Сповіщення `idle` не доводить, що parent інтегрував результат.

**Конкурентні writers.** Нативний `subagent` не приймає directory; `cd` чи shell `workdir` не переприв’язує `read`/`edit`. Parent сам бере `PARENT_ID` зі свого `$OPENCODE_SESSION_ID`, без передачі ID користувачем. Перед API-мутаціями звір `opencode api get /api/info`, `session.get` для цього ID (точна фізична Location, очікувані agent/model/variant) і `GET /api/session/active`: **поточний ID має виконуватись саме на цьому runtime**. Сам збіг збереженого ID не доводить цього. Якщо прив’язку не підтверджено, не запускай API children; лишай один writer і використовуй нативний `subagent` послідовно. Створи окрему гілку й worktree від конкретного base для кожного конкурентного writer; перевір `HEAD`, гілку й чистоту. Конфіг та інструкції мають бути доступні в обох worktree.

Приклад для одного child після перевірки власної сесії (Bash або Zsh з `jq`; абсолютний `WT`, вільна `BRANCH` і `BASE` — з ledger). Для іншого профілю підстав його `agent` та `Model.Ref` із таблиці; для Flash у create досить `providerID` та `id`, а `session.get` повертає `variant: "default"`. Не успадковуй модель parent:

```sh
git worktree add -b "$BRANCH" "$WT" "$BASE" || exit
test "$(git -C "$WT" rev-parse HEAD)" = "$BASE" &&
test "$(git -C "$WT" branch --show-current)" = "$BRANCH" &&
test -z "$(git -C "$WT" status --porcelain)" || exit
child=$(opencode api session.create -d "$(jq -nc --arg p "$PARENT_ID" \
  '{parentID:$p,agent:"nn-work-medium",title:"Bounded package",
    model:{providerID:"openai",id:"gpt-6.2-sol",variant:"medium"},
    permissions:[{action:"external_directory",resource:"*",effect:"deny"}]}')") || exit
CHILD_ID=$(jq -er --arg p "$PARENT_ID" \
  '(.data // .) | select(.parentID==$p) | .id | select(type=="string" and startswith("ses_") and .!=$p)' \
  <<< "$child") || exit
opencode api session.move --param "sessionID=$CHILD_ID" \
  -d "$(jq -nc --arg d "$WT" '{directory:$d}')" || exit
opencode api experimental.session.wait --param "sessionID=$CHILD_ID" || exit
opencode api session.get --param "sessionID=$CHILD_ID" |
  jq -e --arg d "$WT" --arg p "$PARENT_ID" \
    '(.data // .) | select(.location.directory==$d and .parentID==$p and .agent=="nn-work-medium"
      and .model=={providerID:"openai",id:"gpt-6.2-sol",variant:"medium"}) |
    {id,location,agent,model}' || exit
```

Після перевірки **обох** прив’язок `session.prompt` відправляє кожному його brief. Dispatch незалежні: не чекай завершення першого, щоб відправити другий. Не запускай модель до move; сама операція move може повернути порожнє тіло й змінює Location на межі кроку. Звір, що parent залишився на своїй Location. У brief вимагай перед записом підтвердити `pwd -P`, `git branch --show-current` і `git rev-parse HEAD` через shell **без** `cd`/`workdir`; читання й редагування — відносними шляхами нативних інструментів у цій Location. Обмеження шляхів зменшує випадкові записи; shell діє з правами користувача, це не sandbox.

```sh
opencode api session.prompt --param "sessionID=$CHILD_ID" \
  -d "$(jq -nc --arg text "$BRIEF" '{text:$text}')"
```

Для follow-up із worktree використовуй `session.prompt` за тим самим ID і звір Location, не запускай нового child. Для API `session.create` з `parentID` та `session.prompt` OpenCode 2.3.2 сам доставляє в parent синтетичний `<subagent>` зі звітом; API описує відновлення parent, якщо в ньому немає staged revert. Користувач не пересилає результат. Не приймай перший звіт за завершення обох: після dispatch двох briefs parent може продовжувати незалежну роботу, а для явного бар’єра — обмежено в часі викликати `experimental.session.wait` для кожного **child ID**, не для себе. Wait блокується до завершення, це не polling і не сам звіт. `session.get` підтверджує Location, agent, model, variant, outcome та busy/idle, `session.message.list` дає первинні результати, якщо звіту недостатньо. Щоб довести конкурентність, порівняй інтервали фактичного виконання, не лише час створення. Якщо wait завис, збережи первинну помилку й перевір active status; не передавай його worktree іншому writer, доки попередній не завершився або не скасований.

Інтегруй лише завершений пакет: звір `git status`, `git diff "$BASE" "$WORKER_SHA"` і scope, перевір ancestry та локальні перевірки. Parent застосовує перевірені коміти послідовно (`git cherry-pick "$WORKER_SHA"`); за конфлікту зупиняється і переглядає контракт. Після спільних перевірок — звичайний push лише робочої гілки й звірка remote SHA. Службові worktree прибирай лише коли writer завершився, дерево чисте, а коміти збережено; без `--force`. Детальні ролі й умови передачі — у [маршрутизації](OPENCODE_ROUTING.md#передача-та-інтеграція).
## Приклади планування

- **Flash, локальна docs/UI правка:** виправити один приклад синтаксису в `tools/neural-network-lab/docs/SYNTAX.md` за вже погодженим правилом. Межа — один приклад, не parser; oracle — чинний приклад і відповідний наявний тест або точне джерело в реалізації.
- **High, Worker/math:** при зміні `src/workers/analysis-scheduler.ts` разом з `analysis-protocol.ts` зафіксувати, які відповіді переживають cancel/restart і зміну epoch. Окремий High reviewer перевіряє out-of-order відповіді, restart і числовий еталон (наприклад, похідна `x³` в `x=2` дорівнює `12`). Це приклад маршруту, не твердження про дефект P5.
- **Незалежно:** після фіксації контракту один child готує числові еталони для `test/unit/p5-analysis.test.ts`, другий виправляє опис уже чинного прикладу в `docs/SYNTAX.md` того самого тулу. Окремі worktree, без зміни API й без спільних mutable fixtures; parent перевіряє зміни разом. Якщо правка синтаксису змінює oracle, ці пакети вже не незалежні.
## Перевірки на іншій машині й корекція маршруту

На laptop окремо звір CLI/API runtime, джерела `opencode debug config`, дозволи/маршрути в `opencode debug agents`, `/nn-execute` з попередньо вибраного Flash та явний Medium. Перевір через короткий child Flash і фактичний пошук SearXNG або Exa; перед конкурентними записами повтори smoke двох disposable worktree. Перевір OAuth, не копіюй credentials. Desktop smoke без приватного XDG-конфігу перевіряє переносність loader, не доступ laptop до cloud/MCP.

- **Повільно:** порівняй відправлення, first token і завершення, розмір повного входу та чергу; пропусти Strata, якщо він не виграє. Не запускай дублікати.
- **Велика витрата квоти:** перевір metadata моделі, вхідні/кешовані токени, повтори й кількість handoff. Лише для добре визначеної задачі явно обери Medium; вузькі пакети лишай Flash. На наступних реальних goals порівняй `opencode stats --project . --models` та дані конкретних сесій разом із повторними правками й результатами перевірок. Smoke-час не є бенчмарком або доказом економії.
- **Повторні виправлення:** уточни контракт та oracle; передай первинний збій сильнішому профілю.
- **Нестабільний MCP:** збережи первинну помилку, перейди на Exa, потім відоме офіційне джерело. При відновленні SearXNG знову зроби один реальний запит із reviewer; не вилучай Exa.
## Докази

Desktop, 2026-11-20: CLI й доступний API runtime **2.3.2**, без перезапуску чужих сесій. `openai` — наявний ChatGPT OAuth, без доданих keys. P5 та його приймання не переглядали. Наведені ID беруться з runtime, не зі звітів моделі.

| Smoke | Результат і первинний доказ |
| --- | --- |
| A — config | Опублікована schema з `models.dev` `$ref`; `opencode debug config`, `opencode debug agents` та `GET /api/command` у repo Location. 7 workflow-профілів, 4 зареєстровані команди; parent allowlist, read-only reviewers, worker commit дозволений, звичайний push заборонений. |
| B — High, явний Medium | `ses_e07df8f5dffe06IsAE5gephpMx`: новий prompt без селекторів — `nn-route`/Sol `#high` у виконаному assistant turn; Flash `default` у metadata перед `session.command`, після `/nn-execute` — виконаний turn `nn-route`/Sol `#high`. `/nn-execute-medium` → `nn-route`/Sol `#medium` у `ses_e07dd6683ffeEWqTOt9jIC8AVr`. |
| C — звичайні native children | `ses_e07df379affeA6KHcpahocTqdR` — `nn-review-flash`, Flash `default`; `ses_e07df3799ffeeF89ggeGc4D7pm` — `nn-work-medium`, Sol `#medium`. Без model override; обидва у Location parent. |
| D/E — два writers та інтеграція | Parent fixture: `ses_e07db093dffeOm9lJlC9ppopjX`, `nn-route`/Sol `#high`, залишився в `base`. `ses_e07db08d3ffe4Vq0RlbF5XqQOz` — `nn-work-flash`/Flash `default` у `flash-explicit`; `ses_e07db0683ffeUG5s2M1goWR4nt` — `nn-work-medium`/Sol `#medium` у `medium-explicit`. Фактичні busy/idle інтервали перекрилися на **10,320 с**. |
| F — research із child | `/review-flash` → `ses_e07dbba9bffeBWwjxCMH61Uv2a` у repo Location: `searxng_searxng_web_search` повернув [офіційні Agents](https://opencode.ai/docs/agents/), Exa не викликався. За відсутності приватного SearXNG override у fixture Exa реально спрацював у `ses_e07df379affeA6KHcpahocTqdR`. |
| G — без Strata | `XDG_CONFIG_HOME` на порожню папку, standalone `debug config`/`debug agents` у fixture з точним shared config: exit `0`, без Strata й desktop MCP. На desktop Strata `/v1/models` повернув connection refused, локальних inference-запитів не було. Laptop окремо не перевірено. |

Fixture `/tmp/opencode/nn-orchestration.q34PXf` мала точну копію shared `opencode.jsonc`, власний Git base `55fc8c6e05d3bf581c3ca25968d00e509d20e226` і лише тестові `flash.txt` та `medium.txt` як цілі. У D/E обидва workers виконали `pwd -P && git branch --show-current && git rev-parse HEAD`, нативні `read` та `edit`/`patch` з відносними шляхами, `git diff --check`, status і локальний commit (exit `0`). Другий файл в кожному worktree та дерево parent до інтеграції лишилися незмінними. Зовнішній контролер створив worktree, відправив API-запити й послідовно застосував `a8c05ed5a36573a518df2e920e6b310ae3b99f81` і `23dbcfb951185960528123f2eee1cf391b104e9f`. Обидва значення й спільний `git diff --check` пройшли, HEAD fixture — `3475f4b285bde468c04a1a64150342ccfd1e1af9`. Transcript `nn-route` містить два синтетичні `<subagent>`-звіти (`msg_1f8252440001PLF8xBzGHp0wXW`, `msg_1f825477b001ErRO15vYIJtrqx`) і відповіді на них, але не містить інструментальних викликів parent. Цей прохід не доводить автономної оркестрації.

Первинна спроба D/E без явного `model` у `session.create`: Sol Medium зробив коміт, але Flash `ses_e07de9867ffeMkA97iLuow4ZOt` після першого shell не завершився; `wait` перевищив 150 с, child скасовано, записів він не зробив. Це не доказ причини збою. Описаний вище успішний варіант окремо звірив явний `Model.Ref` до dispatch. Smoke перевіряє ізоляцію штатних інструментів, а не довільного shell-коду чи стабільність endpoint під навантаженням.

**Standalone probe.** У Sol High сесії `ses_e0662e3faffeleLSFt0Zg0A7VM` (`opencode run --standalone`) shell мав власний `OPENCODE_SESSION_ID`, але не мав експортованої адреси runtime. Окремий `opencode api --standalone get /api/session/active` завершився з `0`, проте не містив цього ID. Probe не звертався до спільного API й не запускав children. Це межа перевіреного CLI-шляху, не твердження, що приватний runtime неможливо під’єднати іншим способом.

**Автономний D/E follow-up, desktop, 20.11.2026.** Один `opencode run --agent nn-route --model 'openai/gpt-6.2-sol#high'` на спільному runtime 2.3.2 (PID `16260`). Fixture мала побайтові копії `AGENTS.md`, `opencode.jsonc` і routing із `37363d3`; parent явно прочитав обидва файли інструкцій, а `opencode.jsonc` підключав routing. Приватні endpoints і credentials не копіювали. Спостерігач створив лише початкову fixture, запустив один parent prompt і незалежно звірив transcripts, Git та API metadata. Усі подальші мутації та інтеграцію виконав **сам `nn-route`**.

| Роль | Session ID | Agent · model/variant | Location під `/tmp/opencode/nn-parent-check.nIDARD/` |
| --- | --- | --- | --- |
| Parent | `ses_e06634986ffe93Crk3LVqDCh2d` | `nn-route` · `openai/gpt-6.2-sol#high` | `base` |
| Flash | `ses_e06627902ffezXbXaLDRPY7FKP` | `nn-work-flash` · `opencode/deepseek-v4.1-flash-free#default` | `flash` |
| Medium | `ses_e066276daffe5cYlGmtKsIQEpI` | `nn-work-medium` · `openai/gpt-6.2-sol#medium` | `medium` |

- **Прив’язка й dispatch.** Parent shell `call_4ae07328888947a8bd8bd626c6b7928f` звірив власний ID із `session.get` і `session.active` (`running`), `call_0ef550b770244116a5136fd7dfdf4206` створив два worktree від `96d3b25c4cd18ae14c9a47f93fe107b20bc4bde1`. Після create/move та звірки Location `call_fc1c1f7929504532a29cdb1932102a75` відправив обидва prompts (exit `0`), API одночасно бачив обох workers `running`. Busy→idle (мс): Flash `1795189239857–1795189268061`, Medium `1795189239882–1795189258665`, перекриття **18,783 с**.
- **Повернення.** API створив у parent два `<subagent state="completed">`: `msg_1f99e39ab001zTxYLeDvvIgoNT` (Medium) і `msg_1f99e5e5e001vXA9De4VphZsB1` (Flash). У parent transcript лише один user prompt. Parent використав `experimental.session.wait` як бар’єр для обох child ID (`call_116ecec886b84234aadab04effd64194`, обидва exit `0`) і сам прочитав tool histories. Wait/read не потрібні для доставки автоматичного звіту; у smoke вони підтвердили готовність та первинні докази без втручання користувача.
- **Інтеграція.** Worker transcripts підтвердили відносні `read` + `edit`/`patch` і shell без `workdir`. Parent `call_4c26ddf0dd8a467dadd52df08df40690` звірив чистоту робочих дерев, base та єдиний дозволений файл у кожному коміті. У `call_346379380f194d2199b32a7662bb748a` сам послідовно застосував `8664dfdfb19f8176126c984db0760fc3ae8bc31f` (Flash) і `523b04c5010ab498ddea5491609656fc33234ed2` (Medium). Обидва `cherry-pick`, перевірка двох значень, scope/ancestry, `git diff --check` і clean status пройшли; fixture HEAD `7d45ed73e6edd19a7010838d22e04469c9950024`. Продуктових файлів або тестів цей прохід не зачіпав.

Попередні smoke `/design-hard`, High worker та Sol Medium research fallback збережені в [версії посібника на `958119b`](https://github.com/TheGreatestProgrammerThatEverL1ved/courses-tools/blob/958119b1dd173baa2df3f1fb0abeaeb591891d28/docs/OPENCODE_WORKFLOW.md#перевірка-на-desktop--2026-11-19); вони не є повторними тестами цього goal.

Офіційні джерела: [схема](https://opencode.ai/config.json), [конфіг](https://opencode.ai/docs/config/), [агенти](https://opencode.ai/docs/agents/), [команди](https://opencode.ai/docs/commands/), [tools/worktree](https://opencode.ai/docs/tools/), [permissions](https://opencode.ai/docs/permissions/), [CLI](https://opencode.ai/docs/cli/commands/) та [OpenAPI](https://opencode.ai/docs/openapi.json).
