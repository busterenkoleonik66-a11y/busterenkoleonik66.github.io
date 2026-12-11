/**
 * `npm run check` — статичні перевірки проєкту без мережі та без браузера.
 *
 * Що перевіряється:
 *  1. синтаксис усіх модулів (esbuild для .js/.jsx — він же парсить JSX);
 *  2. кожне локальне посилання з HTML справді існує на диску;
 *  3. контракт зі legacy-бандлом: ключ localStorage, довідники zone/статусів,
 *     зовнішні файли, які бандл підтягує через import.meta.url;
 *  4. перетворення даних у bundle-state.js (типи, копійки → гривні, статуси);
 *  5. у власному коді немає innerHTML та inline-обробників `on*="..."`;
 *  6. немає схожих на секрети рядків (ключі API, токени ботів);
 *  7. немає експортів, які нікому не потрібні.
 *
 * Код виходу 1, якщо хоч одна перевірка не пройшла.
 */

import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";

import { buildBundleState, BUNDLE_STATUSES, BUNDLE_ZONES } from "../src/bundle-state.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const rel = (path) => join(ROOT, path);
const read = (path) => readFileSync(rel(path), "utf8");

const CODE_EXT = new Set([".js", ".jsx", ".mjs"]);
const PAGES = ["index.html", "admin.html", "admin/index.html", "mock-monobank.html"];
const ENTRY_MODULES = ["src/admin-main.js", "src/mock-monobank.js"];

let failures = 0;
let checks = 0;

function check(name, condition, details = "") {
  checks += 1;
  if (condition) {
    console.log(`  ok    ${name}`);
  } else {
    failures += 1;
    console.error(`  FAIL  ${name}${details ? ` — ${details}` : ""}`);
  }
}

function section(title) {
  console.log(`\n${title}`);
}

/** Рекурсивний список файлів у каталозі. Відсутній каталог — не помилка. */
function listFiles(dir, filter = () => true) {
  if (!existsSync(rel(dir))) return [];
  const out = [];
  for (const entry of readdirSync(rel(dir))) {
    const path = join(dir, entry);
    if (statSync(rel(path)).isDirectory()) out.push(...listFiles(path, filter));
    else if (filter(path)) out.push(path);
  }
  return out;
}

/** Витягує фрагмент починаючи з `start`, з балансуванням фігурних дужок. */
function extractBalanced(text, start) {
  const from = text.indexOf(start);
  if (from < 0) return "";
  let depth = 0;
  for (let i = from + start.length - 1; i < text.length; i += 1) {
    if (text[i] === "{") depth += 1;
    else if (text[i] === "}") {
      depth -= 1;
      if (depth === 0) return text.slice(from, i + 1);
    }
  }
  return text.slice(from);
}

const codeFiles = listFiles("src", (path) => CODE_EXT.has(extname(path)));

/* ===== 1. Синтаксис ===== */

section("1. Синтаксис модулів");
for (const file of [...codeFiles, ...listFiles("scripts", (path) => path.endsWith(".mjs")), "vite.config.js"]) {
  const ext = extname(file);
  const loader = ext === ".jsx" ? "jsx" : "js";
  try {
    transformSync(read(file), { loader, jsx: "automatic", sourcefile: file });
  } catch (error) {
    check(`${file} розбирається`, false, String(error.message).split("\n")[0]);
  }
}
check(`${codeFiles.length} файлів src/ розбираються без помилок`, true);

/* ===== 2. Посилання з HTML ===== */

