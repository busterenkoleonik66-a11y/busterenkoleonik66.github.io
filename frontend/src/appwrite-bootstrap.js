/**
 * Bootstrap застосунку (підключається з index.html перед app.js):
 * авторизація Telegram → сесія Appwrite → реальні дані → localStorage.
 *
 * Логіка перетворення даних живе в `bundle-state.js` — її перевіряє `npm run check`.
 */

import { BUNDLE_STATE_KEY, checkConfig } from "./config.js";
import { getClubId } from "./club-id.js";
import {
  authTelegram,
  createSessionFromToken,
  deleteCurrentSession,
  getCurrentUser,
  listCategories,
  listMyBookings,
} from "./appwrite-client.js";
import { buildBundleState } from "./bundle-state.js";
import { installBookingBridge } from "./booking-bridge.js";

// Оригінальний бандл не звертається до API, тому його «Підтвердити» показувало
// успіх без бронювання на сервері. Перехоплюємо цю кнопку й ведемо у справжній
// потік. Дизайн не змінюється — підмінюється лише дія кнопки.
installBookingBridge();

/** Скільки чекати на мережу, перш ніж стартувати на демо-даних. */
const BOOTSTRAP_TIMEOUT_MS = 8000;

/* ========== Вхідні параметри ========== */

function queryParam(name) {
  return new URLSearchParams(window.location.search).get(name) || "";
}

/** initData з Telegram WebApp; `?tgWebAppData=` — для локальних тестів. */
function getInitData() {
  return window.Telegram?.WebApp?.initData || queryParam("tgWebAppData");
}

function getStartParam() {
  return window.Telegram?.WebApp?.initDataUnsafe?.start_param || queryParam("start_param");
}

/* ========== Bootstrap ========== */

/** @returns {Promise<boolean>} true, якщо реальні дані записано в localStorage */
export async function bootstrap() {
  if (!checkConfig()) return false;

  const initData = getInitData();
  if (!initData) {
    console.warn("[Cybersfera] Немає Telegram initData — демо-режим (дані з бандла).");
    return false;
  }

  const clubId = getClubId();
  try {
    const auth = await authTelegram({ initData, clubId, startParam: getStartParam() });
    if (!auth?.userId || !auth?.token) throw new Error("auth-telegram не повернула userId/token");

    /*
     * Сесію створюємо ЛИШЕ якщо її ще немає.
     *
     * Раніше тут завжди викликався createSessionFromToken. При перезавантаженні
     * сторінки сесія вже активна, Appwrite повертав 401
     * `user_session_already_exists`, bootstrap падав — і бандл лишався зі
     * СВОЇМИ демо-бронюваннями (карта «вся червона»). Це й була першопричина.
     */
    let user = null;
    try {
      user = await getCurrentUser();
    } catch {
      user = null;
    }
    // Сесія в localStorage могла лишитись від ІНШОГО Telegram-акаунта (спільний
    // пристрій, перемикання акаунта). Раніше її мовчки використовували — і
    // бронювання створювались від імені попереднього користувача.
    if (user && user.$id !== auth.userId) {
      console.warn("[Cybersfera] Сесія іншого акаунта — створюємо нову.");
      await deleteCurrentSession().catch(() => {});
      user = null;
    }
    if (!user) {
      await createSessionFromToken(auth.userId, auth.token);
      user = await getCurrentUser();
      console.info("[Cybersfera] Сесія створена:", user.name || user.$id);
    }

    const [categories, bookings] = await Promise.all([
      listCategories(clubId),
      listMyBookings(auth.userId),
    ]);

    const state = buildBundleState({
      categories: categories.rows,
      bookings: bookings.rows,
      user,
      profile: auth.profile,
    });
    localStorage.setItem(BUNDLE_STATE_KEY, JSON.stringify(state));
    window.qrbixLoadBookings = async () => {
      const { rows } = await listMyBookings(auth.userId);
      return buildBundleState({ categories: categories.rows, bookings: rows, user, profile: auth.profile }).bookings;
    };
    console.info(`[Cybersfera] Стан записано: ${state.bookings.length} бронювань.`);
    return true;
  } catch (error) {
    console.error("[Cybersfera] Bootstrap не вдався, працюємо на демо-даних:", error);
    return false;
  }
}

/* ========== Запуск ========== */

/** Демо-режим не має блокувати роботу сторінки: чекаємо на мережу не довше таймауту. */
function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => {
      console.warn("[Cybersfera] Bootstrap перевищив таймаут — працюємо на демо-даних.");
      resolve(false);
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// Запуск: index.html підключає цей модуль перед app.js, тому саме тут
// готуємо дані. UI (app.js) стартує незалежно й у гіршому разі показує
// демо-дані з бандла — так було в оригіналі.
/*
 * Експортуємо ОДИН запуск. Раніше модуль стартував сам, а UI (app.js)
 * завантажувався паралельно й читав localStorage РАНІШЕ, ніж ми встигали
 * записати реальні дані. Через це бандл брав свої вбудовані демо-бронювання
 * і малював «зайняті» місця. Тепер `boot.js` чекає на цей проміс і лише
 * потім запускає бандл — він одразу читає реальний стан.
 */
export const bootstrapOnce = withTimeout(bootstrap(), BOOTSTRAP_TIMEOUT_MS);
