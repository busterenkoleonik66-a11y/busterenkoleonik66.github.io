/**
 * Реальне бронювання для Telegram Mini App.
 *
 * Навіщо окрема сторінка: UI-бандл (`app.js`) не робить ЖОДНОГО запиту до
 * бекенду (перевірено: `executions` — 0 згадок), його бронювання існує лише
 * в памʼяті. Тому справжній потік живе тут і викликає серверну функцію `api`.
 *
 * Потік: Telegram initData → сесія Appwrite → категорії/ціни/місця/слоти →
 * створення бронювання на сервері → показ результату → скасування.
 *
 * Уся безпека — на сервері: `userId` береться із сесії, клуб — із конфігурації,
 * ціну й конфлікти перевіряє функція. Клієнт лише надсилає вибір.
 */

import { h, clear } from "./dom.js";
import { formatMoney, pad2, formatDateTime } from "./format.js";
import { getClubId } from "./club-id.js";
import { initTelegramApp } from "./telegram.js";
import {
  authTelegram,
  createSessionFromToken,
  getCurrentUser,
  listCategories,
  listPrices,
  listPricePackages,
  listSeats,
  listBookedSlots,
  listMyBookings,
  createBooking,
  cancelBooking,
} from "./appwrite-client.js";
import { quoteBooking } from "./pricing.js";

const OPEN_HOUR = 11;
const CLOSE_HOUR = 23;
const STORAGE_KEY = "cybersfera:user";

const root = document.getElementById("app");

const state = {
  clubId: getClubId(),
  user: null,
  /** Причина, чому вхід не вдався (показуємо користувачу замість заглушки). */
  authError: "",
  tgInfo: null,
  categories: [],
  prices: new Map(),
  seats: new Map(),
  booked: new Set(),
  bookings: [],
  categoryId: "",
  date: "",
  fromHour: 18,
  toHour: 20,
  selected: [],
  busy: false,
};

/* ---------- утиліти ---------- */

function isoDay(offset = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return date.toISOString().slice(0, 10);
}

function humanDate(iso) {
  return new Date(`${iso}T12:00:00`).toLocaleDateString("uk-UA", {
    weekday: "short",
    day: "numeric",
    month: "long",
  });
}

function toast(message, type = "info") {
  let container = document.getElementById("toast");
  if (!container) {
    container = h("div", { id: "toast" });
    document.body.append(container);
  }
  const node = h("div", { className: `toast toast-${type}` }, message);
  container.append(node);
  setTimeout(() => node.remove(), 4000);
}

const CATEGORY_TONE = {
  "pc-vip": "vip",
  "pc-comfort": "comfort",
  racing: "racing",
  playstation: "ps5",
  vr: "vr",
};

/* ---------- авторизація ---------- */

async function ensureSession() {
  // Сесія вже є?
  try {
    const user = await getCurrentUser();
    state.user = user;
    return true;
  } catch {
    /* сесії немає — авторизуємось через Telegram */
  }

  const tg = window.Telegram?.WebApp;
  const initData = tg?.initData || "";
  state.tgInfo = {
    hasTelegram: Boolean(tg),
    hasInitData: Boolean(initData),
    initDataLength: initData.length,
    platform: tg?.platform ?? "(немає)",
    version: tg?.version ?? "(немає)",
  };

  if (!initData) {
    state.authError = tg
      ? "Telegram відкрився, але не передав initData. Відкрий застосунок кнопкою бота (Menu Button або /start), а не як звичайне посилання."
      : "Сторінка відкрита поза Telegram. Відкрий її через бота @pcclubtestleobot.";
    return false;
  }

  try {
    const auth = await authTelegram({ initData, clubId: state.clubId });
    if (!auth?.userId || !auth?.token) {
      throw new Error("auth-telegram не повернула userId/token");
    }
    await createSessionFromToken(auth.userId, auth.token);
    state.user = await getCurrentUser();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ userId: auth.userId }));
    } catch {
      /* приватний режим */
    }
    return true;
  } catch (error) {
    // Показуємо РЕАЛЬНУ причину, а не загальне «немає входу».
    state.authError = `Не вдалося авторизуватися: ${error?.message ?? error}`;
    console.error("[booking] auth failed:", error);
    return false;
  }
}

/* ---------- дані ---------- */

function slotKey(seatId, hour) {
  return `${seatId}|${hour}`;
}

async function loadBookedSlots() {
  const { rows } = await listBookedSlots(state.clubId, state.date);
  state.booked = new Set(rows.filter((row) => row.status !== "cancelled").map((row) => slotKey(row.seatId, row.hour)));
}

async function loadBookings() {
  const { rows } = await listMyBookings(state.user.$id);
  state.bookings = rows;
}

async function loadCatalogue() {
  const [{ rows: categories }, { rows: prices }, { rows: packages }] = await Promise.all([
    listCategories(state.clubId),
    listPrices(state.clubId),
    listPricePackages(state.clubId),
  ]);
  state.categories = categories;
  state.prices = new Map(prices.map((price) => [price.categoryId, price]));
  state.packages = packages;

  state.seats = new Map();
  for (const category of categories) {
    const { rows } = await listSeats(state.clubId, category.$id);
    state.seats.set(category.$id, rows);
  }

  if (!state.categoryId && categories.length) {
    state.categoryId = categories.find((c) => c.slug === "pc-comfort")?.$id ?? categories[0].$id;
  }
}

