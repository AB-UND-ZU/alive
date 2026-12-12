const { test, nativeSoundTest, expect } = require("./fixtures.cjs");

test("interaction fixtures bypass sound synthesis but keep other workers native", async ({ page }) => {
  await page.goto("about:blank");
  const replies = await page.evaluate(async () => {
    const url = URL.createObjectURL(new Blob([
      'self.onmessage = ({ data }) => self.postMessage({ native: data });',
    ], { type: "text/javascript" }));
    const run = (input) => new Promise((resolve) => {
      const worker = new Worker(url);
      worker.onmessage = ({ data }) => {
        worker.terminate();
        resolve(data);
      };
      worker.postMessage(input);
    });
    try {
      const effects = await run([{ wave_type: 0, p_base_freq: 0.1 }]);
      const music = await run(null);
      const level = await run({ level: "menu" });
      return {
        silentBuffer: Array.isArray(effects) &&
          effects[0] instanceof Float32Array && effects[0][0] === 0,
        music,
        level,
      };
    } finally {
      URL.revokeObjectURL(url);
    }
  });
  expect(replies).toEqual({ silentBuffer: true, music: null, level: { native: { level: "menu" } } });
});

nativeSoundTest("game startup synthesizes effects and music and restores cached samples after reload", async ({
  page,
}) => {
  const cacheEntry = { cacheName: "alive-sounds", key: "/__alive__/sound-catalog" };
  // Inspect the same origin before loading any code that starts the worker.
  await page.route("**/__sound_cache_test__", (route) =>
    route.fulfill({ contentType: "text/html", body: "" })
  );
  await page.goto("./__sound_cache_test__");
  expect(
    await page.evaluate(() => window.isSecureContext),
    "Sound catalog storage needs HTTPS or a loopback origin"
  ).toBe(true);
  expect(
    await page.evaluate(async ({ key, cacheName }) =>
      Boolean(await caches.match(key, { cacheName })), cacheEntry
    )
  ).toBe(false);

  await page.addInitScript(() => {
    const NativeWorker = window.Worker;
    window.soundWorkers = [];
    window.Worker = class extends NativeWorker {
      constructor(url, options) {
        super(url, options);
        this.catalog = { terminated: false, error: false };
        window.soundWorkers.push(this.catalog);
        this.addEventListener("message", async ({ data }) => {
          if (data?.name === "kick") this.catalog.kick = data.channels[0][0];
          const valid =
            Array.isArray(data) &&
            data.length > 0 &&
            data.every((samples) => samples instanceof Float32Array) &&
            data.some((samples) =>
              samples.some((sample) => Number.isFinite(sample) && sample !== 0)
            );
          if (!valid) return;
          const lengths = Uint32Array.from(data, (sound) => sound.length);
          const bytes = await new Blob([lengths, ...data]).arrayBuffer();
          const digest = await crypto.subtle.digest("SHA-256", bytes);
          this.catalog.digest = new Uint8Array(digest).toHex();
          this.catalog.soundCount = lengths.length;
        });
        this.addEventListener("error", () => {
          this.catalog.error = true;
        });
      }
      terminate() {
        this.catalog.terminated = true;
        super.terminate();
      }
    };
  });
  await page.goto("/preview.html?test#game");
  const loadedCatalog = async () => {
    const catalog = () =>
      page.evaluate(
        () =>
          window.soundWorkers.find(
            (worker) => worker.terminated && worker.digest
          )
      );
    await expect.poll(catalog, { timeout: 30000 }).toBeTruthy();
    expect(
      await page.evaluate(() =>
        window.soundWorkers.some((worker) => worker.error)
      )
    ).toBe(false);
    return catalog();
  };
  const cold = await loadedCatalog();
  await expect(page.locator("canvas")).toBeVisible();
  const stored = await page.evaluate(
    async ({ cacheName, key, soundCount }) => {
      const cache = await caches.open(cacheName);
      const entry = await cache.match(key);
      if (!entry) return null;
      const bytes = await entry.arrayBuffer();
      const digest = async () => new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)).toHex();
      const original = await digest();
      // Keep the length table and fingerprint valid, but mark the first PCM sample.
      // A worker that synthesizes again cannot return these modified bytes.
      const samples = new Float32Array(bytes, soundCount * Uint32Array.BYTES_PER_ELEMENT);
      samples[0] = samples[0] === 0.125 ? -0.125 : 0.125;
      const marked = await digest();
      await cache.put(key, new Response(bytes, { headers: entry.headers }));
      return { original, marked };
    },
    { ...cacheEntry, soundCount: cold.soundCount }
  );
  expect(stored?.original, "cold worker samples were persisted in Cache Storage").toBe(cold.digest);
  expect(stored.marked).not.toBe(cold.digest);

  const markedKick = await page.evaluate(async (cacheName) => {
    const key = "/__alive__/music/kick";
    const cache = await caches.open(cacheName);
    const entry = await cache.match(key);
    if (!entry) return null;
    const decoded = new Response(entry.body.pipeThrough(new DecompressionStream("gzip")));
    const samples = new Float32Array(await decoded.arrayBuffer());
    samples[0] = 0.125;
    const marked = new Blob([samples]).stream().pipeThrough(new CompressionStream("gzip"));
    await cache.put(key, new Response(marked, { headers: entry.headers }));
    return samples[0];
  }, cacheEntry.cacheName);
  expect(markedKick).toBe(0.125);

  await page.reload();
  expect((await loadedCatalog()).digest, "the worker returned the marked cached samples").toBe(stored.marked);
  await expect(page.locator("canvas")).toBeVisible();
  expect(await page.evaluate(() => window.soundWorkers.find((worker) => worker.kick !== undefined)?.kick)).toBe(markedKick);
});
