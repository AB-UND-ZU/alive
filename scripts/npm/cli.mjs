#!/usr/bin/env node
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { launchTerminal } from "../terminal-launch.cjs";

const command = process.argv[2];
const routes = { threejs: "/", html: "/html/", terminal: "/terminal/" };

async function show(url) {
  console.log(url);
  if (!process.argv.includes("--no-open")) {
    const { default: open } = await import("open");
    await open(url).catch(() => console.error("Open the URL above in your browser."));
  }
}

if (command === "--help" || command === "-h") {
  console.log(`Usage: alive [terminal]
       alive browser [--renderer=threejs|html|terminal] [--no-open]
       alive wiki`);
} else if (!command || command === "terminal" || command.startsWith("-")) {
  if (command === "terminal") process.argv.splice(2, 1);
  const bundle = new URL("../../dist/alive.cjs", import.meta.url);
  if (existsSync(bundle)) launchTerminal(fileURLToPath(bundle));
  else (await import("../terminal.cjs")).runTerminal();
} else if (command === "wiki") {
  await show("https://alive.game/wiki/");
} else if (command === "browser") {
  const { values: { renderer } } = parseArgs({
    args: process.argv.slice(3),
    options: {
      renderer: { type: "string", default: "threejs" },
      "no-open": { type: "boolean" },
    },
  });
  if (!Object.hasOwn(routes, renderer)) {
    console.error("Choose --renderer=threejs, --renderer=html or --renderer=terminal.");
    process.exit(1);
  }
  const { default: sirv } = await import("sirv");
  const serve = sirv(fileURLToPath(new URL("../../dist/site/", import.meta.url)));
  const server = createServer(serve);
  server.on("error", (error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
  server.listen(4183, "127.0.0.1", () => {
    console.log("Press Ctrl-C to stop the server.");
    show("http://127.0.0.1:4183" + routes[renderer]);
  });
} else {
  console.error("Unknown command. Run alive --help for options.");
  process.exitCode = 1;
}
