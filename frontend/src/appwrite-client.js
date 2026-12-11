/**
 * Клієнт Appwrite для фронтенду (браузер).
 *
 * Що змінилося проти початкової версії:
 *  - прибрано мертвий API (CRUD-хелпери, клуби, місця, ціни, пакети, налаштування,
 *    полінг слотів, заглушки Monobank) — його ніхто не викликав;
 *  - сесія тепер справді доходить до сервера: `credentials: "include"` плюс
 *    заголовок `X-Fallback-Cookies` (так робить офіційний SDK і без цього
 *    авторизовані запити в Telegram-webview прилітають анонімними);
 *  - виклик Appwrite Functions приведено до реального контракту API:
 *    payload передається всередині `body`, а відповідь лежить у `responseBody`
 *    (`status: "failed"` — помилка), тому попередній код, який читав `data.ok`
 *    з обгортки виконання, ніколи не бачив даних;
 *  - TablesDB лишається на `fetch`: у закріпленому `appwrite@16.x` немає
 *    сервісу TablesDB (є лише collection/document), а проєкт працює на таблицях.
 */

import { Client, Account } from "appwrite";
import { APPWRITE_CONFIG } from "./config.js";

const { endpoint, projectId, databaseId } = APPWRITE_CONFIG;

const client = new Client().setEndpoint(endpoint).setProject(projectId);

/** Сесія Appwrite у цьому браузері (створюється з custom token бота). */
const account = new Account(client);

/**
 * База для TablesDB.
 *
 * Шлях саме `/tablesdb/...` — це перевірено запитами: старий
 * `/databases/{db}/tables` віддає 404, і всі читання/записи падали.
 */
const TABLESDB_BASE = `${endpoint}/tablesdb/${databaseId}/tables`;

/**
 * Заголовки для прямих fetch-запитів до API.
 *
 * `X-Fallback-Cookies` повторює поведінку офіційного SDK: коли браузер блокує
 * сторонні cookie (Telegram webview, Safari), сесія їде цим заголовком.
 */
function apiHeaders() {
  const headers = {
    "Content-Type": "application/json",
    "X-Appwrite-Project": projectId,
  };
  try {
    const fallback = window.localStorage.getItem("cookieFallback");
    if (fallback) headers["X-Fallback-Cookies"] = fallback;
  } catch {
    /* приватний режим — працюємо без fallback-cookie */
  }
  return headers;
}

/** Записує оновлені fallback-cookie, які повертає Appwrite. */
function rememberFallbackCookies(response) {
  try {
    const fallback = response.headers.get("X-Fallback-Cookies");
    if (fallback) window.localStorage.setItem("cookieFallback", fallback);
  } catch {
    /* ignore */
  }
}

/** Одна помилка для всіх шарів: `error.code` + людський `message`. */
function apiError(message, { code = "APPWRITE_ERROR", status = 0, details } = {}) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  error.details = details;
  return error;
}

/* ========== TablesDB (таблиці/рядки) ========== */

/**
 * Запит до TablesDB.
 * @param {string} path шлях після `/databases/{db}/tables`
 * @param {RequestInit} [options]
 */
async function tablesRequest(path, options = {}) {
  const response = await fetch(`${TABLESDB_BASE}${path}`, {
    signal: AbortSignal.timeout?.(12000),
    ...options,
    credentials: "include",
    headers: { ...apiHeaders(), ...(options.headers || {}) },
  });
  rememberFallbackCookies(response);

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw apiError(data.message || `TablesDB: HTTP ${response.status}`, {
      code: data.code || "TABLESDB_ERROR",
      status: response.status,
      details: data.details,
    });
  }
  return data;
}

/**
 * Рядки таблиці. Приклад: `listRows("bookings", [Query.equal("userId", id)])`.
 * @returns {Promise<{ total: number, rows: object[] }>}
 */
async function listRows(tableId, queries = []) {
  const query = queries.length ? `?${queries.map((q) => `queries[]=${encodeURIComponent(q)}`).join("&")}` : "";
  const data = await tablesRequest(`/${tableId}/rows${query}`);
  return { total: data.total ?? 0, rows: Array.isArray(data.rows) ? data.rows : [] };
}

