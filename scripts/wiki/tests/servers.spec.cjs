const { resolveSprite } = require("../../../src/game/assets/spriteIds");
const { test, expect } = require("./fixtures.cjs");
const { mkdtemp, rm, realpath, writeFile } = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { buildServer } = require("../../server/build.cjs");
const { createGameServer } = require("../../server/transport.cjs");
const { useFastAudio } = require("../fast-audio.cjs");
const traceRetry = process.env.ALIVE_RETRY_TRACE === "1";
const trackConnections = (page, port) => page.addInitScript(({ port, trace }) => {
  // Keep only welcome IDs and apply counts on the page. Sending every full
  // and delta through DevTools can delay a second renderer on small hosts.
  const NativeSocket = window.WebSocket;
  if (trace && window === window.top) {
    window.retrySubmits = [];
    window.serverLongTasks = [];
    new PerformanceObserver((list) => {
      for (const { startTime, duration } of list.getEntries()) {
        window.serverLongTasks.push({ at: performance.timeOrigin + startTime, duration });
        if (window.serverLongTasks.length > 128) window.serverLongTasks.shift();
      }
    }).observe({ type: "longtask", buffered: true });
    window.addEventListener("submit", () => {
      window.retrySubmits.push(performance.timeOrigin + performance.now());
      if (window.retrySubmits.length > 8) window.retrySubmits.shift();
    }, true);
  }
  window.WebSocket = class extends NativeSocket {
    constructor(...args) {
      super(...args);
      if (new URL(this.url).port !== port) return;
      const connections = (window.top.serverConnections ||= []);
      const now = () => performance.timeOrigin + performance.now();
      const entry = { states: 0, socketAt: now(), slot: new URLSearchParams(location.search).get("client") };
      connections.push(entry);
      if (connections.length > 16) connections.shift();
      const note = (kind, fields) => {
        if (!trace) return;
        const events = (entry.events ||= []);
        events.push({ kind, at: now(), ...fields });
        if (events.length > 96) events.shift();
      };
      if (trace) {
        this.addEventListener("open", () => note("open"));
        const close = this.close.bind(this);
        this.close = (code, reason) => {
          note("close-request", { code, reason });
          return close(code, reason);
        };
      }
      this.addEventListener("message", ({ data }) => {
        if (typeof data !== "string") return;
        if (data.startsWith('{"v":2,"type":"delta"')) {
          entry.deltas = (entry.deltas || 0) + 1;
          entry.receivedAt = now();
          if (trace) {
            const { view, rev, base, tick } = JSON.parse(`${data.slice(0, data.indexOf(',"data":'))}}`);
            note("delta", { view, rev, base, tick });
          }
        } else if (data.startsWith('{"v":2,"type":"welcome"')) {
          const { id, conn } = JSON.parse(data);
          entry.id = id;
          note("welcome", { conn });
        } else if (data.startsWith('{"v":2,"type":"reset"')) {
          const { view, actor, realm, reason } = JSON.parse(data);
          entry.view = { view, actor, realm, reason };
          entry.resets = (entry.resets || 0) + 1;
          note("reset", entry.view);
        } else if (trace && data.startsWith('{"v":2,"type":"fullPart"')) {
          const { view, part, parts, tick } = JSON.parse(`${data.slice(0, data.indexOf(',"data":'))}}`);
          if (part === 0 || part === parts - 1) note("fullPart", { view, rev: 0, part, parts, tick });
        } else if (trace && data.startsWith('{"v":2,"type":"error"')) {
          note("server-error", { code: JSON.parse(data).code });
        } else if (data.startsWith('{"v":2,"type":"outcome"')) {
          const { seq, status, reason } = JSON.parse(data);
          if (entry.lastAction?.seq === seq) entry.lastAction.outcome = { status, reason };
          if (trace && entry.pause === seq) note("pause-outcome", { seq, status, reason });
        } else if (data.startsWith('{"v":2,"type":"mapPart"')) {
          const { view, mapRev } = JSON.parse(data);
          entry.map = { view, rev: mapRev };
          note("mapPart", { view, rev: mapRev });
        }
      });
      this.addEventListener("close", ({ code, reason }) => {
        entry.closed = true;
        entry.closeCode = code;
        note("close", { code, reason });
      });
      const send = this.send.bind(this);
      this.send = (data) => {
        send(data);
        if (typeof data === "string" && data.startsWith('{"v":2,"type":"resync"'))
          entry.resyncs = (entry.resyncs || 0) + 1;
        if (typeof data === "string" && data.startsWith('{"v":2,"type":"cmd"')) {
          const { seq, verb } = JSON.parse(data);
          if (["map", "gear", "chat", "close", "interact"].includes(verb.kind))
            entry.lastAction = { seq, kind: verb.kind };
          if (verb.kind === "map") note("map-command", { seq });
          if (trace && verb.kind === "pause") {
            entry.pause = seq;
            note("pause", { seq, paused: verb.paused });
          }
        }
        if (typeof data === "string" && data.startsWith('{"v":2,"type":"applied"')) {
          if (!entry.states++) entry.appliedAt = now();
          entry.lastAppliedAt = now();
          const current = entry.view;
          if (current && !current.appliedAt && JSON.parse(data).view === current.view)
            current.appliedAt = now();
          if (trace) {
            const { view, rev } = JSON.parse(data);
            note("applied", { view, rev });
          }
        }
      };
    }
  };
}, { port: String(port), trace: traceRetry });
const readConnections = (page) => page.evaluate(() => (window.serverConnections || []).filter(({ id }) => id));
const focusGame = async (target, position) => {
  const resume = target.locator("#pause-resume");
  const start = target.locator("#resume");
  if (await resume.isVisible()) await resume.click();
  else if (await start.isVisible()) await start.click();
  await target.locator("canvas").click({ position });
};
const read = (page) =>
  page.evaluate(() => {
    const element = document.querySelector(
      ".TerminalBrowserPreview, .Terminal"
    );
    if (!element) return null;
    let fiber =
      element[
        Object.keys(element).find((key) => key.startsWith("__reactFiber"))
      ];
    while (fiber && !fiber.memoizedProps?.value?.ecs) fiber = fiber.return;
    const context = fiber?.memoizedProps.value;
    const world = context?.ecs;
    const network = !!world?.metadata.network;
    const hero = network
      ? world.getEntityById(world.metadata.localPlayerId)
      : world?.getEntity(["PLAYER"]);
    const popup = world?.getEntityById(hero?.PLAYER.popup);
    const dialog = popup?.POPUP.active ? popup.POPUP.tabs[popup.POPUP.horizontalIndex] : null;
    return {
      target: world?.getEntityById(hero?.ACTIONABLE.popup)?.IDENTIFIABLE?.name,
      interactTarget: world?.getEntityById(hero?.PLAYER.interact?.active)?.IDENTIFIABLE?.name,
      serverAddress: popup?.POPUP.server?.address,
      network,
      actorId: hero && world.getEntityId(hero),
      level: world?.metadata.gameEntity.LEVEL.name,
      position: hero?.POSITION,
      paused: context?.paused,
      initial: context?.initial,
      suspended: context?.suspended,
      status: context?.serverStatus,
      visible: document.visibilityState,
      focused: document.hasFocus(),
      resume: !!document.querySelector("#pause-resume"),
      dialog,
      hasMap: !!hero?.EQUIPPABLE?.map,
      mapGlyphs: dialog === "map" ? world.getEntities(["PARTICLE", "SPRITE"]).filter((particle) =>
        world.getEntityId(particle) < 0 && /[▀▐▄▌]/.test(particle.SPRITE.definition ?? "")).length : 0,
    };
  });

