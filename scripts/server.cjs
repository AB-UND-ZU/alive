const { buildSync } = require("esbuild");
const { join } = require("node:path");

// Bundle in memory so startup leaves no compiled files in the checkout.
const { outputFiles } = buildSync({
  entryPoints: [join(__dirname, "../src/multiplayer/server.ts")],
  write: false,
  platform: "node",
  format: "cjs",
  bundle: true,
  loader: { ".css": "empty", ".woff": "empty", ".woff2": "empty" },
  external: ["ws", "jsfxr"],
  define: {
    "process.env.NODE_ENV": '"production"',
    "process.env.REACT_APP_RENDERER": '"terminal"',
  },
  logOverride: { "empty-import-meta": "silent" },
});
module._compile(outputFiles[0].text, __filename);
