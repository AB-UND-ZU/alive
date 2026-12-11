const assert = require("node:assert/strict");
const { mkdtemp, mkdir, writeFile, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { test } = require("node:test");

const configPath = require.resolve("../../../playwright.config.cjs");
const site = "http://127.0.0.1:4173";

function loadConfig(env) {
  const previous = process.env;
  process.env = { ...env };
  delete require.cache[configPath];
  try {
    return require(configPath);
  } finally {
    process.env = previous;
  }
}

test("Playwright defaults to serving an existing build at root without a build command", () => {
  const config = loadConfig({});
  assert.equal(config.use.baseURL, `${site}/`);
  assert.equal(
    config.webServer.command,
    "node scripts/wiki/serve-artifact.cjs"
  );
  assert.equal(config.webServer.env.PLAYWRIGHT_SITE_DIR, "build");
  assert.equal(config.webServer.url, `${site}/`);
  assert.equal(config.testMatch, "**/*.spec.cjs");
  assert.deepEqual(config.testIgnore, ["**/reload.spec.cjs"]);
});

test("Playwright can mount a named artifact at the Pages prefix", () => {
  const config = loadConfig({
    PLAYWRIGHT_SITE_DIR: "release candidate",
    PLAYWRIGHT_SITE_PREFIX: "/alive/",
    WIKI_PORT: "4260",
  });
  assert.equal(config.use.baseURL, "http://127.0.0.1:4260/alive/");
  assert.equal(config.webServer.url, "http://127.0.0.1:4260/alive/");
  assert.equal(config.webServer.env.PLAYWRIGHT_SITE_DIR, "release candidate");
});

test("Playwright leaves an explicitly supplied server alone in both modes", () => {
  for (const WIKI_TEST_DEV of ["false", "true"]) {
    const config = loadConfig({
      WIKI_TEST_DEV,
      PLAYWRIGHT_BASE_URL: `${site}/alive`,
    });
    assert.equal(config.use.baseURL, `${site}/alive/`);
    assert.equal(config.webServer, undefined);
  }
});

test("development runs only reload cases using wiki:dev at its dedicated port", () => {
  const config = loadConfig({
    WIKI_TEST_DEV: "true",
    PLAYWRIGHT_SITE_PREFIX: "/alive",
  });
  assert.equal(config.testMatch, "**/reload.spec.cjs");
  assert.equal(config.webServer.command, "npm run wiki:dev");
  assert.equal(config.webServer.url, "http://127.0.0.1:4174/");
});

test("prepared builders can opt into parallel artifact checks but not parallel dev servers", () => {
  assert.equal(loadConfig({}).workers, 1);
  assert.equal(loadConfig({ ALIVE_CI_WORKERS: "2" }).workers, 2);
  assert.equal(
    loadConfig({ ALIVE_CI_WORKERS: "2", WIKI_TEST_DEV: "true" }).workers,
    1
  );
});

test("serves the same existing documents and assets at root and at the Pages prefix", async (t) => {
  const { serveArtifact } = require("../serve-artifact.cjs");
  const directory = await mkdtemp(join(tmpdir(), "alive-artifact-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const files = {
    "index.html": "three-js",
    "html/index.html": "html",
    "terminal/index.html": "terminal",
    "preview.html": "feature frame",
    "wiki/index.html": "wiki",
    "wiki/game-design/world/sounds.html": "direct wiki route",
    "wiki/static/js/main.123abc.js": "window.production = true;",
  };
  for (const [file, contents] of Object.entries(files)) {
    await mkdir(join(directory, file, ".."), { recursive: true });
    await writeFile(join(directory, file), contents);
  }
  for (const prefix of ["", "/alive"]) {
    const server = await serveArtifact({ directory, prefix, port: 0 });
    try {
      const origin = `http://127.0.0.1:${server.address().port}`;
      for (const [route, contents] of Object.entries({
        "/": files["index.html"],
        "/html/": files["html/index.html"],
        "/terminal/": files["terminal/index.html"],
        "/preview.html?test": files["preview.html"],
        "/wiki/": files["wiki/index.html"],
        "/wiki/game-design/world/sounds.html":
          files["wiki/game-design/world/sounds.html"],
        "/wiki/static/js/main.123abc.js":
          files["wiki/static/js/main.123abc.js"],
      })) {
        const response = await fetch(origin + prefix + route, {
          redirect: "error",
        });
        assert.equal(response.status, 200, route);
        assert.equal(await response.text(), contents, route);
      }
      for (const route of [
        "/wiki/nonexistent.html",
        "/wiki/static/js/",
        "/otherwise",
      ]) {
        assert.equal((await fetch(origin + prefix + route)).status, 404, route);
      }
      if (prefix) assert.equal((await fetch(origin + "/wiki/")).status, 404);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  }
});

test("reports an incomplete artifact instead of building it", async () => {
  const { serveArtifact } = require("../serve-artifact.cjs");
  assert.throws(
    () => serveArtifact({ directory: __dirname, prefix: "", port: 0 }),
    /Prebuilt site.*index\.html/
  );
});

test("serves partial preview artifacts without requiring other renderer entries", async (t) => {
  const { serveArtifact } = require("../serve-artifact.cjs");
  const directory = await mkdtemp(join(tmpdir(), "alive-artifact-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(
    join(directory, "index.html"),
    '<meta http-equiv="refresh" content="0;url=/html/">'
  );
  await mkdir(join(directory, "html"));
  await writeFile(join(directory, "html/index.html"), "html preview");
  const server = await serveArtifact({ directory, port: 0 });
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    assert.equal((await fetch(`${origin}/`)).status, 200);
    assert.equal(await (await fetch(`${origin}/html/`)).text(), "html preview");
    assert.equal((await fetch(`${origin}/wiki/`)).status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("keeps logical wiki and preview routes under the configured site root", () => {
  const { browserTarget, isWikiPage } = require("../browser-paths.cjs");
  const baseURL = `${site}/alive/`;
  assert.equal(
    browserTarget(baseURL, "/gear.html#sword").href,
    `${baseURL}wiki/gear.html#sword`
  );
  assert.equal(
    browserTarget(baseURL, "/preview.html?test#touch").href,
    `${baseURL}preview.html?test#touch`
  );
  assert.equal(
    browserTarget(baseURL, "/wiki/gear.html").href,
    `${baseURL}wiki/gear.html`
  );
  assert.equal(browserTarget(baseURL, "about:blank").href, "about:blank");
  assert.equal(
    browserTarget(baseURL, `${site}/elsewhere/gear.html`).href,
    `${site}/elsewhere/gear.html`
  );
  assert.equal(
    browserTarget(baseURL, "/gear.html", true).href,
    `${baseURL}gear.html`
  );

  assert.equal(
    isWikiPage(baseURL, `${baseURL}wiki/game-design/items/gear.html#sword`),
    true
  );
  assert.equal(isWikiPage(baseURL, `${baseURL}preview.html`), false);
  assert.equal(isWikiPage(baseURL, `${site}/elsewhere/gear.html`), false);
  assert.equal(isWikiPage(baseURL, `${baseURL}gear.html`, true), true);
});
