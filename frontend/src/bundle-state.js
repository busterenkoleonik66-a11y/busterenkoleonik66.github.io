/**
 * Перетворення рядків Appwrite у стан, який читає UI-бандл.
 *
 * Модуль навмисно не торкається DOM: його перевіряє `npm run check`,
 * зіставляючи поля з довідниками, зашитими в `vendor/app.bundle.js`.
 *
 * Контракт бандла (перевірено по його коду):
 *   booking: { id, code, player, phone, zone, seats[], date "YYYY-MM-DD",
 *              time "HH:00", hours, total (ГРИВНІ), status, createdAt (ms),
 *              freeHour?, note? }
 *   zone   : standard | vip | racing | ps5 | vr | lounge
 *   status : pending | confirmed | declined | done
 */

/** slug категорії → zone бандла. */
const BUNDLE_ZONE_BY_SLUG = {
  standard: "standard",
  "pc-comfort": "standard",
  vip: "vip",
  "pc-vip": "vip",
  racing: "racing",
  ps5: "ps5",
  playstation: "ps5",
  vr: "vr",
  lounge: "lounge",
};

/** Статус бекенду → статус, який вміє показати бандл. */
const BUNDLE_STATUS = {
  pending: "pending",
  confirmed: "confirmed",
  active: "confirmed",
  completed: "done",
  done: "done",
  cancelled: "declined",
  declined: "declined",
  // Гравець не прийшов. Раніше цього статусу в мапі не було, і UI показував
  // «очікує підтвердження» (fallback на pending).
  no_show: "declined",
};

/** Довідники бандла — їх звіряє `npm run check` з кодом vendor/app.bundle.js. */
export const BUNDLE_ZONES = ["standard", "vip", "racing", "ps5", "vr", "lounge"];
export const BUNDLE_STATUSES = ["pending", "confirmed", "declined", "done"];

/** Копійки → гривні (бандл показує `total` без ділення). */
function toHryvnias(kopecks) {
  const value = Number(kopecks);
  return Number.isFinite(value) ? Math.round(value / 100) : 0;
}

/** "2026-11-24T19:00:00.000+00:00" → "2026-11-24". */
function toDateOnly(value) {
  const text = String(value ?? "");
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : "";
}

/** Мапа "категорія → zone бандла" за `$id` та `slug`. */
function buildZoneMap(categories = []) {
  const map = new Map();
  for (const category of categories) {
    const zone = BUNDLE_ZONE_BY_SLUG[String(category.slug ?? "").toLowerCase()];
    if (!zone) continue;
    map.set(category.$id, zone);
    map.set(String(category.slug), zone);
  }
  for (const zone of BUNDLE_ZONES) map.set(zone, zone);
  return map;
}

import { labelToSeatId } from "./seat-map.js";

/**
 * `seatIds` (JSON-рядок) або `seatId` → масив місць У ФОРМАТІ КАРТИ.
 *
 * Бандл малює місця з id `S01`, `V03`, `R01`, `P01`, `X01`, `L01`, а в базі
 * мітки інші — `PKC-01`, `VIP-03`, `RC-01`, `PS-01`, `VR-01`, `LNG-01`.
 * Без перетворення бандл не знаходить збігів і НІКОЛИ не фарбує зайняте
 * місце (саме через це карта не показувала реальні бронювання).
 */
function toSeats(booking) {
  let raw = [];
  try {
    const parsed = JSON.parse(booking.seatIds || "[]");
    if (Array.isArray(parsed) && parsed.length) raw = parsed.map(String);
  } catch {
    /* seatIds не JSON — використовуємо seatId */
  }
  if (!raw.length && booking.seatId) raw = [String(booking.seatId)];

  return raw.map((value) => {
    // Вже у форматі карти (напр. "V03") — лишаємо як є.
    if (/^[A-Z]\d{2}$/.test(value)) return value;
    return labelToSeatId(value) || value;
  });
}

/**
 * Один рядок `bookings` → об'єкт бронювання для бандла.
 *
 * Назви полів узято з `create-booking`: там телефон — `customerPhone`,
 * примітка — `comment` (а не `phone`/`note`). Перші варіанти лишаємо для
 * сумісності зі старими записами.
 */
function toBundleBooking(booking, { zoneMap, player, phone }) {
  const startHour = Number(booking.startHour ?? 0);
  const result = {
    id: booking.$id,
    code: booking.code || "",
    player: booking.customerName || player,
    phone: booking.customerPhone || booking.phone || phone || "",
    zone: zoneMap.get(booking.categoryId) || zoneMap.get(booking.zone) || "standard",
    categoryName: booking.categoryName || "",
    seats: toSeats(booking),
    date: toDateOnly(booking.date),
    time: `${String(startHour).padStart(2, "0")}:00`,
    hours: Number(booking.hours ?? 0),
    total: Number(booking.totalAmount ?? 0) / 100,
    status: BUNDLE_STATUS[booking.status] || "pending",
    createdAt: Date.parse(booking.$createdAt) || Date.now(),
    freeHour: Boolean(booking.freeHour),
  };
  const note = booking.comment || booking.note;
  if (note) result.note = String(note);
  return result;
}

/**
 * Стан профілю для поточної перевіреної сесії.
 *
 * @param {{ categories?: object[], bookings?: object[], user?: object, profile?: object }} input
 */
export function buildBundleState({ categories = [], bookings = [], user = {}, profile = {} } = {}) {
  const zoneMap = buildZoneMap(categories);
  const nick = profile.nick || user?.name || "Гравець";
  const phone = profile.phone || "";

  return {
    bookings: bookings.map((booking) => toBundleBooking(booking, { zoneMap, player: nick, phone })),
    bonus: toHryvnias(profile.balance),
    nick,
    displayName: user?.name || "",
  };
}
