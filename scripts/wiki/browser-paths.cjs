const pages = require("../../src/wiki/pages.json");
const wikiRoutes = new Set([
  "",
  ...pages.flatMap((page) => [page.route, ...(page.aliases || [])]),
]);

// Browser specs use site-relative paths even when the artifact lives at /alive/.
function browserTarget(baseURL, path, development = false) {
  if (!path.startsWith("/") || path.startsWith("//")) return new URL(path, baseURL);
  const relative = path.slice(1);
  const route = relative.split(/[?#]/, 1)[0];
  const wiki = !development && wikiRoutes.has(route);
  return new URL(`${wiki ? "wiki/" : ""}${relative}`, baseURL);
}

function isWikiPage(baseURL, url, development = false) {
  const wiki = new URL(development ? "./" : "wiki/", baseURL);
  const target = new URL(url);
  return target.origin === wiki.origin && target.pathname.startsWith(wiki.pathname) &&
    wikiRoutes.has(target.pathname.slice(wiki.pathname.length));
}

module.exports = { browserTarget, isWikiPage };