/**
 * Будівник запитів Appwrite.
 *
 * Формат — JSON-об'єкти (нова схема TablesDB), наприклад
 * `{"method":"equal","attribute":"clubId","values":["if01"]}`.
 * Старий рядковий формат `equal("attr","value")` сервер відхиляє з
 * «Invalid query: Syntax error» — це перевірено запитами.
 */
function q(method, values, attribute) {
  const query = { method };
  if (attribute) query.attribute = attribute;
  if (values !== undefined) query.values = values;
  return JSON.stringify(query);
}

const Query = {
  equal: (attribute, value) => q("equal", [value], attribute),
  notEqual: (attribute, value) => q("notEqual", [value], attribute),
  lessThan: (attribute, value) => q("lessThan", [value], attribute),
  lessThanEqual: (attribute, value) => q("lessThanEqual", [value], attribute),
  greaterThan: (attribute, value) => q("greaterThan", [value], attribute),
  greaterThanEqual: (attribute, value) => q("greaterThanEqual", [value], attribute),
  isNull: (attribute) => q("isNull", undefined, attribute),
  isNotNull: (attribute) => q("isNotNull", undefined, attribute),
  startsWith: (attribute, value) => q("startsWith", [value], attribute),
  endsWith: (attribute, value) => q("endsWith", [value], attribute),
  orderAsc: (attribute) => q("orderAsc", undefined, attribute),
  orderDesc: (attribute) => q("orderDesc", undefined, attribute),
  limit: (value) => q("limit", [value]),
  offset: (value) => q("offset", [value]),
};

/* ========== Appwrite Functions ========== */

/**
 * Імена задеплоєних функцій.
 *
 * На безкоштовному тарифі Appwrite доступно лише 2 функції, тому шість
 * колишніх об'єднані в одну `api` з маршрутами (`auth`, `create-booking`,
 * `cancel-booking`, `bot`, `cron`, `monobank`). `admin-api` лишається окремо.
 */
const API_FUNCTION = "api";

/**
 * Синхронний виклик Appwrite Function.
 *
 * Контракт API: `POST /functions/{id}/executions` з тілом
 * `{ body: "<json>", method, path }`, відповідь — обгортка виконання,
 * де корисне навантаження лежить у `responseBody` (рядок).
 *
 * `method` — це метод, який побачить сама функція (`req.method`), а не метод
 * HTTP-запиту до Appwrite (він завжди POST). Бекенд `admin-api` розділяє
 * читання (GET) і записи (POST) саме за ним, тому його треба передавати точно.
 *
 * `path` — маршрут усередині єдиної функції `api` (роутер): "auth",
 * "create-booking", "cancel-booking". Для `admin-api` не використовується.
 *
 * @param {string} functionId
 * @param {object} payload
 * @param {{ method?: "GET" | "POST", path?: string }} [options]
 * @returns {Promise<object>} розібрана відповідь функції
 */
export async function callFunction(functionId, payload = {}, { method = "POST", path = "/" } = {}) {
  const response = await fetch(`${endpoint}/functions/${functionId}/executions`, {
    signal: AbortSignal.timeout?.(25000),
    method: "POST",
    credentials: "include",
    headers: apiHeaders(),
    body: JSON.stringify({
      body: JSON.stringify(payload),
      method,
      path,
      headers: { "content-type": "application/json" },
    }),
  });
  rememberFallbackCookies(response);

  const execution = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw apiError(execution.message || `Function ${functionId}: HTTP ${response.status}`, {
      code: execution.code || "FUNCTION_HTTP_ERROR",
      status: response.status,
      details: execution.details,
    });
  }
  if (execution.status === "failed") {
    throw apiError(execution.errors?.trim() || `Function ${functionId} завершилась з помилкою`, {
      code: "FUNCTION_FAILED",
      status: response.status,
    });
  }

  const body = typeof execution.responseBody === "string" ? execution.responseBody : "";
  let result;
  try {
    result = body ? JSON.parse(body) : {};
  } catch {
    throw apiError(`Function ${functionId} повернула не JSON: ${body.slice(0, 200)}`, {
      code: "FUNCTION_BAD_JSON",
      status: response.status,
    });
  }

  // Доменний контракт бекенду: { ok: false, error: { message } }.
  if (result && result.ok === false) {
    throw apiError(result.error?.message || `Function ${functionId} повернула ok:false`, {
      code: result.error?.code || "FUNCTION_ERROR",
      status: response.status,
      details: result.error?.details,
    });
  }
  return result;
}

