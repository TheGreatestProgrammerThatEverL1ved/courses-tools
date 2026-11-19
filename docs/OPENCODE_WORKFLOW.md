# OpenCode V2: запуск і перевірка

[Правила маршрутизації](OPENCODE_ROUTING.md) автоматично завантажуються з
[`opencode.jsonc`](../opencode.jsonc) і доповнюють [AGENTS.md](../AGENTS.md).
Цей посібник описує лише налаштування й перевірку workflow.

## Запуск

На поточному desktop запускай з кореня репозиторію:

```sh
opencode --standalone
opencode run --standalone --agent nn-route --model opencode/deepseek-v4.1-flash-free "Одна погоджена задача"
```

Перша команда відкриває TUI; друга виконує один запит без TUI. Після
запланованого reboot окремо перевір фактичний керований сервер командою
`opencode api get /api/info`. Звичайний запуск без `--standalone` використовуй
після підтвердження серверної v2.3.2 або новішої сумісної версії.
`opencode --version` показує версію CLI; `opencode reload` перечитує конфіг,
але не оновлює серверний binary і не перемикає модель наявної сесії.

- Відкрий корінь репозиторію як Location в OpenCode **v2.3.2 або новішому
  сумісному**. Для Sol у `/connect` вибери OpenAI → **Sign in with ChatGPT**,
  не API key. v2.3.1 додав discovery GPT‑6.2 через ChatGPT; v2.3.2 виправив
  кешування системного prompt на цьому маршруті.
- У новій сесії TUI введи `/nn-execute <одна погоджена задача>`.
  Якщо Flash недоступний, використовуй `/nn-execute-medium <та сама задача>`
  або той самий `run --standalone --agent nn-route` з явним
  `--model 'openai/gpt-6.2-sol#medium'`. Батько делегує обмежений
  research/read-only review профілю `nn-review-medium`; маршрут витрачає
  allowance ChatGPT. Якщо OpenAI також недоступний, повідом конкретний блокер.
- `/review-flash <обмежений diff або питання>` запускає `nn-review-flash`;
  `/design-hard <питання про конкретний контракт>` запускає `nn-review-high`.
  Обидві команди запускають фонову дочірню сесію, не змінюючи модель батька.
  Не приймай сам `sessionID` за результат: дочекайся сповіщення `<subagent>`.
- Після зміни конфігурації перечитай її через `/reload` у поточному TUI
  або `opencode reload` для керованого сервера. Перевір модель та variant
  нової сесії, а не лише ім'я агента. Для діагностики в Location: `opencode models`,
  `opencode debug agents`, `opencode debug config`, `opencode mcp list`.
  Переглянь локальні `.opencode` та глобальні перевизначення; не копіюй
  машинний конфіг і не публікуй сирі діагностичні виводи.

| Профіль | Модель | Призначення |
| --- | --- | --- |
| `nn-route`, `nn-work-flash`, `nn-review-flash` | `opencode/deepseek-v4.1-flash-free` (default) | Виконавець, обмежені правки, пошук/попереднє review відповідно |
| `nn-review-medium` | `openai/gpt-6.2-sol#medium` | Обмежений пошук/read-only review, коли Flash недоступний |
| `nn-work-medium` | `openai/gpt-6.2-sol#medium` | Локалізований збій launcher/harness або інтеграції |
| `nn-work-high`, `nn-review-high` | `openai/gpt-6.2-sol#high` | Високоризикова реалізація та незалежний розгляд |
| `nn-local-lookup` | `strata/qwen3.8-flash-next-iq3_xxs` | Лише desktop, короткий read-only lookup; поки вимкнений |

Пошук виконує `nn-review-flash`, а без Flash — `nn-review-medium`,
не батько чи worker. Порядок: доступний, налаштований і дозволений SearXNG
→ налаштований і дозволений Exa → `webfetch` відомого офіційного URL.
Передавай зовнішньому пошуку лише публічне питання. Якщо джерело недоступне,
не вигадуй URL. Коли SearXNG повернеться, збережи Exa як резерв і перевір
фактичний search tool у reviewer. Endpoint, credentials і bridge залишаються
машинними. Не розширюй дозволи reviewer для інших MCP-інструментів.

## Перевірка на desktop · 2026-11-19

- CLI штатно оновлено з v2.3.0 до v2.3.2 у тому самому npm prefix.
  Керований сервер залишено на v2.3.0, щоб не переривати живі сесії.
  `opencode reload` завершився з `0`; smoke-сесії виконані через
  `opencode run --standalone` на v2.3.2. Під час refinement керований
  сервер досі повідомив v2.3.0; його не перезапускали. Перевірка після
  reboot ще не виконана.
