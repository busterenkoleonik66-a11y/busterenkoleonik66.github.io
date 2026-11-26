/**
 * Публічна конфігурація фронтенду.
 *
 * Файл потрапляє в бандл і доступний у браузері — тут НЕ МОЖНА тримати секрети.
 * Значення беруться зі змінних оточення Vite (див. .env.example).
 */

/** Змінні оточення Vite доступні лише після збірки/дев-сервера. */
const env = import.meta.env ?? {};

export const APPWRITE_CONFIG = {
  endpoint: env.VITE_APPWRITE_ENDPOINT || "https://fra.cloud.appwrite.io/v1",
  projectId: env.VITE_APPWRITE_PROJECT_ID || "",
  databaseId: "cybersfera",
};

/**
 * Ключ localStorage, у який `appwrite-bootstrap.js` кладе стан для UI.
 *
 * Це контракт із заздалегідь зібраним UI-бандлом `vendor/app.bundle.js`:
 * бандл сам читає саме цей ключ (`localStorage.getItem("cybersfera:v1")`)
 * у своєму useEffect і мерджить значення поверх демо-даних. Зміна ключа
 * без перезбирання бандла розірве зв'язок bootstrap → UI.
 */
export const BUNDLE_STATE_KEY = "cybersfera:v1";

/**
 * Перевіряє, чи заповнені обов'язкові змінні оточення.
 * @returns {boolean} true, якщо конфігурація повна.
 */
export function checkConfig() {
  const missing = [];
  if (!APPWRITE_CONFIG.projectId) missing.push("VITE_APPWRITE_PROJECT_ID");
  if (!APPWRITE_CONFIG.endpoint) missing.push("VITE_APPWRITE_ENDPOINT");
  if (missing.length) {
    console.warn(
      `[Cybersfera] Незаповнені змінні оточення: ${missing.join(", ")}. ` +
        "Застосунок працює в демо-режимі. Скопіюй .env.example → .env і заповни їх.",
    );
    return false;
  }
  return true;
}