let directory, server, engine;
const stateLimits = [];
const retryServerEvents = [];
const noteServer = (event) => {
  retryServerEvents.push(event);
  if (retryServerEvents.length > 512) retryServerEvents.shift();
};
test.beforeAll(async () => {
  directory = await realpath(
    await mkdtemp(path.join(os.tmpdir(), "alive-wiki-servers-"))
  );
  const outfile = path.join(directory, "engine.cjs");
  await buildServer({
    stdin: {
      contents: `export { createHost } from "./src/engine/network/host";
        export { encodeWireState } from "./src/engine/network/codec";
        export { parseClientMessage } from "./src/engine/network/protocol";
        export { createCommandLedger } from "./src/engine/network/commandLedger";
        export { createBudget } from "./src/engine/network/commandSession";
        export { getKeyFromIndex } from "./src/components/Keyboard";
        export { moveEntity } from "./src/engine/systems/map";
        export { createPopup, openPopup } from "./src/engine/systems/popup";
        export { createText } from "./src/game/assets/ui";
        export { giveItems } from "./src/testing/harness";`,
      resolveDir: path.resolve(__dirname, "../../.."),
      loader: "ts",
    },
    outfile,
    // Keep jsfxr in its native CommonJS module, outside Playwright's strict transform.
    alias: { jsfxr: require.resolve("jsfxr") },
    external: [require.resolve("jsfxr")],
  });
  engine = require(outfile);
  server = await createGameServer({
    engine,
    transient: true,
    profile: traceRetry ? (event) => {
      if (event.kind === "ack" || event.kind === "sent" && (event.type === "delta" ||
          event.type === "fullPart" && (event.part === 0 || event.part === event.parts - 1))) noteServer(event);
    } : undefined,
    observe(event) {
      if (event.kind === "state-limit" || event.kind === "state-stall") {
        if (traceRetry) noteServer({ ...event, at: performance.now() });
        stateLimits.push(event);
        if (stateLimits.length > 12) stateLimits.shift();
      }
    },
  });
});
test.afterAll(async () => {
  await server?.close();
  if (directory) await rm(directory, { recursive: true, force: true });
});

