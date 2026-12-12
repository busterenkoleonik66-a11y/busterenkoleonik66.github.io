import { clubPage, hourText } from "./club-page.js";
import { getAvailability, subscribeClubChanges } from "./appwrite-client.js";
import { adminChangePassword, callFunction, authTelegram, createSessionFromToken, getCurrentUser, cancelBooking, listSeats } from "./appwrite-client.js";
import { getClubId } from "./club-id.js";
import { h, clear } from "./dom.js";
import { formatMoney, formatDateTime, formatHourRange } from "./format.js";

const ADMIN_API_FUNCTION = "admin-api";

/**
 * Один виклик admin-api.
 *
 * Бекенд диспетчеризує дії за `req.method`: читання (dashboard, bookings,
 * categories…) обробляються лише для GET, записи (create_/update_/delete_…)
 * лише для POST. Якщо надіслати читання як POST — буде `UNKNOWN_ACTION`.
 *
 * @param {string} action
 * @param {object} [params]
 * @param {"GET" | "POST"} [method]
 */
async function adminApi(action, params = {}, method = "POST") {
  try {
    return await callFunction(ADMIN_API_FUNCTION, { action, ...params }, { method });
  } catch (error) {
    // Сервер вимагає свіжого входу за паролем (підтвердження діє 12 год).
    // Перезавантаження поверне на форму входу.
    if (error?.code === "ADMIN_LOGIN_REQUIRED") {
      showToast("Сесія адмінки закінчилась — увійди за паролем знову", "error");
      window.setTimeout(() => window.location.reload(), 1800);
    }
    throw error;
  }
}

/* ========== Стан ========== */

const state = {
  clubId: null,
  user: null,
  activeTab: "dashboard",
  data: {},
  errors: {},
  /** Фільтри вкладки "Бронювання" (зберігаються між перезавантаженнями). */
  bookingFilters: {},
  loading: false,
};

const root = document.getElementById("admin-root");

/* ========== Дрібні утиліти ========== */

/** Відповідь бекенду може бути масивом або `{ rows: [...] }`. */
function toRows(value) {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.rows)) return value.rows;
  return [];
}

function parseJson(value, fallback) {
  if (value && typeof value === "object") return value;
  try {
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

let toastContainer = null;

/** Спливаюче повідомлення (стилі — у styles/admin.css). */
function showToast(message, type = "info") {
  if (!toastContainer) {
    toastContainer = h("div", { id: "toast-container" });
    document.body.append(toastContainer);
  }
  const toast = h("div", { className: `toast toast-${type}` }, message);
  toastContainer.append(toast);
  setTimeout(() => {
    toast.classList.add("toast-out");
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

/* ========== Спільні елементи ========== */

/** Таблиця: columns = [{ label, className?, render(row) }]. */
function table(columns, rows, emptyText = "Немає даних") {
  if (!rows.length) return h("p", { className: "empty-state" }, emptyText);
  return h(
    "div",
    { className: "table-wrapper" },
    h("table", { className: "admin-table" }, [
      h("thead", {}, h("tr", {}, columns.map((column) => h("th", {}, column.label)))),
      h(
        "tbody",
        {},
        rows.map((row) =>
          h(
            "tr",
            {},
            columns.map((column) => h("td", { className: column.className }, column.render(row))),
          ),
        ),
      ),
    ]),
  );
}

function badge(className, text) {
  return h("span", { className: `badge ${className}` }, text);
}

function statCard(label, value, sub) {
  return h("div", { className: "stat-card" }, [
    h("div", { className: "stat-value" }, value),
    h("div", { className: "stat-label" }, label),
    h("div", { className: "stat-sub" }, sub),
  ]);
}

function toolbar(title, ...controls) {
  return h("div", { className: "toolbar" }, [h("h2", {}, title), h("div", { className: "toolbar-controls" }, controls)]);
}

/** Поле форми з декларативного опису. */
function formField(field) {
  const { name, label, type = "text", value, options, ...rest } = field;

  let input;
  if (type === "select") {
    input = h(
      "select",
      { name, ...rest },
      (options ?? []).map((option) =>
        h("option", { value: option.value, selected: String(option.value) === String(value) }, option.label),
      ),
    );
  } else if (type === "textarea") {
    input = h("textarea", { name, rows: field.rows ?? 3, ...rest }, value ?? "");
  } else if (type === "checkbox") {
    input = h("input", { type: "checkbox", name, checked: Boolean(value) });
  } else {
    input = h("input", { type, name, value: value ?? "", ...rest });
  }

  const control = type === "checkbox" ? h("label", { className: "checkbox-field" }, [input, label]) : h("label", {}, [label, input]);
  return h("div", { className: type === "checkbox" ? "form-group-inline" : "form-group" }, control);
}

/** Приводить значення форми до типів за описом полів. */
function readForm(form, fields) {
  const values = {};
  for (const field of fields) {
    const input = form.elements[field.name];
    if (!input) continue;
    if (field.type === "checkbox") {
      values[field.name] = input.checked;
    } else if (field.type === "number") {
      // Порожнє число НЕ надсилаємо: бекенд тоді лишить поточне значення
      // (а для обов'язкових полів сам скаже, що поле потрібне).
      const raw = input.value.trim();
      if (raw !== "") values[field.name] = Number(raw);
    } else {
      values[field.name] = input.value.trim();
    }
  }
  return values;
}

/* ========== Модальне вікно ========== */

let openModal = null;
let modalTrigger = null;

function closeModal() {
  if (!openModal) return;
  openModal.remove();
  openModal = null;
  document.body.style.overflow = "";
  document.removeEventListener("keydown", onModalKeydown);
  modalTrigger?.focus();
  modalTrigger = null;
}

function onModalKeydown(event) {
  if (event.key === "Escape") closeModal();
}

/**
 * Модалка з декларативною формою.
 * `onSubmit` повертає `false`, якщо модалку треба лишити відкритою (помилка).
 *
 * @param {{ title: string, fields?: object[], submitLabel?: string, onSubmit?: (values: object) => Promise<unknown>|unknown }} options
 */
function showFormModal({ title, detail, fields = [], submitLabel = "Зберегти", destructive = false, onSubmit }) {
  closeModal();
  modalTrigger = document.activeElement;
  const submitButton = onSubmit ? h("button", { type: "submit", className: destructive ? "btn-sm btn-danger" : "btn-primary" }, submitLabel) : null;
  const form = onSubmit ? h("form", { className: "modal-form" },
    fields.map(formField),
    h("div", { className: "form-actions" }, [
      submitButton,
      h("button", { type: "button", className: "btn-secondary", onClick: closeModal }, "Скасувати"),
    ]),
  ) : null;
  const dialog = h("div", { className: "modal", role: "dialog", "aria-modal": "true", "aria-label": title }, [
    h("h3", {}, title),
    detail ? h("p", { className: "modal-detail" }, detail) : null,
    form,
  ]);

  const overlay = h("div", { className: "modal-overlay" }, dialog);
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) closeModal();
  });

  if (form && onSubmit) {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (submitButton.disabled) return;
      submitButton.disabled = true;
      try {
        const result = await onSubmit(readForm(form, fields));
        if (result !== false && openModal === overlay) closeModal();
      } catch (error) {
        showToast(error.message, "error");
      } finally {
        submitButton.disabled = false;
      }
    });
  }

  document.body.style.overflow = "hidden";
  document.body.append(overlay);
  document.addEventListener("keydown", onModalKeydown);
  openModal = overlay;
  const initialFocus = destructive ? form?.querySelector('[type="button"]') : overlay.querySelector("input, select, textarea, button");
  initialFocus?.focus();
}

