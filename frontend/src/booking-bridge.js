import { cancelBooking, createBooking } from "./appwrite-client.js";
import { showBookingSuccess, showSeatTaken, showToast } from "./booking-ui.js";
import { installLiveAvailability, refreshAvailability } from "./live-availability.js";
import { refreshPricing } from "./live-pricing.js";

const REQUEST_ID_TTL_MS = 10 * 60 * 1000;
let busy = false;

function requestIdFor(key) {
  const storageKey = `qrbix:req:${key}`;
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) || "null");
    if (saved?.id && Date.now() - saved.ts < REQUEST_ID_TTL_MS) return saved.id;
  } catch {
    // The WebView can disable session storage.
  }
  const id = `ui-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  try {
    sessionStorage.setItem(storageKey, JSON.stringify({ id, ts: Date.now() }));
  } catch {
    // The API still guards against duplicate slots.
  }
  return id;
}

export async function submitBooking({ categoryId, date, startHour, hours, seats, expectedTotal }) {
  if (busy) return false;
  busy = true;
  const key = [categoryId, date, startHour, hours, [...seats].sort().join(","), expectedTotal].join("|");

  try {
    if (!await window.qrbixAuthReady) {
      showToast("Для бронювання відкрий мініапку в Telegram.", "error");
      return false;
    }
    const clientRequestId = requestIdFor(key);
    const { booking } = await createBooking({ categoryId, date, startHour, hours, seats, expectedTotal, clientRequestId });
    if (!booking?.id) throw new Error("Сервер не повернув бронювання");
    try {
      sessionStorage.removeItem(`qrbix:req:${key}`);
    } catch {
      // The confirmed booking remains on the server.
    }
    void refreshAvailability();
    window.dispatchEvent(new Event("qrbix-bookings-changed"));
    showBookingSuccess(booking);
    return true;
  } catch (error) {
    switch (error?.code) {
      case "SLOT_TAKEN":
        showSeatTaken();
        void refreshAvailability();
        break;
      case "PRICE_CHANGED":
      case "PRICE_MISSING":
      case "CATEGORY_NOT_FOUND":
        showToast(error.message, "error");
        void refreshPricing();
        void refreshAvailability();
        break;
      case "SEAT_NOT_FOUND":
        showToast("Список місць змінився. Обери місце ще раз.", "error");
        void refreshAvailability();
        break;
      case "UNAUTHORIZED":
      case "user_unauthorized":
        showToast("Для бронювання відкрий мініапку в Telegram.", "error");
        break;
      default:
        showToast(error?.name === "TimeoutError"
          ? "Сервер відповідає довше, ніж очікувалось. Повтори запит із тим самим вибором."
          : error?.message || "Не вдалося створити бронювання", "error");
    }
    return false;
  } finally {
    busy = false;
  }
}

export function installBookingBridge() {
  installLiveAvailability();
  window.qrbixCancelBooking = async id => {
    try {
      await cancelBooking(id);
      void refreshAvailability();
      return true;
    } catch (error) {
      showToast(error.message || "Не вдалося скасувати бронювання", "error");
      return false;
    }
  };
}
