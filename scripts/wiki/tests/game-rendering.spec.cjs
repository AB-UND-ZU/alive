const { test, expect, playPreview } = require("./fixtures.cjs");

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.EventSource = class {
      close() {}
    };
  });
});

async function expectSolid(page, clip, color, label) {
  const screenshot = await page.screenshot({ clip });
  const differences = await page.evaluate(
    async ({ base64, color }) => {
      const image = new Image();
      image.src = "data:image/png;base64," + base64;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      const rgb = [1, 3, 5].map((start) =>
        parseInt(color.slice(start, start + 2), 16)
      );
      let differences = 0;
      for (let i = 0; i < data.length; i += 4)
        for (let channel = 0; channel < 3; channel++)
          if (data[i + channel] !== rgb[channel]) differences++;
      return differences;
    },
    { base64: screenshot.toString("base64"), color }
  );
  expect(differences, label).toBe(0);
}

test("the bottom terminal edge stays inside the centered game frame", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1214, height: 774 });
  await page.goto("/preview.html?test#game");
  await expect(page.locator("#resume")).toBeVisible({ timeout: 30000 });
  await page.evaluate(() => document.fonts.ready);
  const terminal = await page.locator(".Terminal").boundingBox();
  const edge = await page.locator(".ControlsEdge").boundingBox();
  const lineWidth = await page
    .locator(".ControlsEdge")
    .evaluate((row) =>
      row.lastElementChild.getBoundingClientRect().right -
      row.firstElementChild.getBoundingClientRect().left
    );
  expect(lineWidth).toBeGreaterThanOrEqual(edge.width);
  await expectSolid(
    page,
    {
      x: 20,
      y: Math.ceil(edge.y + 1),
      width: Math.floor(terminal.x - 40),
      height: Math.floor(edge.height - 2),
    },
    "#000000"
  );
  await expectSolid(
    page,
    {
      x: Math.ceil(terminal.x + terminal.width + 20),
      y: Math.ceil(edge.y + 1),
      width: Math.floor(1214 - terminal.x - terminal.width - 40),
      height: Math.floor(edge.height - 2),
    },
    "#000000"
  );
});

test("the canvas and HUD shrink back to the same grid during play and pause", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 600 });
  await page.goto("/preview.html?test#game");
  await page.locator("#resume").click();
  const bounds = () => page.evaluate(() =>
    [".Stats", ".Terminal", "canvas", ".ControlsEdge"].map(selector => {
      const { y, height } = document.querySelector(selector).getBoundingClientRect();
      return [y, height];
    })
  );
  // The canvas starts at its intrinsic size before Three.js measures its host.
  await expect.poll(async () => {
    const [, terminal, canvas] = await bounds();
    return canvas[1] === terminal[1];
  }).toBe(true);
  const original = await bounds();
  for (const paused of [false, true]) {
    if (paused) await page.locator("#menu").click();
    await page.setViewportSize({ width: 1200, height: 900 });
    await expect.poll(async () => (await bounds())[0][1]).toBe(180);
    await page.setViewportSize({ width: 800, height: 600 });
    await expect.poll(bounds).toEqual(original);
    if (paused) await expect(page.locator("#pause-resume")).toBeVisible();
  }
});

