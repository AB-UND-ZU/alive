const { test, expect, readyFrame } = require("./fixtures.cjs");
const fs = require("node:fs");
const path = require("node:path");

test("the wiki dev server rebuilds and reloads a Markdown edit", async ({
  page,
}) => {
  const file = path.resolve("src/wiki/content/touch.md"),
    original = fs.readFileSync(file, "utf8"),
    marker = "Live Reload Verification Marker";
  try {
    await page.goto("/game-design/controls/touch.html");
    await expect(page.locator('script[src*="bundle.js"]')).toHaveCount(1);
    await expect(page.locator("main h1")).toHaveAccessibleName("Touch");
    fs.writeFileSync(file, original + "\n" + marker + "\n");
    expect((await page.request.get("game-design/controls/touch.html")).ok()).toBe(true);

    await expect
      .poll(
        async () =>
          page
            .locator("main")
            .textContent()
            .catch(() => ""),
        { timeout: 20000 }
      )
      .toContain(marker);
    await expect(page).toHaveURL(/touch.html$/);
  } finally {
    fs.writeFileSync(file, original);
    await expect
      .poll(
        async () =>
          page
            .locator("main")
            .textContent()
            .catch(() => marker),
        { timeout: 20000 }
      )
      .not.toContain(marker);
    await expect(page.locator("main h1")).toHaveAccessibleName("Touch");
    await page.reload();
    await expect(page.locator("main h1")).toHaveAccessibleName("Touch");
    const markdown = await page.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .map((entry) => entry.name)
        .find((url) => /\/touch\.[^/]+\.md$/.test(url))
    );
    expect(markdown).toBeTruthy();
    const response = await page.request.get(markdown);
    expect(response.ok()).toBe(true);
    expect(await response.text()).toContain("# Touch");
    expect(response.headers()["content-type"]).not.toContain("text/html");
  }
});

test("wiki development previews open each client's standard menu", async ({
  page,
}) => {
  test.setTimeout(90000);
  for (const [client, host] of [
    ["threejs", "canvas"],
    ["html", ".HtmlRenderer"],
    ["terminal", ".TerminalBrowserPreview"],
  ]) {
    await page.goto(`/game-design/clients/${client}.html`);
    const preview = page.locator('[data-scene="clients"]');
    await readyFrame(preview);
    await expect(
      page.frameLocator('iframe[title="Renderer"]').locator(host)
    ).toBeVisible();
  }
});

test("the development game allows ?test and starts normally without it", async ({
  page,
}) => {
  await page.goto("/html/?preview");
  await expect(page.locator(".HtmlRenderer")).toBeVisible();
  expect(await page.evaluate(() => typeof window.aliveChat)).toBe("undefined");
  await page.goto("/html/?preview&test");
  await expect.poll(() => page.evaluate(() => typeof window.aliveChat)).toBe("function");
});
