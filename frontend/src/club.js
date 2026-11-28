/**
 * Тема клубу (клас `club-<id>` на <html> + палітра з `src/themes/*.css`).
 *
 * ВАЖЛИВО: цей модуль імпортує CSS тем, тому його НЕ можна підключати до
 * оригінальної сторінки застосунку (index.html) — інакше стилі тем
 * втручаються в початковий дизайн. Використовується лише в адмін-панелі
 * (`admin-main.js`) і на сторінці бронювання.
 *
 * Чисте визначення клубу (без CSS) — у `club-id.js`.
 *
 * Щоб додати клуб: створи `src/themes/<id>.css` з `html.club-<id> { … }`,
 * додай один `import` нижче — і все. UI-бандл чіпати не потрібно.
 */

import "./themes/cybersfera.css";
import "./themes/neon-club.css";
import { getClubId } from "./club-id.js";

/** Вішає на <html> клас теми клубу (прибирає попередній). */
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
 * Застосовує тему і стежить, щоб її ніхто не скинув.
 *
 * UI-бандл під час монтування переписує атрибути `<html>` — разом із класом
 * теми зникають навіть інлайн-змінні `--tg-*` з index.html. Тому мало повісити
 * клас один раз: повторюємо після готовності документа і відновлюємо, якщо
 * клас зник (спостерігач за атрибутами).
 */
export function applyClubThemeWhenReady() {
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