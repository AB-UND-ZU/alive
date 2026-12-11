const { test, nativeSoundTest, expect } = require("./fixtures.cjs");
const { observeAudio, startedSoundSignatures } = require("../observe-audio.cjs");

test("Portals composes native green frames with sizes and onward connections", async ({
  page,
}) => {
  await page.goto("/game-design/world/levels.html");
  const map = page.locator(
    '.WarpMap [aria-label="Native portal world map with all level frames"]'
  );
  await expect(map).toBeVisible();
  const table = page.locator(".WarpMap table");
  await expect(table.locator("thead")).toContainText("Size");
  await expect(table.locator("thead")).not.toContainText("Vision");
  await expect(table.locator('[data-warp-level="LEVEL_GLACIER"]').last()).toContainText(/Island[\s\S]*Dungeon/);
  expect(
    (await page.locator(".WarpMap .TableScroll").boundingBox()).width
  ).toBeGreaterThan(400);
  const mapBox = await map.boundingBox(),
    tableBox = await table.boundingBox();
  expect(tableBox.x).toBeGreaterThan(mapBox.x + mapBox.width);
  for (const [level, offset] of [
    ["LEVEL_MENU", 2],
    ["LEVEL_TUTORIAL", 8],
    ["LEVEL_ISLAND", 14],
    ["LEVEL_GLACIER", 20],
  ]) {
    const row = await table
      .locator(`[data-warp-level="${level}"]`)
      .first()
      .boundingBox();
    expect(row.y - mapBox.y).toBe(offset * 32);
    expect(row.height).toBe(5 * 32);
  }
  const levelLinks = table.locator(
    'a[href$="/menu.html"], a[href$="/dungeon.html"], a[href$="/island.html"]'
  );
  const menuExits = table.locator('[data-warp-level="LEVEL_MENU"]').last();
  await expect(menuExits.locator('a[href$="/dungeon.html"]')).toHaveCount(1);
  await expect(menuExits.locator('a[href$="/island.html"]')).toHaveCount(1);
  await expect(levelLinks).toHaveCount(9);
  for (const link of await levelLinks.all())
    await expect(link.locator('.Pixels[aria-label="Map"]')).toHaveCount(1);
  await expect(page).toHaveURL(/world\/portals.html$/);
  await page.goto("/game-design/world/dungeon.html");
  await expect(page.locator(".DungeonMap .DungeonLegendEntry")).toHaveCount(7);
  const dungeon = page.locator(".DungeonMap .WorldMapContent > .Pixels");
  expect((await dungeon.boundingBox()).height).toBeLessThanOrEqual(416);
  await page.goto("/game-design/world/island.html");
  await expect(
    page.getByLabel(
      "Island schematic: ocean and glacier with the portal; jungle with the start, Earth Town and Ilex; central mountains and Oak; desert with Fire Haven and the Nomad",
      {
        exact: true,
      }
    )
  ).toHaveCount(1);
});

test("legacy Map links open Minimap with four native static zooms", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/game-design/world/map.html");
  await expect(page.locator('nav a[aria-current="page"]')).toHaveAttribute(
    "href",
    /\/world\/minimap\.html$/
  );
  await expect(
    page.locator('[data-widget="minimap"] .DialogSnapshot')
  ).toHaveCount(4, { timeout: 30000 });
  for (const index of [1, 2, 3, 4])
    await expect(
      page.getByLabel(`Native minimap zoom ${index}`, { exact: true })
    ).toBeVisible();
  await expect(page.locator(".WarpMap")).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390
  );
  expect(errors).toEqual([]);
});

nativeSoundTest("Sounds lists native effects and plays the move cue", async ({
  page,
}) => {
  await observeAudio(page, { captureSamples: true });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/game-design/world/sounds.html");
  const sounds = page.locator('[data-widget="sounds"]');
  expect(
    await sounds.getByRole("button", { name: "Play", exact: true }).count()
  ).toBeGreaterThan(40);
  const move = sounds.getByRole("button", { name: "Play", exact: true }).first();
  await move.evaluate((button) => {
    button.addEventListener(
      "click",
      () => {
        // The move preset and jsfxr's noise both depend on random draws.
        let state = 0;
        const random = Math.random;
        Math.random = () => {
          state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
          return state / 2 ** 32;
        };
        new MutationObserver((_, observer) => {
          Math.random = random;
          observer.disconnect();
        }).observe(button.closest('[data-widget="sounds"]'), {
          attributeFilter: ["data-last-sound"],
        });
      },
      { capture: true, once: true }
    );
  });
  await move.click();
  await expect(sounds).toHaveAttribute("data-last-sound", "move");
  // Default move, seed 1 (the second draw above), with jsfxr's seeded noise and trimmed tail.
  expect(await startedSoundSignatures(page)).toEqual([
    {
      sampleRate: 44100,
      channels: 1,
      digest: "60e725d34baca998909cd65e2c85fe1db94444b7c4c101c082fb481650ae97ce",
    },
  ]);
  expect(await page.evaluate(() => typeof window.soundStub)).toBe("undefined");
  expect(errors).toEqual([]);
});
