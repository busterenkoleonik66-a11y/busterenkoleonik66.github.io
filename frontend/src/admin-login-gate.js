/**
 * Вхід в адмін-панель: Telegram initData + пароль.
 *
 * Навіщо: власник має потрапляти в адмінку без редагування бази чи файлів.
 *   /admin у боті → кнопка → ця форма → пароль → повна адмінка клубу.
 *
 * Безпека:
 *  - пароль вводиться лише у формі (HTTPS), не в чаті й не в URL;
 *  - перевірка пароля — на сервері (scrypt), клієнт нічого не вирішує;
 *  - після успіху створюється звичайна сесія Appwrite, прив'язана до
 *    перевіреного Telegram user id;
 *  - якщо власника ще немає — форма пропонує створити пароль (одноразово);
 *    після створення сервер закриває цю можливість назавжди.
 *
 * Дизайн адмінки не змінюється: форма показується ДО неї, у тих самих
 * змінних теми.
 */

import { adminBootstrap, adminBootstrapStatus, adminLogin, createSessionFromToken } from "./appwrite-client.js";
import { getClubId } from "./club-id.js";
import { showToast } from "./booking-ui.js";

const STYLE_ID = "cs-admin-gate-styles";

const STYLES = `
.cs-gate{position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;
  padding:24px 18px;background:var(--background,#0d0820);overflow:auto}
.cs-gate__card{width:100%;max-width:400px;padding:26px 22px 22px;border-radius:18px;
  background:var(--surface,#151028);border:1px solid color-mix(in oklab,var(--acid,#a78bfa) 40%,transparent);
  box-shadow:0 24px 70px rgba(0,0,0,.55);animation:csf-rise .3s cubic-bezier(.2,.9,.25,1.1)}
.cs-gate__mark{width:48px;height:48px;border-radius:14px;display:grid;place-items:center;
  margin-bottom:14px;font-weight:900;font-size:18px;color:#0b0716;background:var(--acid,#a78bfa)}
.cs-gate__title{margin:0 0 6px;font-size:18px;font-weight:800;letter-spacing:.01em;color:#fff}
.cs-gate__sub{margin:0 0 18px;font-size:12.5px;line-height:1.5;color:rgba(255,255,255,.62)}
.cs-gate__label{display:block;margin:0 0 6px;font-size:10.5px;letter-spacing:.12em;
  text-transform:uppercase;color:rgba(255,255,255,.55)}
.cs-gate__input{width:100%;box-sizing:border-box;padding:13px 14px;margin-bottom:14px;
  border-radius:12px;border:1px solid rgba(255,255,255,.14);background:rgba(0,0,0,.32);
  color:#fff;font-size:15px;letter-spacing:.02em;outline:none}
.cs-gate__input:focus{border-color:var(--acid,#a78bfa);box-shadow:0 0 0 3px color-mix(in oklab,var(--acid,#a78bfa) 22%,transparent)}
.cs-gate__btn{width:100%;padding:14px;border:0;border-radius:12px;cursor:pointer;
  font-weight:800;font-size:12.5px;letter-spacing:.1em;text-transform:uppercase;
  background:var(--acid,#a78bfa);color:#0b0716;transition:transform .12s ease,filter .12s ease}
.cs-gate__btn:active{transform:scale(.985)}
.cs-gate__btn[disabled]{opacity:.55;cursor:progress}
.cs-gate__hint{margin:12px 0 0;font-size:11px;line-height:1.5;color:rgba(255,255,255,.45)}
.cs-gate__error{margin:0 0 14px;padding:10px 12px;border-radius:10px;font-size:12.5px;line-height:1.45;
  color:#fff;background:color-mix(in oklab,var(--signal,#f43f5e) 22%,transparent);
  border:1px solid color-mix(in oklab,var(--signal,#f43f5e) 55%,transparent)}
@keyframes csf-rise{from{opacity:0;transform:translateY(14px) scale(.98)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.cs-gate__card{animation:none}}
`;

const MIN_PASSWORD = 10;

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = STYLES;
  document.head.appendChild(style);
}

