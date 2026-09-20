# Neural Network Lab

Навчальний інструмент для дослідження нейромереж і функцій активації.

**Статус:** створений каркас зі стартовою сторінкою. Редактор нейромереж і графічний калькулятор ще не реалізовані. План розбитий на окремі задачі для /goal; E0/R1–R5 завершено як дослідження, Braille-блокер лишається відкритим. E0.1: один прохід review та виправлень виконано; результат очікує окремого review користувача. Реалізація нових функцій лишається на паузі.
## Документація

- [REQUIREMENTS.md](REQUIREMENTS.md) — єдине основне місце вимог: вигляд і чотири поля, світла/темна теми, можливості калькулятора, редагування та візуалізація мережі, пресети, зв'язок із графіками, швидкодія й сценарії перевірки.
- [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) — задачі зі стабільними ID, потрібне читання, залежності, критерії приймання та покриття вимог.
- [E0_RESULTS.md](E0_RESULTS.md) — докази R1–R5 і команди відтворення. Дослідницький код у `experiments/e0/` не входить у штатний build і не є готовим продуктом; повтор для читання плану не потрібний.
- [Контекст проєкту](../../docs/PROJECT_CONTEXT.md) — аудиторія та навчальний задум.
- [AGENTS.md](../../AGENTS.md) — правила для агентів.
- [Промпт на планування](../../docs/prompts/neural-network-lab-plan.md) і [Linux-команди](../../docs/CODEX_START.md) — підготовка до роботи в Codex.

Точний frontend stack і позначені у специфікації варіанти UI ще не затверджені. Зміна цього README не означає реалізацію описаних можливостей.
## Запуск і розробка

У кореневому `.env`: `COURSE_TOOL=neural-network-lab`.

З кореня репозиторію:

```sh
npm ci
npm run build
npm start
```

Поточна збірка копіює `public/` у `dist/`. Коли з'явиться інтерфейс на TypeScript, власний build-скрипт цього workspace може збирати його в той самий `dist/`; спільний сервер змінювати не потрібно.

Загальні інструкції та розміщення на Heroku — у [README репозиторію](../../README.md).
## Вибіркові перевірки E0

Передумови: Node **24.x**, `npm ci` з кореня; для браузера — локальний Chrome/Chromium (типово `/opt/google/chrome/chrome`, інший шлях через `E0_CHROMIUM`). Команди нижче запускаються з кореня з `-w @courses-tools/neural-network-lab`.

| Команда `npm run … -w @courses-tools/neural-network-lab` | Обсяг і передумови |
| --- | --- |
| `e0:math`, `e0:analysis` | Незалежні математичні очікування, без браузера. |
| `e0:lifecycle` | Worker/RPC, черги, cleanup сервера/браузера й stalled download; підміни, без портів і зовнішньої мережі. |
| `e0:persistence:quick` | Round-trip і негативна валідація без великого заміру пам'яті. |
| `e0:build` | Окрема збірка стендів; потрібна перед усіма `e0:browser*`, `e0:lifecycle:browser`, `e0:portability`. |
| `e0:browser:core` | MathLive keyboard/реєстрація, parser/Worker, завантаження геометрії. |
| `e0:browser:plot`, `e0:browser:scheduling`, `e0:browser:accessibility` | Core та вибрана група; accessibility запускає лише потрібний Identity-frame, без stress-послідовності scheduling. |
| `e0:browser` | Усі попередні браузерні групи, включно з cancel/watchdog. |
| `e0:lifecycle:browser` | Негативні сценарії startup/error/messageerror, dispose й запізнілого імпорту в реальному браузері. |
| `e0:persistence` → `e0:portability` | Генерація малого/великого fixtures, потім переносність/ресурси/20 циклів; запускати за релевантної зміни. |
| `e0:prepare-mathcat` → `e0:braille` | Перша команда потребує мережі й перевіряє pinned SHA-256; друга працює з локальною копією, без повторного download. |

`E0_ARTIFACTS` задає каталог браузерних звітів та persistence-fixtures; рекомендовано **абсолютний шлях**, бо npm запускає script із workspace. Типово це `experiments/e0/artifacts/`. Для `e0:persistence` та `e0:portability` використовувати той самий каталог. Джерельна копія MathCAT лишається в `artifacts/mathcat-local/`; `e0:tactile` пише `artifacts/tactile.svg`. Python-проба `experiments/e0/braille-input.check.py` також враховує `E0_ARTIFACTS`, потребує системних Python/Liblouis **3.29.0** і перевіряє всі три текстові round-trip.

Браузерний harness обмежує запуск Chrome 15 секундами, сценарій — 90 секундами й закриває browser/server при відмові. Startup Worker — 5 секунд; RPC — 10 секунд; decode image — 5 секунд. Lane допускає щонайбільше два перезапуски за життя сесії. Це захист вузького стенда від зависань, не продуктові бюджети PERF.

[Результат E0.1](E0_RESULTS.md#review-e01) містить baseline, виправлення, фактичні перевірки та залишені межі.
