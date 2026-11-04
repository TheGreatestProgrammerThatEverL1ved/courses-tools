# Комплексний C1 у продовженні P3

C1 охоплює calculator + network + file і залишкову навігацію. Він виконується в тому самому goal після виправлення LAN-readiness і перевірки критичних контрактів; автоматизація агента не є фізичним прийманням. Загальна практика — [MANUAL_TESTING](../../../docs/MANUAL_TESTING.md), прогалини навігації — у [README](../README.md#physical-navigation-e29i). Старі успішні фізичні записи не повторюються через розширення сценарію.

З кореня worktree P3, Node 24.x:

```sh
NNLAB_PHYSICAL_HOST=0.0.0.0 NNLAB_PHYSICAL_SCENE=c1 npm run manual -w @courses-tools/neural-network-lab
```

Агент перевіряє фактичну адресу LAN перед передачею користувачу (поточна адреса й SHA будуть зафіксовані після runtime checkpoint commit). `0.0.0.0` — bind address, не адреса для відкриття на пристрої. Калькулятор/мережа й файл без media підтримують звичайний HTTP/LAN. Для PNG-resource hashing потрібні localhost/HTTPS; відсутність API дає capability-помилку без заміни роботи; image placement UI ще не реалізовано. Сервер не зберігає демонстрації: `.nnlab.json` завантажується браузером, recorder report — окремий запис приймання.

Підготовлена сцена автоматично відкривається тим самим file input/Worker/import, що й звичайний файл. Копія — [c1-demonstration.nnlab.json](../test/fixtures/persistence/c1-demonstration.nnlab.json), завантаження з harness — `/c1.nnlab.json`. Вона містить приховане a=2, f(t)=a·t, криву f(x)+1, точку A=(2,4), 2×2 мережу зі slice x1 та fixed x2=1. Для initial inputs (2,1): h=(3,1), y=(6,3); уздовж зрізу y1=3x, y2=3. Незалежні числа перевірено до фізичного сеансу. Користувач може вільно змінити сцену або відкрити власну до Start; recorder не підмінює підготовлену роботу.

Перед фізичним записом runtime/harness має логічний commit; report `build` повинен збігатися з SHA фактичної збірки. Це checkpoint того самого goal, не проміжне review.

Один сеанс на фактично обране середовище: **mouse/trackpad разом** як desktop-група; touchscreen окремо. Перед записом можна підготувати свою сцену або імпортувати демонстрацію. Recorder збереже її, не підмінюючи готовий calculator/network приклад службовою точкою. Вкажіть виконавця/пристрій, оберіть 2/5/10 хвилин і почніть один запис.

Вільні теми огляду, у зручному порядку:

- Кілька формул зі спільною змінною, прихована залежність, style/labels та calculator slider; звичайне редагування й відновлення.
- Мережа, входи, точні weights/biases та slider, активації, вибір нейрона/ребра, linked z/h/y й незалежна копія; одновхідна крива або зрозумілий багатовхідний зріз.
- Назва й export одним файлом, відкриття та подальше редагування, dirty-dialog із export/replace/cancel. Завантаження поточного файла не повинно саме замінити роботу.
- Undo/Redo, скасування або переривання дії, звичайне поєднання панелей/інспектора/сторінки; pan/zoom/lock та жести вашого пристрою. Залишкові touchscreen/outside/preview теми можна описати в тих самих спостереженнях.

Зупиніть запис, позначте спробовані теми, коротко опишіть зручність і відхилення та один раз збережіть report. Збережіть також підготовлений `.nnlab.json`, якщо він потрібний для відтворення спостереження. Filename і загальний відгук — достатній результат сеансу; немає черги окремих JSON-вправ.

Recorder залишається test-only. Він містить початкову/фінальну canonical демонстрацію без Blob bytes, metadata ресурсів, selection/workspace, bounded selected source, network shape/inputs/selected parameter і rendered outputs разом із versions, input events та geometry endpoints. Це не покадровий доказ усієї geometry. Додатковий `canonical` trace містить повні JSON даних calculator/network/styles/initialization/work/resources metadata, дедупліковані без viewport/selection/workspace (вони є в states). Він відділяє однаковий content у різних epochs; input/change містять bounded value/filename. Limits: 60 000 events, 60 000 states, canonical до 4000 entries / 8 388 608 UTF-16 units (16 MiB retained text) та HTTP body 128 MiB; переповнення/активний жест дають явний incomplete. Report зберігається у попередньому постійному каталозі поза Git; token видаляється перед записом. C1 не підтверджує інший фізичний комп'ютер E11.2, screen reader/Braille або глобальний PERF/O-04.

## Перший комплексний desktop-запис

Фізичний Mouse/G502 Hero на checkpoint `9876c39` отримано: `1793780274736-b2453c94.json`, 300 с, без dropped. [Аналіз і точні межі доказів](P3_RESULTS.md#фізичний-c1-mouse-04112026-checkpoint-9876c39) підтверджують початкові/кінцеві числа, завершені viewport/parameter транзакції й логічний export/import. Користувач позначив calculator/network/file, parameters/bindings і navigation; history/lock та device gestures не позначені. Touchscreen цим записом не перевірявся.

Користувач повідомив, що перевантажений UI заважає нормальному тестуванню. **Це блокер придатності C1**, а не приймання або дрібний deferred пункт. Поточна робота охоплює компактні рядки з додатковими діями в меню, єдину згортану архітектуру зі створенням, згортання решти мережевих розділів, масштаб великих схем і посібник. Після перевірених правок потрібний один вільний комплексний сеанс оновленої взаємодії; він доповнює збережені докази й не є чергою атомізованих повторів.

Користувач уточнив, що масштабування означає інтерактивні wheel zoom-in/zoom-out та mouse pan, як на графіку; одного вписування недостатньо. Touchscreen доступний, тому після перевірених змін потрібні окремі desktop і touchscreen комплексні записи. Камера схеми має власні жести й не підміняє viewport графіка.
