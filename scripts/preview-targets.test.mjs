import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { previewTargets } from "./preview-targets.mjs";

test("an unresolved preview base safely selects all entries but a bad head fails", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "alive-preview-targets-"));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  // Inherited Git overrides can make Git use the caller's repo instead of cwd.
  const env = { ...process.env };
  for (const key of Object.keys(env))
    if (key.startsWith("GIT_")) delete env[key];
  const git = (...args) =>
    execFileSync("git", args, { cwd, env, stdio: "pipe" });
  git("init", "--quiet", "--template=");
  git(
    "-c",
    "user.name=Alive Test",
    "-c",
    "user.email=alive-test@example.invalid",
    "-c",
    "core.hooksPath=",
    "commit",
    "--allow-empty",
    "--no-gpg-sign",
    "--quiet",
    "-m",
    "Fixture"
  );

  const script = fileURLToPath(new URL("./preview-targets.mjs", import.meta.url));
  const run = (...args) =>
    spawnSync(process.execPath, [script, ...args], {
      cwd,
      encoding: "utf8",
      env,
    });
  const missing = "0".repeat(40);
  const fallback = run(missing);
  assert.equal(fallback.status, 0, fallback.stderr);
  assert.deepEqual(JSON.parse(fallback.stdout), all);

  const invalid = run("HEAD", missing);
  assert.equal(invalid.status, 1, invalid.stderr);
  assert.match(invalid.stderr, /Unknown preview head/);
});

test("wiki stylesheet affects only wiki, and browser runner changes build no preview", () => {
  assert.deepEqual(previewTargets(["src/wiki/style.css"]), ["wiki"]);
  assert.deepEqual(
    previewTargets([
      "playwright.config.cjs",
      "scripts/wiki/serve-artifact.cjs",
    ]),
    []
  );
});

const all = ["three-js", "html", "terminal", "wiki"];

test("wiki content only rebuilds the wiki", () => {
  for (const file of [
    "src/wiki/content/animals.md",
    "src/wiki/musicLoops/water.flac",
    "src/wiki/CodeBlock.css",
  ])
    assert.deepEqual(previewTargets([file]), ["wiki"], file);
});

test("renderer-private assets rebuild only their renderer", () => {
  assert.deepEqual(previewTargets(["src/renderers/html/frame.css"]), ["html"]);
  assert.deepEqual(previewTargets(["src/renderers/terminal/frame.ts"]), [
    "terminal",
    "wiki",
  ]);
  assert.deepEqual(previewTargets(["src/renderers/three-js/index.tsx"]), [
    "three-js",
    "wiki",
  ]);
});

test("shared source or build settings rebuild every affected target", () => {
  for (const file of [
    "src/engine/systems/map.ts",
    "src/renderers/interface/frame.ts",
    "package-lock.json",
    "scripts/build-client.cjs",
    "src/index.tsx",
    "public/index.html",
    "src/wiki/preview-engine.css",
    ".github/workflows/preview.yml",
  ])
    assert.deepEqual(previewTargets([file]), all, file);
});

test("renderer docs and tests aren't treated as gameplay modifications", () => {
  assert.deepEqual(
    previewTargets([
      "src/renderers/html/index.md",
      "src/renderers/html/motion.slow.test.tsx",
    ]),
    ["wiki"]
  );
  assert.deepEqual(
    previewTargets([
      "README.md",
      "scripts/wiki/tests/layout.spec.cjs",
      "src/wiki/markdown.test.ts",
    ]),
    []
  );
});

test("paths from both sides of a renderer move are included in deterministic order", () => {
  assert.deepEqual(
    previewTargets([
      "src/renderers/terminal/theme.css",
      "src/renderers/html/theme.css",
    ]),
    ["html", "terminal"]
  );
});
