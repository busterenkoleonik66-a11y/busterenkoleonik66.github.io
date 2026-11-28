/**
 * Точка входу адмін-панелі (admin.html).
 *
 * Telegram-оточення тут потрібне для того, щоб отримати initData для авторизації;
 * кнопка "Назад" показується завжди — сторінка одна, і з неї повертаються в бот.
 */

import { initTelegramApp } from "./telegram.js";
// Тема клубу (CSS + клас на <html>) — ЛИШЕ для адмін-панелі. Сторінка
// застосунку (index.html) цей модуль не підключає, щоб не втручатись у
// початковий дизайн.
import { applyClubThemeWhenReady } from "./club.js";
import "./admin-app.js";

applyClubThemeWhenReady();
initTelegramApp({ showBackButton: () => true });
