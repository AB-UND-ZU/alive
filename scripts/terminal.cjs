const { buildSync } = require("esbuild");
const { mkdtempSync, rmSync } = require("fs");
const { tmpdir } = require("os");
const { join } = require("path");
const { launchTerminal } = require("./terminal-launch.cjs");

function buildTerminal(outdir, cheats = false) {
  buildSync({
    entryPoints: {
      alive: join(__dirname, "../src/renderers/terminal/cli.tsx"),
      generation: join(
        __dirname,
        "../src/renderers/terminal/generation.worker.ts"
      ),
    },
    outdir,
    outExtension: { ".js": ".cjs" },
    bundle: true,
    platform: "node",
    format: "cjs",
    loader: { ".css": "empty", ".woff": "empty", ".woff2": "empty" },
    external: ["jsfxr", "node-web-audio-api"],
    define: {
      "process.env.NODE_ENV": '"production"',
      "process.env.REACT_APP_RENDERER": '"terminal"',
      "process.env.REACT_APP_ALIVE_CHEATS": JSON.stringify(String(cheats)),
    },
    logLevel: "error",
  });
}

function runTerminal() {
  const directory = mkdtempSync(join(tmpdir(), "alive-terminal-"));
  try {
    buildTerminal(directory, process.env.ALIVE_CHEATS === "true");
    launchTerminal(join(directory, "alive.cjs"), {
      ...process.env,
      NODE_PATH: join(__dirname, "../node_modules"),
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

if (require.main === module) runTerminal();

module.exports = { buildTerminal, runTerminal };