const connectPair = async (page) => {
  await trackConnections(page, server.address.port);
  await page.goto("/game-design/clients/multiplayer.html");
  await expect(
    page.getByRole("heading", { name: "Multiplayer", exact: true })
  ).toBeVisible();
  await expect(
    page
      .locator(".NavGroup")
      .filter({ hasText: "[CLIENTS]" })
      .getByRole("link", { name: "Multiplayer", exact: true })
  ).toBeVisible();
  await page
    .getByRole("textbox", { name: "Server URL" })
    .fill(`127.0.0.1:${server.address.port}`);
  await page.getByRole("textbox", { name: "Player 1 username" }).fill("Alice");
  await page.getByRole("textbox", { name: "Player 2 username" }).fill("Bob");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "connected" })
  ).toHaveCount(2, { timeout: 15000 });
};

const movePair = async (page, expectedIds) => {
  const ids = [];
  for (let index = 0; index < 2; index++) {
    const frame = page.frameLocator(`iframe[title="Player ${index + 1} game"]`);
    const playerId = await frame.locator("body").evaluate(
      (_, slot) =>
        Object.keys(localStorage)
          .filter((key) =>
            key.startsWith(`alive.wiki.client.${slot}:alive.server:`)
          )
          .map((key) => JSON.parse(localStorage.getItem(key)))
          .find((claim) => claim.id)?.id,
      index + 1
    );
    ids.push(playerId);
    const world = server.simulation.worldFor(playerId);
    const actor = world.getEntityById(server.simulation.actorId(playerId));
    const before = { ...actor.POSITION };
    await focusGame(frame, { x: 30, y: 30 });
    const scrollY = await page.evaluate(() => window.scrollY);
    await frame.locator("body").press("ArrowRight");
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
    await expect.poll(() => actor.POSITION).not.toEqual(before);
  }
  expect(ids.sort()).toEqual(expectedIds);
};

const pairIds = async (page) => {
  const connections = await readConnections(page);
  expect(connections).toHaveLength(2);
  expect(connections[0].id).not.toBe(connections[1].id);
  return connections.map(({ id }) => id).sort();
};

test("Multiplayer preserves both applied, playable seats on explicit Retry", async ({ page }, testInfo) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await connectPair(page);
  const ids = await pairIds(page);
  const actors = ids.map((id) => server.simulation.actorId(id));
  await expect.poll(async () => (await readConnections(page)).every(({ states }) => states > 0)).toBe(true);
  const preClick = await page.evaluate(() => performance.timeOrigin + performance.now());
  try {
    await page.getByRole("button", { name: "Connect", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "connected" })).toHaveCount(2, { timeout: 15000 });
    await expect.poll(async () => {
      const connections = await readConnections(page);
      return connections.filter(({ appliedAt, closed }) => appliedAt > preClick && !closed).map(({ id }) => id).sort();
    }).toEqual(ids);
    await expect.poll(async () => (await readConnections(page))
      .filter(({ socketAt }) => socketAt > preClick).map(({ slot }) => slot).sort()).toEqual(["1", "2"]);
    expect(ids.map((id) => server.simulation.actorId(id))).toEqual(actors);
    await movePair(page, ids);
    expect(errors).toEqual([]);
  } finally {
    if (traceRetry) {
      const browser = await page.evaluate(() => ({
        submits: window.retrySubmits,
        connections: (window.serverConnections || []).map(({ id: _id, ...entry }) => entry),
      }));
      await writeFile(testInfo.outputPath("retry-timeline.json"), JSON.stringify({
        preClick, browser, serverTimeOrigin: performance.timeOrigin, server: retryServerEvents, errors,
      }, null, 2));
    }
  }
});