test("adjacent layered cells leave no seams across rows or columns at fractional scale", async ({ page }) => {
  const { build } = require("esbuild");
  const result = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: "tsx",
      contents: `
      import { createRoot } from "react-dom/client";
      import Row from "./src/components/Row";
      import { createDialog } from "./src/game/assets/ui";
      import "./src/components/Paused/index.css";
      import "./src/index.css";
      const sprite = {name:"solid", layers:[{char:"▀",color:"#ffffff"},{char:"▄",color:"#ffffff"}]};
      createRoot(document.getElementById("root")).render(<>
        <div id="tiles">{[0,1,2].map(y => <Row key={y} cells={[sprite,sprite,sprite]} />)}</div>
        <Row className="LoadingRow" cells={createDialog("Loading map...")} />
      </>);
    ` },
    bundle: true, write: false, outdir: "out", jsx: "automatic",
    loader: { ".woff": "dataurl", ".woff2": "dataurl" },
    define: {
      "process.env.NODE_ENV": '"production"',
      "process.env.PUBLIC_URL": '""',
      "process.env.REACT_APP_ALIVE_CHEATS": '"false"',
      "process.env.REACT_APP_STUB_SOUND": '"true"',
    },
    logLevel: "silent",
  });
  await page.route("**/rendering.html", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><div id="root"></div>',
    })
  );
  await page.goto("/rendering.html");
  await page.addStyleTag({content: result.outputFiles.find(file => file.path.endsWith(".css")).text});
  await page.addStyleTag({content: ':root{--cell-height:33px;--cell-width:18.5625px;--pixel-size:2.0625px} body{margin:0;background:black;min-height:2000px} #tiles{margin-bottom:var(--cell-height)} .LoadingRow .Layer{color:white !important} #root{position:absolute;left:12.234px;top:300.671px;width:40px}'});
  await page.addScriptTag({content: result.outputFiles.find(file => file.path.endsWith(".js")).text});
  await expect(page.locator("#tiles .Cell > img")).toHaveCount(9);
  await expect(page.locator("#tiles .Cell .Layer")).toHaveCount(0);
  for (const width of [40, 12]) for (const zoom of [0.67, 1, 1.25, 1.75, 2.5]) {
    await page.evaluate(({zoom, width}) => {
      document.getElementById("root").style.width = width + "px";
      document.body.style.zoom = String(zoom); window.scrollTo(0,127);
    }, {zoom, width});
    const box = await page.locator("#tiles").boundingBox();
    await expectSolid(page, {x:box.x+2,y:box.y+2,width:box.width-4,height:box.height-4}, "#ffffff");
    const letters = page.locator(".LoadingRow .Cell:has(.Layer)");
    const first = await letters.first().boundingBox();
    const last = await letters.last().boundingBox();
    await expectSolid(page, {
      x: first.x + 1, y: first.y + 1,
      width: last.x + last.width - first.x - 2, height: first.height - 2,
    }, "#ffffff", "The loading label has a continuous background");
  }
});

const featureScenes = require("../../../src/wiki/scenes.json").filter(
  (scene) => !["game", "interface", "comparison", "servers"].includes(scene)
);

for (const scene of featureScenes) {
  for (const width of [414, 360]) {
    test(`${scene} preview keeps chat above the frame and clear of Reset at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 608 });
      await page.goto(`/preview.html?test#${scene}`);
      await expect(page.locator("canvas")).toBeVisible();
      await playPreview(page);
      await expect(page.locator(".Paused")).toHaveCount(0);
      await expect(page.locator("footer > .ActionButtons")).toBeAttached();
      await page.locator("canvas").click({ position: { x: 4, y: 4 } });
      if (scene !== "chat") {
        const content = page.locator("#content");
        if (!(await content.isVisible())) {
          await page.keyboard.press("q");
          await expect(content).toBeVisible();
        }
        await page.waitForFunction(() => {
          const terminal = document.querySelector(".Terminal");
          let fiber =
            terminal[
              Object.keys(terminal).find((key) =>
                key.startsWith("__reactFiber")
              )
            ];
          while (fiber && !fiber.memoizedProps?.value?.ecs)
            fiber = fiber.return;
          const world = fiber?.memoizedProps.value.ecs;
          const hero = world?.getEntities(["PLAYER"])[0];
          return (
            hero &&
            !hero.PLAYER.actionTriggered &&
            !hero.ACTIONABLE.spellTriggered &&
            !hero.ACTIONABLE.skillTriggered &&
            !hero.ACTIONABLE.interactTriggered
          );
        });
        await page.keyboard.press("c");
      }
      const keyboard = page.locator("#keyboard");
      await expect(keyboard).toBeVisible();
      const keys = await keyboard.boundingBox();
      const reset = await page
        .getByRole("button", { name: "Reset", exact: true })
        .boundingBox();
      expect(keys.x).toBeGreaterThanOrEqual(0);
      expect(keys.x + keys.width).toBeLessThanOrEqual(width);
      expect(reset.y).toBeGreaterThanOrEqual(keys.y + keys.height - 1);
      expect(reset.y + reset.height).toBeLessThanOrEqual(609);
      const corner = await page
        .locator(".DemoFrame > .Row")
        .last()
        .locator(".Cell")
        .first()
        .boundingBox();
      await expectSolid(
        page,
        {
          x: Math.ceil(corner.x + corner.width * 0.4),
          y: Math.ceil(corner.y + corner.height * 0.2),
          width: 2,
          height: 2,
        },
        "#000000",
        "The keyboard hides the frame's lower corner"
      );
      const target = await page.evaluate(
        ({ x, y }) => document.elementFromPoint(x, y)?.id,
        { x: keys.x + keys.width / 2, y: keys.y + keys.height / 2 }
      );
      expect(target).toBe("keyboard");
      await page.keyboard.press("Escape");
      await expect(keyboard).toHaveCount(0);
    });
  }
}
