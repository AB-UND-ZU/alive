import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const repo = fileURLToPath(new URL("../", import.meta.url));
const key = "PLAYWRIGHT_CHROMIUM_EXECUTABLE";

function fixture(t, local) {
  const worktree = mkdtempSync(join(tmpdir(), "alive-playwright-"));
  t.after(() => rmSync(worktree, { recursive: true, force: true }));
  mkdirSync(join(worktree, "scripts"));
  for (const file of ["playwright.config.cjs", "scripts/playwright-browser.cjs", "scripts/install-browser.sh"])
    copyFileSync(join(repo, file), join(worktree, file));
  if (local !== undefined) writeFileSync(join(worktree, ".env.local"), local);
  return worktree;
}

function childEnv(env) {
  const inherited = { ...process.env };
  delete inherited.ALIVE_UNRELATED_ENV;
  return { ...inherited, NODE_PATH: join(repo, "node_modules"), CI: "", [key]: "", ...env };
}

function selectedBrowser(t, local, env) {
  const result = spawnSync(process.execPath, ["-e", `
    const { use } = require('./playwright.config.cjs');
    console.log(JSON.stringify({ executable: use.launchOptions.executablePath, other: process.env.ALIVE_UNRELATED_ENV }));
  `], {
    cwd: fixture(t, local),
    encoding: "utf8",
    env: childEnv(env),
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test("Playwright uses the worktree browser without importing unrelated settings", (t) => {
  assert.deepEqual(selectedBrowser(t, `${key}="/local/browser with spaces"\nALIVE_UNRELATED_ENV=yes\n`), {
    executable: "/local/browser with spaces",
  });
});

test("an explicit browser takes precedence over the worktree setting", (t) => {
  assert.equal(selectedBrowser(t, `${key}=/local/browser`, { [key]: "/explicit/browser" }).executable, "/explicit/browser");
});

test("CI ignores the worktree setting but honors an explicit browser", (t) => {
  const local = `${key}=/local/browser`;
  assert.equal(selectedBrowser(t, local, { CI: "true" }).executable, undefined);
  assert.equal(selectedBrowser(t, local, { CI: "true", [key]: "/explicit/browser" }).executable, "/explicit/browser");
});

test("a worktree without a local override keeps the pinned browser", (t) => {
  assert.equal(selectedBrowser(t).executable, undefined);
});

test("the installer passes the worktree executable path unchanged", {
  skip: process.platform === "win32",
}, (t) => {
  const cwd = fixture(t);
  const executable = join(cwd, "browser with a newline\n");
  const marker = join(cwd, "browser-launched");
  writeFileSync(join(cwd, ".env.local"), `${key}="${executable}"\n`);
  writeFileSync(executable, '#!/bin/sh\ntouch "$BROWSER_MARKER"\nexit 1\n', { mode: 0o700 });
  mkdirSync(join(cwd, "public/fonts"), { recursive: true });
  const font = "public/fonts/MostPerfectDOSVGA.woff2";
  copyFileSync(join(repo, font), join(cwd, font));
  const result = spawnSync("sh", ["scripts/install-browser.sh"], {
    cwd,
    encoding: "utf8",
    env: childEnv({ BROWSER_MARKER: marker }),
    timeout: 10000,
  });
  assert.ifError(result.error);
  assert.ok(existsSync(marker), result.stderr);
  assert.equal(result.status, 1, "the fixture is not a real browser");
});
