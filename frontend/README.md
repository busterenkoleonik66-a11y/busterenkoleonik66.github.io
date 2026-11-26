# Cybersfera.if — Telegram Mini App

Фронтенд центру кібер-розваг у Івано-Франківську: Mini App із бронюванням місць
(ПК, VIP, racing, PS5, VR, lounge), бонусами, профілем, сторінкою оплати та
окремою адмін-панеллю.

## Що тут є

| Частина | Що це | Редагується |
| --- | --- | --- |
| `app.js` | **UI застосунку** — зібраний бандл (React + TanStack + Tailwind, ~1 МБ). Це і є той дизайн, який видно на екрані. | ❌ Артефакт: початкового `src/*.tsx` у проєкті немає |
| `app.css` | Стилі цього бандла (Tailwind-збірка) | ❌ Артефакт |
| `styles-BnU6PLaf.css` | CSS, який бандл підтягує сам (`new URL(...)`) | ❌ Технічний файл |
| `src/*.js` | Дані, авторизація Appwrite, Telegram, утиліти, адмінка | ✅ Так |
| `styles/admin.css`, `styles/mock-monobank.css` | Стилі адмінки та mock-оплати | ✅ Так |
| `*.html` | Три сторінки-оболонки (головна, адмінка, mock-оплата) | ✅ Так |

Тобто: **дизайн малює готовий бандл**, а власний код готує для нього дані
(авторизація Telegram → сесія Appwrite → `localStorage`) і реалізує адмінку.

> Редагований React-UI, який робився як заміна бандла, з проєкту прибрано
> (він не пройшов по дизайну). Його вихідники збережено поза проєктом:
> `..\cybersfera-react-ui-2026-11-24\` на Робочому столі. Якщо колись знадобиться
> — його можна повернути як окрему сторінку.

## Структура

```
index.html               Mini App: bootstrap + app.js + app.css
admin.html               адмін-панель (10 вкладок)
mock-monobank.html       тестова сторінка оплати (Фаза 4)

app.js                   зібраний UI-бандл (не редагувати)
app.css                  стилі бандла (не редагувати)
styles-BnU6PLaf.css      додатковий CSS бандла (DOM-довантаження)

src/
  appwrite-client.js     Appwrite: сесія, TablesDB, виклик Functions
  appwrite-bootstrap.js  авторизація, завантаження даних, запис у localStorage
  bundle-state.js        перетворення даних БД → стан, який читає UI
  telegram.js            ініціалізація Telegram WebApp (адмінка, mock-оплата)
  config.js              публічна конфігурація + ключ стану
  format.js / dom.js     утиліти (гроші/дати, DOM-хелпер для адмінки)
  admin-app.js           адмін-панель
  admin-main.js          точка входу адмінки
  mock-monobank.js       логіка mock-оплати

styles/                  admin.css, mock-monobank.css
scripts/check.mjs        статичні перевірки (npm run check)
scripts/smoke.mjs        перевірка зібраної збірки по HTTP (npm run smoke)
docs/TELEGRAM.md         як відкрити Mini App у Telegram і задеплоїти
docs/AUDIT.md            звіт аудиту: знайдені помилки та що зроблено
```

## Команди

```bash
npm install          # один раз
npm run dev          # дев-сервер (http://localhost:4173)
npm run build        # збірка в dist/
npm run preview      # подивитись збірку
npm run check        # статичні перевірки (без мережі)
npm run smoke        # перевірка dist/ по HTTP (після build)
```

`npm run check` перевіряє синтаксис модулів, наявність локальних посилань,
**контракт із UI-бандлом**, перетворення даних, відсутність `innerHTML` і
inline-обробників, відсутність секретів та мертвих експортів.
`npm run smoke` піднімає статичний сервер над `dist/` і перевіряє, що кожен
ассет віддається з кодом 200.

## Змінні оточення

Скопіюй `.env.example` → `.env`. Використовуються лише публічні змінні:

- `VITE_APPWRITE_ENDPOINT` — endpoint Appwrite (типово `https://fra.cloud.appwrite.io/v1`)
- `VITE_APPWRITE_PROJECT_ID` — ID проєкту