section("2. Локальні посилання в HTML");
for (const page of PAGES) {
  const html = read(page);
  for (const [, ref] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    if (/^(https?:)?\/\//.test(ref) || ref.startsWith("data:") || ref.startsWith("#") || ref.startsWith("mailto:") || ref.startsWith("tel:")) continue;
    const clean = ref.split("?")[0];
    check(`${page} → ${clean}`, existsSync(resolve(dirname(rel(page)), clean)));
  }
}
// Запуск іде через boot.js: він спершу готує РЕАЛЬНІ дані (bootstrap), а потім
// завантажує оригінальний UI-бандл. Прямих тегів app.js/bootstrap в index.html
// більше немає — інакше бандл стартував би з демо-станом.
check("index.html підключає точку запуску boot.js", read("index.html").includes("src/boot.js"));
check("boot.js готує дані перед UI", read("src/boot.js").includes("bootstrapOnce"));
check("boot.js запускає оригінальний UI-бандл", read("src/boot.js").includes("app.js"));

/* ===== 3. Контракт із legacy-бандлом ===== */

section("3. Контракт із vendor/app.bundle.js");
const BUNDLE = "app.js";
check("UI-бандл (app.js) на місці", existsSync(rel(BUNDLE)));
check("стилі UI (app.css) на місці", existsSync(rel("app.css")));

if (existsSync(rel(BUNDLE))) {
  const bundle = read(BUNDLE);
  const stateKey = read("src/config.js").match(/BUNDLE_STATE_KEY\s*=\s*"([^"]+)"/)?.[1];
  check(`ключ стану "${stateKey}" зашитий у бандлі`, Boolean(stateKey) && bundle.includes(stateKey));

  for (const zone of BUNDLE_ZONES) {
    check(`zone "${zone}" підтримується бандлом`, bundle.includes(`${zone}:{id:"${zone}"`));
  }
  const statusMap = extractBalanced(bundle, "xV={");
  for (const status of BUNDLE_STATUSES) {
    check(`status "${status}" підтримується бандлом`, statusMap.includes(`${status}:{label`));
  }
  check("бандл читає стан із localStorage", bundle.includes("localStorage.getItem"));

  const externalRefs = [...bundle.matchAll(/new URL\("([^"]+)",\s*import\.meta\.url\)/g)].map((m) => m[1]);
  for (const ref of externalRefs) {
    check(`зовнішній файл бандла ${ref} лежить поруч`, existsSync(resolve(dirname(rel(BUNDLE)), ref)));
  }
}

/* ===== 4. Перетворення даних ===== */

section("4. Перетворення даних для бандла");
const sampleState = buildBundleState({
  categories: [{ $id: "cat-vip", slug: "pc-vip" }, { $id: "cat-std", slug: "pc-comfort" }],
  bookings: [
    {
      $id: "b1",
      code: "CS-V2817",
      startHour: 19,
      hours: 3,
      totalAmount: 84000,
      seatIds: '["V03","V04"]',
      date: "2026-11-24T19:00:00.000+00:00",
      status: "completed",
      categoryId: "cat-vip",
      $createdAt: "2026-11-20T10:00:00.000+00:00",
    },
    { $id: "b2", code: "CS-S1", startHour: 9, hours: 2, totalAmount: 18000, seatId: "S01", date: "2026-11-24", status: "cancelled", categoryId: "cat-std" },
  ],
  user: { name: "Тест" },
  profile: { nick: "h4wk_ua", balance: 124000 },
});

const [first, second] = sampleState.bookings;
check("nick передано", sampleState.nick === "h4wk_ua", sampleState.nick);
check("bonus у гривнях (1240)", sampleState.bonus === 1240, String(sampleState.bonus));
check("total у гривнях (840)", first.total === 840, String(first.total));
check("date нормалізовано до YYYY-MM-DD", first.date === "2026-11-24", first.date);
check("time у форматі HH:00", first.time === "19:00", first.time);
check("seats розібрано з seatIds", first.seats.join(",") === "V03,V04", first.seats.join(","));
check("seats розібрано з seatId", second.seats.join(",") === "S01", second.seats.join(","));
check("zone з категорії (vip)", first.zone === "vip", first.zone);
check("zone з іншої категорії (standard)", second.zone === "standard", second.zone);
check("status completed → done", first.status === "done", first.status);
check("status cancelled → declined", second.status === "declined", second.status);
check(
  "усі zone/status входять у довідники бандла",
  sampleState.bookings.every((b) => BUNDLE_ZONES.includes(b.zone) && BUNDLE_STATUSES.includes(b.status)),
);

/* ===== 5. Безпека розмітки ===== */

section("5. Безпека розмітки у власному коді");
for (const file of codeFiles) {
  const code = read(file);
  check(`${file}: без innerHTML`, !/\.innerHTML\s*=/.test(code));
  check(`${file}: без inline on*-атрибутів`, !/\son[a-z]+\s*=\s*"/.test(code));
}

/* ===== 6. Секрети ===== */

section("6. Відсутність секретів");
const SECRET_PATTERNS = [
  [/nvapi-[A-Za-z0-9_-]{20,}/, "NVIDIA API key"],
  [/sk-[A-Za-z0-9]{32,}/, "OpenAI-подібний ключ"],
  [/AIza[0-9A-Za-z_-]{30,}/, "Google API key"],
  [/\d{9,10}:AA[A-Za-z0-9_-]{33}/, "Telegram bot token"],
  [/xox[baprs]-[A-Za-z0-9-]{10,}/, "Slack token"],
];
const textFiles = [...codeFiles, ...listFiles("styles"), ...listFiles("scripts"), ...listFiles(".github"), ...PAGES, "package.json", "vite.config.js", ".env.example"];
for (const file of textFiles) {
  const text = read(file);
  for (const [pattern, label] of SECRET_PATTERNS) {
    if (pattern.test(text)) check(`${file}: ${label}`, false);
  }
}
check(`перевірено ${textFiles.length} файлів на секрети`, true);

const envExample = read(".env.example");
check(
  ".env.example містить лише VITE_* змінні",
  envExample
    .split("\n")
    .filter((line) => /=/.test(line) && !line.trim().startsWith("#"))
    .every((line) => line.trim().startsWith("VITE_")),
);
// service_role обходить RLS — у фронтенді та в прикладі оточення його бути не може.
const envAssignments = envExample
  .split("\n")
  .filter((line) => /=/.test(line) && !line.trim().startsWith("#"))
  .join("\n");
check(
  "у .env.example немає service_role",
  !/service_role/i.test(envAssignments),
  "service_role має жити лише в секретах Edge Functions",
);

/* ===== 7. Мертвий код: експорти без споживачів ===== */

section("7. Експорти без споживачів");
const baseName = (path) => path.split(/[\\/]/).pop();
for (const file of codeFiles) {
  if (ENTRY_MODULES.includes(file)) continue;
  const code = read(file);
  const named = [
    ...[...code.matchAll(/export\s+(?:async\s+)?(?:function|const|class)\s+([A-Za-z0-9_$]+)/g)].map((m) => m[1]),
    ...[...code.matchAll(/export\s*\{([^}]+)\}/g)].flatMap((m) => m[1].split(",").map((part) => part.trim().split(/\s+as\s+/).pop())),
  ].filter(Boolean);

  for (const name of named) {
    const used = codeFiles
      .filter((other) => other !== file)
      .some((other) => new RegExp(`(^|[^A-Za-z0-9_$.])${name.replace(/\$/g, "\\$")}([^A-Za-z0-9_$]|$)`).test(read(other)))
      || ["app.js", "scripts/check.mjs", "scripts/smoke.mjs"].some((other) =>
        new RegExp(`(^|[^A-Za-z0-9_$.])${name.replace(/\$/g, "\\$")}([^A-Za-z0-9_$]|$)`).test(read(other)),
      );

    check(`${file}: "${name}" використовується`, used, "експорт нікому не потрібен");
  }

  // default-експорт (React-компоненти) — перевіряємо, що модуль кимось імпортується.
  if (/export\s+default\s/.test(code)) {
    const imported = codeFiles
      .filter((other) => other !== file)
      .some((other) => read(other).includes(baseName(file).replace(/\.jsx?$/, "")));
    check(`${file}: default-експорт імпортується`, imported, "компонент ніде не використовується");
  }
}

/* ===== Підсумок ===== */

console.log(`\n${failures === 0 ? "✅" : "❌"} Перевірок: ${checks}, провалено: ${failures}`);
process.exitCode = failures === 0 ? 0 : 1;
