const { test, expect } = require("@playwright/test");
const { useFastAudio } = require("../fast-audio.cjs");
const { test: previewTest, playPreview } = require("./fixtures.cjs");

const session = (page) =>
  page.evaluate(() => {
    const host = document.querySelector(".TerminalBrowserPreview, .Terminal");
    if (!host) return null;
    let fiber =
      host[Object.keys(host).find((name) => name.startsWith("__reactFiber"))];
    while (fiber && !fiber.memoizedProps?.value?.ecs) fiber = fiber.return;
    const context = fiber?.memoizedProps.value;
    const world = context?.ecs;
    const hero = world?.getEntities(["PLAYER"])[0];
    const popup = hero?.PLAYER.popup && world.getEntityById(hero.PLAYER.popup);
    return {
      level: world?.metadata.gameEntity.LEVEL.name,
      position: hero?.POSITION,
      paused: context?.paused,
      promptLength: popup?.POPUP.selections[popup.POPUP.horizontalIndex]?.length,
      dialog: popup?.POPUP.active
        ? popup.POPUP.tabs[popup.POPUP.horizontalIndex]
        : null,
    };
  });

for (const width of [390, 980]) {
  test(`loading and playing use the same frame at ${width}px`, async ({ page }) => {
    await useFastAudio(page.context());
    await page.setViewportSize({ width, height: 844 });
    await page.route("**/*.js", (route) => route.abort());
    await page.goto("html/");
    const left = await page.locator("#files > img:nth-child(4)").boundingBox();
    const right = await page.locator("#files > img:nth-child(6)").boundingBox();
    if (width === 390) {
      expect(left.x + left.width).toBeLessThanOrEqual(0);
      expect(right.x).toBeGreaterThanOrEqual(width);
    } else {
      expect(left.x).toBeGreaterThan(0);
      expect(right.x + right.width).toBeLessThan(width);
    }
    await page.unroute("**/*.js");
    await page.reload();
    for (const [side, x] of [[".LeftEdge", left.x], [".RightEdge", right.x]]) {
      await expect.poll(async () => (await page.locator(side).boundingBox()).x).toBeCloseTo(x, 0);
    }
  });
}

for (const renderer of ["three-js", "html", "terminal"]) {
  test(`${renderer} standalone entry ignores ?test and uses only its own assets`, async ({
    page,
    baseURL,
  }) => {
    const errors = [];
    const scripts = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => {
      if (request.resourceType() === "script") scripts.push(request.url());
    });
    const base = new URL(renderer === "three-js" ? "./" : `${renderer}/`, baseURL);
    const entry = await page.goto(`${base.href}?test`);
    expect(entry.status()).toBe(200);
    await expect(
      page.locator(
        renderer === "three-js"
          ? "canvas"
          : renderer === "html"
          ? ".HtmlRenderer"
          : ".TerminalBrowserPreview"
      )
    ).toBeVisible({ timeout: 30000 });
    if (renderer !== "terminal") await page.locator("#resume").click();
    // The terminal displays its loading frame while native audio starts.
    await expect
      .poll(async () => (await session(page))?.paused, { timeout: 30000 })
      .toBe(false);
    await expect.poll(async () => (await session(page))?.position).toBeTruthy();
    expect((await session(page)).level).toBe("LEVEL_MENU");
    const before = (await session(page)).position;
    await expect
      .poll(async () => {
        await page.keyboard.down("ArrowDown");
        return (await session(page)).position;
      })
      .not.toEqual(before);
    await page.keyboard.up("ArrowDown");
    expect(await page.evaluate(() => typeof window.aliveChat)).toBe("undefined");
    await page.keyboard.press("c");
    await page.keyboard.press("/");
    expect((await session(page)).dialog).toBeNull();
    await page.keyboard.press("Escape");
    await expect.poll(async () => (await session(page)).paused).toBe(true);
    if (renderer === "terminal") {
      await expect(
        page.locator("canvas, svg, .Cell, .HtmlRenderer")
      ).toHaveCount(0);
      await expect(page.locator(".TerminalBrowserPreview")).toHaveCSS(
        "user-select",
        "none"
      );
      await page.keyboard.press(" ");
    } else await page.locator("#pause-resume").click();
    await expect.poll(async () => (await session(page)).paused).toBe(false);
    expect(scripts.length).toBeGreaterThan(0);
    expect(
      scripts.every((url) =>
        url.startsWith(new URL("static/js/", base).href)
      )
    ).toBe(true);
    expect(await page.evaluate(() => typeof window.soundStub)).toBe("undefined");
    expect(errors).toEqual([]);
  });
}

