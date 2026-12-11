const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { parseEnv } = require("node:util");

const key = "PLAYWRIGHT_CHROMIUM_EXECUTABLE";

module.exports = function chromiumExecutable() {
  if (process.env[key] || process.env.CI) return process.env[key] || undefined;
  try {
    // Read only the browser setting; do not export the rest of the dotenv file.
    return parseEnv(readFileSync(join(__dirname, "..", ".env.local"), "utf8"))[key] || undefined;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return undefined;
  }
};