/* ========== Вкладки ========== */

const TABS = [
  { id: "dashboard", label: "Дашборд", icon: "📊", key: "dashboard", load: loadDashboard, render: renderDashboard },
  { id: "home", label: "Головна", icon: "🏠", key: "settings", load: loadSettings, render: renderHome },
  { id: "bookings", label: "Бронювання", icon: "📅", key: "bookings", load: loadBookings, render: renderBookings },
  { id: "seats", label: "Місця", icon: "🪑", key: "seats", load: loadSeats, render: renderSeats },
  { id: "categories", label: "Категорії", icon: "📦", key: "categories", load: loadCategories, render: renderCategories },
  { id: "prices", label: "Ціни", icon: "💰", key: "prices", load: loadPrices, render: renderPrices },
  { id: "clients", label: "Клієнти", icon: "👥", key: "clients", load: loadClients, render: renderClients },
  { id: "invites", label: "Запрошення", icon: "📨", key: "invites", load: loadInvites, render: renderInvites },
  { id: "settings", label: "Налаштування", icon: "⚙️", key: "settings", load: loadSettings, render: renderSettings },
  { id: "security", label: "Безпека", icon: "🔐", key: "security", load: loadSecurity, render: renderSecurity },
  { id: "bot", label: "Бот", icon: "🤖", key: "botSettings", load: loadBotSettings, render: renderBotSettings },
  { id: "audit", label: "Аудит", icon: "📋", key: "auditLog", load: loadAudit, render: renderAudit },
];

const tabById = (id) => TABS.find((tab) => tab.id === id) ?? TABS[0];

/* ========== Рендер ========== */

function render() {
  if (!root) return;
  const tabScroll = root.querySelector(".admin-tabs-scroll")?.scrollLeft ?? 0;
  clear(root);
  const tabs = renderTabs();
  root.append(h("div", { className: "admin-top" }, [renderHeader(), tabs]), renderContent());
  const scroller = tabs.querySelector(".admin-tabs-scroll");
  scroller.scrollLeft = tabScroll;
  const active = scroller.querySelector(".active");
  if (active && (active.offsetLeft < scroller.scrollLeft || active.offsetLeft + active.offsetWidth > scroller.scrollLeft + scroller.clientWidth)) {
    scroller.scrollLeft = active.offsetLeft - 12;
  }
}

function renderHeader() {
  return h("header", { className: "admin-header" }, [
    h("div", { className: "admin-header-left" }, [
      h("h1", { className: "admin-title" }, "QRBIX"),
      h("span", { className: "admin-badge" }, "Адмін-панель"),
    ]),
    h("div", { className: "admin-header-right" }, [
      h("button", { className: "btn-ghost", onClick: () => loadAll() }, "⟳ Оновити"),
      h("button", { className: "btn-ghost", onClick: () => (window.location.href = "./") }, "На сайт"),
      h("button", { className: "btn-ghost", onClick: () => window.Telegram?.WebApp?.close() }, "Закрити"),
    ]),
  ]);
}

function renderTabs() {
  return h(
    "nav",
    { className: "admin-tabs", role: "tablist" },
    h(
      "div",
      { className: "admin-tabs-scroll" },
      TABS.map((tab) =>
        h(
          "button",
          {
            className: `admin-tab${state.activeTab === tab.id ? " active" : ""}`,
            role: "tab",
            "aria-selected": state.activeTab === tab.id,
            onClick: () => selectTab(tab.id),
          },
          [h("span", { className: "tab-icon" }, tab.icon), tab.label],
        ),
      ),
    ),
  );
}

function renderContent() {
  const tab = tabById(state.activeTab);
  if (state.loading) return h("div", { className: "admin-content loading" }, h("div", { className: "spinner" }));

  const error = state.errors[tab.id];
  return h("div", { className: "admin-content" }, [
    error ? h("div", { className: "error-banner" }, [h("span", {}, error), h("button", { className: "btn-sm", onClick: () => selectTab(tab.id, { force: true }) }, "Повторити")]) : null,
    error ? null : tab.render(),
  ]);
}

/* ========== Dashboard ========== */

function renderDashboard() {
  const data = state.data.dashboard || {};
  const revenue = data.revenue || {};
  const count = data.bookingsCount || {};
  return h("div", { className: "dashboard-grid" }, [
    h("section", { className: "card" }, [
      h("h2", {}, "Виручка за завершені бронювання"),
      h("div", { className: "stats-row" }, [
        statCard("Сьогодні", formatMoney(revenue.day ?? 0), `${count.day ?? 0} бронь`),
        statCard("Тиждень", formatMoney(revenue.week ?? 0), `${count.week ?? 0} бронь`),
        statCard("Місяць", formatMoney(revenue.month ?? 0), `${count.month ?? 0} бронь`),
      ]),
    ]),
    h("section", { className: "card" }, [
      h("h2", {}, "Поточний стан"),
      h("div", { className: "stats-row" }, [
        statCard("Активні зараз", data.activeNow ?? 0, "Сесій у процесі"),
        statCard("Вільно зараз", state.data.available, "Активні місця"),
      ]),
    ]),
  ]);
}

/* ========== Бронювання ========== */

function renderBookings() {
  const bookings = toRows(state.data.bookings);
  const total = state.data.bookings?.total ?? bookings.length;

  const setFilter = (patch) => {
    state.bookingFilters = { ...state.bookingFilters, ...patch };
    refreshTab("bookings");
  };

  // Значення селекта ставимо ПІСЛЯ наповнення опціями: якщо присвоїти його
  // через props, воно застосується до порожнього <select> і скинеться на першу опцію.
  const statusSelect = h(
    "select",
    {
      className: "filter-select",
      onChange: (event) => setFilter({ status: event.target.value || undefined }),
    },
    [
      h("option", { value: "" }, "Усі статуси"),
      h("option", { value: "pending" }, "Очікують"),
      h("option", { value: "confirmed" }, "Підтверджені"),
      h("option", { value: "active" }, "Активні"),
      h("option", { value: "completed" }, "Завершені"),
      h("option", { value: "cancelled" }, "Скасовані"),
    ],
  );
  statusSelect.value = state.bookingFilters.status ?? "";

  return h("div", {}, [
    toolbar(
      `Бронювання (${total})`,
      statusSelect,
      h("input", {
        type: "date",
        className: "filter-input",
        value: state.bookingFilters.date ?? "",
        onChange: (event) => setFilter({ date: event.target.value || undefined }),
      }),
      h("button", { className: "btn-primary", onClick: () => refreshTab("bookings") }, "Оновити"),
    ),
    table(
      [
        { label: "Код", render: (b) => b.code },
        { label: "Гравець", render: (b) => b.customerName || b.player || "—" },
        { label: "Місце", render: (b) => b.seatLabel || b.seatId || "—" },
        { label: "Дата", render: (b) => b.date || "—" },
        {
          label: "Час",
          render: (b) => {
            const start = Number(b.startHour ?? 0);
            return formatHourRange(start, b.endHour ?? start + Number(b.hours ?? 0));
          },
        },
        { label: "Статус", render: (b) => badge(`status-${b.status}`, b.status) },
        { label: "Сума", render: (b) => formatMoney(b.totalAmount) },
        { label: "Дії", className: "actions", render: renderBookingActions },
      ],
      bookings,
      "Бронювань не знайдено",
    ),
  ]);
}

