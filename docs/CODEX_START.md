# Початок роботи з Codex на Linux

Ці команди готують локальний репозиторій і запускають [промпт на планування](prompts/neural-network-lab-plan.md). Вони не запускають реалізацію Neural Network Lab. Функції застосунку поки описані у вимогах; поточний сайт є каркасом.
## Передумови

Потрібні Git, Node.js **24.x** із npm та Codex CLI. Для запропонованого способу авторизації приватного репозиторію також потрібен [GitHub CLI](https://cli.github.com/). Якщо Git уже має доступ до репозиторію через HTTPS, повторна авторизація не потрібна.

Перевір версії у своєму терміналі:

```bash
git --version
node --version
npm --version
gh --version
codex --version
```

Якщо користуєшся вже встановленим `nvm`, потрібну версію Node можна вибрати так:

```bash
nvm install 24
nvm use 24
```

Інші способи встановлення Node — на [офіційній сторінці Node.js](https://nodejs.org/en/download). Якщо Codex CLI ще немає, офіційний інсталятор для Linux:

```bash
curl -fsSL https://chatgpt.com/codex/install.sh | sh
```

Після встановлення виконай підказки інсталятора щодо `PATH` або відкрий новий термінал, потім перевір `codex --version`. Інструкція встановлення — в [OpenAI Docs](https://learn.chatgpt.com/docs/codex/cli).
## Авторизація й клонування

Для доступу до приватного репозиторію через GitHub CLI:

```bash
gh auth login --hostname github.com --git-protocol https --web
gh auth setup-git --hostname github.com
```

Заверши вхід у браузері під обліковим записом із доступом до `courses-tools`. Друга команда налаштовує Git використовувати цю авторизацію для `github.com`. Довідка: [вхід](https://cli.github.com/manual/gh_auth_login), [налаштування Git](https://cli.github.com/manual/gh_auth_setup-git).

У директорії, де хочеш розмістити нову копію проєкту, виконай послідовно. Після помилки виправ її перед наступною командою:

```bash
git clone https://github.com/TheGreatestProgrammerThatEverL1ved/courses-tools.git
cd courses-tools
git switch -c plan/neural-network-lab
npm ci
cp .env.example .env
npm run build
npm test
```

Блок призначений для нового клонування. Якщо копія вже існує, перейди в неї, перевір `git status` і використовуй свою робочу гілку; не перезаписуй наявний `.env`. Загальні інструкції запуску — у [README](../README.md).
## Запуск планування

При першому використанні Codex авторизуйся:

```bash
codex login
```

Із кореня репозиторію передай весь підготовлений промпт одним аргументом:

```bash
codex --search "$(cat docs/prompts/neural-network-lab-plan.md)"
```

`--search` дозволяє перевірити актуальні можливості бібліотек через вебпошук. Команда запускає інтерактивний Codex, а промпт доручає підготувати лише план у `tools/neural-network-lab/IMPLEMENTATION_PLAN.md` та зупинитися. Межі запису задаються промптом; команда не вмикає окремий системний Plan mode і не змінює твої налаштування дозволів. У режимі лише читання промпт передбачає повний план у відповіді. Синтаксис CLI та входу — в [OpenAI Docs](https://learn.chatgpt.com/docs/developer-commands?surface=cli).

Для перегляду створеного файлу в іншому терміналі з кореня репозиторію:

```bash
less tools/neural-network-lab/IMPLEMENTATION_PLAN.md
git status --short
```

Після обговорення плану реалізація починається окремим дорученням. Сам цей запуск її не замовляє.
## Перегляд поточного каркаса

За потреби, в іншому терміналі з кореня репозиторію:

```bash
npm start
```

Відкрий [localhost:3000](http://localhost:3000). Завершення сервера — `Ctrl+C`.
