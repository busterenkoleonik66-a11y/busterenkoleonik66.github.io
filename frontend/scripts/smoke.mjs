/**
 * `npm run smoke` — перевірка зібраної збірки (dist/) по HTTP.
 *
 * Піднімає локальний статичний сервер над dist, завантажує кожну сторінку,
 * витягує з неї всі локальні посилання й перевіряє, що кожен файл віддається
 * з кодом 200. Окремо перевіряються файли, які UI-бандл підтягує сам, і те,
 * що в бандлі є ключ стану `cybersfera:v1`.
 *
 * Запуск: npm run build && npm run smoke
 */

import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");

// mock-monobank.html свідомо НЕ збирається (онлайн-оплату вимкнено), тому
// його немає в списку сторінок Production.
const PAGES = ["index.html", "admin.html", "admin/index.html"];
/** Файли, які бандл підтягує самостійно (не з HTML). */
const EXPECTED = ["assets/styles-BnU6PLaf.css"];

const TYPES = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

let failures = 0;

function check(name, condition, details = "") {
  if (condition) console.log(`  ok    ${name}`);
  else {
    failures += 1;
    console.error(`  FAIL  ${name}${details ? ` — ${details}` : ""}`);
  }
}

if (!existsSync(DIST)) {
  console.error("dist/ не знайдено — спочатку виконай `npm run build`.");
  process.exit(1);
}

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  let path = decodeURIComponent(url.pathname);
  if (path.endsWith("/")) path += "index.html";
  const target = join(DIST, normalize(path).replace(/^([/\\])+/, ""));
  if (target !== DIST && !target.startsWith(DIST + sep)) {
    response.writeHead(403).end("forbidden");
    return;
  }
  try {
    if (!statSync(target).isFile()) throw new Error("not a file");
    const body = readFileSync(target);
    response.writeHead(200, {
      "content-type": TYPES[extname(target).toLowerCase()] ?? "application/octet-stream",
      "content-length": body.length,
    });
    response.end(body);
  } catch {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("not found");
  }
});

await new Promise((done) => server.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${server.address().port}`;
console.log(`Локальний сервер: ${origin}\n`);

/** Всі локальні посилання зі сторінки, розв'язані відносно неї. */
function localRefs(html, pageUrl) {
  return [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
    .map((m) => m[1])
    .filter((ref) => !/^(https?:)?\/\//.test(ref) && !ref.startsWith("data:") && !ref.startsWith("#"))
    .map((ref) => new URL(ref, pageUrl).href);
}

try {
  const queue = [];
  const pagesHtml = [];
  for (const page of PAGES) {
    const pageUrl = `${origin}/${page}`;
    const response = await fetch(pageUrl);
    check(`${page} → 200`, response.status === 200, `HTTP ${response.status}`);
    const html = await response.text();
    pagesHtml.push({ page, html });
    queue.push(...localRefs(html, pageUrl));
  }

  for (const target of [...new Set([...queue, ...EXPECTED.map((asset) => `${origin}/${asset}`)])].sort()) {
    const response = await fetch(target);
    const body = await response.arrayBuffer();
    check(`${target.replace(origin, "")} → 200`, response.status === 200, `HTTP ${response.status}`);
    check(`${target.replace(origin, "")} непорожній`, body.byteLength > 0, `${body.byteLength} байт`);
  }

  // UI-бандл (app.js) у збірці стає чанком assets/main-*.js — перевіряємо, що
  // в ньому справді зашитий ключ стану, який читає bootstrap.
  const indexHtml = pagesHtml.find((item) => item.page === "index.html").html;
  const entry = indexHtml.match(/src="(\.?\/?assets\/main-[^"]+)"/)?.[1];
  check("index.html підключає точку запуску", Boolean(entry));
  if (entry) {
    const boot = await (await fetch(new URL(entry, `${origin}/`))).text();
    // Точка запуску тепер окремий чанк (boot), а UI-бандл вантажиться динамічно.
    const bundleChunk = boot.match(/import\("\.\/(app-[A-Za-z0-9_-]+\.js)"\)/)?.[1];
    check("точка запуску динамічно вантажить UI-бандл", Boolean(bundleChunk));
    if (bundleChunk) {
      const bundle = await (await fetch(new URL(`assets/${bundleChunk}`, `${origin}/`))).text();
      check("UI-бандл містить ключ стану", bundle.includes("cybersfera:v1"));
    }
  }

  for (const { page, html } of pagesHtml) {
    check(`${page} без <base href>`, !/<base\s/i.test(html), "тег <base> ламає відносні шляхи на підшляху");
    check(`${page} без абсолютного /busterenkoleonik66.github.io/`, !html.includes("/busterenkoleonik66.github.io/"));
  }
} finally {
  server.close();
}

console.log(`\n${failures === 0 ? "✅" : "❌"} Провалено перевірок: ${failures}`);
process.exitCode = failures === 0 ? 0 : 1;