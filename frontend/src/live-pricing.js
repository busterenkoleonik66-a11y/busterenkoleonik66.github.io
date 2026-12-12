import { clubPage } from "./club-page.js";
import { readClubSettings, listCategories, listPrices, listPricePackages, subscribeClubChanges } from "./appwrite-client.js";
import { getClubId } from "./club-id.js";
import { categoryLayout } from "./seat-map.js";

const listeners = new Set();
let snapshot = { page: clubPage({ workingHours: {home: {showHours:false, promos:[]}} }), categories: [], rates: {}, packages: [], status: "loading" };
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
  inFlight = Promise.all([listCategories(clubId), listPrices(clubId), listPricePackages(clubId), readClubSettings(clubId).catch(() => null)])
    .then(([categories, prices, packages, settings]) => publish({
      page: settings ? clubPage(settings) : snapshot.page,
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
    unsubscribe = subscribeClubChanges(["categories", "prices", "price_packages", "settings"], () => {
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
