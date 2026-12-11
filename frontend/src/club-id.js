/**
 * Визначення клубу — БЕЗ жодного впливу на дизайн.
 *
 * Раніше цю роль виконував `club.js`, який додатково:
 *  - імпортував CSS тем (`themes/cybersfera.css`, `themes/neon-club.css`);
 *  - вішав клас `club-<id>` на `<html>`.
 *
 * Через це стилі тем потрапляли і на ОРИГІНАЛЬНУ сторінку (index.html), яка
 * підключає `appwrite-bootstrap.js` — це втручання в дизайн. Тепер тут лише
 * чиста логіка: id клубу з `?club=`, далі з localStorage, далі типовий.
 *
 * Теми (клас на <html>) застосовуються окремо — лише там, де це справді
 * потрібно (адмін-панель, див. `club.js`).
 */

/** Клуб за замовчуванням, якщо в URL і в пам'яті нічого немає. */
const DEFAULT_CLUB = "if01";

const STORAGE_KEY = "cs_club";

/**
 * Формат id клубу ТОЧНО як на сервері (`^[a-z0-9]{2,8}$`). Раніше дозволялись
 * дефіс і будь-яка довжина: `?club=my-club` давав 400 BAD_CLUB_ID, і застосунок
 * мовчки перемикався на демо-дані. Некоректний id тепер просто ігнорується.
 */
function normalize(clubId) {
  const value = String(clubId ?? "").trim().toLowerCase();
  return /^[a-z0-9]{2,8}$/.test(value) ? value : "";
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
 *
 * @returns {string}
 */
export function getClubId() {
  const fromUrl = queryClubId();
  if (fromUrl) {
    rememberClubId(fromUrl);
    return fromUrl;
  }
  return storedClubId() || DEFAULT_CLUB;
}