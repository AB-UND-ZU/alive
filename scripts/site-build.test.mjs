import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { siteBuildPlan } from "./site-build.mjs";
import * as site from "./site-build.mjs";

const require = createRequire(import.meta.url);
const template = require("lodash/template");

test("previews replace stale directories without following output symlinks", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "alive-preview-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const output = path.join(root, "preview");
  await mkdir(output);
  const outside = path.join(root, "unrelated.html");
  await writeFile(outside, "untouched");
  await symlink(outside, path.join(output, "index.html"));
  await writeFile(path.join(output, "stale.html"), "stale");
  const write = (fresh) => writeFile(path.join(fresh, "index.html"), "new");
  await site.stagePreview(output, write);
  assert.deepEqual(await readdir(output), ["index.html"]);
  assert.equal(await readFile(path.join(output, "index.html"), "utf8"), "new");
  assert.equal(await readFile(outside, "utf8"), "untouched");
  await assert.rejects(
    () =>
      site.stagePreview(output, () => {
        throw Error("compile failed");
      }),
    /compile failed/
  );
  assert.equal(await readFile(path.join(output, "index.html"), "utf8"), "new");
});

test("every site build disables sound stubs before dotenv is loaded", () => {
  for (const mode of ["release", "preview"]) {
    const env = site.siteBuildEnvironment(mode, {
      REACT_APP_STUB_SOUND: "true",
      REACT_APP_PREVIEW: "true",
    });
    assert.equal(env.REACT_APP_STUB_SOUND, "false");
    assert.equal(env.REACT_APP_PREVIEW, String(mode === "preview"));
  }
});

test("the shared HTML template discourages indexing only in preview mode", async () => {
  const source = await readFile(
    new URL("../public/index.html", import.meta.url),
    "utf8"
  );
  const render = template(source);
  const html = (flag) =>
    render({
      process: { env: { REACT_APP_WIKI: "true", REACT_APP_PREVIEW: flag } },
    });
  assert.match(html("true"), /<meta name="robots" content="noindex, nofollow"/);
  assert.doesNotMatch(html("false"), /noindex/);
  assert.doesNotMatch(html(undefined), /noindex/);
});

test("production serves all four entries under the requested base", () => {
  const plan = siteBuildPlan("release", undefined, {
    PUBLIC_URL: "/alive/",
    BUILD_PATH: "release",
  });
  assert.deepEqual(
    plan.targets.map(({ name, output, url }) => [name, output, url]),
    [
      ["three-js", "release", "/alive"],
      ["html", "release/html", "/alive/html"],
      ["terminal", "release/terminal", "/alive/terminal"],
      ["wiki", "release/wiki", "/alive/wiki"],
    ]
  );
});

test("release defaults to normal settings and root URLs, with an explicit throttled mode", () => {
  const normal = siteBuildPlan("release", undefined, {});
  assert.deepEqual(normal.targets.map(({ url }) => url), ["/", "/html", "/terminal", "/wiki"]);
  assert.equal(normal.output, "build");
  assert.equal(normal.lowMemory, false);
  const { lowMemory, ...throttled } = siteBuildPlan("release", undefined, {}, true);
  assert.equal(lowMemory, true);
  const { lowMemory: _, ...normalOutputs } = normal;
  assert.deepEqual(throttled, normalOutputs);
});

test("a partial preview builds exactly one target in an independent output", () => {
  for (const [name, suffix] of [
    ["three-js", ""],
    ["html", "/html"],
    ["terminal", "/terminal"],
    ["wiki", "/wiki"],
  ]) {
    const plan = siteBuildPlan("preview", name, { PUBLIC_URL: "/" });
    assert.equal(plan.output, `.preview-build/${name}`);
    assert.equal(plan.lowMemory, true);
    assert.deepEqual(plan.targets, [
      { name, output: `${plan.output}${suffix}`, url: suffix || "/" },
    ]);
  }
});

test("site commands reject invalid targets and protect source paths", () => {
  assert.throws(
    () => siteBuildPlan("preview", "typo", {}),
    /Unknown site target/
  );
  assert.throws(() => siteBuildPlan("release", "wiki", {}), /full site/);
  assert.throws(
    () => siteBuildPlan("release", undefined, { BUILD_PATH: "src" }),
    /Output must be/
  );
  assert.throws(
    () => siteBuildPlan("preview", "wiki", { PUBLIC_URL: "//other.example" }),
    /URL prefix/
  );
});
