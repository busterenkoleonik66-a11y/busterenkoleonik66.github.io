import {
  createBooking,
  listCategories,
  cancelBooking,
} from "./appwrite-client.js";
import { BUNDLE_STATE_KEY } from "./config.js";
import { getClubId } from "./club-id.js";
import { showBookingSuccess, showSeatTaken, showToast } from "./booking-ui.js";
import { seatIdToLabel } from "./seat-map.js";

/** Назва зони в підсумку → slug категорії в базі. */
import { installLiveAvailability, refreshAvailability } from "./live-availability.js";

const ZONE_BY_TITLE = {
  comfort: "pc-comfort",
  vip: "pc-vip",
  racing: "racing",
  ps5: "playstation",
  vr: "vr",
  lounge: "lounge",
};

/** slug категорії → zone, який розуміє стан бандла (для «ПРОФІЛЬ»). */
const BUNDLE_ZONE_BY_SLUG = {
  "pc-comfort": "standard",
  "pc-vip": "vip",
  racing: "racing",
  playstation: "ps5",
  vr: "vr",
  lounge: "lounge",
};

const MONTHS = {
  січня: 0, лютого: 1, березня: 2, квітня: 3, травня: 4, червня: 5,
  липня: 6, серпня: 7, вересня: 8, жовтня: 9, листопада: 10, грудня: 11,
};

const STATE_KEY = BUNDLE_STATE_KEY || "cybersfera:v1";

/* ================== читання стану інтерфейсу ================== */

function normalizeText(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

/** Рядки блоку «ПІДСУМОК» (перевірено на живій сторінці). */
function summaryLines() {
  const all = document.body?.innerText || "";
  const start = all.indexOf("ПІДСУМОК");
  if (start < 0) return [];
  return all.slice(start).split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 40);
}

function afterLabel(lines, label) {
  const index = lines.findIndex((line) => line.toLowerCase() === label.toLowerCase());
  return index >= 0 ? lines[index + 1] ?? "" : "";
}

const CLUB_TZ = "Europe/Kyiv";

/**
 * Сьогоднішня дата за часом КЛУБУ (а не пристрою). Раніше брався годинник
 * телефону: біля півночі або в іншому часовому поясі дата з'їжджала на добу.
 */
function clubToday() {
  try {
    const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: CLUB_TZ })
      .format(new Date())
      .split("-")
      .map(Number);
    if (y && m && d) return new Date(y, m - 1, d);
  } catch {
    /* Intl недоступний — нижче запасний варіант */
  }
  const fallback = new Date();
  fallback.setHours(0, 0, 0, 0);
  return fallback;
}

