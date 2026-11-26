/**
 * Mock-сторінка оплати Monobank (Фаза 4).
 *
 * Параметри URL:
 *   bookingId  — код/ID бронювання (довільний рядок)
 *   amount     — сума у КОПІЙКАХ (як в Appwrite), напр. 84000
 *   invoiceId  — необов'язково; інакше генерується mock_<timestamp>
 *   returnUrl  — куди повернутись поза Telegram (за замовчуванням "./")
 */

import { formatMoney } from "./format.js";
import { initTelegramApp } from "./telegram.js";

initTelegramApp({ showBackButton: () => true });

const params = new URLSearchParams(window.location.search);
const bookingId = params.get("bookingId") || "unknown";
const amount = Number(params.get("amount") || 0);
const invoiceId = params.get("invoiceId") || `mock_${Date.now()}`;
const returnUrl = params.get("returnUrl") || "./";

const $ = (id) => document.getElementById(id);

$("booking-id").textContent = bookingId;
$("invoice-id").textContent = invoiceId;
$("amount-display").textContent = formatMoney(amount);

/** Показує одну з трьох карток стану. */
function showCard(id) {
  for (const card of document.querySelectorAll(".card")) card.classList.add("hidden");
  $(id)?.classList.remove("hidden");
}

function simulatePayment() {
  const button = $("btn-pay");
  const spinner = $("spinner");
  const buttonText = $("btn-text");

  button.disabled = true;
  spinner.classList.remove("hidden");
  buttonText.textContent = "Обробка…";

  // Імітація мережевої затримки
  setTimeout(() => {
    spinner.classList.add("hidden");
    buttonText.textContent = "Успішно!";
    button.classList.replace("btn-primary", "btn-secondary");

    const status = $("status-display");
    status.textContent = "Оплачено ✅";
    status.style.color = "#22c55e";

    setTimeout(() => showCard("card-success"), 1500);
  }, 2000);
}

function returnToApp() {
  const tg = window.Telegram?.WebApp;
  if (tg) tg.close();
  else window.location.href = returnUrl;
}

$("btn-pay").addEventListener("click", simulatePayment);
$("btn-cancel").addEventListener("click", () => showCard("card-cancelled"));
for (const button of document.querySelectorAll("[data-return]")) {
  button.addEventListener("click", returnToApp);
}
