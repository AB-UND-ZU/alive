const { lstatSync } = require("node:fs");
const path = require("node:path");

function assertBuildOutput(output = "build", cwd = process.cwd()) {
  const resolved = path.resolve(cwd, output);
  const parts = path.relative(cwd, resolved).split(path.sep);
  if (
    !["build", "release", ".wiki-build", ".preview-build"].includes(parts[0]) ||
    (parts[0] === ".preview-build" && parts.length < 2)
  )
    throw Error(`Unsafe build output: ${output}`);
  let current = cwd;
  for (const part of parts) {
    current = path.join(current, part);
    const stat = lstatSync(current, { throwIfNoEntry: false });
    if (stat && !stat.isDirectory())
      throw Error(`Unsafe build output: ${current}`);
  }
  return resolved;
}

module.exports = { assertBuildOutput };
