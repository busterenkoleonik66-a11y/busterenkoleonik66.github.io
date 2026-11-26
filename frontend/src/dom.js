/**
 * Мінімальний гіперскрипт-хелпер замість шаблонних рядків HTML.
 *
 * Дає змогу будувати DOM без innerHTML, тому дані з бекенду
 * (ніки, назви категорій, примітки) не можуть вставити розмітку чи скрипт.
 */

/** Обробники подій передаються як onClick / onChange / onSubmit тощо. */
const EVENT_PROP = /^on[A-Z]/;

/**
 * h("div", { className, onClick, ... }, child, [children])
 * @param {string} tag
 * @param {Record<string, unknown>} [props]
 * @param {...unknown} children
 * @returns {HTMLElement}
 */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);

  for (const [key, value] of Object.entries(props)) {
    if (value == null) continue;

    if (EVENT_PROP.test(key)) {
      el.addEventListener(key.slice(2).toLowerCase(), value);
      continue;
    }
    if (key.startsWith("data-") || key.startsWith("aria-")) {
      el.setAttribute(key, String(value));
      continue;
    }
    if (key === "className") {
      el.className = String(value);
      continue;
    }
    if (key === "style" && typeof value === "object") {
      Object.assign(el.style, value);
      continue;
    }
    if (key === "dataset" && typeof value === "object") {
      Object.assign(el.dataset, value);
      continue;
    }
    // Властивості DOM (value, checked, disabled, type…) працюють із boolean
    // правильно; усе інше — атрибути.
    if (key in el) el[key] = value;
    else el.setAttribute(key, value === true ? "" : String(value));
  }

  appendChildren(el, children);
  return el;
}

/** Рекурсивно додає дітей, ігноруючи null/false/порожні рядки. */
function appendChildren(parent, children) {
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false || child === "") continue;
    parent.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return parent;
}

/** Очищає контейнер. */
export function clear(el) {
  el.replaceChildren();
  return el;
}
