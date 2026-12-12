const { nativeSoundTest: test, expect } = require("./fixtures.cjs");

test("Music layers join the same beat and stop when leaving the mixer", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const start = AudioBufferSourceNode.prototype.start;
    window.loopStarts = [];
    AudioBufferSourceNode.prototype.start = function (when, offset, ...rest) {
      if (this.loop) window.loopStarts.push({ node: this, when, offset });
      return start.call(this, when, offset, ...rest);
    };
  });
  const audioRequests = [];
  page.on("request", (request) => {
    if (request.url().endsWith(".flac")) audioRequests.push(request.url());
  });
  await page.goto("/game-design/world/music.html");
  const mixer = page.locator('[data-widget="music"]');
  const button = (name) => mixer.getByRole("button", { name, exact: true });
  const group = (name) => mixer.getByRole("group", { name, exact: true });
  for (const name of [
    "Wall snare",
    "Ground drum",
    "Land rim",
    "Plant shaker",
  ]) {
    await expect(group("Terrain").getByRole("button", { name })).toBeVisible();
  }
  for (const [category, name] of [
    ["Scene backing", "Giant"],
    ["Mobs", "Hostile hats"],
    ["Boss health", "Above 75%"],
    ["Heartbeat", "Critical HP"],
  ]) {
    await expect(group(category).getByRole("button", { name })).toBeVisible();
  }
  await button("Mute all").click();
  await button("Water").click();
  expect(audioRequests).toHaveLength(0);
  await button("Play").click();
  await page.waitForFunction(() => window.loopStarts.length === 1);
  await button("Ice").click();
  await page.waitForFunction(() => window.loopStarts.length === 2);
  await button("Houses").click();
  await page.waitForFunction(() => window.loopStarts.length === 3);
  await button("Forts").click();
  await page.waitForFunction(() => window.loopStarts.length === 4);
  await button("Igloos").click();
  await page.waitForFunction(() => window.loopStarts.length === 5);
  await button("Critical HP").click();
  await page.waitForFunction(() => window.loopStarts.length === 6);
  await button("50-75%").click();
  await page.waitForFunction(() => window.loopStarts.length === 7);
  await button("Giant").click();
  await page.waitForFunction(() => window.loopStarts.length === 8);
  expect(
    await page.evaluate(() =>
      window.loopStarts.every(
        ({ node, when, offset }) =>
          node.context === window.loopStarts[0].node.context &&
          Math.abs(node.buffer.duration - 22.4) < 0.00001 &&
          Math.abs((when % node.buffer.duration) - offset) < 0.00001
      )
    )
  ).toBe(true);
  await button("Water").press("Space");
  await expect(button("Water")).toHaveAttribute("aria-pressed", "false");
  const requests = audioRequests.length;
  await button("Water").click();
  await page.waitForFunction(() => window.loopStarts.length === 9);
  expect(await page.evaluate(() =>
    window.loopStarts[0].node.buffer === window.loopStarts[8].node.buffer
  )).toBe(true);
  await button("Stop").click();
  await button("Play").click();
  await page.waitForFunction(() => window.loopStarts.length === 17);
  expect(audioRequests).toHaveLength(requests);
  await page.locator('nav a[href$="/world/sounds.html"]').click();
  await page.waitForFunction(
    () => window.loopStarts[16].node.context.state === "closed"
  );
});
