import { getAvailability, listCategories, subscribeSeatSlots } from "./appwrite-client.js";
import { getClubId } from "./club-id.js";
import { labelToSeatId } from "./seat-map.js";

const categorySlugs = {
  standard: "pc-comfort", vip: "pc-vip", racing: "racing",
  ps5: "playstation", vr: "vr", lounge: "lounge",
};
const listeners = new Set();
let snapshot = null;
let current = null;
let generation = 0;
let pending = false;
let categoryCache;

function publish(value) {
  snapshot = value;
  for (const listener of listeners) listener();
}

async function categoryIdFor(clubId, zone) {
  const slug = categorySlugs[zone];
  if (!slug) throw new Error("Невідома категорія");
  const cached = categoryCache?.clubId === clubId && categoryCache.ids.get(slug);
  if (cached) return cached;
  const { rows } = await listCategories(clubId);
  const ids = new Map(rows.map(row => [row.slug, row.$id]));
  categoryCache = { clubId, ids };
  if (!ids.has(slug)) throw new Error("Категорія недоступна");
  return ids.get(slug);
}

export async function refreshAvailability() {
  if (!current) return;
  if (pending) {
    current.refreshAgain = true;
    return;
  }
  const selection = current;
  const request = ++generation;
  pending = true;
  try {
    const params = { clubId: getClubId() };
    if (selection.zone) {
      params.categoryId = await categoryIdFor(params.clubId, selection.zone);
      params.date = selection.date;
      params.startHour = Number(selection.time.split(":")[0]);
      params.hours = selection.hours;
    }
    const result = await getAvailability(params);
    const { free, total } = result.counts ?? {};
    if (!Number.isInteger(free) || !Number.isInteger(total) || free < 0 || free > total) {
      throw new Error("Некоректна відповідь доступності");
    }
    if (request === generation) {
      publish({ key: selection.key, free, total, busy: new Set(result.busy.map(labelToSeatId).filter(Boolean)) });
    }
  } catch (error) {
    if (request === generation) publish(null);
    console.warn("[QRBIX] Доступність місць:", error.message);
  } finally {
    pending = false;
    if (current?.refreshAgain) {
      current.refreshAgain = false;
      void refreshAvailability();
    }
  }
}

export function installLiveAvailability() {
  window.qrbixAvailability = {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    snapshot: () => snapshot,
    select(key, zone, date, time, hours) {
      current = { key, zone, date, time, hours };
      generation++;
      publish(null);
      void refreshAvailability();
      return () => {
        if (current?.key !== key) return;
        current = null;
        generation++;
      };
    },
  };

  let realtimeTimer;
  subscribeSeatSlots(() => {
    window.clearTimeout(realtimeTimer);
    realtimeTimer = window.setTimeout(() => {
      void refreshAvailability();
      window.dispatchEvent(new Event("qrbix-bookings-changed"));
    }, 400);
  });
  const refreshWhenVisible = () => {
    if (document.visibilityState === "visible") void refreshAvailability();
  };
  document.addEventListener("visibilitychange", refreshWhenVisible);
  window.setInterval(refreshWhenVisible, 15000);
}
