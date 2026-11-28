/**
 * Зіставлення місць: мітки в базі ↔ id на карті оригінального UI.
 *
 * Оригінальний бандл малює карту з фіксованими id:
 *   S01–S31 (COMFORT), V01–V05 (VIP), R01–R04 (RACING),
 *   P01–P05 (PS5), X01 (VR), L01 (LOUNGE).
 * У базі місця мають стабільні мітки:
 *   PKC-01…, VIP-01…, RC-01…, PS-01…, VR-01…, LNG-01.
 *
 * Функції тут чисті (без DOM), тому їх перевіряє `npm run check` і тести.
 */

/** Префікс мітки в базі → префікс id на карті. */
const DB_PREFIX_TO_MAP = {
  PKC: "S",
  VIP: "V",
  RC: "R",
  PS: "P",
  VR: "X",
  LNG: "L",
};

/** Префікс id на карті → префікс мітки в базі. */
const MAP_PREFIX_TO_DB = {
  S: "PKC",
  V: "VIP",
  R: "RC",
  P: "PS",
  X: "VR",
  L: "LNG",
};

/**
 * Мітка в базі → id на карті.
 * @param {string} label напр. "PKC-04"
 * @returns {string} напр. "S04" або "" якщо такого місця немає на карті
 */
export function labelToSeatId(label) {
  const match = /^([A-Z]{2,4})-(\d{1,3})$/i.exec(String(label ?? "").trim());
  if (!match) return "";
  const prefix = DB_PREFIX_TO_MAP[match[1].toUpperCase()];
  if (!prefix) return "";
  return `${prefix}${match[2].padStart(2, "0")}`;
}

/**
 * id на карті → мітка в базі.
 * @param {string} seatId напр. "S04"
 * @returns {string} напр. "PKC-04" або ""
 */
export function seatIdToLabel(seatId) {
  const match = /^([A-Z])(\d{1,3})$/i.exec(String(seatId ?? "").trim());
  if (!match) return "";
  const prefix = MAP_PREFIX_TO_DB[match[1].toUpperCase()];
  if (!prefix) return "";
  return `${prefix}-${match[2].padStart(2, "0")}`;
}

/** Мітки з бази → множина id на карті (невалідні відкидаємо). */
function labelsToSeatIds(labels) {
  const ids = new Set();
  for (const label of labels ?? []) {
    const id = labelToSeatId(label);
    if (id) ids.add(id);
  }
  return ids;
}

/** Чи зайняте місце в цьому інтервалі (за відповіддю сервера). */
export function isSeatBusy(seatId, busySeatIds) {
  return busySeatIds instanceof Set ? busySeatIds.has(seatId) : false;
}