test("Multiplayer connects two independently playable clients with live replicas and local pause", async ({ page }, testInfo) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await connectPair(page);
  await movePair(page, await pairIds(page));
  const firstFrame = page.frameLocator('iframe[title="Player 1 game"]');
  await focusGame(firstFrame, { x: 30, y: 30 });
  await firstFrame.locator("body").press("Escape");
  await expect(firstFrame.locator("#pause-resume")).toBeVisible();
  await expect(firstFrame.locator("#pause-menu")).toBeVisible();
  await expect(firstFrame.locator("#pause-save")).toBeVisible();
  const buttons = await firstFrame
    .locator(".PauseButton")
    .evaluateAll((buttons) => buttons.map((button) => button.id));
  expect(buttons).toEqual(["pause-resume", "pause-menu", "pause-save"]);
  await page.screenshot({
    path: testInfo.outputPath("pause-desktop.png"),
    fullPage: true,
  });
  await firstFrame.locator("#pause-save").click();
  await expect(firstFrame.locator("#pause-resume")).toBeVisible();
  await firstFrame.locator("#pause-resume").click();
  await expect(firstFrame.locator("#pause-resume")).toHaveCount(0);
  await page.screenshot({
    path: testInfo.outputPath("servers-desktop.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
    )
    .toBe(false);
  await page.screenshot({
    path: testInfo.outputPath("servers-mobile.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  const counts = new Map((await readConnections(page)).filter(({ closed }) => !closed)
    .map(({ id, states }) => [id, states]));
  await expect
    .poll(async () => {
      const current = (await readConnections(page)).filter(({ closed }) => !closed);
      return current.length === 2 && current.every(({ id, states }) => states > (counts.get(id) ?? 0) + 1);
    })
    .toBe(true);
  expect(errors).toEqual([]);
});

test("Multiplayer reports an unreachable host and accepts another address", async ({
  page,
}, testInfo) => {
  await page.goto("/game-design/clients/multiplayer.html");
  await page.getByRole("textbox", { name: "Server URL" }).fill("127.0.0.1:1");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Connection failed");
  await expect(page.locator(".ServerGames iframe")).toHaveCount(0);
  await page
    .getByRole("textbox", { name: "Server URL" })
    .fill(`127.0.0.1:${server.address.port}`);
  await page.getByRole("textbox", { name: "Server URL" }).press("Enter");
  await expect(
    page.getByRole("status").filter({ hasText: "connected" })
  ).toHaveCount(2, { timeout: 15000 });
  await expect(page.getByRole("alert")).toHaveCount(0);
  const players = [];
  for (let index = 0; index < 2; index++) {
    const frame = page.frameLocator(`iframe[title="Player ${index + 1} game"]`);
    const id = await frame.locator("body").evaluate(
      (_, slot) =>
        Object.keys(localStorage)
          .filter((key) =>
            key.startsWith(`alive.wiki.client.${slot}:alive.server:`)
          )
          .map((key) => JSON.parse(localStorage.getItem(key)))
          .find((claim) => claim.id)?.id,
      index + 1
    );
    const world = server.simulation.worldFor(id);
    const actor = world.getEntityById(server.simulation.actorId(id));
    players.push(actor);
    expect(actor.PLAYER.naming).toBe(true);
    if (index === 0) {
      await page.screenshot({
        path: testInfo.outputPath("username-desktop.png"),
        fullPage: true,
      });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({
        path: testInfo.outputPath("username-mobile.png"),
        fullPage: true,
      });
      await page.setViewportSize({ width: 1440, height: 1000 });
    }
    await focusGame(frame, { x: 30, y: 30 });
    await frame
      .locator("body")
      .pressSequentially(index ? "Evan" : "Dora", { delay: 40 });
    await frame.locator("body").press("Enter");
    await expect.poll(() => actor.PLAYER.naming).toBe(false);
  }
  const frame = page.frameLocator('iframe[title="Player 1 game"]');
  await focusGame(frame, { x: 30, y: 30 });
  await frame.locator("body").press("c");
  await expect.poll(() => !!players[0].PLAYER.popup).toBe(true);
  await expect(frame.locator("#keyboard")).toBeVisible();
  await frame.locator("body").pressSequentially("hello", { delay: 40 });
  await frame.locator("body").press("Enter");
  await expect
    .poll(() =>
      players[0].TOOLTIP.dialogs[0]
        ?.slice(1, -1)
        .map((sprite) => sprite.layers[sprite.layers.length - 1]?.char || "")
        .join("")
    )
    .toBe("Dora: hello");
  await expect(frame.locator("#keyboard")).toHaveCount(0);
  await page.screenshot({
    path: testInfo.outputPath("chat-desktop.png"),
    fullPage: true,
  });
  await expect
    .poll(() => players[0].TOOLTIP.dialogs.length, { timeout: 5000 })
    .toBe(0);
});

test("Server documents native startup, shared rules and server-owned saves", async ({
  page,
}, testInfo) => {
  await page.goto("/game-design/clients/server.html");
  await expect(
    page.getByRole("heading", { name: "Server", exact: true })
  ).toBeVisible();
  const content = page.locator("main");
  await expect(content).toContainText("npm run server");
  await expect(content).toContainText("PORT=0 npm run server -- --transient");
  await expect(content).toContainText("~/.alive/server.save");
  await expect(content).toContainText("ALIVE_SERVER_SAVE");
  await expect(
    content.getByRole("link", { name: "Multiplayer", exact: true })
  ).toHaveAttribute("href", /clients\/multiplayer.html$/);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
      )
      .toBe(false);
    await page.screenshot({
      path: testInfo.outputPath(`server-${width}.png`),
      fullPage: true,
    });
  }
});

test("server admins receive private player lists and complete usernames before granting commands", async ({
  page,
}, testInfo) => {
  const {
    createCredential,
    createPersistence,
  } = require("../../server/persistence.cjs");
  const credential = createCredential();
  const host = engine.createHost();
  host.join(credential.id);
  const file = path.join(directory, "admin.save");
  await createPersistence(file).save({
    accounts: [{ id: credential.id, hash: credential.hash, username: "Admin" }],
    world: host.save(),
  });
  const managed = await createGameServer({
    engine,
    file,
    adminIds: [credential.id],
  });
  try {
    const address = `ws://127.0.0.1:${managed.address.port}/`;
    await page.goto("/game-design/clients/multiplayer.html");
    await page.evaluate(
      ({ address, id, token }) =>
        localStorage.setItem(
          `alive.wiki.client.1:alive.server:${address}`,
          JSON.stringify({ id, token })
        ),
      { address, id: credential.id, token: credential.token }
    );
    await page.getByRole("textbox", { name: "Server URL" }).fill(address);
    await page
      .getByRole("textbox", { name: "Player 2 username" })
      .fill("Friend");
    await page.getByRole("button", { name: "Connect", exact: true }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "connected" })
    ).toHaveCount(2, { timeout: 15000 });
    const world = managed.simulation.worldFor(credential.id);
    const hero = world.getEntityById(managed.simulation.actorId(credential.id));
    const friend = () =>
      world
        .getEntities(["PLAYER"])
        .find((actor) => actor.PLAYER.username === "Friend");
    const frame = page.frameLocator('iframe[title="Player 1 game"]');
    const prompt = () => {
      const popup = world.getEntityById(hero.PLAYER.popup)?.POPUP;
      return popup?.selections[popup.horizontalIndex]
        ?.map(engine.getKeyFromIndex)
        .join("");
    };
    await focusGame(frame, { x: 30, y: 30 });
    await frame.locator("body").press("/");
    await expect.poll(prompt).toBe("/");
    await expect(frame.locator("#keyboard")).toBeVisible();
    await frame
      .locator("body")
      .pressSequentially("server players", { delay: 40 });
    await expect
      .poll(() => ({ prompt: prompt(), admin: hero.PLAYER.admin }))
      .toEqual({ prompt: "/server players", admin: true });
    await frame.locator("body").press("Enter");
    await expect
      .poll(() => ({
        output: hero.PLAYER.popup === hero.PLAYER.interface.server,
        prompt: prompt(),
      }))
      .toEqual({ output: true, prompt: "" });
    expect(friend().PLAYER.popup).toBeUndefined();
    await expect(frame.locator("#keyboard")).toHaveCount(0);
    await page.screenshot({
      path: testInfo.outputPath("admin-desktop.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: testInfo.outputPath("admin-mobile.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await frame.locator("body").press("Escape");
    await expect.poll(() => hero.PLAYER.popup).toBeUndefined();
    await frame.locator("body").press("/");
    await expect.poll(prompt).toBe("/");
    await expect(frame.locator("#keyboard")).toBeVisible();
    await frame
      .locator("body")
      .pressSequentially("server admin Fr", { delay: 40 });
    await expect.poll(prompt).toBe("/server admin Fr");
    await frame.locator("body").press("Tab");
    await expect.poll(prompt).toBe("/server admin Friend ");
    await frame.locator("body").pressSequentially("on", { delay: 40 });
    await frame.locator("body").press("Enter");
    await expect.poll(() => friend().PLAYER.admin).toBe(true);
  } finally {
    await managed.close();
  }
});

test("the native menu portal erases credentials and leaves its old character on the server", async ({
  page,
}, testInfo) => {
  const errors = [];
  const identities = async () => (await readConnections(page)).map(({ id }) => id).filter(Boolean);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const paste = async (text) => {
    await page.evaluate(async (value) => {
      await navigator.clipboard.writeText(value);
      window.pasteComplete = new Promise((resolve) =>
        document.addEventListener("paste", () => queueMicrotask(resolve), {
          once: true,
        })
      );
    }, text);
    await page.keyboard.press("ControlOrMeta+V");
    await page.evaluate(() => window.pasteComplete);
  };
  page.on("pageerror", (error) => errors.push(error.message));
  await trackConnections(page, server.address.port);
  await page.goto("/preview.html?test#game/menu");
  await expect
    .poll(() => page.evaluate(() => typeof window.aliveChat))
    .toBe("function");
  await page.locator("#resume").click();
  await page.evaluate(() => window.aliveChat("/tp 7,26"));
  await expect.poll(async () => (await read(page))?.target).toBe("server_portal");
  await page.locator("body").press("Enter");
  await expect(page.locator("#keyboard")).toHaveCount(0);
  await page.locator("#right").click();
  await expect(page.locator("#keyboard")).toBeVisible();
  await paste(`127.0.0.1:${server.address.port}`);
  await page.locator("body").press("Enter");
  await expect.poll(async () => (await read(page))?.serverAddress).toBeTruthy();
  await page.screenshot({ path: testInfo.outputPath("native-username.png") });
  await paste("Clara");
  await page.locator("body").press("Enter");
  await page.screenshot({ path: testInfo.outputPath("native-connecting.png") });
  await expect.poll(async () => (await identities()).length).toBe(1);
  const [id] = await identities();
  await expect(page.locator("#keyboard")).toHaveCount(0, { timeout: 15000 });
  expect(
    server.simulation
      .worldFor(id)
      .getEntityById(server.simulation.actorId(id)).PLAYER.username
  ).toBe("Clara");
  await page.locator("body").press("Escape");
  await expect(page.locator("#pause-menu")).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("native-server-pause.png"),
  });
  await page.locator("#pause-resume").click();
  const world = server.simulation.worldFor(id);
  const hero = world.getEntityById(server.simulation.actorId(id));
  const portal = world
    .getEntities(["IDENTIFIABLE", "POPUP"])
    .find((entity) => entity.IDENTIFIABLE.name === "server_portal");
  engine.moveEntity(world, hero, { x: portal.POSITION.x - 1, y: portal.POSITION.y });
  await expect
    .poll(() => hero.ACTIONABLE.popup)
    .toBe(world.getEntityId(portal));
  await expect
    .poll(async () => (await read(page))?.interactTarget)
    .toBe("server_portal");
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      )
  );
  await page.locator("body").press("Enter");
  await expect
    .poll(() => world.getEntityById(hero.PLAYER.popup)?.POPUP.tabs)
    .toEqual(["server"]);
  await expect(page.locator("#left")).toBeVisible();
  await expect.poll(() => {
    const popup = world.getEntityById(hero.PLAYER.popup);
    const particles = popup?.SEQUENCABLE.states.popup?.particles;
    return Array.from("Connected", (_, i) =>
      resolveSprite(
        world.getEntityById(particles?.[`popup-content-0-${i}`])?.SPRITE
      )?.layers.at(-1)?.char
    ).join("");
  }).toBe("Connected");
  await page.screenshot({ path: testInfo.outputPath("native-connected.png") });
  await page.locator("#left").click();
  await expect.poll(() => hero.PLAYER.connected).toBe(false);
  await expect(page.locator(".Paused")).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => typeof window.aliveChat))
    .toBe("function");
  await page.evaluate(() => window.aliveChat("/tp 7,26"));
  await expect.poll(async () => (await read(page))?.target).toBe("server_portal");
  await page.locator("body").press("Enter");
  await expect(page.locator("#keyboard")).toHaveCount(0);
  await page.locator("#left").click();
  await expect
    .poll(() =>
      page.evaluate(
        () => JSON.parse(localStorage.getItem("alive.servers") || "[]").length
      )
    )
    .toBe(0);
  expect(
    await page.evaluate(
      (port) => localStorage.getItem(`alive.server:ws://127.0.0.1:${port}/`),
      server.address.port
    )
  ).toBeNull();
  await page.locator("#right").click();
  await expect(page.locator("#keyboard")).toBeVisible();
  await paste(`127.0.0.1:${server.address.port}`);
  await page.locator("body").press("Enter");
  await expect.poll(async () => (await read(page))?.serverAddress).toBeTruthy();
  await paste("ClaraNew");
  await page.locator("body").press("Enter");
  await page.screenshot({ path: testInfo.outputPath("native-return.png") });
  await expect.poll(async () => (await identities()).length).toBe(2);
  expect((await identities())[1]).not.toBe(id);
  expect(hero.PLAYER.username).toBe("Clara");
  expect(hero.PLAYER.connected).toBe(false);
  expect(errors).toEqual([]);
});

