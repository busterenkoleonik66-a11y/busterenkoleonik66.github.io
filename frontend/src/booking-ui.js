/**
 * Екран підтвердження бронювання + акуратні повідомлення.
 *
 * Вимоги: жодних alert()/confirm()/prompt(). Показуємо власний оверлей у
 * стилістиці оригінального застосунку — кольори й шрифти беруться зі змінних
 * теми (`--acid`, `--signal`, `--surface`), тому дизайн не змінюється.
 *
 * Стилі додаються з JS (без правок index.html), один раз на сторінку.
 */

const STYLE_ID = "cs-booking-ui-styles";

const STYLES = `
.cs-overlay{position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;
  padding:20px;background:rgba(6,4,14,.82);backdrop-filter:blur(8px);animation:cs-fade .22s ease-out}
.cs-card{width:100%;max-width:420px;max-height:88vh;overflow:auto;padding:22px 20px 18px;border-radius:18px;
  background:var(--surface,#151028);border:1px solid color-mix(in oklab,var(--acid,#a78bfa) 45%,transparent);
  box-shadow:0 24px 70px rgba(0,0,0,.6),0 0 0 1px rgba(255,255,255,.03) inset;
  animation:cs-rise .32s cubic-bezier(.2,.9,.25,1.1)}
.cs-badge{display:flex;align-items:center;gap:12px;margin-bottom:16px}
.cs-check{flex:0 0 auto;width:46px;height:46px;border-radius:50%;display:grid;place-items:center;
  background:color-mix(in oklab,var(--acid,#a78bfa) 22%,transparent);
  border:1px solid color-mix(in oklab,var(--acid,#a78bfa) 60%,transparent);
  animation:cs-pop .42s cubic-bezier(.2,1.3,.3,1) both}
.cs-check svg{width:24px;height:24px;stroke:var(--acid,#a78bfa);fill:none;stroke-width:2.6;
  stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:30;stroke-dashoffset:30;
  animation:cs-draw .45s .18s ease-out forwards}
.cs-title{margin:0;font-size:16px;line-height:1.25;font-weight:800;letter-spacing:.02em;
  text-transform:uppercase;color:#fff}
.cs-sub{margin:2px 0 0;font-size:12px;opacity:.65;color:#fff}
.cs-code{margin:0 0 16px;padding:12px 14px;border-radius:12px;text-align:center;
  background:color-mix(in oklab,var(--acid,#a78bfa) 14%,transparent);
  border:1px dashed color-mix(in oklab,var(--acid,#a78bfa) 55%,transparent)}
.cs-code small{display:block;font-size:10px;letter-spacing:.14em;text-transform:uppercase;opacity:.7;color:#fff}
.cs-code b{display:block;margin-top:4px;font-size:19px;letter-spacing:.08em;color:var(--acid,#a78bfa)}
.cs-rows{margin:0 0 16px;display:flex;flex-direction:column;gap:9px}
.cs-row{display:flex;align-items:baseline;justify-content:space-between;gap:12px;
  padding-bottom:8px;border-bottom:1px solid rgba(255,255,255,.07)}
.cs-row:last-child{border-bottom:0;padding-bottom:0}
.cs-row dt{margin:0;font-size:10.5px;letter-spacing:.12em;text-transform:uppercase;opacity:.55;color:#fff}
.cs-row dd{margin:0;font-size:13.5px;font-weight:700;text-align:right;color:#fff}
.cs-row dd.cs-free{color:var(--acid,#a78bfa)}
.cs-btn{width:100%;padding:14px;border:0;border-radius:12px;cursor:pointer;font-weight:800;
  font-size:12.5px;letter-spacing:.1em;text-transform:uppercase;
  background:var(--acid,#a78bfa);color:#0b0716;transition:transform .12s ease,filter .12s ease}
.cs-btn:active{transform:scale(.985);filter:brightness(.95)}
.cs-toast-wrap{position:fixed;left:0;right:0;bottom:84px;z-index:9998;display:flex;justify-content:center;
  padding:0 16px;pointer-events:none}
.cs-toast{max-width:440px;padding:13px 16px;border-radius:14px;font-size:13px;line-height:1.45;
  color:#fff;background:rgba(20,14,32,.97);border:1px solid rgba(255,255,255,.12);
  box-shadow:0 14px 40px rgba(0,0,0,.5);animation:cs-rise .26s ease-out;pointer-events:auto}
.cs-toast--error{border-color:color-mix(in oklab,var(--signal,#f43f5e) 65%,transparent);
  background:color-mix(in oklab,var(--signal,#f43f5e) 18%,rgba(20,14,32,.97))}
.cs-toast--ok{border-color:color-mix(in oklab,var(--acid,#a78bfa) 65%,transparent)}
@keyframes cs-fade{from{opacity:0}to{opacity:1}}
@keyframes cs-rise{from{opacity:0;transform:translateY(14px) scale(.98)}to{opacity:1;transform:none}}
@keyframes cs-pop{0%{transform:scale(.6);opacity:0}60%{transform:scale(1.08)}100%{transform:scale(1);opacity:1}}
@keyframes cs-draw{to{stroke-dashoffset:0}}
@media (prefers-reduced-motion:reduce){.cs-overlay,.cs-card,.cs-check,.cs-check svg,.cs-toast{animation:none}
  .cs-check svg{stroke-dashoffset:0}}
`;

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = STYLES;
  document.head.appendChild(style);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Гривні з копійок. */
