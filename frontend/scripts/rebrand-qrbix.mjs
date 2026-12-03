/**
 * Ребрендинг демоверсії: CyberSfera → QRBIX.
 *
 * Що робить:
 *  1. копіює нове фото у `assets/qrbix-hero.jpg`;
 *  2. генерує `assets/qrbix-avatar.svg` — аватарку клубу в бренді QRBIX;
 *  3. замінює вбудовані base64-фото у бандлі (`app.js`) на нові файли;
 *  4. замінює назву клубу в тексті (інтерфейс, мета-теги, повідомлення);
 *  5. перейменовує внутрішній ключ стану `cybersfera:v1` → `qrbix:v1`
 *     (разом із `src/config.js`, щоб не розсинхронізуватись).
 *
 * Дизайн не змінюється: лише назва, логотип і фотографія.
 *
 * Запуск: node scripts/rebrand-qrbix.mjs [--dry]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DRY = process.argv.includes("--dry");

const OLD_NAME = /Cybersfera/g;
const NEW_NAME = "QRBIX";

/** Аватарка клубу: квадратна, у палітрі застосунку (неоновий фіолет). */
const AVATAR_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" role="img" aria-label="QRBIX">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#a78bfa"/>
      <stop offset="1" stop-color="#7c3aed"/>
    </linearGradient>
  </defs>
  <rect width="128" height="128" rx="26" fill="#0d0820"/>
  <rect x="4" y="4" width="120" height="120" rx="22" fill="none" stroke="url(#g)" stroke-width="3"/>
  <text x="64" y="60" text-anchor="middle" font-family="Manrope, Unbounded, system-ui, sans-serif"
        font-size="26" font-weight="900" letter-spacing="1" fill="url(#g)">QR</text>
  <text x="64" y="90" text-anchor="middle" font-family="Manrope, Unbounded, system-ui, sans-serif"
        font-size="26" font-weight="900" letter-spacing="1" fill="#ffffff">BIX</text>
</svg>
`;

/** Заміни в одному файлі. */
function patchFile(relPath, replacers) {
  const path = join(ROOT, relPath);
  if (!existsSync(path)) {
    console.log(`  – ${relPath}: немає файлу`);
    return 0;
  }
  const before = readFileSync(path, "utf8");
  let after = before;
  let changes = 0;
  for (const [from, to] of replacers) {
    if (typeof from === "string" ? after.includes(from) : from.test(after)) {
      const next = typeof from === "string" ? after.split(from).join(to) : after.replace(from, to);
      if (next !== after) changes += 1;
      after = next;
    }
  }
  if (changes && !DRY) writeFileSync(path, after, "utf8");
  console.log(`  ${changes ? "✓" : "·"} ${relPath}: ${changes} замін`);
  return changes;
}

/* ---------- 1. файли зображень ---------- */
const assetsDir = join(ROOT, "assets");
if (!existsSync(assetsDir)) mkdirSync(assetsDir, { recursive: true });

const sourcePhoto = join(ROOT, "фото_аватарка.jpg");
const heroDest = join(assetsDir, "qrbix-hero.jpg");
const avatarDest = join(assetsDir, "qrbix-avatar.svg");

if (existsSync(sourcePhoto)) {
  if (!DRY) copyFileSync(sourcePhoto, heroDest);
  console.log("  ✓ assets/qrbix-hero.jpg (з фото_аватарка.jpg)");
} else {
  console.log("  ! фото_аватарка.jpg не знайдено — фон не змінено");
}
if (!DRY) writeFileSync(avatarDest, AVATAR_SVG, "utf8");
console.log("  ✓ assets/qrbix-avatar.svg (аватарка QRBIX)");

/* ---------- 2. бандл: фото + назва ---------- */
const bundlePath = join(ROOT, "app.js");
let bundle = readFileSync(bundlePath, "utf8");

// 2.1 великі вбудовані фото → файли
let replacedImages = 0;
bundle = bundle.replace(/const ZT="data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+"/, () => {
  replacedImages += 1;
  return 'const ZT="assets/qrbix-hero.jpg"';
});
bundle = bundle.replace(/const LT="data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+"/, () => {
  replacedImages += 1;
  return 'const LT="assets/qrbix-hero.jpg"';
});
// 2.2 логотип у шапці → аватарка QRBIX
bundle = bundle.replace(/src:"data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+",alt:"Cybersfera"/, () => {
  replacedImages += 1;
  return 'src:"assets/qrbix-avatar.svg",alt:"QRBIX"';
});
console.log(`  ✓ app.js: замінено вбудованих зображень: ${replacedImages}`);

// 2.3 назва та ключ стану
const bundleNameCount = (bundle.match(OLD_NAME) ?? []).length;
bundle = bundle.replace(OLD_NAME, NEW_NAME);
bundle = bundle.split("cybersfera:v1").join("qrbix:v1");
bundle = bundle.split("cybersfera_if").join("qrbix_if");
if (!DRY) writeFileSync(bundlePath, bundle, "utf8");
console.log(`  ✓ app.js: назва «Cybersfera» → «QRBIX» (${bundleNameCount} місць), ключ стану → qrbix:v1`);

/* ---------- 3. вихідні файли фронтенду ---------- */
const frontendFiles = [
  "index.html",
  "admin.html",
  "booking.html",
  "admin/index.html",
  "mock-monobank.html",
  "package.json",
  "vite.config.js",
  "README.md",
  "src/config.js",
  "src/telegram.js",
  "src/booking.js",
  "src/bundle-state.js",
  "src/club-id.js",
  "src/club.js",
  "src/admin-app.js",
  "src/admin-login-gate.js",
  "src/appwrite-bootstrap.js",
  "src/appwrite-client.js",
  "src/booking-bridge.js",
  "src/booking-ui.js",
  "src/boot.js",
  "src/themes/cybersfera.css",
];

console.log("\nфайли фронтенду:");
for (const file of frontendFiles) {
  patchFile(file, [
    [OLD_NAME, NEW_NAME],
    ["cybersfera:v1", "qrbix:v1"],
    ["cybersfera_if", "qrbix_if"],
    ["Центр кібер розваг: 36 потужних ПК", "Центр кібер розваг: 36 потужних ПК"],
  ]);
}

/* ---------- 4. перейменування CSS-теми ---------- */
const oldTheme = join(ROOT, "src/themes/cybersfera.css");
const newTheme = join(ROOT, "src/themes/qrbix.css");
if (existsSync(oldTheme) && !existsSync(newTheme)) {
  const css = readFileSync(oldTheme, "utf8");
  if (!DRY) {
    writeFileSync(newTheme, css, "utf8");
    writeFileSync(oldTheme, css, "utf8");
  }
  console.log("\n  ✓ src/themes/qrbix.css створено (копія теми, сумісність збережена)");
}

console.log(`\n${DRY ? "(dry-run: файли не змінено)" : "готово"}`);
console.log("Далі: npm run check && npm run build");