/* ========== Автентифікація ========== */

/**
 * Обмін Telegram initData на сесію.
 *
 * Після об'єднання функцій (ліміт Appwrite Free — 2 функції) вхід іде через
 * єдину функцію `api`, маршрут `auth`.
 *
 * @param {{ initData: string, clubId?: string, startParam?: string }} params
 * @returns {Promise<{ ok: boolean, userId: string, token: string, profile?: object }>}
 */
export async function authTelegram({ initData, clubId, startParam }) {
  return callFunction(API_FUNCTION, { initData, clubId, startParam }, { path: "auth" });
}

/**
 * Створює браузерну сесію з custom token, який видав бекенд.
 * @param {string} userId
 * @param {string} secret
 */
export async function createSessionFromToken(userId, secret) {
  if (!userId || !secret) throw apiError("Немає userId/secret для створення сесії", { code: "NO_TOKEN" });
  return account.createSession(userId, secret);
}

/** Поточний користувач; кидає помилку, якщо сесії немає. */
/** Завершує поточну сесію Appwrite (потрібно, якщо сесія належить іншому акаунту). */
export async function deleteCurrentSession() {
  return account.deleteSession("current");
}

export async function getCurrentUser() {
  return account.get();
}

/* ========== Дані застосунку ========== */

/** Активні категорії клубу (потрібні, щоб зіставити zone бронювання з UI). */
export async function listCategories(clubId) {
  return listRows("categories", [
    Query.equal("clubId", clubId),
    Query.equal("isActive", true),
    Query.orderAsc("sortOrder"),
    Query.limit(200),
  ]);
}

/** Бронювання користувача (свіжі — першими). */
export async function listMyBookings(userId, { status } = {}) {
  const queries = [
    Query.equal("userId", userId),
    Query.notEqual("status", "cancelled"),
    Query.orderDesc("$createdAt"),
    Query.limit(50),
  ];
  if (status) queries.push(Query.equal("status", status));
  return listRows("bookings", queries);
}

/** Місця категорії (публічне читання). */
export async function listSeats(clubId, categoryId) {
  return listRows("seats", [
    Query.equal("clubId", clubId),
    ...(categoryId ? [Query.equal("categoryId", categoryId)] : []),
    Query.equal("isActive", true),
    Query.orderAsc("sortOrder"),
    Query.limit(200),
  ]);
}

/** Ціна категорії (публічне читання). */
export async function listPrices(clubId) {
  return listRows("prices", [Query.equal("clubId", clubId), Query.equal("isActive", true), Query.limit(200)]);
}

export async function listPricePackages(clubId) {
  const rows = [];
  let page;
  do {
    page = await listRows("price_packages", [
      Query.equal("clubId", clubId), Query.equal("isActive", true), Query.orderAsc("$id"),
      Query.limit(100), Query.offset(rows.length),
    ]);
    rows.push(...page.rows);
  } while (page.rows.length === 100 && rows.length < page.total);
  return { rows, total: page.total };
}

/** Зайняті слоти на дату — для показу вільного/зайнятого. */
export async function listBookedSlots(clubId, date) {
  return listRows("slots", [
    Query.equal("clubId", clubId),
    Query.equal("date", date),
    Query.limit(500),
  ]);
}

