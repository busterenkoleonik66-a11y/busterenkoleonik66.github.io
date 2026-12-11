/** Розрахунок у копійках за правилами API create-booking. */
export function quoteBooking(price, packages, hours, seats) {
  if (!price) return null;
  const base = price.pricePerHour * hours;
  const perSeat = packages.reduce((lowest, pack) =>
    pack.categoryId === price.categoryId && pack.hours === hours
      ? Math.min(lowest, pack.price)
      : lowest, base);
  return { total: perSeat * seats, packageApplied: perSeat < base };
}

const hryvnias = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 2 });

export function priceNumber(kopecks) {
  return kopecks == null ? "—" : hryvnias.format(kopecks / 100);
}
