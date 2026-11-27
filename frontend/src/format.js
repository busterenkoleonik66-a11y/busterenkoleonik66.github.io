/**
 * Форматування грошей, дат і часу.
 * Єдине місце для цих перетворень — раніше функція форматування грошей
 * була скопійована в трьох файлах.
 */

/** Двозначне число: 7 → "07". */
export function pad2(value) {
  return String(value).padStart(2, "0");
}

/**
 * Копійки → рядок у гривнях: 84000 → "840,00 ₴", 1890000 → "18 900,00 ₴".
 * Пробіл як розділювач тисяч — у тому ж стилі, що й суми в UI-бандлі.
 * @param {number} kopecks
 */
export function formatMoney(kopecks) {
  const value = Number(kopecks);
  if (!Number.isFinite(value)) return "—";
  const [whole, fraction] = (value / 100).toFixed(2).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${grouped},${fraction} ₴`;
}

/**
 * Час початку/кінця сесії: (19, 3) → "19:00 – 22:00".
 * @param {number} startHour
 * @param {number} endHour
 */
export function formatHourRange(startHour, endHour) {
  return `${pad2(startHour)}:00 – ${pad2(endHour)}:00`;
}

/**
 * ISO-дата → локальний рядок "24.11.2026, 19:00".
 * Некоректна/порожня дата → "—" (а не "Invalid Date" у таблиці).
 * @param {string} iso
 */
export function formatDateTime(iso) {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("uk-UA", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
