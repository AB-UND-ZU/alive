import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";

const [, , assets, output = "."] = process.argv;
const manifest = JSON.parse(readFileSync(path.join(assets, "release-assets.json"), "utf8"));
const { version } = JSON.parse(readFileSync("package.json", "utf8"));
if (manifest.tag !== "v" + version) throw Error("Release and package versions differ");

function extract(target, folder, files = []) {
  const name = `alive-${target}-${version}.zip`;
  const file = path.resolve(assets, name);
  const hash = createHash("sha256").update(readFileSync(file)).digest("hex");
  if (hash !== manifest.assets[target].sha256) throw Error(`Invalid checksum for ${target}`);
  execFileSync("unzip", ["-q", file, ...files, "-d", folder]);
}

// Only include compiled code from the standalone terminal distribution.
mkdirSync("dist");
try {
  extract("terminal-nodejs", "dist", ["alive.cjs", "generation.cjs"]);
  extract("threejs", "dist/site");
  extract("html", "dist/site/html");
  extract("terminal-web", "dist/site/terminal");
  execFileSync("npm", ["pack", "--ignore-scripts", "--pack-destination", output], {
    stdio: "inherit",
  });
} finally {
  rmSync("dist", { recursive: true, force: true });
}
