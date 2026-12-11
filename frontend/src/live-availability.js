import { getAvailability, listSeats, subscribeClubChanges } from "./appwrite-client.js";
import { getClubId } from "./club-id.js";

const listeners = new Set();
let snapshot = null;
let current = null;
let pending = false;

function publish(value) {
  snapshot = value;
  for (const listener of listeners) listener();
}

export async function refreshAvailability() {
  if (!current) return;
  if (pending) {
    current.refreshAgain = true;
    return;
  }
  const selection = current;
  pending = true;
  try {
    const params = { clubId: getClubId() };
    if (selection.categoryId) {
      params.categoryId = selection.categoryId;
      params.date = selection.date;
      params.startHour = Number(selection.time.split(":")[0]);
      params.hours = selection.hours;
      params.includeInventory = true;
    }
    const result = await getAvailability(params);
    const { free, total } = result.counts ?? {};
    if (!Number.isInteger(free) || !Number.isInteger(total) || free < 0 || free > total) {
      throw new Error("Некоректна відповідь доступності");
    }
    if (current !== selection) return;
    const seats = selection.categoryId
      ? result.inventory ?? (await listSeats(params.clubId)).rows
      : [];
    if (current !== selection) return;
    const activeLabels = new Set([...(result.free ?? []), ...result.busy]);
    publish({
      key: selection.key, free, total,
      busy: new Set(result.busy),
      seats: seats.filter(seat => seat.categoryId !== selection.categoryId || activeLabels.has(seat.label)),
      isPast: result.isPast === true,
      status: "ready",
    });
  } catch (error) {
    if (current === selection) publish({ key: selection.key, status: "error", seats: [], busy: new Set() });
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
    select(key, categoryId, date, time, hours) {
      const selection = { key, categoryId, date, time, hours };
      current = selection;
      publish(null);
      void refreshAvailability();
      return () => {
        if (current === selection) current = null;
      };
    },
  };

  let realtimeTimer;
  let bookingsChanged = false;
  subscribeClubChanges(["slots", "seats", "categories"], event => {
    bookingsChanged ||= event.events?.some(name => name.includes(".tables.slots."));
    window.clearTimeout(realtimeTimer);
    realtimeTimer = window.setTimeout(() => {
      if (!document.hidden) void refreshAvailability();
      if (bookingsChanged) window.dispatchEvent(new Event("qrbix-bookings-changed"));
      bookingsChanged = false;
    }, 350);
  });
  const refreshWhenVisible = () => {
    if (!document.hidden) void refreshAvailability();
  };
  document.addEventListener("visibilitychange", refreshWhenVisible);
  window.setInterval(refreshWhenVisible, 15000);
}