function initData() {
  return window.Telegram?.WebApp?.initData || "";
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Малює форму входу. */
function renderForm({ bootstrapRequired, error }) {
  ensureStyles();

  const root = document.getElementById("admin-root") || document.body;
  root.replaceChildren();

  const gate = el("div", "cs-gate");
  const card = el("div", "cs-gate__card");

  const mark = el("div", "cs-gate__mark", "C");
  const title = el(
    "h1",
    "cs-gate__title",
    bootstrapRequired ? "Створити доступ власника" : "Вхід в адмін-панель",
  );
  const sub = el(
    "p",
    "cs-gate__sub",
    bootstrapRequired
      ? "Одноразове налаштування: придумай пароль адміністратора. Після цього ця форма більше не з'явиться."
      : "Введи пароль адміністратора клубу Cybersfera.",
  );

  card.append(mark, title, sub);

  if (error) card.append(el("p", "cs-gate__error", error));

  const form = el("form");
  form.setAttribute("autocomplete", "off");

  const passwordLabel = el("label", "cs-gate__label", "Пароль");
  passwordLabel.setAttribute("for", "cs-admin-password");
  const password = el("input", "cs-gate__input");
  password.type = "password";
  password.id = "cs-admin-password";
  password.name = "password";
  password.autocomplete = bootstrapRequired ? "new-password" : "current-password";
  password.placeholder = bootstrapRequired ? `мінімум ${MIN_PASSWORD} символів` : "••••••••";
  password.required = true;

  form.append(passwordLabel, password);

  let confirm = null;
  if (bootstrapRequired) {
    const confirmLabel = el("label", "cs-gate__label", "Повтори пароль");
    confirmLabel.setAttribute("for", "cs-admin-password-2");
    confirm = el("input", "cs-gate__input");
    confirm.type = "password";
    confirm.id = "cs-admin-password-2";
    confirm.autocomplete = "new-password";
    confirm.placeholder = "ще раз";
    confirm.required = true;
    form.append(confirmLabel, confirm);
  }

  const submit = el("button", "cs-gate__btn", bootstrapRequired ? "Створити доступ" : "Увійти");
  submit.type = "submit";
  form.append(submit);

  const hint = el(
    "p",
    "cs-gate__hint",
    bootstrapRequired
      ? "Пароль зберігається лише у вигляді scrypt-хешу. Ніхто, включно з адміністратором, не побачить його в базі."
      : "Доступ лише для адміністраторів клубу. Кількість спроб обмежена.",
  );
  card.append(form, hint);
  gate.append(card);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const value = password.value;
    const clubId = getClubId();

    if (bootstrapRequired) {
      if (value.length < MIN_PASSWORD) {
        renderForm({ bootstrapRequired, error: `Пароль має містити щонайменше ${MIN_PASSWORD} символів` });
        return;
      }
      if (value !== confirm.value) {
        renderForm({ bootstrapRequired, error: "Паролі не збігаються" });
        return;
      }
    }

    submit.disabled = true;
    submit.textContent = "Перевіряю…";
    try {
      const result = bootstrapRequired
        ? await adminBootstrap({ initData: initData(), clubId, password: value })
        : await adminLogin({ initData: initData(), clubId, password: value });

      await createSessionFromToken(result.userId, result.token);
      // Форму прибираємо лише після успішної сесії.
      gate.remove();
      await mountAdminApp();
    } catch (err) {
      const code = err?.code || "";
      let message = err?.message || "Не вдалося увійти";
      if (code === "BAD_PASSWORD") message = "Невірний пароль. Спробуй ще раз.";
      if (code === "NOT_REGISTERED") message = "Спершу відкрий застосунок через /start у боті.";
      if (code === "BOOTSTRAP_LOCKED") message = "Власника вже створено — увійди за паролем.";
      if (code === "RATE_LIMITED") message = "Забагато спроб. Зачекай кілька хвилин.";
      if (code === "FORBIDDEN") message = "Цей акаунт не має прав адміністратора клубу.";
      renderForm({ bootstrapRequired, error: message });
    }
  });

  gate.append(card);
  root.append(gate);
  password.focus();
}

/* ================== монтування адмінки ================== */

let adminAppPromise = null;

/** Завантажує справжню адмінку (лише після успішного входу). */
async function mountAdminApp() {
  if (!adminAppPromise) adminAppPromise = import("./admin-app.js");
  return adminAppPromise;
}

/**
 * Точка входу адмінки: спершу перевіряємо доступ, потім показуємо панель.
 * Якщо initData немає (сторінку відкрито в браузері) — показуємо пояснення.
 */
export async function mountAdmin() {
  const clubId = getClubId();

  if (!initData()) {
    renderForm({
      bootstrapRequired: false,
      error: "Відкрий цю сторінку через бота @pcclubtestleobot — потрібен вхід через Telegram.",
    });
    return;
  }

  try {
    const status = await adminBootstrapStatus({ initData: initData(), clubId });
    renderForm({ bootstrapRequired: Boolean(status.bootstrapRequired), error: "" });
  } catch (error) {
    // Якщо статус не вдалося отримати — показуємо звичайний вхід.
    console.warn("[Cybersfera] admin bootstrap status:", error?.message ?? error);
    renderForm({ bootstrapRequired: false, error: "" });
  }
}
