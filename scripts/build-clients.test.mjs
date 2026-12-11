import test from "node:test";
import assert from "node:assert/strict";
import { lstat, mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { clientBuilds } from "./build-clients.mjs";

const require = createRequire(import.meta.url);

test("only the CI config limits webpack and minifier parallelism and disables its cache", () => {
  const result = spawnSync(
    process.execPath,
    [
      "-e",
      `
    const assert = require('node:assert/strict');
    const { configureClientWebpack } = require('./scripts/build-client.cjs');
    const configFactory = require('react-scripts/config/webpack.config');
    for (const [lowMemory, preview] of [[false, false], [true, false], [true, true]]) {
      const config = configFactory('production');
      const { parallelism, cache, devtool } = config;
      const minimizers = config.optimization.minimizer;
      assert.ok(config.plugins.some(plugin => /^ForkTsChecker/.test(plugin.constructor.name)));
      const js = minimizers[0].options.minimizer;
      const implementation = js.implementation;
      const releaseCompress = js.options.compress;
      configureClientWebpack(config, { renderer: 'html', lowMemory, preview });
      assert.equal(js.implementation, implementation);
      assert.equal(js.options.compress, preview ? false : releaseCompress);
      assert.equal(config.parallelism, lowMemory ? 1 : parallelism);
      assert.equal(config.devtool, lowMemory ? false : devtool);
      assert.equal(config.cache, lowMemory ? false : cache);
      assert.equal(config.optimization.minimize, true);
      assert.equal(config.optimization.minimizer, minimizers);
      assert.deepEqual(minimizers.map(plugin => plugin.options.parallel), [!lowMemory, !lowMemory]);
      assert.ok(config.plugins.every(plugin => !/^ForkTsChecker/.test(plugin.constructor.name)));
    }
  `,
    ],
    {
      env: { ...process.env, NODE_ENV: "production", GENERATE_SOURCEMAP: "true" },
      encoding: "utf8",
    }
  );
  assert.equal(result.status, 0, result.stderr);
});

test("both entries reject an unknown renderer before starting a type check", () => {
  const scripts = require("../package.json").scripts;
  assert.doesNotMatch(scripts["build:ci"], /(?:^|\s)--ci(?:\s|$)/);
  for (const entry of ["build", "build:ci"]) {
    const result = spawnSync(scripts[entry] + " --renderer unknown", {
      shell: true,
      encoding: "utf8",
    });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /Unknown renderer: unknown/);
    assert.doesNotMatch(result.stdout, /Type-checking/);
  }
});

test("normal and CI builds stop before webpack when TypeScript reports an error", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "alive-client-type-error-"));
  const script = path.resolve("scripts/build-clients.mjs");
  try {
    await writeFile(path.join(root, "package.json"), '{"homepage":"https://example.test/"}');
    await writeFile(path.join(root, "tsconfig.json"), '{"compilerOptions":{"types":[]}}');
    await writeFile(path.join(root, "broken.ts"), 'export const value: number = "wrong";');
    for (const flags of [[], ["--low-memory"]]) {
      const result = spawnSync(process.execPath, [script, ...flags, "--renderer", "html"], {
        cwd: root,
        encoding: "utf8",
        env: { ...process.env, BUILD_PATH: path.join(root, "build") },
      });
      assert.equal(result.status, 1, result.stderr);
      assert.equal((result.stdout.match(/Type-checking before client builds/g) || []).length, 1);
      assert.match(result.stdout, /error TS2322/);
      assert.doesNotMatch(result.stdout, /Creating an optimized production build/);
      await assert.rejects(() => lstat(path.join(root, "build")), { code: "ENOENT" });
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("the wiki's obsolete source symlinks do not enter a source bundle", async () => {
  for (const name of ["public/media", "src/wiki/pages"])
    await assert.rejects(() => lstat(name), { code: "ENOENT" });
});

test("each client keeps its own Pages URL and asset output", () => {
  assert.deepEqual(clientBuilds("build", "/alive/"), [
    { renderer: "three-js", output: "build", publicUrl: "/alive" },
    { renderer: "html", output: "build/html", publicUrl: "/alive/html" },
    {
      renderer: "terminal",
      output: "build/terminal",
      publicUrl: "/alive/terminal",
    },
  ]);
  assert.deepEqual(clientBuilds("dist", "/", "html"), [
    { renderer: "html", output: "dist/html", publicUrl: "/html" },
  ]);
  assert.throws(() => clientBuilds("build", "/alive", "unknown"));
});

test("renderer isolation is checked from emitted chunks without source maps", () => {
  const { verifyRenderer } = require("./build-client.cjs");
  const emitted = [{ modules: [{ resource: "/app/src/renderers/html/index.tsx" }] }];
  const compilation = {
    chunks: ["main"],
    chunkGraph: { getChunkModulesIterable: () => emitted },
    children: [],
  };
  verifyRenderer(compilation, "html");
  emitted[0].modules.push({ resource: "/app/src/renderers/three-js/index.tsx" });
  assert.throws(() => verifyRenderer(compilation, "html"), /includes three-js/);
  emitted[0].modules.pop();
  compilation.children.push({
    chunks: ["worker"],
    chunkGraph: {
      getChunkModulesIterable: () => [{ resource: "/app/node_modules/three/build/three.module.js" }],
    },
    children: [],
  });
  assert.throws(() => verifyRenderer(compilation, "html"), /ThreeJS dependencies/);
  compilation.children.pop();
  emitted[0].modules.pop();
  assert.throws(() => verifyRenderer(compilation, "html"), /does not contain its renderer/);
});

test("release builds reject the command registry while preview builds allow it", () => {
  const { verifyRenderer } = require("./build-client.cjs");
  const modules = [
    { resource: "/app/src/renderers/html/index.tsx" },
    { resource: "/app/src/game/assets/commands.ts" },
  ];
  const compilation = {
    chunks: ["main"],
    chunkGraph: { getChunkModulesIterable: () => modules },
    children: [],
  };
  assert.throws(() => verifyRenderer(compilation, "html"), /includes cheat commands/);
  verifyRenderer(compilation, "html", true);
});

test("local directory entries serve clients without hiding missing script files", async () => {
  const { createServer } = await import("node:http");
  const { createRequire } = await import("node:module");
  const { readFile } = await import("node:fs/promises");
  const handler = createRequire(import.meta.url)("serve-handler");
  const root = await mkdtemp(path.join(tmpdir(), "alive-client-routes-"));
  const config = JSON.parse(await readFile("scripts/wiki/serve.json", "utf8"));
  const server = createServer((request, response) =>
    handler(request, response, { ...config, public: root })
  );
  try {
    for (const folder of ["", "html", "terminal", "wiki"]) {
      await mkdir(path.join(root, folder), { recursive: true });
      await writeFile(
        path.join(root, folder, "index.html"),
        folder || "three-js"
      );
    }
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    for (const folder of ["", "html", "terminal", "wiki"]) {
      const response = await fetch(
        `${base}/${folder}${folder ? "/" : ""}?preview`
      );
      assert.equal(response.status, 200);
      assert.equal(await response.text(), folder || "three-js");
    }
    assert.equal(
      (await fetch(`${base}/html/static/js/missing.js`)).status,
      404
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  }
});
