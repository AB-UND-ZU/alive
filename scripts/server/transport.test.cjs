const { test } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { mkdtemp, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const path = require("node:path");
const WebSocket = require("ws");
const { buildEngine } = require("./build.cjs");
const { createGameServer } = require("./transport.cjs");

const connect = (server, join) => {
  const socket = new WebSocket("ws://127.0.0.1:" + server.address.port);
  const closed = once(socket, "close").then(([code]) => code);
  const send = (data) => socket.send(JSON.stringify(data));
  socket.once("open", () => send(join));
  const receive = (key) =>
    new Promise((resolve) => {
      const read = (bytes) => {
        const data = JSON.parse(bytes);
        if (data[key] === undefined) return;
        socket.off("message", read);
        resolve(data);
      };
      socket.on("message", read);
    });
  return { closed, send, receive };
};

test("a socket owns one view, can resume after inactivity and survives a server restart", { timeout: 60000 }, async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), "alive-transport-"));
  let server;
  t.after(async () => {
    await server?.close();
    await rm(directory, { recursive: true, force: true });
  });
  const outfile = path.join(directory, "engine.cjs");
  await buildEngine(outfile);
  const engine = require(outfile);
  const join = engine.buildVersion;
  const players = [];
  const left = Promise.withResolvers();
  const start = () => createGameServer({
    engine,
    file: path.join(directory, "server.save"),
    onPlayer: ({ id, username }) => players.push([id, username]),
    onLeave: ({ id }) => left.resolve(id),
  });
  server = await start();
  assert.equal(server.simulation.nextEvent(), Infinity);
  assert.equal(await connect(server, { join: "obsolete" }).closed, 1008);
  const first = connect(server, { join, username: "Ada" });
  const [{ welcome: id, token }, { reset, cells }] = await Promise.all([
    first.receive("welcome"), first.receive("reset"),
  ]);
  assert.ok(cells.tiles.length);
  assert.deepEqual(players, [[id, "Ada"]]);
  const claim = { id, token };
  const second = connect(server, { join, claim });
  const next = await second.receive("reset");
  assert.equal(await first.closed, 1008);
  assert.equal(next.reset.player, reset.player);
  assert.notEqual(next.reset.view, reset.view);
  second.send({ ping: 3 });
  const pong = await second.receive("pong");
  assert.equal(pong.pong, 3);
  assert.ok(pong.t >= next.t);
  assert.equal(pong.view, next.reset.view);
  second.send({ view: reset.view, seq: 0, move: "right" });
  assert.deepEqual((await second.receive("reject")).reject, [0]);
  second.send({ view: next.reset.view, seq: 1, move: "right" });
  const moved = await second.receive("ok");
  assert.deepEqual(moved.ok, [1]);
  assert.equal(await second.closed, 1006);
  assert.equal(await left.promise, id);
  assert.equal(server.simulation.nextEvent(), Infinity);
  await server.close();
  server = undefined;
  server = await start();
  const resumed = connect(server, { join, claim });
  const restored = await resumed.receive("reset");
  assert.equal(restored.reset.player, reset.player);
  assert.ok(restored.t >= moved.t);
  assert.deepEqual(players.at(-1), [id, "Ada"]);
});
