/**
 * Міст між ОРИГІНАЛЬНИМ інтерфейсом і справжнім backend.
 *
 * Що робить:
 *  1. Бере доступність місць із СЕРВЕРА (`availability`) — єдине джерело правди.
 *     Демо-бронювання, вбудовані в бандл, ігноруються: карта показує лише
 *     реальні активні бронювання.
 *  2. Малює зайняті місця червоним (`seat-busy`), вільні — як в оригіналі.
 *  3. Стежить за realtime-змінами слотів і миттєво перемальовує карту.
 *  4. Створює СПРАВЖНЄ бронювання на «ПІДТВЕРДИТИ» (статус confirmed ставить
 *     сервер) і показує анімований екран підтвердження.
 *  5. На 409 показує «На жаль, це місце щойно забронювали. Обери інше».
 *
 * Дизайн не змінюється: жодного нового елемента в розмітці бандла, лише
 * коригування стану існуючих місць і лічильника.
 */

import {
  createBooking,
  getAvailability,
  listCategories,
  subscribeSeatSlots,
} from "./appwrite-client.js";
import { BUNDLE_STATE_KEY } from "./config.js";
import { getClubId } from "./club-id.js";
import { showBookingSuccess, showSeatTaken, showToast } from "./booking-ui.js";
import { labelToSeatId, seatIdToLabel } from "./seat-map.js";

/** Назва зони в підсумку → slug категорії в базі. */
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

/**
 * slug категорії → префікс id на карті.
 * Потрібно, щоб лічильник «N/M вільно» показував цифри ОБРАНОЇ зони
 * (як в оригінальному дизайні: 31 для COMFORT), а не всього клубу.
 */
const ZONE_PREFIX_BY_SLUG = {
  "pc-comfort": "S",
  "pc-vip": "V",
  racing: "R",
  playstation: "P",
  vr: "X",
  lounge: "L",
};

const MONTHS = {
  січня: 0, лютого: 1, березня: 2, квітня: 3, травня: 4, червня: 5,
  липня: 6, серпня: 7, вересня: 8, жовтня: 9, листопада: 10, грудня: 11,
};

const STATE_KEY = BUNDLE_STATE_KEY || "cybersfera:v1";
const POLL_MS = 20000;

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