/**
 * Дії з бронюванням.
 *
 * «Підтвердити» тут недоступне: у `admin-api` такої дії немає — бронювання
 * підтверджує бот (`bot-webhook`, кнопка в повідомленні адміну). Кнопку лишаємо
 * видимою, але вимкненою, щоб не показувати фальшивий успіх.
 * «Скасувати» працює через окрему функцію `cancel-booking`.
 */
function renderBookingActions(booking) {
  if (!["pending", "confirmed"].includes(booking.status)) return h("span", { className: "text-muted" }, "—");
  // Бекенд забороняє скасування після початку сесії (cancel-booking: startsAt <= now),
  // тому не показуємо кнопку, яка гарантовано впаде.
  const started = booking.startsAt ? Date.parse(booking.startsAt) <= Date.now() : false;
  return h("div", { className: "action-buttons" }, [
    h(
      "button",
      {
        className: "btn-sm btn-success",
        disabled: true,
        title: "Підтвердження робить бот (кнопка в повідомленні). У admin-api такої дії немає.",
      },
      "✅ Підтвердити",
    ),
    h(
      "button",
      {
        className: "btn-sm btn-danger",
        disabled: started,
        title: started ? "Сесія вже почалася — бекенд не дозволяє скасування" : undefined,
        onClick: () => cancelBookingAdmin(booking.$id),
      },
      "❌ Скасувати",
    ),
  ]);
}

async function cancelBookingAdmin(bookingId) {
  if (!confirm("Скасувати це бронювання?")) return;
  await runAction(() => cancelBooking(bookingId), "Бронь скасовано", "bookings");
}

/* ========== Місця ========== */

function removeSeatsFromAdmin(seats) {
  if (!seats.length) return;
  showFormModal({
    title: `Видалити місця (${seats.length})?`,
    detail: "Місця з чинними бронюваннями захищені.",
    submitLabel: "Видалити",
    destructive: true,
    onSubmit: () => runAction(() => adminApi("delete_seats", { ids: seats.map(seat => seat.$id) }), "Місця видалено", "seats"),
  });
}

function renderSeatGroup({ category, seats }, canManage) {
  const active = seats.filter(seat => seat.isActive !== false);
  const selected = new Set();
  const deleteSelected = canManage ? h("button", {
    className: "btn-sm btn-danger",
    disabled: true,
    onClick: () => removeSeatsFromAdmin(seats.filter(seat => selected.has(seat.$id))),
  }, "Видалити вибрані") : null;

  return h("section", { className: "card admin-seat-group" }, [
    h("div", { className: "card-header" }, [
      h("h3", {}, category?.name || "Місця без категорії"),
      h("span", { className: "tariff-status" }, `${active.length} активних / ${seats.length} у базі`),
    ]),
    canManage ? h("div", { className: "tariff-actions" }, [
      category?.isActive !== false && category ? h("button", { className: "btn-secondary", onClick: () => showResizeSeatModal(category, active.length) }, "Змінити кількість") : null,
      deleteSelected,
    ]) : null,
    seats.length ? h("div", { className: "admin-seat-list" }, seats.map(seat =>
      h("div", { className: "admin-seat-row" }, [
        h("label", {}, [
          canManage ? h("input", { type: "checkbox", "aria-label": `Вибрати ${seat.label}`, onChange: event => {
            if (event.target.checked) selected.add(seat.$id);
            else selected.delete(seat.$id);
            deleteSelected.disabled = selected.size === 0;
            deleteSelected.textContent = selected.size ? `Видалити вибрані (${selected.size})` : "Видалити вибрані";
          } }) : null,
          h("strong", {}, seat.label),
        ]),
        seat.isActive === false ? h("span", { className: "tariff-status" }, "Приховано") : null,
        canManage ? h("button", { className: "btn-sm", onClick: () => showEditSeatModal(seat), "aria-label": `Редагувати ${seat.label}` }, "Редагувати") : null,
      ]),
    )) : h("p", { className: "empty-state" }, "Місць у категорії ще немає"),
  ]);
}

function renderSeats() {
  const groups = state.data.seats ?? [];
  const canManage = Boolean(state.data.inventoryLimit);
  const seats = groups.flatMap(group => group.seats);
  return h("div", { className: "tariff-page" }, [
    toolbar("Місця по категоріях",
      h("button", { className: "btn-primary", onClick: showCreateSeatModal }, "+ Додати місце"),
      canManage && seats.length ? h("button", { className: "btn-sm btn-danger", onClick: () => removeSeatsFromAdmin(seats) }, "Видалити всі місця") : null,
    ),
    groups.map(group => renderSeatGroup(group, canManage)),
  ]);
}

function showResizeSeatModal(category, count) {
  showFormModal({
    title: `Кількість місць · ${category.name}`,
    detail: "При зменшенні зайві місця ховаються зі схеми. Зі збільшенням приховані місця повертаються першими.",
    fields: [{ name: "count", label: "Активних місць", type: "number", value: count, min: 0, max: state.data.inventoryLimit, required: true }],
    onSubmit: values => runAction(() => adminApi("resize_seats", { categoryId: category.$id, ...values }), "Кількість оновлено", "seats"),
  });
}

function showEditSeatModal(seat) {
  showFormModal({
    title: `Місце · ${seat.label}`,
    fields: [
      { name: "isActive", label: "Показувати на схемі", type: "checkbox", value: seat.isActive },
      { name: "sortOrder", label: "Порядок", type: "number", value: seat.sortOrder ?? 0, min: 0, max: 1000 },
      { name: "note", label: "Примітка", value: seat.note || "", maxLength: 200 },
    ],
    onSubmit: values => runAction(() => adminApi("update_seat", { id: seat.$id, ...values }), "Місце оновлено", "seats"),
  });
}

function showCreateSeatModal() {
  const categories = toRows(state.data.seatCategories).filter(category => category.isActive !== false);
  if (!categories.length) return showToast("Спочатку створи активну категорію", "error");

  showFormModal({
    title: "Нове місце",
    fields: [
      { name: "categoryId", label: "Категорія", type: "select", required: true, options: categories.map((c) => ({ value: c.$id, label: c.name })) },
      { name: "number", label: "Номер", type: "number", required: true, min: 1, max: 999 },
      { name: "note", label: "Примітка", maxLength: 200 },
      { name: "sortOrder", label: "Порядок", type: "number", min: 0, max: 1000 },
    ],
    onSubmit: ({ categoryId, number, ...values }) => {
      const category = categories.find(row => row.$id === categoryId);
      const seatNumber = String(number).padStart(2, "0");
      return runAction(() => adminApi("create_seat", {
        categoryId,
        number: seatNumber,
        label: `${category.shortCode.toUpperCase()}-${seatNumber}`,
        ...values,
      }), "Місце створено", "seats");
    },
  });
}

/* ========== Категорії ========== */

function renderCategories() {
  const categories = toRows(state.data.categories);
  const canDeleteAll = state.data.categories?.canDeleteCategories === true;
  return h("div", { className: "tariff-page" }, [
    toolbar(
      "Категорії / Зали",
      h("button", { className: "btn-primary", onClick: showCreateCategoryModal }, "+ Додати категорію"),
      canDeleteAll && categories.length ? h("button", { className: "btn-sm btn-danger", onClick: () => deleteCategories(categories) }, "Видалити всі категорії") : null,
    ),
    categories.length ? h("div", { className: "tariff-grid" }, categories.map(category => h("article", { className: "tariff-card" }, [
      h("div", { className: "tariff-card-top" }, [
        h("h4", {}, category.name),
        h("span", { className: `tariff-status${category.isActive ? " is-active" : ""}` }, category.isActive ? "Активна" : "Прихована"),
      ]),
      h("p", { className: "font-mono" }, `${category.slug} · ${category.shortCode?.toUpperCase() || "—"}`),
      category.description ? h("p", {}, category.description) : null,
      h("div", { className: "tariff-actions" }, [
        h("button", { className: "btn-secondary", onClick: () => showEditCategoryModal(category) }, "Редагувати"),
        h("button", { className: "btn-sm btn-danger", onClick: () => deleteCategories([category]) }, "Видалити"),
      ]),
    ]))) : h("p", { className: "empty-state" }, "Категорій немає"),
  ]);
}

