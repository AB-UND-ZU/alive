#!/bin/sh
set -eu

# GitHub's Ubuntu image already provides browser libraries. Container images
# can pass --with-deps or supply a browser and its libraries up front.
if [ -z "${PLAYWRIGHT_CHROMIUM_EXECUTABLE:-}" ]; then
  npx --no-install playwright install chromium "$@"
fi

node <<'JS'
const { readFileSync } = require("node:fs");
const { createServer } = require("node:http");
const { chromium } = require("@playwright/test");
const font = readFileSync("public/fonts/MostPerfectDOSVGA.woff2");
const server = createServer((request, response) => {
  if (request.url === "/font.woff2") {
    response.writeHead(200, { "Content-Type": "font/woff2" }).end(font);
    return;
  }
  response.writeHead(200, { "Content-Type": "text/html" }).end(`<!doctype html>
    <style>@font-face{font-family:AliveCheck;src:url(/font.woff2)}
    span{font:32px AliveCheck,monospace}</style><span>ALIVE</span>`);
});

async function check() {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
      args: ["--disable-gpu"],
    });
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`, { timeout: 10000 });
    const ready = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].some((font) => font.family === "AliveCheck" && font.status === "loaded") &&
        document.querySelector("span").getBoundingClientRect().width > 0;
    });
    if (!ready) throw new Error("Chromium cannot load Alive's font; check fontconfig and the system fonts");
    console.log(`Chromium launch and Alive font verified: ${browser.version()}`);
  } finally {
    try { await browser?.close(); }
    finally { await new Promise((resolve) => server.close(resolve)); }
  }
}
check().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
JS
