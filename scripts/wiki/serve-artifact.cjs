const { statSync } = require("node:fs");
const { createServer } = require("node:http");
const { createRequire } = require("node:module");
const { resolve } = require("node:path");
const serve = createRequire(require.resolve("serve/package.json"))("serve-handler");
const settings = require("./serve.json");

function serveArtifact({ directory, prefix = "", port }) {
  const root = resolve(directory);
  if (!statSync(resolve(root, "index.html"), { throwIfNoEntry: false })?.isFile())
    throw new Error(`Prebuilt site at ${root} is missing index.html. Build it first or set PLAYWRIGHT_SITE_DIR.`);
  const server = createServer((request, response) => {
    if (prefix) {
      const [pathname, query] = request.url.split(/\?(.*)/s);
      if (pathname === prefix) {
        response.writeHead(308, { Location: `${prefix}/${query === undefined ? "" : `?${query}`}` });
        response.end();
        return;
      }
      if (!pathname.startsWith(`${prefix}/`)) {
        response.writeHead(404).end();
        return;
      }
      request.url = request.url.slice(prefix.length);
    }
    void serve(request, response, { ...settings, public: root });
  });
  return new Promise((ready, fail) => {
    server.once("error", fail);
    server.listen(port, "127.0.0.1", () => ready(server));
  });
}

if (require.main === module) {
  const directory = process.env.PLAYWRIGHT_SITE_DIR || "build";
  const mount = (process.env.PLAYWRIGHT_SITE_PREFIX || "").replace(/^\/+|\/+$/g, "");
  serveArtifact({ directory, prefix: mount ? `/${mount}` : "", port: Number(process.env.PORT || 4173) })
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
}

module.exports = { serveArtifact };
