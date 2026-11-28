/**
 * Бронювання ВСЕРЕДИНІ оригінального інтерфейсу.
 *
 * Оригінальний бандл малює 4-кроковий екран бронювання, але його кнопка
 * «Підтвердити» лише дописує бронювання в localStorage — жодного запиту до
 * сервера (перевірено: `executions` = 0). Через це бронювання не існувало.
 *
 * Тут ми НЕ змінюємо дизайн: перехоплюємо натискання «Підтвердити», читаємо
 * вибір користувача з того, що вже намальовано (підсумок + вибрані місця) і
 * створюємо СПРАВЖНЄ бронювання через функцію `api`. Після успіху оновлюємо
 * стан бандла (`cybersfera:v1`) і перезавантажуємо сторінку — бронь одразу
 * з'являється в «ПРОФІЛЬ», як і задумано оригінальним UI.
 *
 * Зв'язок «місце у бандлі → місце в базі»:
 *   S01…S31 → PKC-01…PKC-31 (COMFORT)
 *   V01…V05 → VIP-01…VIP-05 (VIP)
 *   R01…R04 → RC-01…RC-04   (RACING)
 *   P01…P05 → PS-01…PS-05   (PS5)
 *   X01     → VR-01         (VR)
 *   L01     → LNG-01        (LOUNGE)
 */

import { createBooking, listCategories } from "./appwrite-client.js";
import { BUNDLE_STATE_KEY } from "./config.js";
import { getClubId } from "./club-id.js";

/** Назва зони у підсумку → slug категорії в базі. */
const ZONE_BY_TITLE = {
  comfort: "pc-comfort",
  vip: "pc-vip",
  racing: "racing",
  ps5: "playstation",
  vr: "vr",
  lounge: "lounge",
};

/** slug категорії → zone, який розуміє стан бандла. */
const BUNDLE_ZONE_BY_SLUG = {
  "pc-comfort": "standard",
  "pc-vip": "vip",
  racing: "racing",
  playstation: "ps5",
  vr: "vr",
  lounge: "lounge",
};

/** Префікс місця у бандлі → префікс мітки в базі. */
const SEAT_PREFIX = {
  S: "PKC",
  V: "VIP",
  R: "RC",
  P: "PS",
  X: "VR",
  L: "LNG",
};

/** Місяці в родовому відмінку (так їх показує бандл). */
const MONTHS = {
  січня: 0,
  лютого: 1,
  березня: 2,
  квітня: 3,
  травня: 4,
  червня: 5,
  липня: 6,
  серпня: 7,
  вересня: 8,
  жовтня: 9,
  листопада: 10,
  грудня: 11,
};

const STATE_KEY = BUNDLE_STATE_KEY || "cybersfera:v1";

/* ================= читання вибору з інтерфейсу ================= */

function text(node) {
  return String(node?.textContent ?? "").replace(/\s+/g, " ").trim();
}

/**
 * Рядки блоку «ПІДСУМОК» — саме з них беремо зону, дату й час.
 *
 * Перевірено на живій сторінці: блок іде суцільним текстом
 * (ПІДСУМОК / ЗОНА / COMFORT · Зал 1 / ДАТА / …), тому беремо `innerText`
 * від заголовка, а не шукаємо контейнер — пошук контейнера давав порожній
 * результат і бронювання не створювалось.
 */
function summaryLines() {
  const all = document.body?.innerText || "";
  const start = all.indexOf("ПІДСУМОК");
  if (start < 0) return [];
  return all
    .slice(start)
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 40);
}

/** Значення після заголовка («ЗОНА» → «COMFORT · Зал 1»). */
function afterLabel(lines, label) {
  const index = lines.findIndex((line) => line.toLowerCase() === label.toLowerCase());
  return index >= 0 ? lines[index + 1] ?? "" : "";
}