/** Чи зайняте місце в діапазоні годин. */
function isSeatBusy(seatId, from, to) {
  for (let hour = from; hour < to; hour += 1) {
    if (state.booked.has(slotKey(seatId, hour))) return true;
  }
  return false;
}

function pricePerHour(categoryId) {
  return state.prices.get(categoryId)?.pricePerHour;
}

/* ---------- рендер ---------- */

function render() {
  if (!root) return;
  clear(root);

  if (!state.user) {
    const info = state.tgInfo;
    root.append(
      h("div", { className: "gate" }, [
        h("h1", {}, "Cybersfera"),
        h("p", { className: "gate-error" }, state.authError || "Потрібен вхід через Telegram."),
        h(
          "button",
          {
            className: "primary",
            onClick: () => {
              state.authError = "";
              start();
            },
          },
          "Спробувати ще раз",
        ),
        info
          ? h("dl", { className: "diag" }, [
              h("div", { className: "row" }, [h("dt", {}, "Telegram"), h("dd", {}, info.hasTelegram ? "є" : "немає")]),
              h("div", { className: "row" }, [h("dt", {}, "initData"), h("dd", {}, info.hasInitData ? `${info.initDataLength} символів` : "порожній")]),
              h("div", { className: "row" }, [h("dt", {}, "platform"), h("dd", {}, info.platform)]),
              h("div", { className: "row" }, [h("dt", {}, "version"), h("dd", {}, info.version)]),
            ])
          : null,
        h("p", { className: "muted small" }, `Бот: @pcclubtestleobot · клуб ${state.clubId}`),
        h("p", { className: "muted small" }, "Якщо відкриваєш у браузері — так і має бути: Mini App працює лише всередині Telegram."),
      ]),
    );
    return;
  }

  root.append(renderHeader(), renderZones(), renderWhen(), renderSeats(), renderSummary(), renderBookings());
}

function renderHeader() {
  const name = state.user.name || state.user.email || "Гравець";
  return h("header", { className: "head" }, [
    h("div", {}, [
      h("span", { className: "kicker" }, "Cybersfera.if"),
      h("h1", {}, "Бронювання"),
    ]),
    h("span", { className: "user" }, name),
  ]);
}

function renderZones() {
  return h("section", {}, [
    h("h2", {}, "01 · Зона"),
    h(
      "div",
      { className: "zones" },
      state.categories.map((category) => {
        const tone = CATEGORY_TONE[category.slug] ?? "comfort";
        const active = category.$id === state.categoryId;
        const seats = state.seats.get(category.$id) ?? [];
        return h(
          "button",
          {
            className: `zone zone-${tone}${active ? " active" : ""}`,
            onClick: () => {
              state.categoryId = category.$id;
              state.selected = [];
              render();
            },
          },
          [
            h("span", { className: "zone-name" }, category.name),
            h("span", { className: "zone-meta" }, `${seats.length} місць · ${formatMoney(pricePerHour(category.$id))}/год`),
          ],
        );
      }),
    ),
  ]);
}

function renderWhen() {
  const days = Array.from({ length: 7 }, (_, index) => isoDay(index));
  return h("section", {}, [
    h("h2", {}, "02 · Коли"),
    h(
      "div",
      { className: "days" },
      days.map((day) => {
        const active = day === state.date;
        const parsed = new Date(`${day}T12:00:00`);
        return h(
          "button",
          {
            className: `day${active ? " active" : ""}`,
            onClick: async () => {
              state.date = day;
              state.selected = [];
              await refreshAvailability();
            },
          },
          [
            h("span", { className: "day-wd" }, parsed.toLocaleDateString("uk-UA", { weekday: "short" })),
            h("span", { className: "day-num" }, String(parsed.getDate())),
          ],
        );
      }),
    ),
    h("div", { className: "hours" }, [
      h(
        "label",
        {},
        ["З якої", h("select", {
          value: String(state.fromHour),
          onChange: (event) => {
            state.fromHour = Number(event.target.value);
            if (state.toHour <= state.fromHour) state.toHour = Math.min(CLOSE_HOUR, state.fromHour + 1);
            state.selected = [];
            render();
          },
        }, Array.from({ length: CLOSE_HOUR - OPEN_HOUR }, (_, i) => OPEN_HOUR + i).map((hour) => h("option", { value: String(hour) }, `${pad2(hour)}:00`)))],
      ),
      h(
        "label",
        {},
        ["По яку", h("select", {
          value: String(state.toHour),
          onChange: (event) => {
            state.toHour = Number(event.target.value);
            state.selected = [];
            render();
          },
        }, Array.from({ length: CLOSE_HOUR - state.fromHour }, (_, i) => state.fromHour + 1 + i).map((hour) => h("option", { value: String(hour) }, `${pad2(hour)}:00`)))],
      ),
    ]),
    h("p", { className: "hint" }, `${humanDate(state.date)} · ${state.toHour - state.fromHour} год`),
  ]);
}