/**
 * Доступність місць — ЄДИНЕ ДЖЕРЕЛО ПРАВДИ (серверний маршрут `availability`).
 *
 * Головна сторінка й карта місць раніше показували різні цифри: бандл має
 * вбудовані демо-бронювання й малює зайнятість локально. Тепер обидва екрани
 * беруть цю відповідь, пораховану з реальних слотів у базі.
 *
 * @param {{ clubId?: string, categoryId?: string, date?: string,
 *           startHour?: number, hours?: number }} params
 * @returns {Promise<{ total: number, free: string[], busy: string[],
 *           counts: { total: number, free: number, busy: number },
 *           date: string, startHour: number, endHour: number }>}
 */
export async function getAvailability(params = {}) {
  return callFunction(API_FUNCTION, params, { path: "availability" });
}

/** Вхід в адмінку: Telegram initData + пароль. */
export async function adminLogin({ initData, clubId, password }) {
  return callFunction(API_FUNCTION, { initData, clubId, password }, { path: "admin-login" });
}

/** Одноразове створення першого власника (закривається саме після успіху). */
export async function adminBootstrap({ initData, clubId, password }) {
  return callFunction(API_FUNCTION, { initData, clubId, password }, { path: "admin-bootstrap" });
}

/** Чи потрібне початкове налаштування власника. */
export async function adminBootstrapStatus({ initData, clubId }) {
  return callFunction(API_FUNCTION, { initData, clubId }, { method: "GET", path: "admin-bootstrap" });
}

/**
 * Зміна пароля адміністратора (обов'язкова після тимчасового пароля).
 *
 * @param {{ initData: string, clubId: string, currentPassword: string, newPassword: string }} params
 */
export async function adminChangePassword({ initData, clubId, currentPassword, newPassword }) {
  return callFunction(
    API_FUNCTION,
    { initData, clubId, currentPassword, newPassword },
    { path: "admin-change-password" },
  );
}

/* ========== Realtime (миттєве оновлення карти місць) ========== */

/**
 * Підписка на зміни публічних даних клубу.
 *
 * Канал TablesDB: `tablesdb.<db>.tables.<table>.rows`.
 * Потрібен саме SDK `appwrite` (Realtime працює через WebSocket), тому
 * імпорт лінивий — якщо SDK недоступний, застосунок тихо переходить на
 * періодичне опитування сервера (ніколи не вигадуємо стан локально).
 *
 * @param {(event: { events: string[], payload: object }) => void} onChange
 * @returns {Promise<() => void>} функція відписки; безпечна для виклику
 */
export function subscribeClubChanges(tables, onChange) {
  try {
    // Realtime використовує той самий SDK, який уже імпортовано вище:
    // окремий динамічний імпорт лише дублював модуль у збірці.
    const realtimeClient = new Client()
      .setEndpoint(endpoint)
      .setProject(projectId);

    return realtimeClient.subscribe(
      tables.map(table => `tablesdb.${databaseId}.tables.${table}.rows`),
      onChange,
    );
  } catch (error) {
    console.warn("[Cybersfera] Realtime недоступний, працює опитування:", error?.message ?? error);
    return () => {};
  }
}

/**
 * Створення бронювання (єдина точка запису — серверна функція).
 *
 * Сервер сам визначає клуб (DEFAULT_CLUB_ID), перевіряє ціну, слоти й
 * конфлікти, і ОДРАЗУ ставить статус `confirmed` (без ручного підтвердження).
 * Клієнт передає лише вибір користувача; userId сервер бере з сесії.
 *
 * @param {{ categoryId: string, date: string, startHour: number, hours: number,
 *           seats: string[], clientRequestId?: string, comment?: string }} params
 */
export async function createBooking(params) {
  return callFunction(API_FUNCTION, params, { path: "create-booking" });
}

/**
 * Скасування бронювання.
 *
 * Іде через єдину функцію `api`, маршрут `cancel-booking` (раніше була окрема
 * функція; об'єднано через ліміт Appwrite Free). Дозволено власнику броні
 * і адміністратору клубу — перевірка на сервері.
 *
 * @param {string} bookingId
 * @param {string} [reason]
 */
export async function cancelBooking(bookingId, reason) {
  return callFunction(API_FUNCTION, reason ? { bookingId, reason } : { bookingId }, { path: "cancel-booking" });
}
