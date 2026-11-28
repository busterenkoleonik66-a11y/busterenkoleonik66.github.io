/**
 * Точка запуску застосунку.
 *
 * Порядок КРИТИЧНИЙ:
 *   1. авторизація Telegram → сесія Appwrite → РЕАЛЬНІ дані клубу в localStorage;
 *   2. і лише потім завантажуємо UI-бандл (`app.js`).
 *
 * Чому саме так: бандл читає стан (`cybersfera:v1`) один раз під час старту.
 * Якщо запустити його паралельно з авторизацією, він читає порожній/старий
 * стан і бере СВОЇ вбудовані демо-бронювання — тоді карта показує фальшиво
 * зайняті місця. Тепер бандл стартує вже з реальними даними.
 *
 * Якщо мережа не відповіла — не блокуємо застосунок: через таймаут
 * запускаємо UI, а міст (`booking-bridge`) підтягне зайнятість із сервера.
 */

import { bootstrapOnce } from "./appwrite-bootstrap.js";

const UI_FALLBACK_MS = 6000;

/** Готує дані, потім запускає UI. */
async function start() {
  try {
    await Promise.race([
      bootstrapOnce,
      new Promise((resolve) => setTimeout(resolve, UI_FALLBACK_MS)),
    ]);
  } catch (error) {
    console.warn("[Cybersfera] bootstrap перед UI не вдався:", error?.message ?? error);
  }

  await import("../app.js");
}

start();