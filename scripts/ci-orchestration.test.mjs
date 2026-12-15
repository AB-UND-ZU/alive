import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

test("release browser phases are pinned to this release even with development overrides", async (t) => {
  const bin = await mkdtemp(path.join(tmpdir(), "alive-ci-"));
  t.after(() => rm(bin, { recursive: true, force: true }));
  await writeFile(
    path.join(bin, "npm"),
    '#!/bin/sh\nprintf "phase %s %s %s %s %s %s\\n" "$2" "${PLAYWRIGHT_BASE_URL:-unset}" "${WIKI_TEST_DEV:-unset}" "${PLAYWRIGHT_SITE_DIR:-unset}" "${PLAYWRIGHT_SITE_PREFIX:-unset}" "$*"\n',
    { mode: 0o700 }
  );
  const result = spawnSync("sh", ["scripts/ci.sh"], {
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      PUBLIC_URL: "/alive",
      BUILD_PATH: "release",
      PLAYWRIGHT_BASE_URL: "https://example.test/",
      WIKI_TEST_DEV: "true",
    },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /phase build:site:ci .* run build:site:ci$/m);
  const throttled = spawnSync("sh", ["scripts/ci.sh", "--throttled"], {
    encoding: "utf8",
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
  });
  assert.equal(throttled.status, 0, throttled.stderr);
  assert.match(throttled.stdout, /phase build:site:ci .* run build:site:ci -- --throttled$/m);
  assert.match(throttled.stdout, /phase wiki:test:browser/);
  assert.match(throttled.stdout, /phase wiki:test:reload/);
  assert.match(
    result.stdout,
    /phase wiki:test:browser unset unset release \/alive/
  );
  assert.match(
    result.stdout,
    /phase wiki:test:reload unset unset release \/alive/
  );
});

test("version tags and release checks use the same gate, and Pages only publishes the redirect", async () => {
  const { readFile } = await import("node:fs/promises");
  const { load } = createRequire(import.meta.url)("js-yaml");
  const pages = load(await readFile(".github/workflows/gh-pages.yml", "utf8"));
  assert.deepEqual(pages.on.push.branches, ["main"]);
  const { deploy } = pages.jobs;
  assert.equal(deploy.steps[0].run, 'test "$GITHUB_REF" = refs/heads/main');
  assert.ok(deploy.steps.at(-1).uses.startsWith("peaceiris/actions-gh-pages@"));
  assert.equal(deploy.steps.at(-1).with.publish_dir, "./pages-redirect");
  assert.ok(deploy.steps.every(({ run }) => !run?.includes("ci:release")));
  const redirect = await readFile("pages-redirect/index.html", "utf8");
  assert.match(redirect, /http-equiv="refresh" content="0; url=https:\/\/alive\.game\/"/);
  assert.match(redirect, /<a href="https:\/\/alive\.game\/">/);

  const text = await readFile(".github/workflows/release-check.yml", "utf8");
  const candidate = load(text);
  assert.deepEqual(candidate.on.push.branches, ["main", "ci/release/**"]);
  assert.deepEqual(candidate.permissions, { contents: "read" });
  assert.doesNotMatch(text, /secrets\.|actions-gh-pages/);
  const { check } = candidate.jobs;
  const tagged = load(await readFile(".github/workflows/release.yml", "utf8"));
  assert.deepEqual(tagged.on.push.tags, ["v[0-9]*"]);
  const { build, publish, npm } = tagged.jobs;
  assert.equal(check["runs-on"], build["runs-on"]);
  assert.equal(publish.needs, "build");
  assert.deepEqual(tagged.permissions, { contents: "read" });
  assert.deepEqual(publish.permissions, { contents: "write" });
  assert.equal(npm.needs, "publish");
  assert.deepEqual(npm.permissions, { contents: "read", "id-token": "write" });
  assert.match(npm.steps.at(-1).run, /npm publish .*\.tgz/);
  const upload = publish.steps.at(-1).run;
  assert.match(upload, /--verify-tag --draft/);
  assert.ok(upload.indexOf("gh release upload") < upload.indexOf("cmp "));
  assert.ok(upload.indexOf("cmp ") < upload.indexOf("--draft=false"));
  assert.equal(check.steps[0].with["persist-credentials"], false);

  const release = (steps) => {
    const deps = steps.findIndex(({ run }) => run === "npm ci");
    const browser = steps.findIndex(
      ({ run }) => run === "sh scripts/install-browser.sh"
    );
    const gate = steps.findIndex(({ run }) => run === "npm run ci:release");
    assert.ok(deps >= 0 && browser > deps && gate > browser);
    assert.equal(steps[gate]["timeout-minutes"], 29);
    return steps.slice(deps, gate + 1);
  };
  assert.deepEqual(release(check.steps), release(build.steps));
});