- Новий setup: `ses_e0a90eee1ffep3LowgRJdI0WmV`, built-in `build`,
  `openai/gpt-6.2-sol#high`; OpenAI має збережений OAuth, API key не
  додано. Setup навмисно лишився на `#high`, окремі батьківські smoke-сесії
  фактично мали `nn-route` / Flash `default`. Sol setup, medium та high
  smoke використали allowance ChatGPT; платної підміни не було.
- Опублікована schema з її зовнішнім `$ref` пройдена спільним конфігом і
  новими приватними фрагментами. У повному приватному конфігу схема
  відхиляє давнє значення deprecated `small_model`; чинний loader його
  приймає, поле не змінювали. Перевірено порядок effective permissions,
  наявність чотирьох команд і їхні agent/model references. Колізій для
  `/review-flash` та `/design-hard` не знайдено. `opencode models`,
  `opencode debug agents`, `opencode debug config`, `opencode mcp list`
  та `git diff --check` завершилися з `0`.
- Від базового `6af0d1180a20711ba7534ed2e2a3744e2b5525a9` нативний V2
  `subagent` викликав профілі без model override. У таблиці — metadata
  дочірніх сесій, які завершилися зі сповіщенням батькові; час `child`
  виміряно від створення до `idle`, `run` — повний час CLI.

