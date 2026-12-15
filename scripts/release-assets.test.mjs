import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { packageRelease } from "./release-assets.mjs";

test("a tagged release packages all five targets and hashes their actual ZIP bytes", async (t) => {
  const cwd = await mkdtemp(path.join(tmpdir(), "alive-release-test-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync("git", ["-c", "user.name=Release Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", "-c", "tag.gpgSign=false", ...args], { cwd, encoding: "utf8" }).trim();

  git("init", "-q");
  const root = JSON.parse(await readFile("package.json", "utf8"));
  const { version } = root;
  await mkdir(path.join(cwd, "scripts/npm"), { recursive: true });
  for (const file of ["package.json", "README.md", "LICENSE", "scripts/npm/pack.mjs", "scripts/npm/cli.mjs", "scripts/terminal-launch.cjs"])
    await copyFile(file, path.join(cwd, file));
  git("add", "package.json");
  git("commit", "-qm", "Release fixture");
  const tag = "v" + version;
  git("tag", "-am", "Release fixture", tag);
  const source = git("rev-parse", "HEAD");
  const options = { cwd, tag, sourceRef: git("rev-parse", tag), output: "assets" };

  for (const directory of ["", "html", "terminal", "wiki"]) {
    const target = path.join(cwd, "build", directory);
    await mkdir(target, { recursive: true });
    await writeFile(path.join(target, "index.html"), directory || "threejs");
    await writeFile(path.join(target, ".config"), directory || "threejs");
  }
  await mkdir(path.join(cwd, "build/static/html"), { recursive: true });
  await writeFile(path.join(cwd, "build/static/html/chunk.js"), "chunk");
  for (const directory of ["", "html", "terminal"])
    await writeFile(path.join(cwd, "build", directory, "preview.html"), "wiki preview");

  assert.throws(() => packageRelease({ ...options, tag: "../wrong" }), /version tag/);
  git("tag", "v0.0.0");
  assert.throws(() => packageRelease({ ...options, tag: "v0.0.0" }), /must match package version/);
  assert.throws(() => packageRelease({ ...options, output: "build/assets" }), /outside/);
  const manifest = packageRelease(options);
  assert.equal(manifest.schema_version, 1);
  assert.equal(manifest.tag, tag);
  assert.equal(manifest.source_commit, source);
  const folder = path.join(cwd, "assets");
  assert.deepEqual(JSON.parse(await readFile(path.join(folder, "release-assets.json"), "utf8")), manifest);
  assert.equal((await readdir(folder)).length, 6);
  assert.deepEqual(Object.keys(manifest.assets).sort(), ["html", "terminal-nodejs", "terminal-web", "threejs", "wiki"]);

  for (const [id, asset] of Object.entries(manifest.assets)) {
    assert.equal(asset.path, `alive-${id}-${version}.zip`);
    const zip = path.join(folder, asset.path);
    assert.equal(asset.sha256, createHash("sha256").update(await readFile(zip)).digest("hex"));
    const list = execFileSync("unzip", ["-Z1", zip], { encoding: "utf8" }).trim().split("\n");
    if (id === "terminal-nodejs") {
      assert.deepEqual(list.sort(), ["README.md", "alive.cjs", "generation.cjs", "launch.cjs", "package-lock.json", "package.json"]);
    } else {
      assert.ok(list.includes("index.html"));
      assert.ok(list.includes(".config"));
      assert.equal(list.includes("preview.html"), id !== "wiki");
      assert.ok(list.every((file) => !/^(html|terminal|wiki)\//.test(file)));
      if (id === "threejs") assert.ok(list.includes("static/html/chunk.js"));
    }
  }

  const pack = () => execFileSync("npm", ["run", "pack:release", "--", folder], {
    cwd, encoding: "utf8", stdio: "pipe",
  });
  pack();
  const tarball = path.join(cwd, `alive.game-${version}.tgz`);
  const unpack = (file) =>
    execFileSync("tar", ["-xOf", tarball, "package/" + file], { encoding: "utf8" });
  const pkg = JSON.parse(unpack("package.json"));
  assert.equal(pkg.name, "alive.game");
  assert.equal(pkg.scripts.prepare, undefined);
  assert.equal(pkg.version, version);
  assert.equal(unpack("README.md"), await readFile("README.md", "utf8"));
  assert.deepEqual(pkg.dependencies, root.dependencies);
  assert.deepEqual(pkg.devDependencies, root.devDependencies);
  assert.deepEqual(Object.keys(pkg.dependencies), ["jsfxr", "node-web-audio-api", "open", "sirv"]);
  assert.equal(pkg.license, "MIT");
  assert.equal(unpack("LICENSE"), await readFile("LICENSE", "utf8"));
  assert.deepEqual(pkg.bin, {
    alive: "scripts/npm/cli.mjs",
    "alive.game": "scripts/npm/cli.mjs",
  });
  assert.match(unpack(pkg.bin.alive), /^#!\/usr\/bin\/env node/);
  assert.equal(unpack("dist/site/index.html"), "threejs");
  assert.equal(unpack("dist/site/html/index.html"), "html");
  assert.equal(unpack("dist/site/terminal/index.html"), "terminal");
  const files = execFileSync("tar", ["-tzf", tarball], { encoding: "utf8" });
  assert.doesNotMatch(files, /site\/wiki\/|package-lock.json|node_modules/);
  assert.match(files, /package\/dist\/generation\.cjs/);
  assert.match(files, /package\/dist\/alive\.cjs/);
  assert.match(files, /package\/scripts\/terminal-launch\.cjs/);
  assert.ok(!(await readdir(cwd)).includes("dist"));
  await writeFile(path.join(folder, manifest.assets.html.path), "corrupted");
  assert.throws(pack, /Invalid checksum for html/);

  git("commit", "-qm", "A later commit", "--allow-empty");
  assert.throws(() => packageRelease({ ...options, output: "later" }), /must match/);
  assert.ok(!(await readdir(cwd)).includes("later"));
});

test("the terminal bundle pins the same native dependencies as the game", async () => {
  const load = async (file) => JSON.parse(await readFile(new URL(file, import.meta.url), "utf8"));
  const [app, runtime, lock] = await Promise.all([
    load("../package-lock.json"),
    load("./terminal-release/package.json"),
    load("./terminal-release/package-lock.json"),
  ]);
  assert.deepEqual(runtime.dependencies, lock.packages[""].dependencies);
  for (const [name, version] of Object.entries(runtime.dependencies)) {
    assert.equal(app.packages[`node_modules/${name}`].version, version);
    assert.deepEqual(lock.packages[`node_modules/${name}`], app.packages[`node_modules/${name}`]);
  }
});
