import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

export function stagedLintFiles(cwd = process.cwd()) {
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" });
  return git("diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z")
    .split("\0")
    .filter((file) =>
      /^src\/.*\.[jt]sx?$|^scripts\/wiki\/tests\/[^/]+\.cjs$/.test(file)
    )
    .map((file) => ({ file, text: git("show", `:./${file}`) }));
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const files = stagedLintFiles();
  if (files.length) {
    const { ESLint } = createRequire(import.meta.url)("eslint");
    const lint = new ESLint();
    const results = [];
    for (const { file, text } of files) {
      if (!(await lint.isPathIgnored(file)))
        results.push(...(await lint.lintText(text, { filePath: file })));
    }
    const format = await lint.loadFormatter("stylish");
    const summary = format.format(results);
    if (summary) console.log(summary);
    if (
      results.some(({ errorCount, warningCount }) => errorCount || warningCount)
    )
      process.exitCode = 1;
  }
}
