/**
 * Клуб і його тема.
 *
 * Один деплой обслуговує всі клуби: клуб визначається параметром `?club=<id>`
 * (його підставляє бот клубу як URL кнопки меню), далі запам'ятовується в
 * localStorage. Тема — це клас `club-<id>` на <html>, а палітра живе у
 * `src/themes/<id>.css` (змінні --acid/--signal/--gold/--ice/--background/…).
 *
 * Щоб додати клуб: створи `src/themes/<id>.css` з `html.club-<id> { … }`,
 * додай один `import` нижче — і все. UI-бандл чіпати не потрібно.
 */

import "./themes/cybersfera.css";
import "./themes/neon-club.css";

/** Клуб за замовчуванням, якщо в URL і в пам'яті нічого немає. */
const DEFAULT_CLUB = "if01";

const STORAGE_KEY = "cs_club";

/** Дозволяємо лише безпечні для CSS-класу id. */
function normalize(clubId) {
  return String(clubId ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "");
}

function queryClubId() {
  return normalize(new URLSearchParams(window.location.search).get("club"));
}

function storedClubId() {
  try {
    return normalize(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return "";
  }
}

function rememberClubId(clubId) {
  try {
    window.localStorage.setItem(STORAGE_KEY, clubId);
  } catch {
    /* приватний режим — просто не запам'ятовуємо */
  }
}

/**
 * Id клубу: `?club=` → localStorage → типовий.
 * Якщо клуб прийшов з URL, запам'ятовуємо його (щоб пережити перезавантаження).
 */
export function getClubId() {
  const fromUrl = queryClubId();
  if (fromUrl) {
    rememberClubId(fromUrl);
    return fromUrl;
  }
  return storedClubId() || DEFAULT_CLUB;
}

/** Вішає на <html> клас теми клубу (прибирає попередній). Викликається нижче. */
function applyClubTheme(clubId = getClubId()) {
  const root = document.documentElement;
  for (const className of [...root.classList]) {
    if (className.startsWith("club-")) root.classList.remove(className);
  }
  root.classList.add(`club-${clubId}`);
  root.dataset.club = clubId;
  return clubId;
}

/**
 * Застосовує тему клубу і стежить, щоб її ніхто не скинув.
 *
 * UI-бандл під час монтування переписує атрибути `<html>` — разом із класом
 * теми зникають навіть інлайн-змінні `--tg-*` з index.html. Тому мало повісити
 * клас один раз: повторюємо після готовності документа і відновлюємо, якщо
 * клас зник (спостерігач за атрибутами).
 */
function applyClubThemeWhenReady() {
  const clubId = applyClubTheme();

  if (document.readyState !== "complete") {
    window.addEventListener("load", () => applyClubTheme(clubId), { once: true });
  }
  window.addEventListener("hashchange", () => applyClubTheme(clubId));

  if (typeof MutationObserver === "function") {
    const className = `club-${clubId}`;
    new MutationObserver(() => {
      if (!document.documentElement.classList.contains(className)) applyClubTheme(clubId);
    }).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  }
}

applyClubThemeWhenReady();
