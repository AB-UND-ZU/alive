const { mkdirSync } = require("fs");
const { homedir } = require("os");
const { join } = require("path");
const { spawnSync } = require("child_process");

function launchTerminal(file, env = process.env) {
  const directory = join(env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "alive");
  try {
    mkdirSync(directory, { recursive: true });
  } catch {}
  const result = spawnSync(
    process.execPath,
    [
      "--experimental-webstorage",
      "--localstorage-file=" + join(directory, "terminal.storage"),
      file,
      ...process.argv.slice(2),
    ],
    { stdio: "inherit", env }
  );
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}

if (require.main === module) launchTerminal(join(__dirname, "alive.cjs"));

module.exports = { launchTerminal };