function money(kopecks, currency = "UAH") {
  const value = Math.round(Number(kopecks ?? 0) / 100);
  return `${value.toLocaleString("uk-UA")} ${currency === "UAH" ? "₴" : currency}`;
}

/** Дата "2026-11-28" → "28 листопада 2026". */
function prettyDate(date) {
  const parsed = new Date(`${date}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return String(date ?? "");
  return parsed.toLocaleDateString("uk-UA", { day: "numeric", month: "long", year: "numeric" });
}

/**
 * Показує екран успішного бронювання. Викликати ЛИШЕ після відповіді сервера.
 *
 * @param {object} booking відповідь `create-booking` (booking DTO)
 * @param {{ clubName?: string, onClose?: () => void }} [options]
 */
export function showBookingSuccess(booking, options = {}) {
  ensureStyles();

  const overlay = el("div", "cs-overlay");
  const card = el("div", "cs-card");

  const badge = el("div", "cs-badge");
  const check = el("div", "cs-check");
  // SVG створюємо через createElementNS (правило проєкту: без innerHTML).
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const tick = document.createElementNS(svgNS, "path");
  tick.setAttribute("d", "M4 12.5 9.5 18 20 6.5");
  svg.append(tick);
  check.append(svg);
  const titles = el("div");
  titles.append(
    el("h2", "cs-title", "Бронювання підтверджено"),
    el("p", "cs-sub", "Місце закріплено за тобою"),
  );
  badge.append(check, titles);

  const codeBlock = el("div", "cs-code");
  codeBlock.append(el("small", "", "Номер бронювання"), el("b", "", booking.code || "—"));

  const list = el("dl", "cs-rows");
  const addRow = (label, value, className) => {
    const row = el("div", "cs-row");
    row.append(el("dt", "", label), el("dd", className ?? "", value));
    list.append(row);
  };

  const seats = Array.isArray(booking.seatIds) ? booking.seatIds.join(", ") : booking.seatId || "—";
  addRow("Клуб", options.clubName || "Cybersfera · Івано-Франківськ");
  addRow("Послуга", booking.categoryName || "—");
  addRow("Місце", seats);
  addRow("Дата", prettyDate(booking.date));
  addRow(
    "Час",
    `${String(booking.startHour ?? 0).padStart(2, "0")}:00 – ${String(booking.endHour ?? 0).padStart(2, "0")}:00`,
  );
  addRow("Тривалість", `${booking.hours ?? 0} год`);
  addRow("Вартість", money(booking.totalAmount, booking.currency), "cs-free");
  addRow(
    "Оплата",
    booking.paymentStatusLabel || (booking.paymentStatus === "paid" ? "Оплачено" : "Оплата на ресепшені"),
  );

  const button = el("button", "cs-btn", "Готово");
  const close = () => {
    overlay.remove();
    document.removeEventListener("keydown", onKey);
    options.onClose?.();
  };
  const onKey = (event) => {
    if (event.key === "Escape") close();
  };
  button.addEventListener("click", close);
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) close();
  });
  document.addEventListener("keydown", onKey);

  card.append(badge, codeBlock, list, button);
  overlay.append(card);
  document.body.append(overlay);
  button.focus();
}

/**
 * Коротке повідомлення знизу екрана.
 * @param {string} message
 * @param {"error" | "ok"} [tone]
 * @param {number} [ttlMs]
 */
export function showToast(message, tone = "error", ttlMs = 6000) {
  ensureStyles();

  let wrap = document.querySelector(".cs-toast-wrap");
  if (!wrap) {
    wrap = el("div", "cs-toast-wrap");
    document.body.append(wrap);
  }

  const toast = el("div", `cs-toast cs-toast--${tone}`, message);
  wrap.replaceChildren(toast);
  window.clearTimeout(showToast._timer);
  showToast._timer = window.setTimeout(() => {
    toast.remove();
    if (!wrap.childElementCount) wrap.remove();
  }, ttlMs);
}

/** Повідомлення про конфлікт — саме той текст, який просив власник. */
export function showSeatTaken() {
  showToast("На жаль, це місце щойно забронювали. Обери інше", "error", 7000);
}