const CATEGORY_KINDS = [
  { value: "pc", label: "ПК" },
  { value: "console", label: "Консолі" },
  { value: "vr", label: "VR" },
  { value: "racing", label: "Симулятори" },
  { value: "other", label: "Інше" },
];

function showCreateCategoryModal() {
  showFormModal({
    title: "Нова категорія",
    fields: [
      { name: "name", label: "Назва", required: true, maxLength: 80 },
      { name: "slug", label: "Slug", required: true, maxLength: 64, pattern: "[a-z0-9]+(?:-[a-z0-9]+)*" },
      {
        name: "kind",
        label: "Тип",
        type: "select",
        value: "pc",
        options: CATEGORY_KINDS,
      },
      { name: "shortCode", label: "Короткий код (2–4 латинські літери)", required: true, maxLength: 4, pattern: "[A-Za-z]{2,4}" },
      { name: "description", label: "Опис для мініапки", type: "textarea", maxLength: 500 },
      { name: "color", label: "Колір", type: "color", value: "#7C5CFF" },
      { name: "sortOrder", label: "Порядок", type: "number", value: 0, min: 0 },
    ],
    onSubmit: (values) => runAction(() => adminApi("create_category", values), "Категорію створено", "categories"),
  });
}

function showEditCategoryModal(category) {
  showFormModal({
    title: `Редагувати: ${category.name}`,
    fields: [
      { name: "name", label: "Назва", value: category.name, required: true, maxLength: 80 },
      { name: "kind", label: "Тип", type: "select", value: category.kind, options: CATEGORY_KINDS },
      { name: "description", label: "Опис для мініапки", type: "textarea", value: category.description, maxLength: 500 },
      { name: "color", label: "Колір", type: "color", value: category.color || "#7C5CFF" },
      { name: "sortOrder", label: "Порядок", type: "number", value: category.sortOrder ?? 0 },
      { name: "isActive", label: "Активна", type: "checkbox", value: category.isActive },
    ],
    onSubmit: (values) => runAction(() => adminApi("update_category", { id: category.$id, ...values }), "Оновлено", "categories"),
  });
}

function deleteCategories(categories) {
  const ids = categories.map(category => category.$id);
  const cascade = state.data.categories?.canDeleteCategories === true;
  showFormModal({
    title: ids.length === 1 ? `Видалити «${categories[0].name}»?` : `Видалити категорії (${ids.length})?`,
    detail: cascade ? "Місця, тарифи та пакети цих категорій також буде видалено. Чинні бронювання захищені." : null,
    submitLabel: "Видалити",
    destructive: true,
    onSubmit: () => runAction(() => cascade
      ? adminApi("delete_categories", { ids })
      : adminApi("delete_category", { id: ids[0] }), "Категорії видалено", "categories"),
  });
}

/* ========== Ціни та пакети ========== */

function priceCategoryName(id) {
  return toRows(state.data.priceCategories).find(category => category.$id === id)?.name || id;
}

function priceCard({ title, detail, amount, unit, active, actions }) {
  return h("article", { className: "tariff-card" }, [
    h("div", { className: "tariff-card-top" }, [
      h("div", {}, [h("h4", {}, title), detail && h("p", {}, detail)]),
      h("span", { className: `tariff-status${active ? " is-active" : ""}` }, active ? "Активний" : "Вимкнено"),
    ]),
    h("div", { className: "tariff-amount" }, [h("strong", {}, formatMoney(amount)), h("span", {}, unit)]),
    h("div", { className: "tariff-actions" }, actions),
  ]);
}

function renderPrices() {
  const prices = toRows(state.data.prices);
  const packages = toRows(state.data.packages);
  const canDelete = state.data.prices?.canDeletePrices === true;
  const missing = toRows(state.data.priceCategories).filter(category =>
    category.isActive !== false && !prices.some(price => price.categoryId === category.$id));
  const priceCards = prices.map(price => priceCard({
    title: priceCategoryName(price.categoryId),
    amount: price.pricePerHour,
    unit: "за годину",
    active: price.isActive,
    actions: [
      h("button", { className: "btn-secondary", onClick: () => showPriceModal(price) }, "Редагувати"),
      canDelete ? h("button", { className: "btn-sm btn-danger", onClick: () => deletePrices([price]) }, "Видалити") : null,
    ],
  }));
  const packageCards = packages.map(pack => priceCard({
    title: pack.label || `${pack.hours} год`,
    detail: `${priceCategoryName(pack.categoryId)} · ${pack.hours} год`,
    amount: pack.price,
    unit: "за місце",
    active: pack.isActive,
    actions: [
      h("button", { className: "btn-secondary", onClick: () => showPackageModal(pack) }, "Редагувати"),
      h("button", { className: "btn-sm btn-danger", onClick: () => {
        if (confirm(`Видалити пакет «${pack.label || pack.$id}»?`)) {
          void runAction(() => adminApi("delete_package", { id: pack.$id }), "Пакет видалено", "prices");
        }
      } }, "Видалити"),
    ],
  }));

  return h("div", { className: "tariff-page" }, [
    h("section", { className: "card tariff-section" }, [
      h("div", { className: "card-header" }, [
        h("h3", {}, "Погодинні тарифи"),
        h("div", { className: "tariff-actions" }, [
          missing.length ? h("button", { className: "btn-primary", onClick: () => showPriceModal(null, missing) }, "Додати тариф") : null,
          canDelete && prices.length ? h("button", { className: "btn-sm btn-danger", onClick: () => deletePrices(prices) }, "Видалити всі тарифи") : null,
        ]),
      ]),
      priceCards.length ? h("div", { className: "tariff-grid" }, priceCards) : h("p", { className: "empty-state" }, "Тарифів ще немає"),
    ]),
    h("section", { className: "card tariff-section" }, [
      h("div", { className: "card-header" }, [
        h("h3", {}, "Пакети годин"),
        h("button", { className: "btn-primary", disabled: !prices.length, onClick: () => showPackageModal() }, "Додати пакет"),
      ]),
      packageCards.length ? h("div", { className: "tariff-grid" }, packageCards) : h("p", { className: "empty-state" }, "Пакетів ще немає"),
    ]),
  ]);
}

function deletePrices(prices) {
  showFormModal({
    title: `Видалити тарифи (${prices.length})?`,
    detail: "Відповідні пакети годин також буде видалено.",
    submitLabel: "Видалити",
    destructive: true,
    onSubmit: () => runAction(() => adminApi("delete_prices", { ids: prices.map(price => price.$id) }), "Тарифи видалено", "prices"),
  });
}

function hryvniaField(name, label, kopecks) {
  return { name, label, type: "number", value: kopecks == null ? "" : kopecks / 100, required: true, min: 0, max: 10000, step: 0.01 };
}

