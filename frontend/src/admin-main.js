/**
 * Точка входу адмін-панелі (admin.html).
 *
 * Telegram-оточення тут потрібне для того, щоб отримати initData для авторизації;
 * кнопка "Назад" показується завжди — сторінка одна, і з неї повертаються в бот.
 */

import { initTelegramApp } from "./telegram.js";
import "./admin-app.js";

initTelegramApp({ showBackButton: () => true });
