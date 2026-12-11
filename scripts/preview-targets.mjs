import { execFileSync, spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const siteTargets = ["three-js", "html", "terminal", "wiki"];

export function previewTargets(paths) {
  const changed = new Set();
  for (const file of paths) {
    // A changed matrix recipe needs to exercise every target it can publish.
    if (file === ".github/workflows/preview.yml") return [...siteTargets];
    if (
      /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(file) ||
      /^(?:\.github\/|\.githooks\/|scripts\/wiki\/tests\/)/.test(file) ||
      /^(?:playwright\.config\.cjs|scripts\/wiki\/(?:browser-paths|fast-audio|observe-audio|serve-artifact)\.cjs)$/.test(
        file
      ) ||
      /^(?:AGENTS|README|CHANGELOG)\.md$/.test(file)
    )
      continue;
    if (
      /^src\/.*\.md$/.test(file) ||
      /^src\/wiki\/(?:content|musicLoops)\//.test(file) ||
      /^src\/wiki\/(?:App\.tsx|CodeBlock\.css|style\.css|pages\.json)$/.test(
        file
      ) ||
      /^scripts\/wiki\/(?:references|routes)\.mjs$/.test(file)
    ) {
      changed.add("wiki");
      continue;
    }
    const renderer = /^src\/renderers\/(three-js|html|terminal)\//.exec(
      file
    )?.[1];
    if (renderer) {
      changed.add(renderer);
      // TypeScript contributes to generated wiki references and renderer capabilities.
      if (/\.[cm]?tsx?$/.test(file)) changed.add("wiki");
      continue;
    }
    // Shared source, build inputs, and unknown paths are not safe to reuse.
    return [...siteTargets];
  }
  return siteTargets.filter((target) => changed.has(target));
}

export function changedPreviewTargets(base, head = "HEAD") {
  const commit = (ref) => {
    const result = spawnSync(
      "git",
      [
        "rev-parse",
        "--verify",
        "--quiet",
        "--end-of-options",
        `${ref}^{commit}`,
      ],
      { encoding: "utf8" }
    );
    if (result.error) throw result.error;
    return result.status === 0 ? result.stdout.trim() : null;
  };
  const end = commit(head);
  if (!end) throw Error(`Unknown preview head: ${head}`);
  const start = base && commit(base);
  if (!start) return [...siteTargets];
  const paths = execFileSync(
    "git",
    ["diff", "--name-only", "--no-renames", "-z", start, end, "--"],
    { encoding: "utf8" }
  );
  return previewTargets(paths.split("\0").filter(Boolean));
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [base, head] = process.argv.slice(2);
  console.log(JSON.stringify(changedPreviewTargets(base, head)));
}