function showPriceModal(price, missing = []) {
  showFormModal({
    title: price ? `Тариф · ${priceCategoryName(price.categoryId)}` : "Новий тариф",
    fields: [
      price
        ? { name: "isActive", label: "Активний тариф", type: "checkbox", value: price.isActive }
        : { name: "categoryId", label: "Категорія", type: "select", required: true,
            options: missing.map(category => ({ value: category.$id, label: category.name })) },
      hryvniaField("pricePerHour", "За годину, ₴", price?.pricePerHour),
      { name:"minHours", label:"Мін. годин", type:"number", required:true, min:1, max:24, value:price?.minHours ?? 1 },
      { name:"maxHours", label:"Макс. годин", type:"number", required:true, min:1, max:24, value:price?.maxHours ?? 12 },
    ],
    onSubmit: ({ pricePerHour, ...values }) => runAction(
      () => {
        if (values.minHours > values.maxHours) throw new Error("Перевір тривалість тарифу");
        return adminApi(price ? "update_price" : "create_price", {
        ...values,
        id: price?.$id,
        pricePerHour: Math.round(pricePerHour * 100),
        });
      },
      "Тариф збережено",
      "prices",
    ),
  });
}

function showPackageModal(pack) {
  const prices = toRows(state.data.prices);
  showFormModal({
    title: pack ? `Пакет · ${priceCategoryName(pack.categoryId)}` : "Новий пакет годин",
    fields: [
      pack
        ? { name: "isActive", label: "Активний пакет", type: "checkbox", value: pack.isActive }
        : { name: "priceId", label: "Категорія", type: "select", required: true, options: prices.map(price => ({
            value: price.$id, label: priceCategoryName(price.categoryId),
          })) },
      { name: "label", label: "Назва", value: pack?.label, placeholder: "3 години", maxLength: 60 },
      { name: "hours", label: "Тривалість, год", type: "number", value: pack?.hours, required: true, min: 1, max: 24 },
      hryvniaField("price", "Ціна пакета за місце, ₴", pack?.price),
      { name: "sortOrder", label: "Порядок", type: "number", value: pack?.sortOrder ?? 0, min: 0, max: 1000 },
    ],
    onSubmit: ({ price, priceId, ...values }) => {
      const categoryId = pack?.categoryId ?? prices.find(rate => rate.$id === priceId)?.categoryId;
      if (toRows(state.data.packages).some(existing =>
        existing.$id !== pack?.$id && existing.categoryId === categoryId && existing.hours === values.hours)) {
        showToast("Для цієї категорії вже є пакет на стільки годин", "error");
        return false;
      }
      return runAction(() => adminApi(pack ? "update_package" : "create_package", {
        ...values,
        ...(pack ? { id: pack.$id } : { priceId, categoryId }),
        price: Math.round(price * 100),
      }), "Пакет збережено", "prices");
    },
  });
}

/* ========== Клієнти ========== */

function renderClients() {
  const clients = toRows(state.data.clients);
  return h("div", {}, [
    toolbar(`Клієнти (${clients.length})`),
    table(
      [
        { label: "Нік", className: "font-mono", render: (c) => c.username || "—" },
        { label: "Ім'я", render: (c) => `${c.firstName || ""} ${c.lastName || ""}`.trim() || "—" },
        {
          label: "Роль",
          render: (c) => (c.isBlocked ? badge("status-revoked", "Заблокований") : badge(`role-${c.role}`, c.role)),
        },
        { label: "Баланс", render: (c) => formatMoney(c.balance) },
        { label: "Візитів", render: (c) => c.visits },
        { label: "Витрачено", render: (c) => formatMoney(c.totalSpent) },
        { label: "Останній візит", render: (c) => (c.lastVisitAt ? formatDateTime(c.lastVisitAt) : "—") },
        {
          label: "Дії",
          className: "actions",
          render: (c) =>
            h("div", { className: "action-buttons" }, [
              h("button", { className: "btn-sm", onClick: () => showChangeRoleModal(c) }, "👤 Роль"),
              // Блокувати можна лише звичайних гравців (персонал — спершу зняти роль).
              !c.role || c.role === "client"
                ? h(
                    "button",
                    {
                      className: c.isBlocked ? "btn-sm" : "btn-sm btn-danger",
                      onClick: () => {
                        const next = !c.isBlocked;
                        const who = c.username || c.userId;
                        if (!confirm(next ? `Заблокувати ${who}? Він не зможе бронювати.` : `Розблокувати ${who}?`)) return;
                        runAction(
                          () => adminApi("set_user_blocked", { userId: c.userId, blocked: next }),
                          next ? "Гравця заблоковано" : "Гравця розблоковано",
                          "clients",
                        );
                      },
                    },
                    c.isBlocked ? "✅ Розблокувати" : "⛔ Блок",
                  )
                : null,
            ]),
        },
      ],
      clients,
      "Клієнтів немає",
    ),
  ]);
}

function showChangeRoleModal(client) {
  showFormModal({
    title: `Змінити роль: ${client.username || client.userId}`,
    fields: [
      {
        name: "role",
        label: "Роль",
        type: "select",
        value: client.role,
        options: ["client", "manager", "admin", "owner"].map((role) => ({ value: role, label: role })),
      },
    ],
    onSubmit: (values) => runAction(() => adminApi("set_user_role", { userId: client.userId, ...values }), "Роль оновлено", "clients"),
  });
}

/* ========== Запрошення ========== */

function inviteStatus(invite) {
  if (invite.isRevoked) return badge("status-revoked", "Відкликане");
  if (invite.usedBy) return badge("status-used", "Використане");
  if (new Date(invite.expiresAt) < new Date()) return badge("status-expired", "Прострочене");
  return badge("status-active", "Активне");
}

function renderInvites() {
  const invites = toRows(state.data.invites);
  return h("div", {}, [
    toolbar("Запрошення адмінів", h("button", { className: "btn-primary", onClick: showCreateInviteModal }, "+ Створити запрошення")),
    table(
      [
        { label: "Код (підказка)", className: "font-mono", render: (i) => i.codeHint },
        { label: "Роль", render: (i) => i.role },
        { label: "Створено", render: (i) => formatDateTime(i.$createdAt) },
        { label: "Закінчується", render: (i) => formatDateTime(i.expiresAt) },
        { label: "Використано", render: (i) => (i.usedBy ? `Так (${i.usedBy})` : "Ні") },
        { label: "Статус", render: inviteStatus },
        {
          label: "Дії",
          className: "actions",
          render: (i) =>
            !i.isRevoked && !i.usedBy && new Date(i.expiresAt) > new Date()
              ? h("button", { className: "btn-sm btn-danger", onClick: () => revokeInvite(i.$id) }, "Відкликати")
              : h("span", { className: "text-muted" }, "—"),
        },
      ],
      invites,
      "Запрошень немає",
    ),
  ]);
}

function showCreateInviteModal() {
  showFormModal({
    title: "Нове запрошення",
    fields: [
      {
        name: "role",
        label: "Роль",
        type: "select",
        value: "admin",
        options: [
          { value: "admin", label: "Admin" },
          { value: "manager", label: "Manager" },
        ],
      },
      { name: "expiresDays", label: "Днів дії", type: "number", value: 7, min: 1, max: 365 },
      { name: "note", label: "Примітка" },
    ],
    onSubmit: async (values) => {
      const result = await adminApi("create_invite", values);
      const copied = result.inviteUrl ? await copyToClipboard(result.inviteUrl) : false;
      showToast(`Запрошення створено${copied ? " (скопійовано)" : ""}: ${result.inviteUrl ?? ""}`, "success");
      await refreshTab("invites");
    },
  });
}

async function revokeInvite(id) {
  if (!confirm("Відкликати це запрошення?")) return;
  await runAction(() => adminApi("revoke_invite", { id }), "Відкликано", "invites");
}

