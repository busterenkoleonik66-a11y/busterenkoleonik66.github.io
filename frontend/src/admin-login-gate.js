/**
 * Вхід в адмін-панель: Telegram initData + пароль.
 *
 * Режими:
 *  1. **bootstrap** — у клубі ще немає пароля. Форма пропонує створити доступ
 *     (приймається тимчасовий пароль першого входу).
 *  2. **login** — звичайний вхід за паролем.
 *  3. **change** — пароль тимчасовий, тому панель не відкривається, доки
 *     власник не встановить постійний.
 *
 * Повідомлення різні для різних ситуацій, щоб не лякати «немає прав» там,
 * де користувач просто ще не авторизувався (саме так було раніше).
 *
 * Дизайн адмінки не змінюється: форма показується ДО неї, у тих самих змінних
 * теми.
 */

import {
  adminBootstrap,
  adminBootstrapStatus,
  adminChangePassword,
  adminLogin,
  createSessionFromToken,
  deleteCurrentSession,
  getCurrentUser,
} from "./appwrite-client.js";
import { getClubId } from "./club-id.js";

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

/** Поля пароля з підписом. */
function passwordField({ id, label, placeholder, autocomplete }) {
  const wrap = document.createDocumentFragment();
  const labelNode = el("label", "cs-gate__label", label);
  labelNode.setAttribute("for", id);
  const input = el("input", "cs-gate__input");
  input.type = "password";
  input.id = id;
  input.autocomplete = autocomplete;
  input.placeholder = placeholder;
  input.required = true;
  wrap.append(labelNode, input);
  return { fragment: wrap, input };
}

/**
 * Малює форму.
 * @param {{ mode: "bootstrap"|"login"|"change", error?: string, notice?: string }} state
 */
function renderForm(state) {
  ensureStyles();

  const { mode, error = "", notice = "" } = state;
  const root = document.getElementById("admin-root") || document.body;
  root.replaceChildren();

  const gate = el("div", "cs-gate");
  const card = el("div", "cs-gate__card");

  const titles = {
    bootstrap: "Створити доступ власника",
    login: "Вхід в адмін-панель",
    change: "Зміни пароль",
  };
  const subs = {
    bootstrap:
      "Одноразове налаштування. Введи тимчасовий пароль — після входу система попросить встановити постійний.",
    login: "Введи пароль адміністратора клубу Cybersfera.",
    change:
      "Ти увійшов із тимчасовим паролем. Щоб відкрити панель, встанови постійний пароль.",
  };

  card.append(
    el("div", "cs-gate__mark", "C"),
    el("h1", "cs-gate__title", titles[mode]),
    el("p", "cs-gate__sub", subs[mode]),
  );

  if (notice) card.append(el("p", "cs-gate__hint", notice));
  if (error) card.append(el("p", "cs-gate__error", error));

  const form = el("form");
  form.setAttribute("autocomplete", "off");

  const current =
    mode === "change"
      ? passwordField({ id: "cs-admin-current", label: "Тимчасовий пароль", placeholder: "••••••••", autocomplete: "current-password" })
      : passwordField({
          id: "cs-admin-password",
          label: "Пароль",
          placeholder: mode === "bootstrap" ? "000000" : "••••••••",
          autocomplete: mode === "bootstrap" ? "new-password" : "current-password",
        });
  form.append(current.fragment);

  let next = null;
  if (mode === "change") {
    next = passwordField({
      id: "cs-admin-new",
      label: "Новий пароль (мін. 10 символів, літери + цифра)",
      placeholder: "новий пароль",
      autocomplete: "new-password",
    });
    form.append(next.fragment);

    const repeat = passwordField({
      id: "cs-admin-new2",
      label: "Повтори новий пароль",
      placeholder: "ще раз",
      autocomplete: "new-password",
    });
    form.append(repeat.fragment);
    next.repeat = repeat.input;

    form.append(
      el(
        "p",
        "cs-gate__hint",
        "Тимчасовий пароль більше не діятиме. Постійний зберігається лише як scrypt-хеш.",
      ),
    );
  }

  const submit = el(
    "button",
    "cs-gate__btn",
    mode === "bootstrap" ? "Створити доступ" : mode === "change" ? "Зберегти пароль" : "Увійти",
  );
  submit.type = "submit";
  form.append(submit);
  card.append(form);
  gate.append(card);
  root.append(gate);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const clubId = getClubId();
    submit.disabled = true;
    submit.textContent = "Перевіряю…";

    try {
      if (mode === "bootstrap") {
        const result = await adminBootstrap({
          initData: initData(),
          clubId,
          password: current.input.value,
        });
        await establishAdminSession(result);
        if (result.mustChangePassword) {
          // Панель ще не показуємо: спершу постійний пароль.
          renderForm({ mode: "change", notice: "Тимчасовий пароль прийнято." });
          return;
        }
        await mountAdminApp();
        return;
      }

      if (mode === "login") {
        const result = await adminLogin({ initData: initData(), clubId, password: current.input.value });
        await establishAdminSession(result);
        if (result.mustChangePassword) {
          renderForm({ mode: "change", notice: "Потрібно змінити тимчасовий пароль." });
          return;
        }
        await mountAdminApp();
        return;
      }

      // mode === "change"
      if (next.input.value !== next.repeat.value) {
        renderForm({ mode, error: "Нові паролі не збігаються" });
        return;
      }
      await adminChangePassword({
        initData: initData(),
        clubId,
        currentPassword: current.input.value,
        newPassword: next.input.value,
      });
      await mountAdminApp();
    } catch (err) {
      const code = err?.code || "";
      let message = err?.message || "Не вдалося виконати дію";
      if (code === "BAD_PASSWORD") message = "Невірний пароль. Спробуй ще раз.";
      if (code === "NOT_REGISTERED") message = "Спершу відкрий застосунок через /start у боті.";
      if (code === "BOOTSTRAP_LOCKED") message = "Доступ уже створено — увійди за паролем.";
      if (code === "RATE_LIMITED") message = "Забагато спроб. Зачекай кілька хвилин.";
      if (code === "FORBIDDEN") message = "Цей акаунт не має прав адміністратора клубу.";
      if (code === "WEAK_PASSWORD") message = err?.message || "Пароль занадто простий";
      if (code === "SAME_AS_TEMP") message = "Новий пароль не може бути тимчасовим.";
      renderForm({ mode, error: message });
    }
  });

  (next?.input ?? current.input).focus();
}

