import { listCategories, listPrices, listPricePackages } from "./appwrite-client.js";
import { getClubId } from "./club-id.js";

const ZONE_BY_SLUG = {
  "pc-comfort": "standard",
  "pc-vip": "vip",
  racing: "racing",
  playstation: "ps5",
  vr: "vr",
  lounge: "lounge",
};

const listeners = new Set();
let snapshot = { rates: {}, packages: [] };
let inFlight;
let timer;

function refreshPricing() {
  if (inFlight) return;
  const clubId = getClubId();
  inFlight = Promise.all([listCategories(clubId), listPrices(clubId), listPricePackages(clubId)])
    .then(([categories, prices, packages]) => {
      const byCategory = new Map(prices.rows.map(price => [price.categoryId, price]));
      const rates = {};
      for (const category of categories.rows) {
        const zone = ZONE_BY_SLUG[category.slug];
        const price = byCategory.get(category.$id);
        if (zone && price) rates[zone] = price;
      }
      snapshot = { rates, packages: packages.rows };
      for (const listener of listeners) listener();
    })
    .catch(error => console.warn("[QRBIX] Не вдалося оновити тарифи:", error.message))
    .finally(() => { inFlight = null; });
}

function refreshWhenVisible() {
  if (!document.hidden) refreshPricing();
}

export function subscribePricing(listener) {
  listeners.add(listener);
  if (listeners.size === 1) {
    refreshPricing();
    timer = setInterval(refreshWhenVisible, 15000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    }
  };
}

export function getPricing() {
  return snapshot;
}