/* ========== Налаштування ========== */

/** Текстове поле JSON: об'єкт/масив показуємо як форматований JSON. */
function jsonText(value, fallback) {
  const parsed = value ?? fallback;
  return typeof parsed === "string" ? parsed : JSON.stringify(parsed, null, 2);
}

function renderHome() {
  const initial = state.data.settings;
  if (!initial) return h("p", {}, "Налаштування клубу відсутні.");
  const page = clubPage(initial);
  const fields = (name, label, maxLength) => formField({ name, label, maxLength, value: page[name] });
  const hourField = (name, label, first) => formField({
    name, label, type: "select", value: page[name],
    options: Array.from({ length: 24 }, (_, i) => ({ value: i + first, label: hourText(i + first) })),
  });
  const list = h("div", { className: "home-offers" });
  const add = h("button", { type: "button", className: "btn-secondary", onClick: () => addPromo() }, "+ Додати бонус");
  function addPromo(promo = {}) {
    const field = (name, label, maxLength, type = "text") =>
      formField({ name, label, type, value: promo[name], maxLength, required: true, pattern: type === "text" ? ".*\\S.*" : undefined });
    const card = h("section", { className: "card", dataset: { id: promo.id || crypto.randomUUID().slice(0, 12) } }, [
      h("div", { className: "form-row" }, [field("tag", "Позначка", 22), field("big", "Великий напис", 12)]),
      field("title", "Заголовок", 54), field("text", "Опис", 165, "textarea"),
      formField({ name: "tone", label: "Колір", type: "select", value: promo.tone || "signal", options:
        Object.entries({signal:"Рожевий", ice:"Бірюзовий", acid:"Фіолетовий", gold:"Золотий"}).map(([value,label]) => ({value,label})) }),
      h("button", { type: "button", className: "btn-sm btn-danger", onClick: () => { card.remove(); add.disabled = false; } }, "Видалити бонус"),
    ]);
    list.append(card);
    add.disabled = list.childElementCount >= 8;
  }
  page.promos.forEach(addPromo);
  const save = h("button", { type: "submit", className: "btn-primary" }, "Зберегти зміни");
  const form = h("form", { className: "settings-form home-editor" }, [
    h("h2", {}, "Контакти"),
    h("p", {}, "Очисти адресу або номер, щоб приховати відповідний блок."),
    fields("address", "Адреса", 100), fields("metro", "Як дістатися", 100),
    formField({name:"phone", label:"Телефон", type:"tel", maxLength:24, value:page.phone}),
    h("h2", {}, "Щоденний графік"),
    h("div", { className:"form-row" }, [hourField("open","Відкриття",0),hourField("close","Закриття",1)]),
    fields("hoursNote","Підпис до графіка",70),
    formField({name:"showHours", type:"checkbox", value:page.showHours, label:"Показувати графік на головній"}),
    h("p", {}, "Години обмежують нові бронювання. Чинні броні зберігаються."),
    h("h2", {}, "Бонуси"), h("p", {}, "Інформаційні картки. Якщо прибрати всі, розділ зникне."), list, add, save,
  ]);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (save.disabled) return;
    const value = (name, el = form) => el.querySelector('[name="'+name+'"]').value.trim();
    const open = Number(value("open")), close = Number(value("close"));
    if (close - open < page.min) return showToast("Графік закороткий для мінімальної тривалості бронювання", "error");
    const phone = value("phone");
    if (phone && (!/^\+?[0-9 ()-]+$/.test(phone) || !/^\d{7,15}$/.test(phone.replace(/\D/g,"")))) return showToast("Перевір номер телефону", "error");
    const promos = Array.from(list.children, el => ({
      id:el.dataset.id, tag:value("tag",el), big:value("big",el), title:value("title",el), text:value("text",el), tone:value("tone",el),
    }));
    if (promos.some(p => !p.title || !p.text || !p.big || !p.tag)) return showToast("Заповни поля бонусів", "error");
    const home = {address:value("address"),metro:value("metro"),hoursNote:value("hoursNote"),showHours:form.elements.showHours.checked,phone,promos};
    const workingHours = JSON.stringify({...parseJson(initial.workingHours,{}),open:hourText(open),close:hourText(close),home});
    if (workingHours.length > 2000) return showToast("Скороти текст на " + (workingHours.length-2000) + " символів", "error");
    save.disabled = true;
    await runAction(async () => {
      const current = await adminApi("settings", withClub(), "GET");
      if (current.workingHours !== initial.workingHours) throw new Error("Графік або контакти вже змінили. Онови сторінку.");
      await adminApi("update_settings", withClub({ workingHours }));
      initial.workingHours = workingHours;
    }, "Головну сторінку оновлено");
    save.disabled = false;
  });
  return form;
}

function renderSettings() {
  const settings = state.data.settings || {};
  const numberFields = [
    ["minHours", "Мін. годин", 1, 12],
    ["maxHours", "Макс. годин", 1, 24],
    ["freeUntilHours", "Безкоштовно до (год)", 0, 12],
    ["prepayFromHours", "Передоплата від (год)", 1, 24],
    ["prepayPercent", "% передоплати", 0, 100],
    ["prepayFixed", "Фікс. передоплата", 0, 1000000],
    ["maxDaysAhead", "Днів уперед", 1, 365],
    ["slotStepMinutes", "Крок слота (хв)", 30, 120],
    ["reminderMinutes", "Нагадування за (хв)", 5, 1440],
    ["holdMinutes", "Утримання (хв)", 5, 120],
    ["cancelBeforeHours", "Скасування за (год)", 0, 48],
  ];

  const form = h("form", { className: "settings-form" }, [
    h("div", { className: "form-row" }, [
      formField({ name: "bookingEnabled", label: "Бронювання увімкнено", type: "checkbox", value: settings.bookingEnabled }),
      ...numberFields.slice(0, 2).map(([name, label, min, max]) => formField({ name, label, type: "number", value: settings[name] ?? "", min, max })),
    ]),
    ...[2, 5, 8].map((start) =>
      h(
        "div",
        { className: "form-row" },
        numberFields.slice(start, start + 3).map(([name, label, min, max]) => formField({ name, label, type: "number", value: settings[name] ?? "", min, max })),
      ),
    ),
    formField({ name: "bookingRules", label: "Правила бронювання (JSON масив)", type: "textarea", value: jsonText(settings.bookingRules, []) }),
    formField({ name: "botCommands", label: "Команди бота (JSON масив)", type: "textarea", value: jsonText(settings.botCommands, []) }),
    h("div", { className: "form-row" }, [
      formField({ name: "menuButtonText", label: "Текст кнопки меню", value: settings.menuButtonText ?? "" }),
      formField({ name: "menuButtonUrl", label: "URL кнопки меню", type: "url", value: settings.menuButtonUrl ?? "" }),
    ]),
    h("div", { className: "form-actions" }, h("button", { type: "submit", className: "btn-primary" }, "💾 Зберегти")),
  ]);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const formData = new FormData(form);
    const payload = { bookingEnabled: formData.has("bookingEnabled") };
    // Порожнє поле не надсилаємо взагалі: бекенд інакше запише порожній рядок
    // замість того, щоб лишити поточне значення.
    for (const [name] of numberFields) {
      const raw = formData.get(name);
      if (raw !== "" && raw !== null) payload[name] = Number(raw);
    }
    if ((payload.minHours ?? settings.minHours) > (payload.maxHours ?? settings.maxHours)) return showToast("Перевір тривалість бронювання", "error");
    // Бекенд тримає ці поля рядками (`validate.js` → stringValue вимагає string),
    // тому надсилаємо назад серіалізований JSON. Некоректний JSON не затираємо
    // мовчки — показуємо помилку і не відправляємо форму.
    for (const [name, fallback] of [["bookingRules", []], ["botCommands", []]]) {
      const raw = String(formData.get(name) ?? "").trim();
      if (!raw) {
        payload[name] = JSON.stringify(fallback);
        continue;
      }
      try {
        payload[name] = JSON.stringify(JSON.parse(raw));
      } catch {
        showToast(`Поле «${name}» містить некоректний JSON — виправ і спробуй ще`, "error");
        return;
      }
    }
    payload.menuButtonText = String(formData.get("menuButtonText") ?? "").trim();
    payload.menuButtonUrl = String(formData.get("menuButtonUrl") ?? "").trim();
    const saved = await runAction(() => adminApi("update_settings", payload), "Налаштування збережено", null, { silent: true });
    if (saved) showToast("Налаштування збережено", "success");
  });

  return h("div", {}, [toolbar("Налаштування бронювання"), form]);
}