Якщо `VITE_APPWRITE_PROJECT_ID` порожній, застосунок працює в **демо-режимі**:
без авторизації, з демо-даними, зашитими в бандл.

## Як влаштований запуск

1. `index.html` підключає `src/appwrite-bootstrap.js` (модуль) і `app.js` (UI).
2. Bootstrap обмінює Telegram `initData` на сесію Appwrite (функція
   `auth-telegram`), створює сесію, завантажує категорії та бронювання
   користувача, перетворює їх (`src/bundle-state.js`) і пише в `localStorage`
   під ключем `cybersfera:v1`.
3. UI читає цей стан. Якщо мережі/даних немає — показуються демо-дані з бандла.

Через те, що `app.js` — це готовий бандл, він читає `localStorage` у момент
монтування. Якщо bootstrap не встиг записати дані (повільна мережа), до
перезавантаження сторінки видно демо-бронювання. Це поведінка оригіналу.

## Контракт стану (не ламати!)

Ключ `localStorage["cybersfera:v1"]`:

```js
{
  bookings: [{
    id, code, player, phone,
    zone,        // "standard" | "vip" | "racing" | "ps5" | "vr" | "lounge"
    seats: [],   // ["S01", "V03"]
    date,        // "YYYY-MM-DD"
    time,        // "HH:00"
    hours,       // number
    total,       // ГРИВНІ (не копійки!)
    status,      // "pending" | "confirmed" | "declined" | "done"
    createdAt,   // ms epoch
    freeHour?,   // boolean → "+1 безкоштовно" в UI
    note?
  }],
  bonus,         // ГРИВНІ
  nick,
  redemptions,   // історія обміну бонусів
  joined
}
```

`src/bundle-state.js` перетворює `active`/`completed`/`cancelled` з БД
у `confirmed`/`done`/`declined`, а копійки — у гривні. `npm run check`
звіряє ці довідники з тим, що реально зашито в `app.js`.

## Деплой і тест у Telegram

Детально — у [docs/TELEGRAM.md](docs/TELEGRAM.md). Коротко:

```bash
npm run build && npm run preview
cloudflared tunnel --url http://localhost:4173          # або
ssh -T -R 80:localhost:4173 nokey@localhost.run         # якщо Cloudflare недоступний
```

Отримане HTTPS-посилання — у BotFather (`Bot Settings → Menu Button`), і
застосунок відкриється в Telegram як Mini App з `initData`.

Постійний деплой: GitHub Actions (`.github/workflows/deploy.yml`) виконує
`npm ci → check → build → smoke` і публікує `dist/` на GitHub Pages.
`base: "./"` у Vite і відсутність `<base href>` у HTML означають, що збірка
працює і на `<user>.github.io`, і на `<user>.github.io/<repo>/`.

## Адмін-панель

`admin.html` — окрема сторінка. Авторизація: наявна сесія Appwrite або обмін
Telegram `initData`. Усі дії йдуть через Appwrite Function `admin-api` з
дискримінатором `action`.

## Відомі обмеження

- **UI не редагується**: `app.js` — мініфікований артефакт без джерел. Будь-які
  зміни дизайну потребують оригінального проєкту Lovable й перезбирання бандла.
- Бандл сам вставляє `<link rel="icon" href="/favicon.ico">` — на підшляху це
  дає 404 (іконка у вкладці береться з `<link rel="icon">` у HTML).
- Роутер бандла працює в пам'яті, тому посилання-`<a>` мають `href="/booking"`:
  внутрішня навігація працює, а відкриття в новій вкладці дасть 404.
- Бекенд-контракти (`action` для `admin-api`, поля рядків) перевірені лише
  статично: для наскрізної перевірки потрібен реальний проєкт Appwrite.

## Безпека

- У репозиторії немає ключів: `run.ps1` та `payload.json` містили відкритий
  **NVIDIA API-ключ** і були видалені. Ключ треба **відкликати** в кабінеті
  NVIDIA — видалення файлу не робить його недійсним.
- `npm run check` сканує текст репозиторію на типові формати ключів.
- У власному коді немає `innerHTML`: дані вставляються через DOM-API.