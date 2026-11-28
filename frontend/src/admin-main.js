/**
 * Точка входу адмін-панелі (admin.html).
 *
 * Порядок:
 *  1. Тема клубу (лише тут, не на клієнтській сторінці).
 *  2. Telegram-оточення (потрібне для initData).
 *  3. Форма входу за паролем → лише після успіху завантажується адмінка.
 *
 * Так «просто відкрити admin.html» недостатньо для доступу: без пароля й
 * перевіреного Telegram ID панель навіть не завантажується.
 */

import { initTelegramApp } from "./telegram.js";
import { applyClubThemeWhenReady } from "./club.js";
import { mountAdmin } from "./admin-login-gate.js";

applyClubThemeWhenReady();
initTelegramApp({ showBackButton: () => true });
mountAdmin();