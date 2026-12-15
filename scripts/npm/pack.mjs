import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const readJSON = (file) => JSON.parse(readFileSync(file, "utf8"));

export function packGame(assets, output) {
  const { version, homepage, license } = readJSON(new URL("../../package.json", import.meta.url));
  const manifest = readJSON(path.join(assets, "release-assets.json"));
  if (manifest.tag !== "v" + version) throw Error("Release and package versions differ");

  const cwd = mkdtempSync(path.join(tmpdir(), "alive-npm-"));
  try {
    function extract(target, folder) {
      const file = path.resolve(assets, `alive-${target}-${version}.zip`);
      const hash = createHash("sha256").update(readFileSync(file)).digest("hex");
      if (hash !== manifest.assets[target].sha256) throw Error(`Invalid checksum for ${target}`);
      execFileSync("unzip", ["-q", file, "-d", folder], { cwd });
    }
    extract("terminal-nodejs", ".");
    extract("threejs", "site");
    extract("html", "site/html");
    extract("terminal-web", "site/terminal");

    const file = path.join(cwd, "package.json");
    const pkg = {
      name: "alive.game",
      version,
      description: "A DOS-style adventure game for your terminal and browser",
      homepage,
      repository: { type: "git", url: "git+https://github.com/AB-UND-ZU/alive.git" },
      license,
      engines: { node: ">=24" },
      bin: { alive: "cli.mjs" },
      files: ["cli.mjs", "launch.cjs", "alive.cjs", "generation.cjs", "site"],
      dependencies: {
        ...readJSON(file).dependencies,
        open: "11.0.4",
        sirv: "3.0.2",
      },
    };
    writeFileSync(file, JSON.stringify(pkg, null, 2) + "\n");
    copyFileSync(new URL("../../LICENSE", import.meta.url), path.join(cwd, "LICENSE"));
    copyFileSync(new URL("cli.mjs", import.meta.url), path.join(cwd, "cli.mjs"));
    const readme = readFileSync(new URL("../../README.md", import.meta.url), "utf8")
      .replaceAll("](media/", `](https://raw.githubusercontent.com/AB-UND-ZU/alive/${manifest.tag}/media/`)
      .replace(/\]\((?=src\/|AGENTS\.md)/g, `](https://github.com/AB-UND-ZU/alive/blob/${manifest.tag}/`);
    writeFileSync(path.join(cwd, "README.md"), readme);
    execFileSync("npm", ["pack", "--silent", "--pack-destination", path.resolve(output)], {
      cwd, stdio: "inherit",
    });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  packGame(process.argv[2], process.argv[3] || ".");
