const { test: base, expect } = require("@playwright/test");
const { browserTarget, isWikiPage } = require("../browser-paths.cjs");
const { useFastAudio } = require("../fast-audio.cjs");
const development = process.env.WIKI_TEST_DEV === "true";

const test = base.extend({
  nativeSound: [false, { option: true }],
  freezeGameClock: async ({ page }, use) => {
    await page.clock.install();
    await use(async () => {
      // Freeze at the current instant without fast-forwarding pending input or timers.
      const now = new Date();
      await page.clock.setFixedTime(now);
      await page.clock.pauseAt(now);
      await page.clock.setSystemTime(now);
      return page.clock;
    });
  },
  page: async ({ page, context, baseURL, nativeSound }, use) => {
    if (!nativeSound) await useFastAudio(context);
    await page.addInitScript(() => {
      if (window !== window.top || !location.pathname.endsWith("/preview.html"))
        return;
      window.previewStarted = new Promise((resolve) => {
        const ready = (event) => {
          if (
            event.source !== window ||
            event.origin !== location.origin ||
            event.data?.type !== "preview-ready"
          )
            return;
          window.removeEventListener("message", ready);
          resolve();
        };
        window.addEventListener("message", ready);
      });
    });
    const goto = page.goto.bind(page);
    page.goto = async (path, options) => {
      const target = browserTarget(baseURL, path, development);
      const response = await goto(target.href, {
        waitUntil: "domcontentloaded",
        ...options,
      });
      if (isWikiPage(baseURL, page.url(), development))
        await expect(page.locator("main")).toHaveAttribute(
          "aria-busy",
          "false",
          { timeout: 30000 }
        );
      return response;
    };
    await use(page);
  },
});
// Standalone feature previews have no wiki parent to answer their ready message.
async function playPreview(page) {
  await page.evaluate(async () => {
    await window.previewStarted;
    window.postMessage({ type: "play" }, location.origin);
    window.dispatchEvent(new Event("focus"));
  });
}
// A visible iframe can still be loading bundles, sound buffers or its world.
async function readyFrame(preview) {
  await preview.scrollIntoViewIfNeeded();
  const frame = preview.locator("iframe[data-x]");
  await frame.waitFor({ state: "attached" });
  return frame;
}

const nativeSoundTest = test.extend({ nativeSound: true });
module.exports = { test, nativeSoundTest, expect, playPreview, readyFrame };
