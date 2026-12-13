import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const script = fileURLToPath(new URL("./routes.mjs", import.meta.url));
test("direct wiki, preview and media URLs work under a hosting subdirectory", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "alive-wiki-routes-"));
  try {
    const media = path.join(root, "src/wiki/content/media");
    await mkdir(media, { recursive: true });
    const image = Buffer.from([137, 80, 78, 71]);
    await writeFile(path.join(media, "shop-example.png"), image);
    await mkdir(path.join(root, "build/wiki"), { recursive: true });
    await writeFile(
      path.join(root, "src/wiki/pages.json"),
      JSON.stringify([
        {
          route: "game-design/controls/interface.html",
          aliases: ["interface.html"],
        },
      ])
    );
    const html =
      '<div id="root"></div><script src="/alive/wiki/static/js/main.js"></script>';
    await writeFile(path.join(root, "build/wiki/index.html"), html);
    const result = spawnSync(process.execPath, [script], {
      cwd: root,
      env: { ...process.env, BUILD_PATH: "build/wiki" },
      encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(
      await readFile(path.join(root, "build/wiki/media/shop-example.png")),
      image
    );
    for (const route of [
      "game-design/controls/interface.html",
      "interface.html",
      "preview.html",
      "interface-preview.html",
    ]) {
      const shell = await readFile(
        path.join(root, "build/wiki", route),
        "utf8"
      );
      assert.equal(shell, html);
      assert.equal(
        new URL(
          shell.match(/src="([^"]+)"/)[1],
          `https://example.com/alive/wiki/${route}`
        ).href,
        "https://example.com/alive/wiki/static/js/main.js"
      );
    }
    for (const route of [
      "preview.html",
      "html/preview.html",
      "terminal/preview.html",
      "interface-preview.html",
    ]) {
      assert.equal(await readFile(path.join(root, "build", route), "utf8"), html);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("wiki output rejects paths outside its build directories", () => {
  const result = spawnSync(process.execPath, [script], {
    env: { ...process.env, BUILD_PATH: "public" },
    encoding: "utf8",
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Output must be/);
});

test("wiki routes refer to Markdown inside the bundled source tree", async () => {
  const pages = JSON.parse(await readFile("src/wiki/pages.json", "utf8"));
  for (const { source, route } of pages) {
    assert.match(source, /^src\/.+\.md$/, route);
    assert.ok((await readFile(source, "utf8")).trim(), route);
  }
});
