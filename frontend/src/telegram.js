/**
 * Ініціалізація Telegram Mini App.
 *
 * Було: однакова копія на 55 рядків у index.html, admin.html і mock-monobank.html,
 * яка до того ж писала CSS-змінні (--tg-*, --safe-*), що їх жоден стиль не читає,
 * та глобальні змінні TG_User / TG_QueryId / TG_InitData / TG_Haptic, які ніхто
 * не використовує.
 *
 * Стало: один модуль. UI-бандл (vendor/app.bundle.js) сам викликає ready/expand
 * і власні хаптики, тому тут лишається те, чого бандл не робить: колір шапки,
 * кнопка "Назад" для hash-роутів і логування помилок.
 */

/** Роут вважається кореневим, якщо порожній або "/" / "/booking" (hash-роутинг). */
function isRootHashRoute(route) {
  return route === "" || route === "/" || route === "/booking";
}

/** Поточний hash-роут без "#": "#/loyalty" → "/loyalty". */
function currentRoute() {
  return window.location.hash.replace(/^#/, "") || "/";
}

/**
 * @param {{ showBackButton?: (route: string) => boolean, headerColor?: string }} [options]
 * @returns {TelegramWebApp | null} об'єкт Telegram.WebApp, якщо сторінка відкрита в Telegram
 */
export function initTelegramApp({ showBackButton = (route) => !isRootHashRoute(route), headerColor = "#0d0820" } = {}) {
  // Глобальні обробники помилок корисні й поза Telegram — ставимо їх завжди.
  window.addEventListener("error", (event) => console.error("[Cybersfera] Global error:", event.error ?? event.message));
  window.addEventListener("unhandledrejection", (event) => console.error("[Cybersfera] Unhandled rejection:", event.reason));

  const tg = window.Telegram?.WebApp;
  if (!tg) return null;

  try {
    tg.ready();
    tg.expand();
    // setHeaderColor/setBackgroundColor з'явились у Bot API 6.1 — на старіших
    // клієнтах Telegram сам пише попередження в консоль, тому перевіряємо версію.
    if (!tg.isVersionAtLeast || tg.isVersionAtLeast("6.1")) {
      tg.setHeaderColor?.(headerColor);
      tg.setBackgroundColor?.(headerColor);
    }
  } catch (error) {
    console.warn("[Cybersfera] Telegram init failed:", error);
    return tg;
  }

  // Кнопка "Назад" з'явилась у Bot API 6.1. Поза Telegram (звичайний браузер)
  // бібліотека підміняє WebApp заглушкою версії 6.0, і кожен виклик писав би
  // попередження в консоль, тому перевіряємо версію.
  const backButtonSupported = !tg.isVersionAtLeast || tg.isVersionAtLeast("6.1");

  const updateBackButton = () => {
    if (!backButtonSupported) return;
    try {
      if (showBackButton(currentRoute())) tg.BackButton.show();
      else tg.BackButton.hide();
    } catch {
      /* BackButton недоступний — не критично */
    }
  };

  if (backButtonSupported) {
    try {
      tg.BackButton.onClick(() => {
        if (window.history.length > 1) window.history.back();
        else tg.close();
      });
      window.addEventListener("hashchange", updateBackButton);
      window.addEventListener("popstate", updateBackButton);
      updateBackButton();
    } catch (error) {
      console.warn("[Cybersfera] BackButton недоступний:", error);
    }
  }

  return tg;
}
