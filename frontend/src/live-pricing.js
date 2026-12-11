import { listCategories, listPrices, listPricePackages, subscribeClubChanges } from "./appwrite-client.js";
import { getClubId } from "./club-id.js";
import { categoryLayout } from "./seat-map.js";

const listeners = new Set();
let snapshot = { categories: [], rates: {}, packages: [], status: "loading" };
let inFlight;
let refreshAgain = false;
let timer;
let realtimeTimer;
let unsubscribe;

function publish(next) {
  snapshot = next;
  for (const listener of listeners) listener();
}

export function refreshPricing() {
  if (inFlight) {
    refreshAgain = true;
    return inFlight;
  }

  const clubId = getClubId();
  inFlight = Promise.all([listCategories(clubId), listPrices(clubId), listPricePackages(clubId)])
    .then(([categories, prices, packages]) => publish({
      categories: categories.rows.map(row => ({ ...row, layout: categoryLayout(row.slug) })),
      rates: Object.fromEntries(prices.rows.map(price => [price.categoryId, price])),
      packages: packages.rows,
      status: "ready",
    }))
    .catch(error => {
      if (snapshot.status !== "ready") publish({ ...snapshot, status: "error" });
      console.warn("[QRBIX] Catalogue:", error.message);
    })
    .finally(() => {
      inFlight = null;
      if (refreshAgain) {
        refreshAgain = false;
        if (listeners.size) void refreshPricing();
      }
    });
  return inFlight;
}

function refreshWhenVisible() {
  if (!document.hidden) void refreshPricing();
}

export function subscribePricing(listener) {
  listeners.add(listener);
  if (listeners.size === 1) {
    void refreshPricing();
    timer = setInterval(refreshWhenVisible, 15000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    unsubscribe = subscribeClubChanges(["categories", "prices", "price_packages"], () => {
      clearTimeout(realtimeTimer);
      realtimeTimer = setTimeout(refreshWhenVisible, 200);
    });
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      clearInterval(timer);
      clearTimeout(realtimeTimer);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      unsubscribe?.();
    }
  };
}

export function getPricing() {
  return snapshot;
}
