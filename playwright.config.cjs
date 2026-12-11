const { defineConfig } = require("@playwright/test");
const chromiumExecutable = require("./scripts/playwright-browser.cjs");
const development = process.env.WIKI_TEST_DEV === "true";
const port = Number(process.env.WIKI_PORT || 4173) + (development ? 1 : 0);
const prefix = development
  ? ""
  : (process.env.PLAYWRIGHT_SITE_PREFIX || "").replace(/^\/+|\/+$/g, "");
const external = process.env.PLAYWRIGHT_BASE_URL;
const site = new URL(external || `http://127.0.0.1:${port}/${prefix}`);
site.pathname = site.pathname.replace(/\/*$/, "/");
const baseURL = site.href;
const executablePath = chromiumExecutable();
module.exports = defineConfig({
  testDir: "./scripts/wiki/tests",
  testMatch: development ? "**/reload.spec.cjs" : "**/*.spec.cjs",
  testIgnore: development ? [] : ["**/reload.spec.cjs"],
  fullyParallel: false,
  workers: development ? 1 : Number(process.env.ALIVE_CI_WORKERS || 1),
  timeout: 60000,
  use: {
    baseURL,
    viewport: { width: 1440, height: 1000 },
    launchOptions: {
      args: ["--disable-gpu"],
      ...(executablePath ? { executablePath } : {}),
    },
  },
  ...(external
    ? {}
    : {
        webServer: {
          command: development
            ? "npm run wiki:dev"
            : "node scripts/wiki/serve-artifact.cjs",
          env: {
            PORT: String(port),
            ...(development
              ? {}
              : {
                  PLAYWRIGHT_SITE_DIR:
                    process.env.PLAYWRIGHT_SITE_DIR || "build",
                  PLAYWRIGHT_SITE_PREFIX: prefix,
                }),
          },
          timeout: development ? 600000 : 10000,
          url: baseURL,
          reuseExistingServer: false,
        },
      }),
});
