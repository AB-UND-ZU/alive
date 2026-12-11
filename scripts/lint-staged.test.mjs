import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { stagedLintFiles } from "./lint-staged.mjs";

test("pre-commit lint reads the staged source, not a later working-tree edit", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "alive-staged-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd: root });
  git("init", "-q");
  await mkdir(path.join(root, "src"));
  await writeFile(
    path.join(root, "src/real test.ts"),
    "const staged = true;\n"
  );
  await writeFile(path.join(root, "README.md"), "not source\n");
  git("add", ".");
  await writeFile(
    path.join(root, "src/real test.ts"),
    "const workingTree = true;\n"
  );
  assert.deepEqual(stagedLintFiles(root), [
    { file: "src/real test.ts", text: "const staged = true;\n" },
  ]);
});