previewTest("the wiki preview enables Test Mode and preserves chat while paused", async ({ page }) => {
  await page.goto("/preview.html?test#game/dungeon");
  await expect.poll(async () => (await session(page))?.level).toBe("LEVEL_TUTORIAL");
  await expect.poll(() => page.evaluate(() => typeof window.aliveChat)).toBe("function");
  await playPreview(page);
  await expect.poll(async () => (await session(page))?.paused).toBe(false);
  await page.keyboard.press("c");
  await expect.poll(async () => (await session(page)).dialog).toBe("chat");
  await page.keyboard.type("draft");
  await expect.poll(async () => (await session(page)).promptLength).toBe(5);
  const keys = await page.locator("#keyboard").boundingBox();
  const lastRow = { x: keys.x + keys.width / 2, y: keys.y + keys.height * 5 / 6 };
  await page.locator("#menu").click();
  await expect(page.locator("#pause-resume")).toBeVisible();
  const lastKey = page.locator(".KeyboardOverlay > .Row .Cell").last();
  await expect(lastKey).toHaveAttribute("data-glyph", "▓");
  expect(await page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.id,
    lastRow
  )).toBe("resume");
  await page.mouse.click(lastRow.x, lastRow.y);
  await expect.poll(async () => (await session(page)).paused).toBe(false);
  await expect(lastKey).not.toHaveAttribute("data-glyph", "▓");
  expect((await session(page)).promptLength).toBe(5);
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await session(page)).promptLength).toBe(0);
  expect((await session(page)).dialog).toBe("chat");
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await session(page)).dialog).toBeNull();
});

test.describe("touch controls", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test.beforeEach(async ({ context }) => {
    await useFastAudio(context);
  });

  test("wiki dungeon keeps Save disabled and lets touch players resume or return to menu", async ({ page }) => {
    await page.goto("preview.html?test#game/dungeon");
    await expect.poll(async () => (await session(page))?.level).toBe("LEVEL_TUTORIAL");
    await page.locator("#resume").tap({ position: { x: 2, y: 2 } });
    await expect(page.locator(".Paused")).toHaveCount(0);
    await page.locator("#menu").tap();

    const save = page.locator("#pause-save");
    await expect(save).toBeVisible();
    await save.tap();
    expect((await session(page)).paused).toBe(true);
    await expect(page.locator("#pause-save + .Row .Cell")).toHaveCount(0);

    await page.locator("#pause-resume").tap();
    await expect.poll(async () => (await session(page)).paused).toBe(false);
    await page.locator("#menu").tap();
    await page.locator("#pause-menu").tap();
    await expect.poll(async () => (await session(page)).level).toBe("LEVEL_MENU");
  });

  test("the game suppresses the iOS loupe on the scene and both HUD bars while taps still activate once", async ({ page }) => {
    // Desktop WebKit lacks the native iOS callout.
    await page.addInitScript(() => {
      const supports = CSS.supports.bind(CSS);
      CSS.supports = (...args) => args[0] === "-webkit-touch-callout" || supports(...args);
      window.gameTouches = [];
      window.gameClicks = [];
      window.addEventListener("touchstart", event => window.gameTouches.push(event.defaultPrevented));
      window.addEventListener("click", event => window.gameClicks.push(event.target));
    });
    await page.goto("preview.html?test#game/dungeon");
    await page.locator("#resume").tap({ position: { x: 2, y: 2 } });
    await expect(page.locator(".Paused")).toHaveCount(0);
    for (const selector of ["canvas", "#skill", "#spell", "#menu", "#pause-resume"]) {
      const control = page.locator(selector);
      await page.evaluate(() => {
        window.gameClicks.length = 0;
        window.gameTouches.length = 0;
      });
      await control.tap();
      expect(await page.evaluate(() => window.gameTouches)).toEqual([true]);
      expect(await page.evaluate(() => window.gameClicks.length), selector).toBe(1);
    }
    await expect(page.locator(".Paused")).toHaveCount(0);
  });
});
