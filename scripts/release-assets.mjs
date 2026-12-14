import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const { buildTerminal } = createRequire(import.meta.url)("./terminal.cjs");
const scripts = path.dirname(fileURLToPath(import.meta.url));
const webTargets = {
  threejs: "",
  html: "html",
  "terminal-web": "terminal",
  wiki: "wiki",
};

export function packageRelease({ tag, sourceRef, output, build = "build", cwd = process.cwd() }) {
  if (!/^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(tag || ""))
    throw Error("Expected a version tag such as v1.2.3");
  if (!sourceRef || !output) throw Error("Expected a source commit and an output directory");

  const commit = (ref) =>
    execFileSync("git", ["rev-parse", "--verify", "--end-of-options", ref + "^{commit}"], {
      cwd,
      encoding: "utf8",
    }).trim();
  const sourceCommit = commit("refs/tags/" + tag);
  if (sourceCommit !== commit("HEAD") || sourceCommit !== commit(sourceRef))
    throw Error(`Checkout, source commit and tag ${tag} must match`);

  const { version } = JSON.parse(readFileSync(path.resolve(cwd, "package.json"), "utf8"));
  if (tag !== `v${version}`) throw Error(`Release tag ${tag} must match package version ${version}`);

  const buildDirectory = path.resolve(cwd, build);
  const outputDirectory = path.resolve(cwd, output);
  if (outputDirectory === buildDirectory || outputDirectory.startsWith(buildDirectory + path.sep))
    throw Error("Release output must be outside the site build");
  const assets = {};
  const addArchive = (id, directory, exclude = []) => {
    const name = `alive-${id}-${tag.slice(1)}.zip`;
    const archive = path.join(outputDirectory, name);
    execFileSync("zip", ["-qr", archive, ".", ...exclude], { cwd: directory });
    assets[id] = {
      path: name,
      sha256: createHash("sha256").update(readFileSync(archive)).digest("hex"),
    };
  };

  for (const target of Object.values(webTargets)) {
    const entry = path.join(buildDirectory, target, "index.html");
    if (!readFileSync(entry).length) throw Error(`Empty release entry: ${entry}`);
  }
  const subdirectories = Object.values(webTargets).filter(Boolean);
  mkdirSync(outputDirectory);
  try {
    for (const [id, target] of Object.entries(webTargets)) {
      const exclude = target ? [] : ["-x", ...subdirectories.flatMap(dir => [`${dir}/`, `${dir}/*`])];
      addArchive(id, path.join(buildDirectory, target), exclude);
    }
    const terminal = mkdtempSync(path.join(tmpdir(), "alive-terminal-release-"));
    try {
      buildTerminal(terminal);
      for (const name of ["README.md", "package.json", "package-lock.json"])
        copyFileSync(path.join(scripts, "terminal-release", name), path.join(terminal, name));
      copyFileSync(path.join(scripts, "terminal-launch.cjs"), path.join(terminal, "launch.cjs"));
      addArchive("terminal-nodejs", terminal);
    } finally {
      rmSync(terminal, { recursive: true, force: true });
    }
    const manifest = { schema_version: 1, tag, source_commit: sourceCommit, assets };
    writeFileSync(path.join(outputDirectory, "release-assets.json"), JSON.stringify(manifest, null, 2) + "\n");
    return manifest;
  } catch (error) {
    rmSync(outputDirectory, { recursive: true, force: true });
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [tag, sourceRef, output, build] = process.argv.slice(2);
  packageRelease({ tag, sourceRef, output, build });
}