function renderBotSettings() {
  const bot = state.data.botSettings || {};
  const form = h("form", { className: "settings-form" }, [
    h("div", { className: "form-row" }, [
      formField({ name: "botUsername", label: "Username бота", value: bot.botUsername ?? "", placeholder: "@my_bot" }),
      formField({ name: "adminChatIds", label: "Чати адмінів (ID через кому)", value: bot.adminChatIds ?? "" }),
    ]),
    h("div", { className: "form-row" }, [
      formField({ name: "notificationChatIds", label: "Чати сповіщень (ID через кому)", value: bot.notificationChatIds ?? "" }),
      formField({ name: "dailyReportHour", label: "Година щоденного звіту", type: "number", value: bot.dailyReportHour ?? 21, min: 0, max: 23 }),
    ]),
    h("div", { className: "checkboxes" }, [
      formField({ name: "notifyOnCreate", label: "Сповіщати про створення", type: "checkbox", value: bot.notifyOnCreate }),
      formField({ name: "notifyOnCancel", label: "Сповіщати про скасування", type: "checkbox", value: bot.notifyOnCancel }),
      formField({ name: "notifyOnComplete", label: "Сповіщати про завершення", type: "checkbox", value: bot.notifyOnComplete }),
      formField({ name: "dailyReportEnabled", label: "Щоденний звіт", type: "checkbox", value: bot.dailyReportEnabled }),
    ]),
    formField({ name: "reminderTemplate", label: "Шаблон нагадування", type: "textarea", rows: 2, value: bot.reminderTemplate ?? "" }),
    formField({ name: "bookingTemplate", label: "Шаблон нового бронювання", type: "textarea", rows: 2, value: bot.bookingTemplate ?? "" }),
    formField({ name: "cancelTemplate", label: "Шаблон скасування", type: "textarea", rows: 2, value: bot.cancelTemplate ?? "" }),
    h("div", { className: "form-actions" }, [
      h("button", { type: "submit", className: "btn-primary" }, "💾 Зберегти"),
      h("button", { type: "button", className: "btn-secondary", onClick: applyBotCommands }, "🔄 Застосувати команди бота"),
      h("button", { type: "button", className: "btn-secondary", onClick: applyMenuButton }, "🔄 Застосувати кнопку меню"),
    ]),
  ]);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const formData = new FormData(form);
    const payload = {};
    for (const name of ["notifyOnCreate", "notifyOnCancel", "notifyOnComplete", "dailyReportEnabled"]) {
      payload[name] = formData.has(name);
    }
    const reportHour = formData.get("dailyReportHour");
    if (reportHour !== "" && reportHour !== null) payload.dailyReportHour = Number(reportHour);
    for (const name of ["botUsername", "adminChatIds", "notificationChatIds", "reminderTemplate", "bookingTemplate", "cancelTemplate"]) {
      payload[name] = String(formData.get(name) ?? "").trim();
    }
    const saved = await runAction(() => adminApi("update_bot_settings", payload), "Налаштування бота збережено", null, { silent: true });
    if (saved) showToast("Налаштування бота збережено", "success");
  });

  return h("div", {}, [toolbar("Налаштування бота (приватні)"), form]);
}

/** Налаштування потрібні й вкладці «Бот» — підвантажуємо, якщо їх ще немає. */
async function ensureSettings() {
  if (state.data.settings) return state.data.settings;
  try {
    await loadSettings();
  } catch (error) {
    showToast(`Не вдалося завантажити налаштування: ${error.message}`, "error");
  }
  return state.data.settings;
}

async function applyBotCommands() {
  const settings = await ensureSettings();
  const commands = settings?.botCommands;
  if (!commands) return showToast("Немає команд у settings", "error");
  await runAction(() => adminApi("set_bot_commands", { commands: parseJson(commands, []) }), "Команди бота оновлено", null);
}

async function applyMenuButton() {
  const settings = await ensureSettings();
  if (!settings) return showToast("Немає налаштувань", "error");
  await runAction(
    () => adminApi("set_menu_button", { text: settings.menuButtonText, url: settings.menuButtonUrl }),
    "Кнопку меню оновлено",
    null,
  );
}

/* ========== Аудит ========== */

function renderAudit() {
  const audit = toRows(state.data.auditLog);
  const total = state.data.auditLog?.total ?? audit.length;
  return h("div", {}, [
    toolbar(`Аудит (${total})`, h("button", { className: "btn-primary", onClick: () => refreshTab("audit") }, "Оновити")),
    table(
      [
        { label: "Час", render: (a) => formatDateTime(a.$createdAt) },
        { label: "Актор", className: "font-mono", render: (a) => `${a.actorName ?? "—"} (${a.actorId ?? "—"})` },
        { label: "Дія", render: (a) => badge(`action-${a.action}`, a.action) },
        { label: "Сутність", render: (a) => a.entity },
        { label: "ID", className: "font-mono", render: (a) => a.entityId || "—" },
        { label: "Деталі", render: (a) => (a.after ? JSON.stringify(a.after).slice(0, 100) : "—") },
      ],
      audit,
      "Записів немає",
    ),
  ]);
}

/* ========== Завантаження даних ========== */

function withClub(params = {}) {
  return { ...params, clubId: state.clubId };
}

/* ===== Читання (GET) ===== */

async function loadDashboard() {
  const [dashboard, live] = await Promise.all([adminApi("dashboard", withClub(), "GET"), getAvailability(withClub()).catch(() => null)]);
  state.data.dashboard = dashboard;
  state.data.available = live?.counts ? live.counts.free + " / " + live.counts.total : "—";
}
async function loadBookings(filters = state.bookingFilters) {
  state.data.bookings = await adminApi("bookings", withClub(filters), "GET");
}
async function loadSeats() {
  const clubId = getClubId();
  const inventory = await adminApi("seats", { clubId }, "GET");
  if (Array.isArray(inventory.groups) && inventory.inventoryLimit) {
    state.data.seats = inventory.groups;
    state.data.seatCategories = inventory.groups.map(group => group.category).filter(Boolean);
    state.data.inventoryLimit = inventory.inventoryLimit;
    return;
  }
  const categories = toRows(await adminApi("categories", { clubId }, "GET"));
  const groups = await Promise.all(categories.filter(category => category.isActive !== false).map(async category => {
    const { rows } = await listSeats(clubId, category.$id);
    return { category, seats: rows };
  }));
  state.data.seatCategories = categories;
  state.data.seats = groups;
}
async function loadCategories() {
  state.data.categories = await adminApi("categories", withClub(), "GET");
}
async function loadPrices() {
  const [prices, packages, categories] = await Promise.all([
    adminApi("prices", withClub(), "GET"),
    adminApi("packages", withClub(), "GET"),
    adminApi("categories", withClub(), "GET"),
  ]);
  state.data.prices = prices;
  state.data.packages = packages;
  state.data.priceCategories = categories;
}
async function loadClients() {
  state.data.clients = await adminApi("clients", withClub(), "GET");
}
async function loadInvites() {
  state.data.invites = await adminApi("invites", withClub(), "GET");
}
async function loadSettings() {
  state.data.settings = await adminApi("settings", withClub(), "GET");
}
async function loadBotSettings() {
  state.data.botSettings = await adminApi("bot_settings", withClub(), "GET");
}
async function loadAudit() {
  state.data.auditLog = await adminApi("audit_log", withClub({ limit: 100 }), "GET");
}