/** Записує атрибут лише якщо значення змінилось (інакше MutationObserver бачить «зміну» щоразу). */
function setAttr(node, name, value) {
  if (node.getAttribute(name) !== value) node.setAttribute(name, value);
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

/* ================== малювання карти ================== */

/** Усі місця на карті (id виду S04). */
function mapSeatNodes() {
  return [...document.querySelectorAll("g.seat")];
}

/**
 * Рахує місця на карті — за потреби лише в межах однієї зони.
 * @param {string} [prefix] префікс id на карті ("S", "V", …)
 * @returns {{ total: number, busy: number }}
 */
function countMappedSeats(prefix) {
  let total = 0;
  let busy = 0;
  for (const node of mapSeatNodes()) {
    const id = seatIdOf(node);
    if (!id) continue;
    if (prefix && !id.startsWith(prefix)) continue;
    total += 1;
    if (availability.busySeatIds.has(id)) busy += 1;
  }
  return { total, busy };
}

function seatIdOf(node) {
  const match = /Місце\s+([A-Za-z0-9-]+)/.exec(node.getAttribute("aria-label") || "");
  return match ? match[1] : "";
}

/**
 * Фарбує місця: зайняті — `seat-busy` (червоні, недоступні), решта — як в оригіналі.
 * @param {Set<string>} busySeatIds
 */
function paintSeats(busySeatIds) {
  let painted = 0;
  for (const node of mapSeatNodes()) {
    const id = seatIdOf(node);
    if (!id) continue;

    const busy = busySeatIds.has(id);
    const selected = node.classList.contains("seat-selected");
    const pod = node.querySelector(".pod");
    if (pod) {
      pod.classList.toggle("fill-[url(#busy-hatch)]", busy);
      pod.classList.toggle("stroke-signal/70", busy);
      if (!selected) pod.classList.toggle("fill-background", !busy);
    }

    // Усі записи — лише при реальній зміні. Раніше aria-label/aria-disabled
    // перезаписувались щоразу: це породжувало нові мутації → MutationObserver
    // знову викликав перемальовку → нескінченний цикл (~16 разів/с).
    if (busy) {
      if (!node.classList.contains("seat-busy")) node.classList.add("seat-busy");
      setAttr(node, "aria-label", `Місце ${id}, зайняте`);
      setAttr(node, "aria-disabled", "true");
      painted += 1;
    } else if (!busy && node.classList.contains("seat-busy")) {
      node.classList.remove("seat-busy");
      node.removeAttribute("aria-disabled");
      setAttr(node, "aria-label", `Місце ${id}, ${selected ? "обране" : "вільне"}`);
    }
  }
  return painted;
}

/**
 * Оновлює лічильник вільних місць реальними цифрами.
 *
 * Патчимо ЛИШЕ елементи, які стосуються доступності, інакше можна зачепити
 * сторонні лічильники (наприклад «01/02» у слайдері бонусів — це вже
 * траплялося). Тому працюємо у двох чітко визначених місцях:
 *
 *   • екран бронювання: елемент із текстом «N/M вільно»;
 *   • головна: блок із підписом «вільно зараз» (числа в ньому).
 *
 * @returns {boolean} чи щось оновили
 */
function paintCounter(free, total) {
  if (!Number.isFinite(free) || !Number.isFinite(total) || total <= 0) return false;

  /**
   * Підмінює число вільних і загальну кількість усередині контейнера.
   *
   * Тонкість: React розбиває «/36» на ДВА текстові вузли («/» і «36»), а на
   * екрані бронювання це один вузол («/31 вільно»). Тому обробляємо обидва
   * випадки.
   */
  const patch = (container) => {
    // Число вільних місць має акцентний колір, але він різний за зонами:
    // COMFORT — `text-acid`, VIP — `text-gold`. Обидва підтримуємо.
    const accent =
      container.querySelector(".text-acid") ||
      container.querySelector(".text-gold") ||
      container.querySelector(".text-ice");
    if (accent && /^(?:\d+|—)$/.test(normalizeText(accent.textContent))) {
      // textContent створює новий вузол → мутація childList; пишемо лише при зміні.
      if (accent.textContent !== String(free)) accent.textContent = String(free);
    }

    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let textNode = walker.nextNode();
    while (textNode) {
      nodes.push(textNode);
      textNode = walker.nextNode();
    }

    for (let index = 0; index < nodes.length; index += 1) {
      const value = nodes[index].nodeValue || "";

      // «/31 вільно» — слеш і число в одному вузлі.
      if (/\/\s*(?:\d+|—)/.test(value)) {
        nodes[index].nodeValue = value.replace(/\/\s*(?:\d+|—)/, `/${total}`);
        return;
      }

      // «/» окремо, число — у наступному вузлі.
      const next = nodes[index + 1];
      if (/\/\s*$/.test(value) && next && /^\s*\d+/.test(next.nodeValue || "")) {
        nodes[index].nodeValue = value.replace(/\/\s*$/, `/${total}`);
        next.nodeValue = (next.nodeValue || "").replace(/^\s*\d+/, "");
        return;
      }
    }
  };

  let patched = false;

  // 1) Екран бронювання: «5/31 вільно».
  for (const node of document.querySelectorAll("div, span")) {
    const text = normalizeText(node.textContent);
    if (!/^(?:\d+|—)\s*\/\s*(?:\d+|—)\s*вільно$/i.test(text)) continue;
    if (node.children.length > 2) continue;
    patch(node);
    patched = true;
  }

  // 2) Головна: блок із підписом «вільно зараз».
  const labels = [...document.querySelectorAll("span, div")].filter(
    (node) => node.children.length === 0 && /вільно\s*зараз/i.test(node.textContent || ""),
  );
  for (const label of labels) {
    const box = label.parentElement;
    if (!box) continue;
    patch(box);
    patched = true;
  }

  return patched;
}

/**
 * Показує «—» замість цифр, яких сервер не підтвердив.
 *
 * Вимога: якщо доступність не завантажилась — не показувати фальшиве число
 * (у бандлі це статичні «19/36»). Дизайн не змінюємо: підмінюємо лише текст.
 */
function paintCounterUnavailable() {
  const patch = (container) => {
    const accent = container.querySelector(".text-acid");
    if (accent && accent.textContent !== "—") accent.textContent = "—";

    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let textNode = walker.nextNode();
    while (textNode) {
      nodes.push(textNode);
      textNode = walker.nextNode();
    }
    for (let index = 0; index < nodes.length; index += 1) {
      const value = nodes[index].nodeValue || "";
      if (/\/\s*(?:\d+|—)/.test(value)) {
        nodes[index].nodeValue = value.replace(/\/\s*(?:\d+|—)/, "/—");
        return;
      }
      const next = nodes[index + 1];
      if (/\/\s*$/.test(value) && next && /^\s*\d+/.test(next.nodeValue || "")) {
        nodes[index].nodeValue = value.replace(/\/\s*$/, "/—");
        next.nodeValue = (next.nodeValue || "").replace(/^\s*\d+/, "");
        return;
      }
    }
  };

  for (const node of document.querySelectorAll("div, span")) {
    const text = normalizeText(node.textContent);
    if (!/^(?:\d+|—)\s*\/\s*(?:\d+|—)\s*вільно$/i.test(text)) continue;
    if (node.children.length > 2) continue;
    patch(node);
  }
  for (const label of [...document.querySelectorAll("span, div")]) {
    if (label.children.length !== 0) continue;
    if (!/вільно\s*зараз/i.test(label.textContent || "")) continue;
    if (label.parentElement) patch(label.parentElement);
  }
}

/* ================== доступність із сервера ================== */

const availability = {
  busySeatIds: new Set(),
  free: 0,
  total: 0,
  date: "",
  startHour: null,
  hours: null,
  loading: false,
  error: "",
  /** true = дані з сервера ще не підтверджені (показувати «вільне» небезпечно). */
  unverified: true,
  warnedAt: 0,
  pending: false,
};

/**
 * Прибирає ФАЛЬШИВІ позначки зайнятості, які бандл малює з вбудованих
 * демо-бронювань. Викликається, коли сервер не підтвердив стан.
 *
 * Це не «вигадування стану»: ми не позначаємо нічого зайнятим, а лише
 * знімаємо позначки, яких сервер не підтвердив.
 */
function clearFakeBusy() {
  paintSeats(new Set());
  for (const node of mapSeatNodes()) {
    if (!node.classList.contains("seat-busy")) continue;
    node.classList.remove("seat-busy");
    node.removeAttribute("aria-disabled");
    const id = seatIdOf(node);
    if (id && !node.classList.contains("seat-selected")) {
      setAttr(node, "aria-label", `Місце ${id}, вільне`);
    }
  }
}

let lastKey = "";

/**
 * Перезапитує доступність і перемальовує карту.
 * @param {{ force?: boolean }} [options]
 */
export async function refreshAvailability({ force = false } = {}) {
  if (availability.loading) {
    // Запит уже в польоті. Раніше новий просто відкидався — через це зміна
    // дати/часу могла не застосуватись. Тепер запам'ятовуємо потребу.
    availability.pending = true;
    return availability;
  }

  const selection = readSelection();
  const selectionKey = ({ zoneSlug, date, startHour, hours }) => JSON.stringify([zoneSlug, date, startHour, hours]);
  const clubId = getClubId();

  // На екрані бронювання беремо конкретну зону й інтервал; на головній — «зараз».
  const onBookingScreen = Boolean(selection.zoneSlug);
  const categoryId = onBookingScreen ? await categoryIdFor(selection.zoneSlug) : "";

  const params = { clubId };
  if (categoryId) params.categoryId = categoryId;
  if (onBookingScreen && selection.date) params.date = selection.date;
  if (onBookingScreen && selection.startHour !== null) {
    params.startHour = selection.startHour;
    params.hours = Math.max(1, selection.hours ?? 1);
  }

  const key = JSON.stringify(params);
  if (!force && !availability.unverified && key === lastKey && availability.date) {
    // Той самий інтервал — лише перемальовуємо (дешево).
    paintSeats(availability.busySeatIds);
    paintCounter(availability.free, availability.total);
    return availability;
  }

  availability.loading = true;
  try {
    const result = await getAvailability(params);
    if (selectionKey(selection) !== selectionKey(readSelection())) {
      availability.unverified = true;
      availability.pending = true;
      clearFakeBusy();
      paintCounterUnavailable();
      return availability;
    }

    /*
     * Зайняті місця визначаємо ДВОМА незалежними способами:
     *  1) мітка з сервера → id на карті (`VIP-03` → `V03`);
     *  2) порівняння id місця з міткою (`V03` → `VIP-03`).
     * Другий шлях — страховка: навіть якщо перший з будь-якої причини не
     * спрацює, місце все одно пофарбується.
     */
    const busyLabels = new Set((result.busy ?? []).map((label) => String(label).trim()));
    const busySeatIds = new Set();
    for (const label of busyLabels) {
      const id = labelToSeatId(label);
      if (id) busySeatIds.add(id);
    }
    for (const node of mapSeatNodes()) {
      const id = seatIdOf(node);
      if (!id) continue;
      const label = seatIdToLabel(id);
      if (label && busyLabels.has(label)) busySeatIds.add(id);
    }

    // ЗБЕРІГАЄМО стан: інакше такт перемальовки бере порожню множину й знімає
    // щойно намальовані червоні місця (саме через це карта «не фарбувалась»).
    availability.busySeatIds = busySeatIds;

    // Показуємо цифри БАЗИ (сервер), а не кількість плиток на карті.
    // Причина: у клубі 49 місць, але оригінальна карта малює 47 позицій
    // (VIP-06 і VR-02 не мають місця на схемі). Ховати їх, підганяючи
    // цифри, не можна — лічильник має відповідати реальній базі.
    const serverCounts = result.counts;
    if (serverCounts && Number.isFinite(Number(serverCounts.total))) {
      availability.total = Number(serverCounts.total);
      availability.free = Number(serverCounts.free);
    } else {
      const prefix = categoryId ? ZONE_PREFIX_BY_SLUG[selection.zoneSlug] : "";
      const mapped = countMappedSeats(prefix);
      availability.total = mapped.total;
      availability.free = Math.max(0, mapped.total - mapped.busy);
    }
    availability.date = result.date ?? selection.date ?? "";
    availability.startHour = result.startHour ?? selection.startHour;
    availability.hours = result.hours ?? selection.hours;
    availability.error = "";
    // Раніше прапорець ставився лише в catch і ніколи не скидався: після ОДНІЄЇ
    // помилки мережі лічильники показували «—» до перезавантаження.
    availability.unverified = false;
    lastKey = key;

    paintSeats(busySeatIds);
    paintCounter(availability.free, availability.total);
  } catch (error) {
    availability.error = error?.message || "Не вдалося отримати доступність";
    console.warn("[Cybersfera] availability:", availability.error);

    /*
     * ВАЖЛИВО: якщо сервер не відповів, ми не маємо права показувати
     * вбудовані демо-бронювання бандла як реальні — саме через це карта
     * виглядала «вся червона». Чистимо фальшиві позначки й кажемо
     * користувачу правду: зайнятість не завантажилась.
     */
    clearFakeBusy();
    paintCounterUnavailable();
    availability.unverified = true;
    if (!availability.warnedAt || Date.now() - availability.warnedAt > 30000) {
      availability.warnedAt = Date.now();
      showToast("Не вдалося завантажити зайнятість місць. Оновлюю…", "error", 5000);
    }
  } finally {
    availability.loading = false;
    if (availability.pending) {
      availability.pending = false;
      window.setTimeout(() => refreshAvailability({ force: true }), 0);
    }
  }
  return availability;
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
    await refreshAvailability({ force: true });
    showBookingSuccess(result.booking, {
      onClose: () => {
        refreshAvailability({ force: true });
        // Оновлюємо екран, щоб місце одразу стало червоним.
        window.location.reload();
      },
    });
  } catch (error) {
    const code = error?.code || "";
    if (code === "SLOT_TAKEN" || /409/.test(String(error?.status ?? "")) || /зайняв це місце/.test(error?.message ?? "")) {
      showSeatTaken();
      await refreshAvailability({ force: true });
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

/** Чи це вибір зайнятого місця (блокуємо). */
function busySeatTarget(target) {
  let node = target instanceof Element ? target : null;
  while (node && node !== document.body) {
    if (node.tagName.toLowerCase() === "g" && node.classList.contains("seat")) {
      return node.classList.contains("seat-busy") ? node : null;
    }
    node = node.parentElement;
  }
  return null;
}

/* ================== запуск ================== */

let started = false;

/**
 * Вмикає все: підписку на події, realtime, опитування, перше завантаження.
 * Викликається з index.html (через bootstrap).
 */
export function installBookingBridge() {
  if (started) return;
  started = true;
  document.addEventListener("keydown", (event) => {
    if ((event.key === "Enter" || event.key === " ") && busySeatTarget(event.target)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);
  // React calls this for rendering AND click handling. Demo data never locks seats.
  window.__csSeatBusy = (id, date, time, hours) =>
    !availability.unverified && availability.date === date &&
    availability.startHour === Number(String(time).split(":")[0]) &&
    availability.hours === hours && availability.busySeatIds.has(id);

  /*
   * Діагностика для перевірки наживо: `window.__csDebug()` у консолі показує,
   * що саме міст знає про зайнятість. Секретів не містить.
   */
  console.info("[Cybersfera] міст зайнятості встановлено");
  try {
    window.__csDebug = () => ({
      date: availability.date,
      startHour: availability.startHour,
      hours: availability.hours,
      free: availability.free,
      total: availability.total,
      busy: [...availability.busySeatIds],
      error: availability.error,
      unverified: availability.unverified,
      loading: availability.loading,
      selection: readSelection(),
    });
  } catch {
    /* немає window — не критично */
  }

  /* 1. Клік: блокуємо зайняте місце, перехоплюємо «Підтвердити». */
  document.addEventListener(
    "click",
    (event) => {
      const busySeat = busySeatTarget(event.target);
      if (busySeat) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        showToast("Це місце зайняте на обраний час — обери інше", "error", 4000);
        return;
      }
      if (isConfirmButton(event.target)) confirmBooking(event);
    },
    true,
  );

  /* 2. Перше завантаження + періодичне оновлення (працює завжди). */
  refreshAvailability({ force: true });
  window.setInterval(() => {
    if (document.visibilityState === "visible") refreshAvailability({ force: true });
  }, POLL_MS);

  /*
   * 3. Такт синхронізації карти.
   *
   * Навіщо окремо: React перемальовує карту зі СВОЇМИ демо-бронюваннями
   * (червоні місця) і демо-цифрами. Після кожного перерендеру наші позначки
   * зникають. Раніше перемальовка залежала від запиту, а запит відкидався,
   * поки попередній «у польоті» — і карта залишалась червоною.
   *
   * Тепер раз на секунду звіряємо DOM із підтвердженим станом сервера:
   * дешево (кілька десятків вузлів) і гарантовано самовідновлюється.
   */
  window.setInterval(() => {
    if (document.visibilityState !== "visible") return;
    if (availability.unverified) {
      clearFakeBusy();
      paintCounterUnavailable();
      return;
    }
    if (!availability.date) return; // сервер ще не відповів — не вигадуємо
    paintSeats(availability.busySeatIds);
    paintCounter(availability.free, availability.total);
  }, 1000);

  /* 3. Realtime: миттєво, коли хтось забронював або скасував. */
  // Одна бронь на 8 місць × 12 год = 96 подій. Збираємо їх у ОДИН запит
  // (кожен refresh — це виконання серверної функції).
  let realtimeTimer = 0;
  subscribeSeatSlots(() => {
    window.clearTimeout(realtimeTimer);
    realtimeTimer = window.setTimeout(() => refreshAvailability({ force: true }), 400);
  }).catch(() => {
    /* без realtime лишається опитування */
  });

  /* 4. Перемальовка після перерендерів бандла ( React переписує класи). */
  let repaintTimer = 0;
  const scheduleRepaint = () => {
    window.clearTimeout(repaintTimer);
    repaintTimer = window.setTimeout(() => {
      if (availability.unverified) {
        // Сервер не підтвердив стан — React міг повернути демо-позначки.
        // Знімаємо їх і не показуємо жодних цифр, яких не підтверджено.
        clearFakeBusy();
        paintCounterUnavailable();
        return;
      }

      paintSeats(availability.busySeatIds);
      // Лічильник беремо з відповіді сервера (цифри бази), а не рахуємо
      // плитки на карті — інакше 49 місць у базі перетворювались би на 47.
      paintCounter(availability.free, availability.total);
    }, 60);
  };

  const root = document.getElementById("root") || document.body;
  if (typeof MutationObserver === "function") {
    // Класи місць змінює сам бандл → не зациклюємось: реагуємо лише на
    // зміни структури/атрибутів, а свою правку робимо після паузи.
    new MutationObserver((mutations) => {
      const onlyOurs = mutations.every(
        (m) => m.type === "attributes" && m.target instanceof Element && m.target.tagName.toLowerCase() === "g",
      );
      scheduleRepaint();
      if (onlyOurs) return;
      // Змінився вибір дати/часу/зони — перезапитуємо доступність.
      window.clearTimeout(scheduleRepaint._refetch);
      scheduleRepaint._refetch = window.setTimeout(() => refreshAvailability(), 350);
    }).observe(root, { subtree: true, childList: true, attributes: true });
  }
}
