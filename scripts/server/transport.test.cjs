const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { mkdtemp, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const path = require("node:path");
const { buildServer } = require("./build.cjs");
const { createGameServer } = require("./transport.cjs");
const url = (server) => `ws://127.0.0.1:${server.address.port}`;
let directory, engine;
before(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "alive-transport-"));
  const outfile = path.join(directory, "engine.cjs");
  await buildServer({
    stdin: {
      contents: `export {createHost} from "./src/engine/network/host";
    export {parseClientMessage} from "./src/engine/network/protocol";
    export {createCommandLedger} from "./src/engine/network/commandLedger";
    export {createBudget} from "./src/engine/network/commandSession";
    export {encodeWireState} from "./src/engine/network/codec";
    export {createServerList} from "./src/engine/network/servers";
    export {getTerminalFrame} from "./src/renderers/terminal/screen"; export {connectTerminalServer,createServerStorage} from "./src/renderers/terminal/network";`,
      resolveDir: process.cwd(),
      loader: "ts",
    },
    outfile,
  });
  engine = require(outfile);
});
after(async () => {
  await rm(directory, { recursive: true, force: true });
});

test("erasing native credentials orphans the old character and re-adding creates a new one", async () => {
  const server = await createGameServer({
    engine,
    file: path.join(directory, "terminal.save"),
  });
  const storage = engine.createServerStorage(
    path.join(directory, "native/servers.json")
  );
  let connection;
  const join = (username) =>
    new Promise((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error("Native connection timed out")),
        5000
      );
      connection = engine.connectTerminalServer(url(server), {
        storage,
        username,
        onReady(world) {
          clearTimeout(timeout);
          resolve(world);
        },
      });
    });
  try {
    const first = await join("Native");
    for (let frame = 0; frame < 40; frame++) {
      connection.render(33);
      engine.getTerminalFrame(first, 80, 30);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const actorId = first.metadata.localPlayerId;
    connection.close();
    const bookmarks = engine.createServerList(storage);
    bookmarks.add(url(server));
    bookmarks.erase(url(server) + "/");
    assert.deepEqual(bookmarks.list(), []);
    bookmarks.add(url(server));
    const next = await join("AnotherName");
    assert.notEqual(next.metadata.localPlayerId, actorId);
    const hero = next.getEntityById(next.metadata.localPlayerId);
    assert.equal(hero.PLAYER.username, "AnotherName");
    const orphan = server.simulation.world.getEntityById(actorId);
    assert.equal(orphan.PLAYER.username, "Native");
    assert.equal(orphan.PLAYER.connected, false);
    connection.action({ kind: "gear" });
    for (let attempt = 0; attempt < 100 && !hero.PLAYER.popup; attempt++)
      await new Promise((resolve) => setTimeout(resolve, 20));
    assert.ok(hero.PLAYER.popup);
  } finally {
    connection?.close();
    await server.close();
  }
});

test("a duplicate username shows a wrapped error and keeps the native prompt usable", async () => {
  const server = await createGameServer({
    engine,
    file: path.join(directory, "invalid-name.save"),
  });
  let connection, existing;
  try {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Original username timed out")), 5000);
      existing = engine.connectTerminalServer(url(server), {
        username: "UsedName",
        storage: { getItem: () => null, setItem: () => {} },
        onReady() { clearTimeout(timeout); resolve(); },
      });
    });
    const world = await new Promise((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error("Username prompt timed out")),
        5000
      );
      connection = engine.connectTerminalServer(url(server), {
        username: "UsedName",
        storage: { getItem: () => null, setItem: () => {} },
        onReady(world) {
          clearTimeout(timeout);
          resolve(world);
        },
      });
    });
    const player = world.getEntityById(world.metadata.localPlayerId);
    assert.equal(player.PLAYER.naming, true);
    assert.ok(player.PLAYER.nameError);
    for (let i = 0; i < 40; i++) {
      connection.render(33);
      engine.getTerminalFrame(world, 80, 30);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const text = engine
      .getTerminalFrame(world, 80, 30)
      .map((row) => row.map((cell) => cell.char).join(""))
      .join("\n");
    assert.match(text, /Name already used/);
  } finally {
    existing?.close();
    connection?.close();
    await server.close();
  }
});