test("multiplayer popup hit areas follow rendered content, dragging and dialog buttons", async ({
  page,
}, testInfo) => {
  await page.goto("/game-design/clients/multiplayer.html");
  await page
    .getByRole("textbox", { name: "Server URL" })
    .fill(`127.0.0.1:${server.address.port}`);
  await page
    .getByRole("textbox", { name: "Player 1 username" })
    .fill("Clicker");
  await page
    .getByRole("textbox", { name: "Player 2 username" })
    .fill("Watcher");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "connected" })
  ).toHaveCount(2, { timeout: 15000 });
  const frame = page.frameLocator('iframe[title="Player 1 game"]');
  await focusGame(frame, { x: 100, y: 100 });
  const world = server.simulation.world;
  const hero = world
    .getEntities(["PLAYER"])
    .find((actor) => actor.PLAYER.username === "Clicker");
  const other = world
    .getEntities(["PLAYER"])
    .find((actor) => actor.PLAYER.username === "Watcher");
  engine.giveItems(world, hero, [{ stackable: "coin", amount: 100 }]);
  const source = world
    .getEntities(["IDENTIFIABLE", "POPUP"])
    .find((entity) => entity.IDENTIFIABLE.name === "server_portal");
  engine.moveEntity(world, source, {
    x: hero.POSITION.x + 1,
    y: hero.POSITION.y,
  });
  engine.createPopup(world, source, {
    tabs: ["buy", "info"],
    deals: Array.from({ length: 40 }, () => ({
      item: { consume: "potion", material: "wood", stat: "hp", amount: 1 },
      stock: 1,
      prices: [{ stackable: "coin", amount: 1 }],
    })),
    lines: [[], [engine.createText("Shared stock")]],
  });
  engine.openPopup(world, hero, source);
  const popup = () => world.getEntityById(hero.PLAYER.popup);
  const row = () => popup()?.POPUP.verticalIndezes[0];
  await expect(frame.locator("#scroll")).toBeVisible();
  await expect
    .poll(() =>
      frame
        .locator(".Controls")
        .evaluate((element) => element.style.getPropertyValue("--popup-height"))
    )
    .toBe("11");
  await expect
    .poll(() => popup()?.SEQUENCABLE.states.popup.args.contentClickable)
    .toBe(true);
  const bar = await frame.locator("#scroll").boundingBox();
  const cell = bar.height / 9;
  await page.mouse.move(bar.x + bar.width / 2, bar.y + 2 * cell);
  await page.mouse.down();
  await page.mouse.move(
    bar.x + bar.width / 2,
    bar.y + bar.height - 1.5 * cell,
    {
      steps: 12,
    }
  );
  await page.mouse.up();
  await expect.poll(row).toBe(39);
  const top = popup().SEQUENCABLE.states.popup.args.scrollIndex;
  await frame.locator("#content").click({ position: { x: 50, y: cell / 2 } });
  await expect.poll(row).toBe(top);
  await expect
    .poll(() => hero.ACTIONABLE.trade)
    .toBe(world.getEntityId(popup()));
  await frame.locator("#right").click();
  await expect.poll(() => source.POPUP.deals[top].stock).toBe(0);
  expect(other.PLAYER.popup).toBeUndefined();
  await page.screenshot({
    path: testInfo.outputPath("popup-hitareas-desktop.png"),
    fullPage: true,
  });
  await frame.locator("#tab-1").click();
  await expect.poll(() => popup()?.POPUP.horizontalIndex).toBe(1);
  await frame.locator("#close").click();
  await expect.poll(() => hero.PLAYER.popup).toBeUndefined();
  const gameUrl = await page
    .locator('iframe[title="Player 1 game"]')
    .getAttribute("src");
  await page.addInitScript(() => {
    window.addEventListener("message", (event) => {
      if (
        event.data?.type === "server-status" &&
        event.data.status === "connected"
      )
        window.serverReady = true;
    });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(gameUrl);
  await page.waitForFunction(() => window.serverReady);
  await focusGame(page, { x: 100, y: 100 });
  engine.openPopup(world, hero, source);
  await page.locator("#tab-0").click();
  await expect.poll(() => popup()?.POPUP.horizontalIndex).toBe(0);
  await expect(page.locator("#scroll")).toBeVisible();
  const mobileBar = await page.locator("#scroll").boundingBox();
  await page.locator("#scroll").click({
    position: {
      x: mobileBar.width / 2,
      y: mobileBar.height - (1.5 * mobileBar.height) / 9,
    },
  });
  await expect.poll(row).toBe(39);
  await page.screenshot({
    path: testInfo.outputPath("popup-hitareas-mobile.png"),
    fullPage: true,
  });
  await page.locator("#close").click();
  await expect.poll(() => hero.PLAYER.popup).toBeUndefined();
});

