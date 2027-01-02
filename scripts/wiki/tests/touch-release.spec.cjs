const { test, expect, playPreview } = require("./fixtures.cjs");

test.use({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.dropGestureStarts = false;
    for (const type of ["pointerdown", "touchstart"])
      window.addEventListener(
        type,
        (event) => {
          if (window.dropGestureStarts) event.stopImmediatePropagation();
        },
        true
      );
  });
});

const openGame = async (page, scene = "game") => {
  await page.goto(`/preview.html?test#${scene}`);
  await page.waitForFunction(() => {
    const terminal = document.querySelector(".Terminal");
    if (!terminal) return false;
    let fiber =
      terminal[
        Object.keys(terminal).find((key) => key.startsWith("__reactFiber"))
      ];
    while (fiber && !fiber.memoizedProps?.value?.ecs) fiber = fiber.return;
    const context = fiber?.memoizedProps?.value;
    return (
      context?.ecs &&
      !context.suspended &&
      context.ecs.getEntities(["PLAYER"]).length > 0
    );
  });
  await playPreview(page);
  await expect(page.locator(".Paused")).toHaveCount(0);
};

const tapPauseWithoutStarts = async (page) => {
  await page.evaluate(() => {
    window.dropGestureStarts = true;
  });
  const menu = await page.locator("#menu").boundingBox();
  await page.touchscreen.tap(menu.x + menu.width / 2, menu.y + menu.height / 2);
  await expect(page.locator(".Paused")).toBeVisible();
};

test("a completed swipe cannot block pause when the next tap's start events are missing", async ({
  page,
}, testInfo) => {
  await openGame(page);
  await page.evaluate(() => {
    for (const [type, x] of [
      ["touchstart", 160],
      ["touchmove", 220],
      ["touchend", 220],
    ]) {
      const point = {
        target: document.body,
        identifier: 1,
        clientX: x,
        clientY: 430,
      };
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(event, {
        touches: { value: type === "touchend" ? [] : [point] },
        changedTouches: { value: [point] },
      });
      window.dispatchEvent(event);
    }
  });
  await tapPauseWithoutStarts(page);
  await page.screenshot({
    path: testInfo.outputPath("pause-after-missing-starts.png"),
  });
});

test("closing a dialog with a held scrollbar cannot block a later pause tap", async ({
  page,
  browserName,
}, testInfo) => {
  test.skip(
    browserName !== "chromium",
    "Native drag uses the Chrome touch protocol"
  );
  await openGame(page, "game/ilex");
  const quick = await page.locator("#quick").boundingBox();
  await page.touchscreen.tap(
    quick.x + quick.width / 2,
    quick.y + quick.height / 2
  );
  await expect(page.locator("#content")).toBeVisible();

  await page.keyboard.press("t");
  await expect(page.locator("#scroll")).toBeVisible();

  const rect = await page.locator("#scroll").boundingBox();
  const client = await page.context().newCDPSession(page);
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [
      { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, id: 1 },
    ],
  });
  await page.keyboard.press("Escape");
  await expect(page.locator("#content")).toHaveCount(0);
  await client.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await tapPauseWithoutStarts(page);
  await page.screenshot({
    path: testInfo.outputPath("pause-after-detached-scrollbar.png"),
  });
});

test("swiping a dialog cancels its click even after returning to the starting point", async ({
  page,
  freezeGameClock,
  browserName,
}) => {
  test.skip(
    browserName !== "chromium",
    "Native drag uses the Chrome touch protocol"
  );
  await openGame(page, "game/ilex");
  const quick = await page.locator("#quick").boundingBox();
  await page.touchscreen.tap(
    quick.x + quick.width / 2,
    quick.y + quick.height / 2
  );
  await expect(page.locator("#content")).toBeVisible();
  const bounds = await page.locator("#content").boundingBox();
  const point = {
    x: bounds.x + bounds.width / 3,
    y: bounds.y + bounds.height / 3,
    id: 1,
  };
  await page.evaluate(() => {
    window.contentClicks = 0;
    document
      .getElementById("content")
      .addEventListener("click", () => window.contentClicks++);
  });
  const clock = await freezeGameClock();
  const client = await page.context().newCDPSession(page);
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [point],
  });
  await client.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ ...point, y: point.y + 60 }],
  });
  await clock.runFor(250);
  await client.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [point],
  });
  await client.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await clock.runFor(250);
  expect(await page.evaluate(() => window.contentClicks)).toBe(0);
  await page.evaluate(() => { window.dropGestureStarts = true; });
  await page.touchscreen.tap(point.x, point.y);
  expect(await page.evaluate(() => window.contentClicks)).toBe(1);
});

