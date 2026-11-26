# Як подивитися Mini App у Telegram

Застосунок — статичний сайт (теки `dist/` після `npm run build`). Telegram
відкриває його у своєму webview за HTTPS-посиланням, тож потрібен публічний URL.
Є два способи: швидкий тунель (для тесту тут і зараз) і GitHub Pages (постійно).

## 1. Швидкий тест: тунель (5 хвилин)

```powershell
# 1) зібрати та підняти локальний сервер
npm run build
npm run preview                     # http://localhost:4173

# 2) в іншому вікні — публічне HTTPS-посилання
cloudflared tunnel --url http://localhost:4173
```

`cloudflared` надрукує адресу виду
`https://<випадкові-слова>.trycloudflare.com` — це і є посилання для Telegram.

**Якщо Cloudflare недоступний** (буває: `failed to request quick Tunnel`),
є альтернатива через SSH — вона дає чисте посилання без проміжних сторінок:

```powershell
ssh -T -R 80:localhost:4173 nokey@localhost.run
# → https://<випадковий-ідентификатор>.app.lhr.life tunneled with tls termination
```

Флаг `-T` обов'язковий: без нього сервіс малює QR-код у псевдотерміналі й
адреса не потрапляє в лог.

Що важливо знати:

- тунель живе, поки запущені **обидва** процеси (`тунель` і `vite preview`);
  закрив вікно — посилання померло;
- адреса змінюється при кожному запуску (у `localhost.run` ще й «ротується»
  періодично — це нормально для безкоштовного тарифу);
- `vite.config.js` уже дозволяє домени тунелів (`allowedHosts`), інакше Vite
  відповідає `403 Blocked request`. Свій домен можна додати змінною оточення
  `ALLOWED_HOSTS` (через кому) або прямо у `vite.config.js`.

## 2. Підключити до бота (щоб був справжній Mini App)

Telegram передає застосунку `initData` лише тоді, коли він відкритий **як Mini App
із бота**, а не як звичайне посилання у браузері.

1. Відкрий [@BotFather](https://t.me/BotFather) → `/mybots` → свій бот.
2. `Bot Settings` → `Menu Button` → `Configure menu button` → надішли HTTPS-URL
   (для тесту — адресу тунелю).
3. Відкрий бота в Telegram і натисни кнопку меню — застосунок запуститься як
   Mini App, з `initData`, авторизацією та реальними даними.

Альтернатива без меню: у BotFather `/newapp` — створити Mini App і отримати
посилання `t.me/<bot>/<app>`.

Поки бекенд не підключений (`VITE_APPWRITE_PROJECT_ID` порожній), застосунок
навмисно працює в **демо-режимі**: показує демо-бронювання й зберігає зміни
локально, у `localStorage`. Це нормально для перевірки дизайну й логіки.

## 3. Постійний деплой: GitHub Pages

Репозиторій уже містить `.github/workflows/deploy.yml`:

`npm ci` → `npm run check` → `npm run build` → `npm run smoke` → artifact `dist/`.

Що зробити один раз у GitHub:

1. `Settings → Pages → Build and deployment → Source: GitHub Actions`.
2. `Settings → Secrets and variables → Actions`: додати
   `VITE_APPWRITE_ENDPOINT` і `VITE_APPWRITE_PROJECT_ID`.
3. Запушити в `main` — workflow збере сайт і задеплоїть його.

Адреса буде `https://<user>.github.io/<repo>/` (або `https://<user>.github.io/`,
якщо репозиторій називається `<user>.github.io`). Обидва варіанти працюють:
`base: "./"`, тега `<base href>` у HTML немає.

Цю адресу потім вписуєш у BotFather (крок 2 вище) — і Mini App стає постійним.

## Чому не можна просто відкрити `index.html` файлом

Застосунок — ES-модулі: браузер не дасть завантажити їх із `file://`. Потрібен
HTTP-сервер (`npm run dev` або `npm run preview`).