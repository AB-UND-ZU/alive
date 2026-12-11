import { spawnSync } from "node:child_process";
import { copyFile, readFile } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
export const renderers = ["three-js", "html", "terminal"];

export const clientBuilds = (output, publicUrl, renderer) => {
  if (renderer && !renderers.includes(renderer))
    throw new Error(`Unknown renderer: ${renderer}`);
  const base = publicUrl.replace(/\/$/, "");
  return renderers
    .filter((name) => !renderer || name === renderer)
    .map((name) => {
      const folder = name === "three-js" ? "" : name;
      return {
        renderer: name,
        output: path.join(output, folder),
        publicUrl: `${base}${folder ? "/" + folder : ""}` || "/",
      };
    });
};

export const buildClients = async () => {
  const args = process.argv.slice(2);
  const renderer = args[args.indexOf("--renderer") + 1];
  const selected = args.includes("--renderer") ? renderer : undefined;
  if (args.includes("--renderer") && !renderer)
    throw new Error("--renderer needs three-js, html or terminal");
  const { homepage } = JSON.parse(await readFile("package.json", "utf8"));
  const builds = clientBuilds(
    process.env.BUILD_PATH || "build",
    process.env.PUBLIC_URL || new URL(homepage).pathname,
    selected
  );
  for (const { output } of builds) require("./build-output.cjs").assertBuildOutput(output);
  const lowMemory = args.includes("--low-memory");
  const nodeFlags = lowMemory ? process.execArgv : [];
  if (!args.includes("--skip-typecheck")) {
    process.stdout.write("Type-checking before client builds\n");
    const types = spawnSync(
      process.execPath,
      [...nodeFlags, require.resolve("typescript/bin/tsc"), "--noEmit"],
      { stdio: "inherit" }
    );
    if (types.error) throw types.error;
    if (types.status !== 0)
      throw new Error(`Type check failed (${types.signal || types.status})`);
  }

  const buildScript = require.resolve("./build-client.cjs");
  for (const build of builds) {
    const result = spawnSync(
      process.execPath,
      [...nodeFlags, buildScript, ...(lowMemory ? ["--low-memory"] : [])],
      {
        stdio: "inherit",
        env: {
          ...process.env,
          REACT_APP_RENDERER: build.renderer,
          REACT_APP_WIKI: "false",
          PUBLIC_URL: build.publicUrl,
          BUILD_PATH: build.output,
          GENERATE_SOURCEMAP: lowMemory ? "false" : process.env.GENERATE_SOURCEMAP || "true",
        },
      }
    );
    if (result.error) throw result.error;
    if (result.status !== 0)
      throw new Error(`${build.renderer} build failed (${result.signal || result.status})`);
    for (const entry of ["preview.html", "interface-preview.html"])
      await copyFile(
        path.join(build.output, "index.html"),
        path.join(build.output, entry)
      );
    process.stdout.write(`Verified isolated ${build.renderer} bundle\n`);
  }
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  buildClients().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