| Дочірня сесія | Маршрут | Результат | Exit; child / run |
| --- | --- | --- | --- |
| `ses_e0a8b7337ffdKVyakkSOZqLrdh` | `nn-review-flash` / Flash `default` | `package.json:8` — `24.x`; `package.json:14` — `npm run build --workspaces` | `0`; 1.88 / 18.39 с |
| `ses_e0a8b37b4ffe3gNTEuaZGcPupf` | `nn-work-medium` / Sol `#medium` | `package.json:14` — той самий build script | `0`; 5.25 / 11.06 с |
| `ses_e0a8b0766ffejfdo9TaZpTbFt6` | `nn-work-high` / Sol `#high` | `package.json:14` — той самий build script | `0`; 4.41 / 11.76 с |
| `ses_e0a8a150cffe4bVyoscvC0xqUT` | `nn-review-flash` / Flash `default` | Exa повернув [OpenCode Tools](https://opencode.ai/docs/tools/); той самий офіційний URL успішно прочитано `webfetch` | `0`; 6.23 / 12.46 с |

Refinement від `6795faaa50f4be5a237d8be60a06ad3ba10ca7e3`:
schema, standalone loader (7 профілів), references і effective permissions
пройшли. Новий reviewer успадковує дозволи читання, пошуку й `webfetch`
без додаткових `allow`. У двох нових сценаріях використано v2.3.2 та
ChatGPT allowance; попередні smokes не повторювали.

| Сценарій | Батько | Дочірня сесія | Фактичний результат |
| --- | --- | --- | --- |
| Імітація недоступності Flash, без зміни provider | `ses_e0a612952ffeG1Wn8RtJD0yjfz` · `nn-route` / Sol `#medium` | `ses_e0a61128affe6QhM9F73Q3GpgE` · `nn-review-medium` / Sol `#medium` | Сповіщення про завершення; один `exa_web_search_exa` → один успішний `webfetch` знайденої [офіційної сторінки Commands](https://opencode.ai/docs/commands/). Flash не викликався. Exit `0`; child 9.72 с, CLI 22.14 с. |
| `/design-hard` через `session.command` на окремому локальному v2.3.2 | `ses_e0a5e8e64ffesoNhdQFhDBMeWY` · `nn-route` / Sol `#medium` до й після | `ses_e0a5e8c65ffeJ6lTXUaO65Nnsc` · `nn-review-high` / Sol `#high` | Дочірня сесія завершилась зі сповіщенням; один успішний `read` підтвердив `subagent: true` та child model override в `opencode.jsonc:132–137`. Dispatch і обидва `wait` — exit `0`; child 14.20 с, перевірка після dispatch 19.38 с. |

- **Permissions.** Worker не може викликати дітей або виконати звичайні
  `git commit`/`git push`; це розподіл ролей, не sandbox для shell. Review
  заборонено `edit`, `shell`, вкладену делегацію, browser та image generation.
  У review також вимкнено `execute`, бо його вбудовані операції із сесіями та
  worktree не всі мають окремі permission actions. Прямі tools зберігають
  власні обмеження; Code Mode інших cloud-профілів не вимикали. Під час
  першого smoke батько сам зробив пошук Exa й `webfetch`; після цього
  прямий Exa search заборонено виконавцю, workers та high reviewer.
  Окремий smoke підтвердив обидва виклики саме у Flash reviewer.
- **SearXNG.** У цьому Location на момент перевірки не було чинного запису
  SearXNG; bridge, URL і transport не вгадували. За додатковим дозволом
  Exa підключено лише в приватному конфігу desktop, як прямий MCP
  `exa_web_search_exa`. SearXNG search/direct availability ще не перевірені;
  якщо сервер налаштовано для Code Mode, при вимкненому `execute` очікується
  прямий tool, не виклик через `execute`. Перевірити це після відновлення.
- **Strata.** Чинний provider збережено. Bounded `/v1/models` повернув
  connection refused (`curl` exit `7`), тому wire ID і tool calling не
  підтверджено. Приватний `nn-local-lookup` створено з `disabled: true`,
  без зміни інших агентів. Локальних inference-запитів: `0`; розмір
  повного входу та час невідомі. Після відновлення перевір wire ID за
  `/v1/models` (за потреби зістав `modelID`, не змінюй catalog key).
  Для перевірки тимчасово увімкни профіль і зроби рівно один короткий
  read-only виклик; зафіксуй metadata, повний вхід за наявності, час
  і відсутність доступу до MCP. Якщо виклик завис, скасуй і підтвердь,
  що слот звільнився; не повторюй запит у зайнятий слот. Не залишай
  профіль увімкненим, якщо короткий lookup не проходить або не виграє у Flash.

На **ноутбуці** нічого не запускали. Потрібно перевірити CLI та runtime
version, ефективні project/global overrides і дозволи, schema/loader,
reload та реєстрацію команд, Flash parent і завершений Flash child,
smokes Sol `#medium` і `#high` через ChatGPT (включно з fallback і
`/design-hard`), і реальний SearXNG-пошук з reviewer або дозволений
Exa/офіційний `webfetch` fallback. Strata і `nn-local-lookup` на ноутбук
не встановлювати.
Ці перевірки не є продуктовими/browser/performance gates.

## Що підкрутити

- **Повільно:** порівняй чергу й prefill Strata та повний розмір входу,
  не лише текст задачі. Якщо локальний lookup не виграє, пропусти його.
  Звужуй уривки, використовуй Code Mode у cloud-профілях, де він
  дозволений, і не дублюй review. Перед повтором перевір залишкові
  фонові процеси тестів.
- **Велика витрата квоти:** перевір, що батько справді Flash, а не Sol
  `#high` із setup. Зберігай GPT‑6.2 caching fix і provider context caps.
  Скороти пакети для high; не змушуй сильного агента перечитувати весь
  чужий transcript. Не послаблюй correctness gates для інваріантів.
  Безкоштовний endpoint не гарантує доступності.
- **Повторні виправлення:** уточни конкретний oracle або контракт
  ownership; спрямуй повторювану задачу до medium чи high, а не дописуй
  великий system prompt.
- **Ненадійний tool:** один раз відтвори збій, збережи помилку й використай
  наявний еквівалентний CLI чи офіційне джерело. Обслуговування bridge —
  окрема задача.
- **Нова фаза:** лише після review і приймання P4 перечитай залежності
  P5; math/solver/analysis queue — high. Згодом numeric validation для
  статистики — high, обмежені UI/docs — medium або Flash.

Після зміни маршруту перевір одну репрезентативну обмежену задачу за тими
самими критеріями та runtime metadata. Запиши час і переробку; нульова
ціна в UI не доводить економії. Наведені smoke-часи не є бенчмарком.

## Офіційні джерела · 2026-11-19

- [Config і precedence](https://opencode.ai/docs/config/),
  [JSON Schema](https://opencode.ai/config.json),
  [agents](https://opencode.ai/docs/agents/) і [commands](https://opencode.ai/docs/commands/).
- [Models/variants](https://opencode.ai/docs/models/),
  [providers/ChatGPT](https://opencode.ai/docs/providers/),
  [безкоштовний каталог](https://opencode.ai/docs/console/models/) і
  [OpenAI models](https://developers.openai.com/api/docs/models).
- [Permissions](https://opencode.ai/docs/permissions/),
  [Tools і Code Mode](https://opencode.ai/docs/tools/),
  [MCP](https://opencode.ai/docs/mcp-servers/),
  [CLI](https://opencode.ai/docs/cli/commands/) і
  [changelog](https://opencode.ai/changelog?area=core).

Документація підтверджує синтаксис і підтримку можливостей, але не доступ
конкретного акаунта чи фактичну конфігурацію іншої машини.
