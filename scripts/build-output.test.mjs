import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const guard = () =>
  createRequire(import.meta.url)("./build-output.cjs").assertBuildOutput;

test("build paths must stay in dedicated output directories", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "alive-output-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const check = guard();
  assert.equal(
    check(path.join(root, "build/wiki"), root),
    path.join(root, "build/wiki")
  );
  assert.equal(
    check(".preview-build/.stage-x/wiki", root),
    path.join(root, ".preview-build/.stage-x/wiki")
  );
  for (const candidate of [".", "src", "public", "node_modules", "../build"]) {
    assert.throws(() => check(candidate, root), /Unsafe build output/);
  }
  await mkdir(path.join(root, "src"));
  await symlink(path.join(root, "src"), path.join(root, "build"));
  assert.throws(() => check("build/wiki", root), /Unsafe build output/);
});