/** «сб, 28 листопада» → "2026-11-28" (рік обираємо найближчий майбутній). */
function parseSummaryDate(raw) {
  const match = /(\d{1,2})\s+([а-яіїєґ]+)/i.exec(raw ?? "");
  if (!match) return "";
  const day = Number(match[1]);
  const month = MONTHS[match[2].toLowerCase()];
  if (month === undefined) return "";

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  for (const yearOffset of [0, 1]) {
    const candidate = new Date(today.getFullYear() + yearOffset, month, day);
    if (candidate >= today && candidate - today <= 90 * 864e5) {
      return `${candidate.getFullYear()}-${String(candidate.getMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  return "";
}

/** «18:00 – 20:00 (2 години)» → { startHour: 18, hours: 2 } */
function parseSummaryTime(raw) {
  const text_ = String(raw ?? "");
  const start = /(\d{1,2}):(\d{2})/.exec(text_);
  const hours = /\((\d+)\s*год/i.exec(text_);
  return {
    startHour: start ? Number(start[1]) : null,
    hours: hours ? Number(hours[1]) : null,
  };
}

/** Виділені місця на карті (клас `seat-selected`). */
function selectedSeats() {
  return [...document.querySelectorAll("g.seat")]
    .filter((node) => node.classList.contains("seat-selected"))
    .map((node) => {
      const match = /Місце\s+([A-Za-z0-9-]+)/.exec(node.getAttribute("aria-label") || "");
      return match ? match[1] : "";
    })
    .filter(Boolean);
}

/** Поточний вибір користувача в оригінальному екрані. */
function readSelection() {
  const lines = summaryLines();
  const zoneTitle = afterLabel(lines, "ЗОНА").split(/[·•]/)[0].trim().toLowerCase();
  const date = parseSummaryDate(afterLabel(lines, "ДАТА"));
  const { startHour, hours } = parseSummaryTime(afterLabel(lines, "ЧАС"));
  return {
    zoneSlug: ZONE_BY_TITLE[zoneTitle] ?? "",
    date,
    startHour,
    hours,
    seats: selectedSeats(),
  };
}

/** «S04» → «PKC-04» (мітка в базі). */
function seatLabelFor(seatId) {
  const match = /^([A-Z])(\d{1,3})$/i.exec(seatId ?? "");
  if (!match) return "";
  const prefix = SEAT_PREFIX[match[1].toUpperCase()];
  if (!prefix) return "";
  return `${prefix}-${match[2].padStart(2, "0")}`;
}

/* ================= створення бронювання ================= */

let categoryCache = null;
let busy = false;

async function categoryIdFor(slug) {
  if (!categoryCache) {
    const { rows } = await listCategories(getClubId());
    categoryCache = new Map(rows.map((row) => [String(row.slug), row.$id]));
  }
  return categoryCache.get(slug) ?? "";
}

/** Дописує створену бронь у стан бандла, щоб її побачив «ПРОФІЛЬ». */
function rememberBooking(booking, selection) {
  let state = { bookings: [], bonus: 0, nick: "Гравець" };
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (raw) state = { ...state, ...JSON.parse(raw) };
  } catch {
    /* зіпсований стан — починаємо з чистого */
  }
  if (!Array.isArray(state.bookings)) state.bookings = [];

  state.bookings = [
    {
      id: booking.id,
      code: booking.code,
      player: booking.customerName || state.nick,
      phone: booking.customerPhone || "",
      zone: BUNDLE_ZONE_BY_SLUG[selection.zoneSlug] ?? "standard",
      seats: booking.seats ?? selection.seats,
      date: booking.date ?? selection.date,
      time: `${String(booking.startHour ?? selection.startHour).padStart(2, "0")}:00`,
      hours: Number(booking.hours ?? selection.hours ?? 0),
      total: Math.round(Number(booking.totalAmount ?? 0) / 100),
      status: "pending",
      createdAt: Date.parse(booking.$createdAt) || Date.now(),
    },
    ...state.bookings,
  ];

  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
  } catch {
    /* приватний режим */
  }
}

async function confirmBooking(event) {
  if (busy) return;
  busy = true;
  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation();

  try {
    const selection = readSelection();
    if (!selection.seats.length) {
      window.alert("Обери місце на карті — і натисни «Підтвердити».");
      return;
    }
    if (!selection.zoneSlug || !selection.date || !selection.startHour || !selection.hours) {
      window.alert("Не вдалося прочитати вибір. Онови сторінку й спробуй ще раз.");
      return;
    }

    const categoryId = await categoryIdFor(selection.zoneSlug);
    if (!categoryId) {
      window.alert("Ця зона тимчасово недоступна для онлайн-бронювання.");
      return;
    }

    const labels = selection.seats.map(seatLabelFor).filter(Boolean);
    if (labels.length !== selection.seats.length) {
      window.alert("Деякі місця недоступні для онлайн-бронювання.");
      return;
    }

    const result = await createBooking({
      categoryId,
      date: selection.date,
      startHour: selection.startHour,
      hours: selection.hours,
      seats: labels,
      clientRequestId: `ui-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    });

    if (!result?.booking) throw new Error("Сервер не повернув бронювання");

    rememberBooking(result.booking, selection);
    window.alert(`Бронювання створено ✅\nКод: ${result.booking.code}\nОплата — на ресепшені.`);
    window.location.reload();
  } catch (error) {
    const message = error?.message || "Не вдалося створити бронювання";
    window.alert(`Бронювання не створено: ${message}`);
  } finally {
    busy = false;
  }
}

/** Кнопка «Підтвердити» в оригінальному екрані. */
function isConfirmButton(target) {
  let node = target instanceof Element ? target : null;
  while (node && node !== document.body) {
    if (node.tagName.toLowerCase() === "button") {
      return text(node).toLowerCase().startsWith("підтвердити");
    }
    node = node.parentElement;
  }
  return false;
}

/**
 * Вмикає справжнє бронювання в оригінальному інтерфейсі.
 * Викликається з index.html (через bootstrap).
 */
export function installBookingBridge() {
  document.addEventListener(
    "click",
    (event) => {
      if (!isConfirmButton(event.target)) return;
      confirmBooking(event);
    },
    true, // раніше за обробники бандла
  );
}