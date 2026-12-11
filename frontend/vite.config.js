import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, loadEnv } from "vite";

/**
 * Дозволені Host-и для дев-сервера й preview.
 * Домени тунелів, якими користуємось для тесту в Telegram, плюс будь-які
 * додаткові зі змінної оточення ALLOWED_HOSTS (через кому).
 */
function allowedHosts() {
  const extra = (process.env.ALLOWED_HOSTS ?? "")
    .split(",")
    .map((host) => host.trim())
    .filter(Boolean);
  return [
    ".trycloudflare.com",
    ".lhr.life",
    ".localhost.run",
    ".serveousercontent.com",
    ".serveo.net",
    ".pinggy.link",
    ".ngrok-free.app",
    ".ngrok.io",
    ...extra,
  ];
}

/**
 * Точна назва CSS-файлу, який UI-бандл підтягує через
 * `new URL("styles-BnU6PLaf.css", import.meta.url)`.
 *
 * ВАЖЛИВО: регістр має значення. На Linux (GitHub Actions, GitHub Pages)
 * `styles-BnU6PLAF.css` і `styles-BnU6PLaf.css` — різні файли. Через
 * розбіжність у регістрі збірка в CI падала з ENOENT, а на Pages файл
 * віддавався 404.
 */
const SIBLING_CSS = "styles-BnU6PLaf.css";

function bundleSiblingCss() {
  return {
    name: "qrbix-bundle-sibling-css",
    apply: "build",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: `assets/${SIBLING_CSS}`,
        source: readFileSync(SIBLING_CSS),
      });
    },
  };
}

/**
 * Копіює брендові зображення (hero + аватарку) у збірку.
 *
 * Бандл посилається на них як `assets/qrbix-*.{jpg,svg}` — відносний шлях
 * працює і на корені домену, і на підшляху GitHub Pages.
 */
const BRAND_ASSETS = ["qrbix-hero.jpg", "qrbix-avatar.svg"];

function copyBrandAssets() {
  return {
    name: "qrbix-copy-brand-assets",
    apply: "build",
    generateBundle() {
      for (const file of BRAND_ASSETS) {
        const path = join("assets", file);
        if (!existsSync(path)) {
          this.warn(`Немає брендового файлу ${path}`);
          continue;
        }
        this.emitFile({ type: "asset", fileName: `assets/${file}`, source: readFileSync(path) });
      }
    },
  };
}

/**
 * Не дає зібрати бандл без конфігурації Appwrite.
 *
 * Якщо projectId порожній, у бандл потрапляє `projectId: ""`, браузерні
 * запити до Appwrite отримують 403 БЕЗ CORS-заголовків, і користувач бачить
 * «Failed to fetch» — саме так зламався Telegram Mini App. Для свідомої
 * демо-збірки без бекенду є прапорець ALLOW_EMPTY_APPWRITE=1.
 */
function requireAppwriteConfig(env) {
  return {
    name: "cybersfera-require-appwrite-config",
    apply: "build",
    buildStart() {
      if (env.VITE_APPWRITE_PROJECT_ID) return;
      // У CI збірка лише перевіряє цілісність коду; продакшн-бандл збирається
      // локально з .env. GitHub Actions виставляє CI=true, тому в CI не падаємо.
      // ALLOW_EMPTY_APPWRITE=1 — той самий режим для ручної демо-збірки.
      const allowEmpty = process.env.ALLOW_EMPTY_APPWRITE === "1" || process.env.CI === "true";
      if (allowEmpty) {
        this.warn(
          "Збірка без VITE_APPWRITE_PROJECT_ID (CI/демо): бандл не працюватиме з Appwrite. " +
            "Продакшн-збірка робиться локально з .env.",
        );
        return;
      }
      this.error(
        "Немає VITE_APPWRITE_PROJECT_ID: бандл збереться без projectId, і застосунок отримає " +
          "«Failed to fetch». Створи .env (див. .env.example) або збери з ALLOW_EMPTY_APPWRITE=1.",
      );
    },
  };
}

export default defineConfig(({ mode }) => {
  // loadEnv читає .env з кореня проєкту; третій аргумент "" = без префікса VITE_.
  const env = loadEnv(mode, process.cwd(), "");

  return {
    root: ".",
    /**
     * Відносний base: збірка працює і на корені домену (`<user>.github.io`),
     * і на підшляху (`<user>.github.io/<repo>/`).
     */
    base: "./",
    plugins: [bundleSiblingCss(), copyBrandAssets(), requireAppwriteConfig(env)],
    build: {
      outDir: "dist",
      emptyOutDir: true,
      chunkSizeWarningLimit: 900,
      rollupOptions: {
        input: {
          main: "index.html",
          booking: "booking.html",
          admin: "admin.html",
          adminAlias: "admin/index.html",
          // mock-monobank.html свідомо НЕ збирається: онлайн-оплату вимкнено.
          // Файл лежить у проєкті, щоб інтеграцію можна було повернути —
          // тоді достатньо додати рядок: mockMonobank: "mock-monobank.html",
        },
      },
    },
    server: {
      port: 4173,
      allowedHosts: allowedHosts(),
    },
    preview: {
      port: 4173,
      allowedHosts: allowedHosts(),
    },
  };
});