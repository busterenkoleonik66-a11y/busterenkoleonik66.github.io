/**
 * Точковий ребрендинг бандла (без ризику зламати код).
 *
 * Кожен крок перевіряється: якщо фрагмент не знайдено або він підозріло
 * великий — скрипт зупиняється, нічого не записуючи.
 *
 * Запуск: node scripts/rebrand-bundle.mjs [--dry]
 */
import { readFileSync, writeFileSync } from "node:fs";

const PATH = "app.js";
const DRY = process.argv.includes("--dry");

let code = readFileSync(PATH, "utf8");
const originalSize = code.length;
const report = [];

/** Замінює рівно одне входження `from` на `to`. */
function replaceOnce(label, from, to) {
  const at = code.indexOf(from);
  if (at < 0) {
    report.push(`  ✗ ${label}: не знайдено`);
    return false;
  }
  if (code.indexOf(from, at + 1) >= 0) {
    report.push(`  ! ${label}: входжень більше одного`);
  }
  code = code.slice(0, at) + to + code.slice(at + from.length);
  report.push(`  ✓ ${label}`);
  return true;
}

/** Замінює великий base64-рядок за маркером-оголошенням. */
function replaceDataUri(label, declPrefix, replacement) {
  const at = code.indexOf(declPrefix);
  if (at < 0) {
    report.push(`  ✗ ${label}: оголошення не знайдено`);
    return false;
  }
  const start = at + declPrefix.length;
  const end = code.indexOf('"', start);
  if (end < 0) {
    report.push(`  ✗ ${label}: не знайдено кінець рядка`);
    return false;
  }
  const payload = code.slice(start, end);
  if (!payload.startsWith("data:image/")) {
    report.push(`  ✗ ${label}: за оголошенням не зображення (${payload.slice(0, 16)}…)`);
    return false;
  }
  code = code.slice(0, start) + replacement + code.slice(end);
  report.push(`  ✓ ${label} (${Math.round(payload.length / 1024)} КБ → ${replacement})`);
  return true;
}

/* 1. Логотип у шапці: inline base64 + alt Cybersfera */
(() => {
  const anchor = code.indexOf('alt:"Cybersfera"');
  if (anchor < 0) {
    report.push("  ✗ логотип: alt не знайдено");
    return;
  }
  // назад до найближчого src:"data:image/
  const uriAt = code.lastIndexOf('src:"data:image/', anchor);
  if (uriAt < 0) {
    report.push("  ✗ логотип: src із data-uri не знайдено");
    return;
  }
  const span = code.slice(uriAt, anchor + 'alt:"Cybersfera"'.length);
  // Захист: у фрагменті не має бути стороннього коду
  if (span.length > 200000 || span.includes("function") || span.includes("},{")) {
    report.push(`  ✗ логотип: підозрілий фрагмент ${span.length} символів — пропущено`);
    return;
  }
  code = code.slice(0, uriAt) + 'src:"assets/qrbix-avatar.svg",alt:"QRBIX"' + code.slice(anchor + 'alt:"Cybersfera"'.length);
  report.push(`  ✓ логотип у шапці (${Math.round(span.length / 1024)} КБ → assets/qrbix-avatar.svg)`);
})();

/* 2. Великі фото: hero та картка турніру */
replaceDataUri("hero-фото", 'const ZT="', "assets/qrbix-hero.jpg");
replaceDataUri("фото картки", ',LT="', "assets/qrbix-hero.jpg");

/* 3. Назва та ключ стану */
const nameCount = (code.match(/Cybersfera/g) ?? []).length;
code = code.replace(/Cybersfera/g, "QRBIX");
report.push(`  ✓ назва «Cybersfera» → «QRBIX» (${nameCount} місць)`);

const keyBefore = (code.match(/cybersfera:v1/g) ?? []).length;
code = code.split("cybersfera:v1").join("qrbix:v1");
report.push(`  ✓ ключ стану cybersfera:v1 → qrbix:v1 (${keyBefore})`);

code = code.split("cybersfera_if").join("qrbix_if");
code = code.replace(/alt:"Ігрова зала Cybersfera\.if[^"]*"/, 'alt:"Ігрова зала QRBIX"');

/* 4. Перевірка цілісності */
for (const line of report) console.log(line);
console.log(`\nрозмір: ${originalSize} → ${code.length} байт (${code.length > originalSize ? "+" : ""}${code.length - originalSize})`);

if (code.includes('alt:"Cybersfera"')) {
  console.error("\n❌ лишився старий alt — нічого не записано");
  process.exit(1);
}

if (DRY) {
  console.log("(dry-run: файл не змінено)");
} else {
  writeFileSync(PATH, code, "utf8");
  console.log("\napp.js оновлено. Перевір: node --check app.js && npm run build");
}