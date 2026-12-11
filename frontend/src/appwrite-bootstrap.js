import { checkConfig } from "./config.js";
import { getClubId } from "./club-id.js";
import {
  authTelegram, createSessionFromToken, deleteCurrentSession, getCurrentUser, listMyBookings,
} from "./appwrite-client.js";
import { buildBundleState } from "./bundle-state.js";

export async function bootstrapAccount() {
  const telegram = window.Telegram?.WebApp;
  const query = new URLSearchParams(location.search);
  const initData = telegram?.initData || query.get("tgWebAppData");
  if (!initData || !checkConfig()) return false;
  try {
    const auth = await authTelegram({ initData, clubId: getClubId(), startParam: telegram?.initDataUnsafe?.start_param || query.get("start_param") || "" });
    if (!auth?.userId || !auth?.token) throw new Error("Сервер не повернув сесію Telegram");
    let user = await getCurrentUser().catch(() => null);
    if (user && user.$id !== auth.userId) {
      await deleteCurrentSession();
      user = null;
    }
    if (!user) {
      await createSessionFromToken(auth.userId, auth.token);
      user = await getCurrentUser();
    }
    if (user.$id !== auth.userId) return false;

    const account = { user, profile: auth.profile };
    window.qrbixLoadBookings = async () => {
      const { rows } = await listMyBookings(user.$id);
      return buildBundleState({ ...account, bookings: rows }).bookings;
    };
    window.qrbixAccountState = buildBundleState(account);
    window.dispatchEvent(new Event("qrbix-account-ready"));
    window.dispatchEvent(new Event("qrbix-bookings-changed"));
    return true;
  } catch (error) {
    console.warn("[QRBIX] Telegram:", error.message);
    return false;
  }
}