test("native steering stays passive and leaves pause usable", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Native drag uses the Chrome touch protocol");
  await openGame(page, "game/ilex");
  await expect(page.locator(".ActionButtons")).toBeVisible();
  await page.evaluate(() => {
    const terminal = document.querySelector(".Terminal");
    let fiber = terminal[
      Object.keys(terminal).find((key) => key.startsWith("__reactFiber"))
    ];
    while (fiber && !fiber.memoizedProps?.value?.ecs) fiber = fiber.return;
    window.steeringWorld = fiber.memoizedProps.value.ecs;
    window.steeringX = window.steeringWorld.getEntities(["PLAYER"])[0].POSITION.x;
    window.steeringEvents = [];
    for (const type of ["touchstart", "touchmove", "touchend"])
      window.addEventListener(type, (event) => {
        window.steeringEvents.push(event);
      });
  });
  const client = await page.context().newCDPSession(page);
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ id: 1, x: 160, y: 430 }],
  });
  await client.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ id: 1, x: 220, y: 430 }],
  });
  await expect(page.locator(".Joystick")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() =>
      window.steeringWorld.getEntities(["PLAYER"])[0].POSITION.x !== window.steeringX
    ))
    .toBe(true);
  await client.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await expect(page.locator(".Joystick")).toHaveCount(0);
  const events = await page.evaluate(() =>
    window.steeringEvents.map((event) => [event.type, event.defaultPrevented])
  );
  expect(events.filter(([type]) => type !== "touchend")).toEqual([
    ["touchstart", false],
    ["touchmove", false],
  ]);
  expect(events.at(-1)).toEqual(["touchend", false]);
  const menu = await page.locator("#menu").boundingBox();
  await page.touchscreen.tap(menu.x + menu.width / 2, menu.y + menu.height / 2);
  await expect(page.locator(".Paused")).toBeVisible();
});

test("returning the touch stick to center stops steering without lifting the finger", async ({
  page,
  freezeGameClock,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Native drag uses the Chrome touch protocol");
  await page.goto("./");
  await page.locator("#resume").click();
  const canvas = page.locator("canvas").first();
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  const x = Math.round(box.x + box.width / 2);
  const y = Math.round(box.y + box.height * 0.54);
  const pose = () => canvas.evaluate((element) => {
    let fiber = element[Object.keys(element).find((key) => key.startsWith("__reactFiber"))];
    while (fiber && !fiber.memoizedProps?.value?.ecs) fiber = fiber.return;
    const context = fiber?.memoizedProps?.value;
    if (!context || context.initial || context.paused || context.suspended) return null;
    const hero = context.ecs.getEntity(["PLAYER", "POSITION", "MOVABLE"]);
    if (!hero) return null;
    return { position: hero.POSITION, held: hero.MOVABLE.orientations };
  });
  await expect.poll(pose).toMatchObject({ held: [] });
  const initial = await pose();
  const client = await page.context().newCDPSession(page);
  const touch = (type, dx = 0) => client.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: type === "touchEnd" ? [] : [{ x: x + dx, y, id: 1 }],
  });
  const clock = await freezeGameClock();
  await touch("touchStart");
  try {
    await touch("touchMove", -60);
    await clock.runFor(950);
    const left = await pose();
    expect(left.held).toEqual(["left"]);
    expect(left.position).not.toEqual(initial.position);

    await touch("touchMove", 1);
    await clock.runFor(450);
    const centered = await pose();
    expect(centered.held).toEqual([]);
    await expect(page.locator(".Joystick")).toHaveCount(0);
    await clock.runFor(900);
    expect(await pose()).toEqual(centered);

    await touch("touchMove", 60);
    await clock.runFor(950);
    const right = await pose();
    expect(right.held).toEqual(["right"]);
    expect(right.position).not.toEqual(centered.position);

    await page.keyboard.down("ArrowLeft");
    try {
      await clock.runFor(450);
      await touch("touchMove", 1);
      await clock.runFor(450);
      expect((await pose()).held).toEqual(["left"]);
      await touch("touchMove", 60);
      await clock.runFor(450);
      expect((await pose()).held).toEqual(["left"]);
    } finally {
      await page.keyboard.up("ArrowLeft");
    }
    await clock.runFor(450);
    expect((await pose()).held).toEqual(["right"]);
  } finally {
    await touch("touchEnd");
  }
  await clock.runFor(450);
  expect((await pose()).held).toEqual([]);
});