/* ================== монтування адмінки ================== */

let adminAppPromise = null;

async function establishAdminSession(result) {
  const current = await getCurrentUser().catch(() => null);
  if (current?.$id === result.userId) return;
  if (current) await deleteCurrentSession();
  await createSessionFromToken(result.userId, result.token);
}

/** Завантажує справжню адмінку (лише після успішного входу). */
async function mountAdminApp() {
  if (!adminAppPromise) adminAppPromise = import("./admin-app.js");
  return adminAppPromise;
}

/**
 * Точка входу адмінки.
 *
 * Порядок: Telegram → статус (чи є пароль, чи є роль) → відповідна форма.
 * Повідомлення про права показуємо ЛИШЕ коли користувач справді
 * авторизований, але не має ролі.
 */
export async function mountAdmin() {
  const clubId = getClubId();

  // Браузер без Telegram: це не помилка прав, а відсутність Telegram-сесії.
  if (!initData()) {
    renderForm({
      mode: "login",
      notice:
        "Цю сторінку відкрито поза Telegram. Для входу відкрий бота @pcclubtestleobot → /admin.",
    });
    return;
  }

  try {
    const status = await adminBootstrapStatus({ initData: initData(), clubId });

    if (status.bootstrapRequired) {
      renderForm({ mode: "bootstrap" });
      return;
    }
    if (status.registered === false) {
      renderForm({
        mode: "login",
        notice: "Твій Telegram-акаунт ще не зареєстрований. Відкрий /start у боті — і повернись сюди.",
      });
      return;
    }
    if (status.hasRole === false) {
      renderForm({
        mode: "login",
        notice:
          "Цей Telegram-акаунт не є адміністратором клубу. Якщо це помилка — звернись до власника клубу.",
      });
      return;
    }
    renderForm({ mode: "login" });
  } catch (error) {
    // Статус не отримали — це не «немає прав», а збій зв'язку.
    console.warn("[Cybersfera] admin status:", error?.message ?? error);
    renderForm({
      mode: "login",
      error: "Не вдалося перевірити доступ. Спробуй ще раз або онови сторінку.",
    });
  }
}