function renderSeats() {
  const seats = state.seats.get(state.categoryId) ?? [];
  const busyCount = seats.filter((seat) => isSeatBusy(seat.slotKey, state.fromHour, state.toHour)).length;

  return h("section", {}, [
    h("h2", {}, `03 · Місце (вільно ${seats.length - busyCount} з ${seats.length})`),
    h(
      "div",
      { className: "seats" },
      seats.map((seat) => {
        const busy = isSeatBusy(seat.slotKey, state.fromHour, state.toHour);
        // У стані зберігаємо МІТКУ місця (S01, PKC-01) — саме її чекає сервер.
        const chosen = state.selected.includes(seat.label);
        return h(
          "button",
          {
            className: `seat${busy ? " busy" : ""}${chosen ? " chosen" : ""}`,
            disabled: busy,
            onClick: () => {
              state.selected = chosen
                ? state.selected.filter((id) => id !== seat.label)
                : [...state.selected, seat.label];
              render();
            },
          },
          [h("span", {}, seat.label), h("span", { className: "seat-note" }, busy ? "зайнято" : chosen ? "обрано" : "")],
        );
      }),
    ),
  ]);
}

function renderSummary() {
  const hours = state.toHour - state.fromHour;
  const quote = quoteBooking(state.prices.get(state.categoryId), state.packages, hours, state.selected.length);
  const category = state.categories.find((c) => c.$id === state.categoryId);

  const button = h(
    "button",
    { className: "primary", disabled: state.busy || !state.selected.length || !quote, onClick: submit },
    state.busy ? "Створюємо…" : state.selected.length ? "Підтвердити бронювання" : "Обери місце",
  );

  return h("section", { className: "card summary" }, [
    h("h2", {}, "04 · Підсумок"),
    h("dl", {}, [
      row("Зона", category?.name ?? "—"),
      row("Дата", humanDate(state.date)),
      row("Час", `${pad2(state.fromHour)}:00 – ${pad2(state.toHour)}:00 (${hours} год)`),
      row("Місць", String(state.selected.length)),
      row("Оплата", "на місці (онлайн вимкнено)"),
      row("До сплати", quote ? formatMoney(quote.total) : "Тариф недоступний"),
    ]),
    button,
  ]);
}

function row(label, value) {
  return h("div", { className: "row" }, [h("dt", {}, label), h("dd", {}, value)]);
}

function renderBookings() {
  const active = state.bookings.filter((b) => ["pending", "confirmed", "active"].includes(b.status));
  return h("section", {}, [
    h("h2", {}, `Мої бронювання (${active.length})`),
    active.length
      ? h(
          "div",
          { className: "list" },
          active.map((booking) =>
            h("article", { className: "booking" }, [
              h("div", {}, [
                h("strong", {}, booking.code || booking.$id),
                h("span", { className: "muted" }, ` · ${booking.date} ${pad2(booking.startHour)}:00–${pad2(booking.endHour)}:00`),
                h("div", { className: "muted small" }, `${booking.seatLabel || booking.seatId} · ${formatMoney(booking.totalAmount)} · ${booking.status}`),
              ]),
              h(
                "button",
                {
                  className: "ghost",
                  onClick: async () => {
                    if (!confirm("Скасувати це бронювання?")) return;
                    try {
                      await cancelBooking(booking.$id);
                      toast("Бронювання скасовано", "success");
                      await refreshAvailability();
                    } catch (error) {
                      toast(error.message, "error");
                    }
                  },
                },
                "Скасувати",
              ),
            ]),
          ),
        )
      : h("p", { className: "muted" }, "Ще немає активних бронювань."),
  ]);
}

/* ---------- дії ---------- */

async function refreshAvailability() {
  await Promise.all([loadBookedSlots(), loadBookings()]);
  render();
}

async function submit() {
  state.busy = true;
  render();
  try {
    const result = await createBooking({
      categoryId: state.categoryId,
      date: state.date,
      startHour: state.fromHour,
      // Серверний контракт: передаємо КІЛЬКІСТЬ ГОДИН, а не endHour —
      // endHour обчислює функція (і сама перевіряє ліміти клубу).
      hours: state.toHour - state.fromHour,
      seats: state.selected,
      clientRequestId: `web-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    });
    const code = result?.booking?.code ?? "";
    toast(code ? `Готово! Код броні: ${code}` : "Бронювання створено", "success");
    state.selected = [];
    await refreshAvailability();
  } catch (error) {
    toast(error.message, "error");
  } finally {
    state.busy = false;
    render();
  }
}

/* ---------- старт ---------- */

async function start() {
  initTelegramApp({ showBackButton: () => false });
  state.date = isoDay(0);

  render();
  try {
    const authorized = await ensureSession();
    if (!authorized) {
      render();
      return;
    }
    await loadCatalogue();
    await refreshAvailability();
  } catch (error) {
    console.error("[booking] старт не вдався:", error);
    state.authError = `Помилка завантаження: ${error?.message ?? error}`;
    render();
  }
}

start();
