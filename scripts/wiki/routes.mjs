import { readFile, writeFile, mkdir, cp } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

export async function emitWikiRoutes(output, siteOutput) {
  const pages = JSON.parse(await readFile("src/wiki/pages.json", "utf8"));
  const html = await readFile(path.join(output, "index.html"));
  for (const route of [
    ...pages.flatMap((page) => [page.route, ...(page.aliases || [])]),
    "preview.html",
    "interface-preview.html",
  ]) {
    if (path.isAbsolute(route) || route.split("/").includes(".."))
      throw Error(`Invalid wiki route: ${route}`);
    const file = path.join(output, route);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, html);
  }
  if (siteOutput)
    for (const entry of [
      "preview.html",
      "html/preview.html",
      "terminal/preview.html",
      "interface-preview.html",
    ]) {
      const file = path.join(siteOutput, entry);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, html);
    }
  await cp("src/wiki/content/media", path.join(output, "media"), {
    recursive: true,
    dereference: true,
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const output = process.env.BUILD_PATH || ".wiki-build";
  if (![".wiki-build", "build/wiki"].includes(output))
    throw Error("Output must be .wiki-build or build/wiki");
  await emitWikiRoutes(output, output === "build/wiki" ? "build" : undefined);
}