test("a server address swipe does not keep scrolling after Back", async ({
  page,
  freezeGameClock,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Native drag uses the Chrome touch protocol");
  await page.goto("/preview.html?test#game/menu");
  await page.waitForFunction(() => typeof window.aliveChat === "function");
  await page.locator("#resume").click();
  const terminal = page.locator(".TerminalBrowserPreview, .Terminal").first();
  const state = () => terminal.evaluate((element) => {
    let fiber = element[Object.keys(element).find((key) => key.startsWith("__reactFiber"))];
    while (fiber && !fiber.memoizedProps?.value?.ecs) fiber = fiber.return;
    const context = fiber?.memoizedProps?.value;
    const world = context?.ecs;
    const hero = world?.getEntity(["PLAYER", "MOVABLE"]);
    const popup = world?.getEntityById(hero?.PLAYER.popup);
    const portal = world?.getEntities(["IDENTIFIABLE", "POSITION"])
      .find((entity) => entity.IDENTIFIABLE.name === "server_portal");
    return {
      ready: !!hero && !context.initial && !context.suspended && !context.paused,
      portal: portal?.POSITION,
      target: world?.getEntityById(hero?.ACTIONABLE.popup)?.IDENTIFIABLE?.name,
      adding: !!popup?.POPUP.server?.adding,
      popup: hero?.PLAYER.popup,
      queued: hero?.PLAYER.actionTriggered,
      held: hero?.MOVABLE.orientations,
    };
  });
  await expect.poll(async () => (await state()).ready).toBe(true);
  const { portal } = await state();
  await page.evaluate(({ x, y }) => window.aliveChat(`/tp ${x - 1},${y}`), portal);
  await expect.poll(async () => (await state()).target).toBe("server_portal");
  await page.keyboard.press("Enter");
  await page.locator("#right").click();
  await expect(page.locator("#keyboard")).toBeVisible();
  const adding = await state();
  expect(adding.adding).toBe(true);

  // Populate the list while the form is open so Back introduces a scrollbar.
  await page.evaluate(() => {
    const addresses = Array.from({ length: 32 }, (_, i) => `ws://127.0.0.1:${41000 + i}/`);
    localStorage.setItem("alive.servers", JSON.stringify(addresses));
  });
  const clock = await freezeGameClock();
  const client = await page.context().newCDPSession(page);
  const touch = (type, y = 260) => client.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: type === "touchEnd" ? [] : [{ x: 180, y, id: 1 }],
  });
  await page.keyboard.press("Escape");
  expect((await state()).queued).toBe("left");
  await touch("touchStart");
  try {
    await touch("touchMove", 320);
    await clock.runFor(450);
    expect(await state()).toMatchObject({ adding: false, popup: adding.popup, held: [] });
    await expect(page.locator("#scroll")).toBeVisible();
    await page.keyboard.down("ArrowDown");
    expect((await state()).held).toEqual(["down"]);
    await page.keyboard.up("ArrowDown");
    expect((await state()).held).toEqual([]);
    await touch("touchMove", 321);
    await touch("touchMove", 381);
    const afterNudge = await state();
    await page.keyboard.press("Escape");
    expect({ held: afterNudge.held, queued: (await state()).queued }).toEqual({
      held: [],
      queued: "close",
    });
  } finally {
    await touch("touchEnd");
  }
});

test("a single-finger HUD drag cannot become native panning before steering starts", async ({
  page,
  freezeGameClock,
  browserName,
}) => {
  test.skip(
    browserName !== "chromium",
    "Native page scale uses the Chrome protocol"
  );
  await openGame(page, "game/ilex");
  await page.evaluate(() => {
    window.canceledPointers = 0;
    window.addEventListener("pointercancel", () => window.canceledPointers++);
  });
  const clock = await freezeGameClock();
  const client = await page.context().newCDPSession(page);
  await client.send("Emulation.setPageScaleFactor", { pageScaleFactor: 2 });
  await expect.poll(() => page.evaluate(() => visualViewport.scale)).toBe(2);
  const menu = await page.locator("#menu").boundingBox();
  const x = menu.x + menu.width / 2;
  const y = menu.y + menu.height / 2;
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ id: 1, x, y }],
  });
  for (let step = 1; step <= 30; step++) {
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ id: 1, x, y: y + step }],
    });
    await clock.runFor(16);
  }
  await client.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  expect(await page.evaluate(() => window.canceledPointers)).toBe(0);
  await clock.resume();
  await expect(page.locator(".Paused")).toHaveCount(0);
  await page.locator("#menu").tap();
  await expect(page.locator(".Paused")).toBeVisible();
});