test("isolated renderers share one server with owned controls, dialogs and reconnects", async ({
  browser,
  baseURL,
}, testInfo) => {
  test.setTimeout(120000);
  const contexts = [];
  const clients = [];
  const errors = [];
  const capture = (page, name) => page.screenshot({ path: testInfo.outputPath(name) });
  const ready = async ({ page, id }, level, timeout) => {
    await expect.poll(async () => {
      const state = await read(page);
      const active = (await readConnections(page)).findLast(({ closed }) => !closed);
      const view = active?.view;
      const actorId = server.simulation.actorId(id);
      return state?.status === "connected" && !state.suspended && state.visible === "visible" &&
        state.focused && state.level === level && state.actorId === actorId && active?.id === id &&
        view?.realm === level && view.actor === actorId && !!view.appliedAt;
    }, { timeout }).toBe(true);
  };
  const resume = async (page) => {
    const button = page.locator("#pause-resume");
    if (await button.isVisible()) await button.click();
    else if ((await read(page)).paused) await page.keyboard.press(" ");
  };
  const pause = async (page) => {
    if (!(await read(page)).paused) await page.keyboard.press("Escape");
    await expect.poll(async () => (await read(page))?.paused).toBe(true);
  };
  try {
    for (const renderer of ["three-js", "html", "terminal"]) {
      const context = await browser.newContext({
        viewport: { width: 900, height: 800 },
      });
      contexts.push(context);
      await useFastAudio(context);
      const page = await context.newPage();
      page.on("pageerror", (error) =>
        errors.push(`${renderer}: ${error.message}`)
      );
      const client = { page, renderer };
      clients.push(client);
      await trackConnections(page, server.address.port);
      const folder = renderer === "three-js" ? "/" : `/${renderer}/`;
      await page.goto(
        new URL(
          `${folder}preview.html?server=127.0.0.1:${server.address.port}&username=Renderer${clients.length}#servers`,
          baseURL
        ).href
      );
      await expect
        .poll(async () => (await read(page))?.network, { timeout: 20000 })
        .toBe(true);
      await expect.poll(async () => (await readConnections(page))[0]?.id).toBeTruthy();
      client.id = (await readConnections(page))[0].id;
      await page.bringToFront();
      await ready(client, "LEVEL_MENU", 5000);
      await resume(page);
      await expect.poll(async () => (await read(page))?.paused).toBe(false);
      await capture(page, `${renderer}-menu.png`);
      // Only the seat under test needs to draw continuously. All remain
      // attached and must apply the concurrent realm transfer while paused.
      await pause(page);
    }
    expect(new Set(clients.map((client) => client.id)).size).toBe(3);
    for (const client of clients) {
      const world = server.simulation.worldFor(client.id);
      const actor = world.getEntityById(server.simulation.actorId(client.id));
      world.metadata.warpPlayer(
        world.getEntityId(actor),
        "LEVEL_TUTORIAL",
        "rogue",
        actor.SPAWNABLE.hairColor,
        true
      );
    }
    for (const { page } of clients)
      await expect
        .poll(async () => (await read(page))?.level, { timeout: 20000 })
        .toBe("LEVEL_TUTORIAL");
    for (const [index, client] of clients.entries()) {
      const { page, id, renderer } = client;
      await page.bringToFront();
      await ready(client, "LEVEL_TUTORIAL", 5000);
      await resume(page);
      await expect.poll(async () => {
        const view = await read(page);
        return view?.actorId === server.simulation.actorId(id) && view?.paused === false;
      }).toBe(true);
      await page.keyboard.press("g");
      await expect.poll(async () => (await read(page))?.dialog).toBe("gear");
      const actor = server.simulation
        .worldFor(id)
        .getEntityById(server.simulation.actorId(id));
      expect(actor.PLAYER.popup).toBeTruthy();
      for (const other of clients.filter((client) => client.id !== id)) {
        const otherActor = server.simulation
          .worldFor(other.id)
          .getEntityById(server.simulation.actorId(other.id));
        expect(otherActor.PLAYER.popup).toBeFalsy();
      }
      await capture(page, `${renderer}-gear.png`);
      await page.keyboard.press("Escape");
      await expect.poll(async () => (await read(page))?.dialog).toBeNull();
      const before = { ...actor.POSITION };
      await page.keyboard.press("ArrowRight");
      await expect.poll(() => actor.POSITION).not.toEqual(before);
      await expect
        .poll(async () => (await read(page))?.position)
        .toEqual(actor.POSITION);
      await page.keyboard.press("c");
      await expect.poll(async () => (await read(page))?.dialog).toBe("chat");
      await page.keyboard.type(`hello ${index}`);
      await page.keyboard.press("Enter");
      await expect.poll(async () => (await read(page))?.dialog).toBeNull();
      engine.giveItems(server.simulation.worldFor(id), actor, [{ accessory: "map", material: "gold", amount: 1 }]);
      await expect.poll(async () => (await read(page))?.hasMap).toBe(true);
      await page.keyboard.press("m");
      await expect.poll(async () => (await read(page))?.dialog).toBe("map");
      await expect.poll(async () => (await read(page))?.mapGlyphs).toBeGreaterThan(30);
      const readMap = async () => (await readConnections(page)).findLast(({ closed }) => !closed)?.map;
      const map = await readMap();
      expect(map?.rev).toBeGreaterThan(0);
      await capture(page, `${renderer}-map.png`);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.keyboard.press("ArrowDown");
      await expect.poll(async () => (await readMap())?.rev).toBeGreaterThan(map.rev);
      expect((await readMap())?.view).toBe(map.view);
      await expect.poll(async () => (await read(page))?.mapGlyphs).toBeGreaterThan(30);
      await capture(page, `${renderer}-small.png`);
      await page.keyboard.press("Escape");
      await expect.poll(async () => (await read(page))?.dialog).toBeNull();
      await pause(page);
    }
    const returning = clients.at(-1);
    await returning.page.reload();
    await expect
      .poll(async () => (await read(returning.page))?.network, {
        timeout: 20000,
      })
      .toBe(true);
    expect(
      server.simulation
        .worldFor(returning.id)
        .getEntities(["PLAYER"])
        .filter((actor) => actor.PLAYER.accountId === returning.id)
    ).toHaveLength(1);
    expect((await readConnections(returning.page))[0]?.id).toBe(returning.id);
    expect(errors).toEqual([]);
  } catch (error) {
    for (const { page, renderer } of clients) {
      const state = await read(page).catch(() => null);
      const connections = (await readConnections(page).catch(() => [])).map(({ id, ...entry }) => entry);
      await writeFile(testInfo.outputPath(`${renderer}-network.json`),
        JSON.stringify({ state, connections, errors, stateLimits }, null, 2));
    }
    throw error;
  } finally {
    if (traceRetry) {
      const browser = {};
      for (const { page, renderer } of clients) {
        browser[renderer] = {
          connections: (await readConnections(page).catch(() => [])).map(({ id, ...entry }) => entry),
          longTasks: await page.evaluate(() => window.serverLongTasks).catch(() => []),
        };
      }
      await writeFile(testInfo.outputPath("renderer-timeline.json"),
        JSON.stringify({ browser, serverTimeOrigin: performance.timeOrigin, server: retryServerEvents }, null, 2));
    }
    for (const context of contexts) await context.close();
  }
});
