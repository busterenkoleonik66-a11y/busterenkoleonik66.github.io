# Cybersfera.if — Telegram Mini App

Сайт: **https://busterenkoleonik66-a11y.github.io/busterenkoleonik66.github.io/**

## Структура репозиторію

| Шлях | Що це |
| --- | --- |
| `/` (корінь) | **Задеплоєний сайт** — те, що відкривається за посиланням вище |
| `/admin.html` | Адмін-панель |
| `/admin/` | Аліас: редірект на `admin.html` (посилання бота веде на `/admin`) |
| `/mock-monobank.html` | **Тестова** сторінка оплати (не Production) |
| `/assets/` | Зібрані JS/CSS з хешами |
| `/frontend/` | Вихідники проєкту (Vite + `src/`), з яких збирається сайт |

Корінь містить саме збірку, бо GitHub Pages віддає сайт із гілки `main`.
Вихідники лежать у `frontend/` — з них CI перевіряє й перезбирає проєкт.

## Як оновити сайт

```bash
cd frontend
npm ci
npm run check     # 85+ статичних перевірок
npm run build     # → frontend/dist
npm run smoke     # перевірка збірки по HTTP
```

Потім зкопіювати вміст `frontend/dist/` у корінь репозиторію (замінивши
`index.html`, `admin.html`, `mock-monobank.html`, `admin/`, `assets/`) і закомітити.

## CI

`.github/workflows/ci.yml` на кожен push/PR у `main`:
`npm ci → npm run check → npm run build → npm run smoke`.

Workflow **не деплоїть** — деплой відбувається автоматично з гілки `main`,
тому зміна налаштувань Pages не потрібна й сайт не ламається.

## Backend

Appwrite (окремий проєкт, не в цьому репозиторії): функції `api` і `admin-api`,
база `cybersfera`. Секрети (Bot Token, API key) зберігаються **лише** в
Appwrite Function Variables і ніколи не потрапляють у цей репозиторій.

Деталі розгортання, перенесення на інший GitHub/Appwrite і схема бази —
у `frontend/docs/` та в проєкті бекенду (`DEPLOYMENT.md`, `DATABASE_SCHEMA.md`).