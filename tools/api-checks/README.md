# Перевірки POST /api/orders (milushi-garden)

Пакет скриптів, якими під час рев'ю перевірявся обробник `api/orders.ts` з підміненим Telegram.

- Гілка: `feat/minimal-cart-and-viber-checkout` (Draft PR #19)
- Базовий коміт: `264b3ecb028b0d948b2dd1f18c7b880ce0599049`
- База порівняння: `main` @ `caccc7b5ace8374ea8463a00e947d36928156fd0`

Пакет нічого не змінює в репозиторії: обробник компілюється у тимчасовий каталог ОС, справжній Telegram, Redis і Vercel не викликаються (глобальний `fetch` підміняється, будь-який інший мережевий виклик обриває тест).

## Вміст

| Файл | Призначення |
| --- | --- |
| `scenarios.mjs` | 21 сценарій (A1–A13, B1–B4, C1–C3, D1): вхідні дані, очікуваний результат, зафіксований результат на базовому SHA |
| `harness.mjs` | Підміна `req`/`res` і Telegram (режими `ok`, `slow`, `http429`, `deliver_then_timeout`) |
| `build.mjs` | Компіляція `api/orders.ts` разом із `src/data` і `src/types` у тимчасовий каталог |
| `runner.mjs` | Запуск одного сценарію в окремому екземплярі модуля (власний стан дублів) |
| `run-checks.mjs` | CLI з таблицею результатів, JSON і Markdown-звітом |
| `orders.api.test.mjs` | Ті самі сценарії як тести `node:test` для інтеграції в автотести проєкту |
| `SCENARIOS.md` | Повний перелік сценаріїв: вхідні дані, очікуваний і фактичний результат |
| `results-264b3ec.json` | Машинозчитуваний результат прогону на базовому SHA |

## Залежності

Нових npm-пакетів не потрібно.

| Що | Версія | Примітка |
| --- | --- | --- |
| Node.js | 22 або новіша (перевірено на 22.23.5) | Потрібні вбудовані `node:test`, глобальні `fetch`, `Response`, `DOMException`, `AbortSignal.timeout` |
| TypeScript (`tsc`) | з `devDependencies` проєкту, `~7.0.2` (перевірено на 7.0.2) | Береться з `node_modules/.bin/tsc` проєкту, інакше з `PATH` |
| `@types/node` | з `devDependencies` проєкту, `^24.19.2` | Типи для компіляції `api/orders.ts`. Під час рев'ю використано `26.6.3`, на результат це не вплинуло |
| `git` | будь-яка | Лише для звірки SHA, необов'язково |

Перед запуском у проєкті має бути виконано `npm ci`.

## Локальний запуск

Скопіюйте каталог у проєкт, наприклад у `tools/api-checks/`, або запускайте з будь-якого місця, вказавши корінь проєкту.

```bash
# 1. Повна таблиця: фактичний результат проти бажаного (специфікації).
#    Код виходу 1, поки в обробнику є дефекти з рев'ю.
node tools/api-checks/run-checks.mjs --repo .

# 2. Звірка з baseline: чи відтворюється поведінка, зафіксована на SHA 264b3ec.
#    Код виходу 0, якщо збігається все. Корисно, щоб переконатися, що середовище налаштоване правильно.
node tools/api-checks/run-checks.mjs --repo . --baseline

# 3. Окремі сценарії, звіти у файли, список сценаріїв
node tools/api-checks/run-checks.mjs --repo . --only B3,B4
node tools/api-checks/run-checks.mjs --repo . --json results.json --md SCENARIOS.md
node tools/api-checks/run-checks.mjs --list

# 4. Як тести node:test (без нових залежностей)
REPO=. node --test tools/api-checks/orders.api.test.mjs
REPO=. STRICT=1 node --test tools/api-checks/orders.api.test.mjs
```

Змінні середовища, потрібні лише в нестандартних налаштуваннях:

- `TSC` — шлях до `tsc`, якщо його немає ні в `node_modules/.bin`, ні в `PATH`.
- `TYPE_ROOTS` — каталоги з типами (через `:`), якщо `@types/node` лежить не в `<repo>/node_modules/@types`.

## Як читати результат

Кожен сценарій має два незалежні прапорці:

- **Відповідає очікуванню** — фактична поведінка збігається з бажаною. На SHA `264b3ec` це 4 з 21 сценарію (A5, A12, B1, B2); решта — підтверджені дефекти й ризики зі звіту рев'ю, їхні ID вказано в колонці «Дефект».
- **Збігається з baseline** — прогін відтворює поведінку, яку я зафіксував на SHA `264b3ec`. На цьому SHA має бути 21 з 21. Якщо після виправлень це число падає, це очікувано: оновіть `baseline` і `observed` у `scenarios.mjs`, а сценарій перенесіть у «відповідає очікуванню».

## Інтеграція в автотести проєкту

1. У `orders.api.test.mjs` сценарії з відомим дефектом позначені як `todo`: вони видно у звіті, але не валять CI. Це дозволяє підключити пакет у CI негайно.
2. Після виправлення дефекту приберіть його ID з поля `defect` у `scenarios.mjs` (або запускайте з `STRICT=1`), тоді сценарій стане звичайним тестом-захистом від регресії.
3. Якщо проєкт перейде на Vitest, `scenarios.mjs` і `harness.mjs` переносяться без змін: у кожному сценарії лише `run`, `expect` і `observed`, які не залежать від тестового фреймворку. Потрібно переписати лише тонку обгортку `orders.api.test.mjs`.
4. Для CI додайте крок після `npm ci`: `REPO=. node --test tools/api-checks/orders.api.test.mjs`.

## Обмеження

## Безпечний запуск і Windows PowerShell

- Компілятор запускається як `process.execPath <repo>/node_modules/typescript/bin/tsc`, без shell і без Windows-специфічного `.cmd`. Змінна `TSC` підтримується лише як шлях до JavaScript-файлу CLI TypeScript (`bin/tsc`), а не як довільна shell-команда.
- Якщо `TYPE_ROOTS` потрібна для нестандартної інсталяції, перелічуйте каталоги через системний роздільник: `;` у Windows і `:` у Linux/macOS. Стандартний `<repo>/node_modules/@types` не розділяється.
- Помилки TypeScript зупиняють прогін до імпорту обробника (`noEmitOnError: true`); тимчасовий каталог після цього все одно прибирається.
- Мок `fetch` встановлюється до імпорту обробника та відхиляє всі URL, крім тестового Telegram API. Тест змінює лише фіктивні `TELEGRAM_BOT_TOKEN` і `TELEGRAM_CHAT_ID` та відновлює попередні значення після сценарію.
- У `node:test` відомий дефект залишається `todo`, але окремий звичайний тест спершу перевіряє виконання сценарію в harness. Отже, помилки компіляції, імпорту, моку або runtime не можуть бути приховані `todo`.

У Windows PowerShell, з кореня репозиторію, використовуйте:

```powershell
node .\tools\api-checks\run-checks.mjs --repo . --baseline
node .\tools\api-checks\run-checks.mjs --repo . --only B3,B4
$env:REPO = (Get-Location).Path
node --test .\tools\api-checks\orders.api.test.mjs
$env:STRICT = '1'
node --test .\tools\api-checks\orders.api.test.mjs
Remove-Item Env:REPO -ErrorAction SilentlyContinue
Remove-Item Env:STRICT -ErrorAction SilentlyContinue
```

- Перевіряється обробник `api/orders.ts`, а не розгорнутий сервіс. Розбір `req.body` на Vercel, резолв імпортів `../src/data/products.js` у збірці функції, `maxDuration` і реальні ліміти Telegram не охоплено.
- Redis у гілці не підключений до обробника, тому сценаріїв для нього немає. Після підключення додайте сценарії з рекомендацій T3 і T4 зі звіту.
- Сценарій C1 надсилає 200 запитів у підміну Telegram, а не в справжній.
- Сценарії A1, A2 і D1 імітують розбір тіла зі стріму (`req.body` відсутнє). На Vercel тіло зазвичай уже розібране платформою, тому D1 проявиться лише поза нею.