/** Завантажує вкладку з індикатором і фіксацією помилки у стані. */
async function loadTab(tab, { silent = false } = {}) {
  if (!silent) {
    state.loading = true;
    render();
  }
  try {
    await tab.load();
    delete state.errors[tab.id];
  } catch (error) {
    state.errors[tab.id] = error.message;
    if (!silent) showToast(`Не вдалося завантажити «${tab.label}»: ${error.message}`, "error");
  } finally {
    if (state.activeTab === tab.id) { state.loading = false; render(); }
  }
}

/** Перемикання вкладки; дані підтягуються лише якщо їх ще немає. */
function selectTab(tabId, { force = false } = {}) {
  const tab = tabById(tabId);
  state.activeTab = tab.id;
  if (force || ["dashboard", "home", "settings", "categories", "seats", "prices"].includes(tab.id) || state.errors[tab.id] || state.data[tab.key] === undefined) loadTab(tab);
  else { state.loading = false; render(); }
}

/** Перезавантаження конкретної вкладки (після дій у ній). */
async function refreshTab(tabId) {
  const tab = tabById(tabId);
  await loadTab(tab, { silent: true });
}

/**
 * Виконує дію, показує тост і оновлює вкладку.
 * @returns {Promise<boolean>} false, якщо дія впала (помилку вже показано)
 */
async function runAction(action, successMessage, refreshTabId, { silent = false } = {}) {
  try {
    await action();
    if (!silent) showToast(successMessage, "success");
    if (refreshTabId) await refreshTab(refreshTabId);
    return true;
  } catch (error) {
    showToast(error.message, "error");
    return false;
  }
}

async function loadAll() {
  await loadTab(tabById(state.activeTab));
}

/* ========== Автентифікація ========== */

/** Пробує наявну сесію, інакше — обмін Telegram initData на сесію. */
async function ensureSession() {
  try {
    state.user = await getCurrentUser();
    return true;
  } catch {
    /* сесії немає — пробуємо через Telegram */
  }

  const initData = window.Telegram?.WebApp?.initData;
  if (!initData) return false;

  try {
    const auth = await authTelegram({ initData, clubId: state.clubId });
    if (!auth?.userId || !auth?.token) return false;
    await createSessionFromToken(auth.userId, auth.token);
    state.user = await getCurrentUser();
    return true;
  } catch (error) {
    console.warn("[Admin] Авторизація не вдалася:", error);
    return false;
  }
}

function renderAccessDenied() {
  clear(root);
  root.append(
    h("div", { className: "access-denied" }, [
      h("h1", {}, "🔒 Доступ заборонено"),
      h("p", {}, "Ця сторінка доступна лише адміністраторам клубу. Відкрий Mini App через бота і натисни /admin."),
      h("button", { className: "btn-primary", onClick: () => (window.location.href = "./") }, "На головну"),
    ]),
  );
}

async function init() {
  if (!root) return;
  // Той самий клуб, що й у Mini App: ?club= → localStorage → типовий.
  // Без цього адмін іншого клубу отримував би 403 на всіх вкладках.
  state.clubId = getClubId();

  if (!(await ensureSession())) {
    renderAccessDenied();
    return;
  }
  let timer;
  const refreshCounter = async () => {
    if (state.activeTab !== "dashboard" || document.hidden || state.loading) return;
    const live = await getAvailability(withClub()).catch(() => null);
    state.data.available = live?.counts ? live.counts.free + " / " + live.counts.total : "—";
    if (state.activeTab === "dashboard" && !state.loading) render();
  };
  subscribeClubChanges(["slots","categories","seats"], () => {
    clearTimeout(timer);
    timer = setTimeout(refreshCounter, 400);
  });
  document.addEventListener("visibilitychange",refreshCounter);
  setInterval(refreshCounter,15000);
  // Вантажимо лише активну вкладку; решта — ліниво, при першому відкритті.
  await loadTab(tabById(state.activeTab));
}

// Debug-доступ до стану лише в dev-режимі (у продакшн-бандлі гілка відсікається).
if (import.meta.env?.DEV) window.AdminPanel = { state, adminApi, showToast, loadAll };

init().catch((error) => {
  console.error("[Admin] Ініціалізація не вдалася:", error);
  if (root) showToast(error.message, "error");
});

/* ========== Безпека: зміна пароля адміністратора ========== */

/**
 * Вкладка не потребує даних із сервера — лише форми.
 * `state.data.security` позначає, що вкладка завантажена.
 */
async function loadSecurity() {
  state.data.security = { ready: true };
}

/**
 * Форма зміни пароля.
 *
 * Пароль НІКОЛИ не логується і не зберігається у відкритому вигляді:
 * серверний маршрут `admin-change-password` перевіряє поточний пароль,
 * рахує scrypt-хеш нового й одразу знімає прапорець «змінити пароль».
 */
function renderSecurity() {
  const initData = window.Telegram?.WebApp?.initData || "";
  const clubId = getClubId();

  const current = h("input", { type: "password", name: "currentPassword", autocomplete: "current-password", required: "true", placeholder: "••••••" });
  const next = h("input", { type: "password", name: "newPassword", autocomplete: "new-password", required: "true", placeholder: "мін. 10 символів" });
  const repeat = h("input", { type: "password", name: "repeatPassword", autocomplete: "new-password", required: "true", placeholder: "повтори" });
  const button = h("button", { type: "submit", className: "btn-primary" }, "Зберегти новий пароль");

  const form = h("form", { className: "admin-password-form" }, [
    h("label", {}, [h("span", {}, "Поточний пароль"), current]),
    h("label", {}, [h("span", {}, "Новий пароль"), next]),
    h("label", {}, [h("span", {}, "Повтори новий пароль"), repeat]),
    h("div", { className: "form-actions" }, button),
  ]);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (next.value !== repeat.value) {
      showToast("Нові паролі не збігаються", "error");
      return;
    }
    if (!initData) {
      showToast("Змінити пароль можна лише всередині Telegram", "error");
      return;
    }

    button.disabled = true;
    try {
      await adminChangePassword({
        initData,
        clubId,
        currentPassword: current.value,
        newPassword: next.value,
      });
      current.value = "";
      next.value = "";
      repeat.value = "";
      showToast("Пароль змінено. Наступного разу входь із новим.", "success");
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      button.disabled = false;
    }
  });

  return h("div", {}, [
    h("div", { className: "card admin-password-card" }, [
      h("h3", { className: "card-title" }, "Пароль адміністратора"),
      h(
        "p",
        {},
        "Новий пароль має містити щонайменше 10 символів, літеру та цифру.",
      ),
      form,
    ]),
  ]);
}
