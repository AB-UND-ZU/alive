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
    '#!/bin/sh\nprintf "phase %s %s %s %s %s\\n" "$2" "${PLAYWRIGHT_BASE_URL:-unset}" "${WIKI_TEST_DEV:-unset}" "${PLAYWRIGHT_SITE_DIR:-unset}" "${PLAYWRIGHT_SITE_PREFIX:-unset}"\n',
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
  assert.match(result.stdout, /phase build:site:ci/);
  assert.match(
    result.stdout,
    /phase wiki:test:browser unset unset release \/alive/
  );
  assert.match(
    result.stdout,
    /phase wiki:test:reload unset unset release \/alive/
  );
});

test("release candidate branches exercise exactly the Pages gate without publishing", async () => {
  const { readFile } = await import("node:fs/promises");
  const { load } = createRequire(import.meta.url)("js-yaml");
  const pages = load(await readFile(".github/workflows/gh-pages.yml", "utf8"));
  assert.deepEqual(pages.on.push.branches, ["main"]);
  const { deploy } = pages.jobs;
  assert.equal(deploy.steps[0].run, 'test "$GITHUB_REF" = refs/heads/main');
  assert.ok(deploy.steps.at(-1).uses.startsWith("peaceiris/actions-gh-pages@"));

  const text = await readFile(".github/workflows/release-check.yml", "utf8");
  const candidate = load(text);
  assert.deepEqual(candidate.on.push.branches, ["ci/release/**"]);
  assert.deepEqual(candidate.permissions, { contents: "read" });
  assert.doesNotMatch(text, /secrets\.|actions-gh-pages/);
  const { check } = candidate.jobs;
  assert.equal(check["runs-on"], deploy["runs-on"]);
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
  assert.deepEqual(release(check.steps), release(deploy.steps));
});
