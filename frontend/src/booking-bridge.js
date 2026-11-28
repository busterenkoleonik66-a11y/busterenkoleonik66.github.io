/**
 * Міст між ОРИГІНАЛЬНИМ інтерфейсом (app.js) і справжнім backend.
 *
 * Проблема: оригінальний бандл не робить жодного запиту до API (перевірено:
 * `executions` = 0). Його кнопка «Підтвердити» лише дописує бронювання в
 * localStorage, тобто показує успіх, якого на сервері не було.
 *
 * Рішення: перехоплюємо натискання САМЕ цієї кнопки й відкриваємо справжній
 * потік бронювання (`booking.html`), який створює бронь через функцію `api`
 * з перевіркою зайнятості місця.
 *
 * Дизайн при цьому не змінюється: не додається жодного елемента, стилю чи
 * екрана — лише підмінюється дія однієї кнопки.
 */

import { getClubId } from "./club-id.js";

/** Куди ведемо замовлення (справжній потік звертається до API). */
const BOOKING_PAGE = "booking.html";

/** Точний текст кнопки підтвердження в оригінальному бандлі. */
const CONFIRM_TEXT = "підтвердити";

/** Службові позначки, які НЕ є кнопкою підтвердження. */
const NOT_A_BUTTON = ["підтверджено", "підтверджені"];

function normalize(text) {
  return String(text ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Знаходить найближчий клікабельний елемент (у бандлі це <button>/<div>). */
function clickableTarget(node) {
  let el = node instanceof Element ? node : null;
  while (el && el !== document.body) {
    const tag = el.tagName.toLowerCase();
    if (tag === "button" || tag === "a" || el.getAttribute("role") === "button") return el;
    el = el.parentElement;
  }
  return null;
}

/** true, якщо натиснуто саме кнопку підтвердження бронювання. */
function isBookingConfirm(node) {
  const el = clickableTarget(node);
  if (!el) return false;

  const text = normalize(el.textContent);
  if (NOT_A_BUTTON.includes(text)) return false;
  return text.startsWith(CONFIRM_TEXT);
}

/** Переходить у справжній потік бронювання, зберігаючи контекст Telegram. */
function openRealBooking() {
  const url = new URL(BOOKING_PAGE, window.location.href);
  url.searchParams.set("club", getClubId());

  const startParam = window.Telegram?.WebApp?.initDataUnsafe?.start_param;
  if (startParam) url.searchParams.set("start_param", String(startParam));

  window.location.assign(url.toString());
}

/**
 * Вмикає перехоплення. Викликається з index.html (через bootstrap), щоб
 * оригінальний інтерфейс не «підтверджував» бронювання, якого немає на сервері.
 */
export function installBookingBridge() {
  document.addEventListener(
    "click",
    (event) => {
      if (!isBookingConfirm(event.target)) return;
      // Зупиняємо локальну (фейкову) обробку бандла і йдемо у справжній потік.
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      openRealBooking();
    },
    true, // capture: перехоплюємо раніше за обробники бандла
  );
}
