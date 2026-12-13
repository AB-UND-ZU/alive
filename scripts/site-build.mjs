import { spawnSync } from "node:child_process";
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { clientBuilds } from "./build-clients.mjs";
import { siteTargets } from "./preview-targets.mjs";
import { emitWikiRoutes } from "./wiki/routes.mjs";

export function siteBuildPlan(mode, target, env, throttled = false) {
  if (!["release", "preview"].includes(mode))
    throw Error("Expected release or preview");
  if (mode === "release" && target)
    throw Error("Release must build the full site");
  if (target && !siteTargets.includes(target))
    throw Error(`Unknown site target: ${target}`);
  const output =
    mode === "preview"
      ? `.preview-build/${target || "site"}`
      : env.BUILD_PATH || "build";
  if (mode === "release" && !["build", "release"].includes(output))
    throw Error("Output must be build or release");
  const base = (env.PUBLIC_URL || "/").replace(/\/$/, "");
  if (base && !/^(?:\/[a-zA-Z0-9_-]+)+$/.test(base))
    throw Error("Invalid public URL prefix");
  const clients = target === "wiki" ? [] : clientBuilds(output, base, target);
  const targets = clients.map(({ renderer, output, publicUrl }) => ({
    name: renderer,
    output,
    url: publicUrl,
  }));
  if (!target || target === "wiki")
    targets.push({
      name: "wiki",
      output: path.join(output, "wiki"),
      url: `${base}/wiki`,
    });
  return { output, base: base || "/", targets, lowMemory: mode === "preview" || throttled };
}

function run(args, env = process.env) {
  const start = performance.now();
  const result = spawnSync(process.execPath, args, { stdio: "inherit", env });
  console.log(
    `${args.find((arg) => arg.endsWith(".mjs") || arg.endsWith(".cjs"))}: ${(
      (performance.now() - start) /
      1000
    ).toFixed(1)}s`
  );
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw Error(
      `Build failed (${result.signal || result.status}): ${args.join(" ")}`
    );
}

async function checkPath(file) {
  const stat = await lstat(file).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (stat && !stat.isDirectory())
    throw Error(`Build output is not a directory: ${file}`);
  return !!stat;
}

export async function stagePreview(output, compile) {
  const parent = path.dirname(output);
  await checkPath(parent);
  await mkdir(parent, { recursive: true });
  const stage = await mkdtemp(path.join(parent, ".stage-"));
  const fresh = path.join(stage, "site");
  const previous = path.join(stage, "previous");
  let removeStage = true;
  try {
    await mkdir(fresh);
    await compile(fresh);
    const saved = await checkPath(output);
    if (saved) await rename(output, previous);
    try {
      await rename(fresh, output);
    } catch (error) {
      if (saved) {
        removeStage = false;
        await rename(previous, output);
        removeStage = true;
      }
      throw error;
    }
  } finally {
    if (removeStage) await rm(stage, { recursive: true, force: true });
  }
}

export function siteBuildEnvironment(mode, inherited) {
  return {
    ...inherited,
    CI: "true",
    DISABLE_ESLINT_PLUGIN: "true",
    GENERATE_SOURCEMAP: "false",
    REACT_APP_PREVIEW: mode === "preview" ? "true" : "false",
    REACT_APP_STUB_SOUND: "false",
    ALIVE_CHEATS: String(mode === "preview"),
    REACT_APP_ALIVE_CHEATS: String(mode === "preview"),
  };
}

async function compileSite(mode, target, plan) {
  for (const bundle of plan.targets) await checkPath(bundle.output);
  const env = siteBuildEnvironment(mode, process.env);
  const nodeFlags = plan.lowMemory ? ["--max-old-space-size=704"] : [];
  const buildFlags = plan.lowMemory ? ["--low-memory"] : [];
  console.log(`Site compiler: ${plan.lowMemory ? "low-memory" : "normal"}`);
  const clients = plan.targets.filter(({ name }) => name !== "wiki");
  if (clients.length) {
    run(
      [
        ...nodeFlags,
        "scripts/build-clients.mjs",
        ...buildFlags,
        "--skip-typecheck",
        ...(target ? ["--renderer", target] : []),
      ],
      {
        ...env,
        BUILD_PATH: plan.output,
        PUBLIC_URL: plan.base,
      }
    );
  }
  const wiki = plan.targets.find(({ name }) => name === "wiki");
  if (wiki) {
    run(["scripts/wiki/references.mjs"], env);
    run([...nodeFlags, "scripts/build-client.cjs", ...buildFlags], {
      ...env,
      REACT_APP_WIKI: "true",
      ALIVE_CHEATS: "true",
      REACT_APP_ALIVE_CHEATS: "true",
      BUILD_PATH: wiki.output,
      PUBLIC_URL: wiki.url,
    });
    await emitWikiRoutes(wiki.output, plan.output);
  }
  for (const bundle of plan.targets) {
    if (!(await readFile(path.join(bundle.output, "index.html"))).length)
      throw Error(`Empty site entry: ${bundle.output}`);
  }
  if (mode === "preview" && target && target !== "three-js") {
    const url = `${plan.targets[0].url}/`;
    await writeFile(
      path.join(plan.output, "index.html"),
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex, nofollow"><meta http-equiv="refresh" content="0;url=${url}"><title>Alive preview</title></head><body><a href="${url}">Open preview</a></body></html>`
    );
  }
}

async function buildSite(mode, option) {
  const throttled = mode === "release" && option === "--throttled";
  const target = throttled ? undefined : option;
  const plan = siteBuildPlan(mode, target, process.env, throttled);
  if (mode === "preview") {
    await stagePreview(plan.output, (fresh) =>
      compileSite(mode, target, {
        ...plan,
        output: fresh,
        targets: plan.targets.map((bundle) => ({
          ...bundle,
          output: path.join(fresh, path.relative(plan.output, bundle.output)),
        })),
      })
    );
  } else {
    await compileSite(mode, target, plan);
  }
  console.log(
    `Site output: ${plan.output} (${plan.targets
      .map(({ name }) => name)
      .join(", ")})`
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await buildSite(...process.argv.slice(2));
}