/** «сб, 28 листопада» → "2026-11-28" (найближча майбутня дата). */
function parseSummaryDate(raw) {
  const match = /(\d{1,2})\s+([а-яіїєґ]+)/i.exec(raw ?? "");
  if (!match) return "";
  const day = Number(match[1]);
  const month = MONTHS[match[2].toLowerCase()];
  if (month === undefined) return "";

  const today = clubToday();
  for (const yearOffset of [0, 1]) {
    const candidate = new Date(today.getFullYear() + yearOffset, month, day);
    if (candidate >= today && candidate - today <= 120 * 864e5) {
      return `${candidate.getFullYear()}-${String(candidate.getMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  return "";
}

/** «18:00 – 20:00 (2 години)» → { startHour, hours }. */
function parseSummaryTime(raw) {
  const text = String(raw ?? "");
  const start = /(\d{1,2}):(\d{2})/.exec(text);
  const hours = /\((\d+)\s*год/i.exec(text);
  return {
    startHour: start ? Number(start[1]) : null,
    hours: hours ? Number(hours[1]) : null,
  };
}

/** Виділені місця на карті. */
function selectedSeatIds() {
  return [...document.querySelectorAll("g.seat")]
    .filter((node) => node.classList.contains("seat-selected"))
    .map((node) => {
      const match = /Місце\s+([A-Za-z0-9-]+)/.exec(node.getAttribute("aria-label") || "");
      return match ? match[1] : "";
    })
    .filter(Boolean);
}

/** Поточний вибір у оригінальному екрані. */
function readSelection() {
  const lines = summaryLines();
  const zoneTitle = normalizeText(afterLabel(lines, "ЗОНА")).split(/[·•]/)[0].trim().toLowerCase();
  const { startHour, hours } = parseSummaryTime(afterLabel(lines, "ЧАС"));
  return {
    zoneTitle,
    zoneSlug: ZONE_BY_TITLE[zoneTitle] ?? "",
    date: parseSummaryDate(afterLabel(lines, "ДАТА")),
    startHour,
    hours,
    seats: selectedSeatIds(),
  };
}

/* ================== категорії (кеш) ================== */

let categoryCache = null;

async function categoryIdFor(slug) {
  if (!slug) return "";
  if (!categoryCache) {
    try {
      const { rows } = await listCategories(getClubId());
      categoryCache = new Map(rows.map((row) => [String(row.slug), row.$id]));
    } catch {
      // Помилку НЕ кешуємо: раніше порожня Map лишалась до перезавантаження,
      // і зона «тимчасово недоступна» навіть коли мережа вже повернулась.
      return "";
    }
  }
  return categoryCache.get(slug) ?? "";
}

/* ================== створення бронювання ================== */

let busy = false;

const REQUEST_ID_TTL_MS = 10 * 60 * 1000;

function requestIdFor(key) {
  const storageKey = `cs:req:${key}`;
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) || "null");
    if (saved?.id && Date.now() - saved.ts < REQUEST_ID_TTL_MS) return saved.id;
  } catch {
    /* sessionStorage недоступний */
  }
  const id = `ui-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  try {
    sessionStorage.setItem(storageKey, JSON.stringify({ id, ts: Date.now() }));
  } catch {
    /* не критично */
  }
  return id;
}

function forgetRequestId(key) {
  try {
    sessionStorage.removeItem(`cs:req:${key}`);
  } catch {
    /* не критично */
  }
}

/** Дописує бронь у стан бандла, щоб її побачив «ПРОФІЛЬ». */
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
      seats: booking.seatIds ?? selection.seats,
      date: booking.date ?? selection.date,
      time: `${String(booking.startHour ?? selection.startHour ?? 0).padStart(2, "0")}:00`,
      hours: Number(booking.hours ?? selection.hours ?? 0),
      total: Math.round(Number(booking.totalAmount ?? 0) / 100),
      status: "confirmed",
      createdAt: Date.parse(booking.createdAt) || Date.now(),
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
  // Подію гасимо ЗАВЖДИ, навіть якщо запит уже в польоті. Раніше `if (busy) return`
  // стояло першим, і другий тап доходив до оригінального обробника бандла, який
  // показував ФЕЙКОВИЙ успіх без бронювання на сервері.
  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation();
  if (busy) return;
  busy = true;

  try {
    const selection = readSelection();

    if (!selection.seats.length) {
      showToast("Обери місце на карті — і натисни «Підтвердити»", "error");
      return;
    }
    if (!selection.zoneSlug || !selection.date || selection.startHour === null) {
      showToast("Не вдалося прочитати вибір. Онови сторінку й спробуй ще раз", "error");
      return;
    }

    const categoryId = await categoryIdFor(selection.zoneSlug);
    if (!categoryId) {
      showToast("Ця зона тимчасово недоступна для онлайн-бронювання", "error");
      return;
    }

    const labels = selection.seats.map(seatIdToLabel).filter(Boolean);
    if (labels.length !== selection.seats.length) {
      showToast("Деякі місця недоступні для онлайн-бронювання", "error");
      return;
    }

    // Той самий вибір → той самий clientRequestId. Тоді повтор після таймауту
    // мережі повертає вже створену бронь (ідемпотентність), а не «місце зайняте».
    const requestKey = [selection.zoneSlug, selection.date, selection.startHour, selection.hours, [...labels].sort().join(",")].join("|");
    const requestId = requestIdFor(requestKey);

    const result = await createBooking({
      categoryId,
      date: selection.date,
      startHour: selection.startHour,
      hours: Math.max(1, selection.hours ?? 1),
      seats: labels,
      clientRequestId: requestId,
    });

    if (!result?.booking) throw new Error("Сервер не повернув бронювання");
    forgetRequestId(requestKey);

    rememberBooking(result.booking, selection);
    await refreshAvailability();
    showBookingSuccess(result.booking, {
      onClose: () => {
        refreshAvailability();
        // Оновлюємо екран, щоб місце одразу стало червоним.
        window.location.reload();
      },
    });
  } catch (error) {
    const code = error?.code || "";
    if (code === "SLOT_TAKEN" || /409/.test(String(error?.status ?? "")) || /зайняв це місце/.test(error?.message ?? "")) {
      showSeatTaken();
      await refreshAvailability();
      return;
    }
    if (code === "UNAUTHORIZED" || /Потрібен вхід/.test(error?.message ?? "")) {
      showToast("Відкрий застосунок через бота — потрібен вхід через Telegram", "error");
      return;
    }
    showToast(`Бронювання не створено: ${error?.message || "невідома помилка"}`, "error");
  } finally {
    busy = false;
  }
}

/** Чи це кнопка «Підтвердити» оригінального екрана. */
function isConfirmButton(target) {
  let node = target instanceof Element ? target : null;
  while (node && node !== document.body) {
    if (node.tagName.toLowerCase() === "button") {
      // Перехоплюємо лише на екрані бронювання (є блок «ПІДСУМОК»). Інакше
      // зачіпались би будь-які кнопки «Підтвердити» в інших частинах бандла.
      return (
        normalizeText(node.textContent).toLowerCase().startsWith("підтвердити") &&
        summaryLines().length > 0
      );
    }
    node = node.parentElement;
  }
  return false;
}

let started = false;

export function installBookingBridge() {
  if (started) return;
  started = true;
  installLiveAvailability();
  document.addEventListener("click", event => {
    if (isConfirmButton(event.target)) void confirmBooking(event);
  }, true);

  window.qrbixCancelBooking = async (id) => {
    try {
      await cancelBooking(id);
      void refreshAvailability();
      return true;
    } catch (error) {
      showToast(error.message || "Не вдалося скасувати бронювання", "error");
      return false;
    }
  };
}
