const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { once, EventEmitter } = require("node:events");
const { mkdtemp, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const path = require("node:path");
const { WebSocket } = require("ws");
const { buildServer } = require("./build.cjs");
const { createGameServer } = require("./transport.cjs");

let directory, engine;
before(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "alive-wire-"));
  const outfile = path.join(directory, "engine.cjs");
  await buildServer({
    stdin: {
      contents: `export { createHost } from "./src/engine/network/host";
        export { encodeWireState, decodeWireState } from "./src/engine/network/codec";
        export { parseClientMessage } from "./src/engine/network/protocol";
        export { createCommandLedger } from "./src/engine/network/commandLedger";
        export { createBudget } from "./src/engine/network/commandSession";
        export { placeDrop } from "./src/features/items/helpers";
        export { moveEntity } from "./src/engine/systems/map";
        export { isWalkable } from "./src/engine/systems/movement";`,
      resolveDir: process.cwd(), loader: "ts",
    }, outfile,
  });
  engine = require(outfile);
});
after(async () => rm(directory, { recursive: true, force: true }));

async function open(server) {
  const socket = new WebSocket(`ws://127.0.0.1:${server.address.port}`);
  socket.on("error", () => {});
  const inbox = [];
  const arrivals = new EventEmitter();
  socket.on("message", (bytes) => {
    inbox.push(JSON.parse(bytes));
    arrivals.emit("frame");
  });
  const signal = () => AbortSignal.timeout(3000);
  await once(socket, "open", { signal: signal() });
  return {
    socket, inbox,
    send(message) { socket.send(JSON.stringify({ v: 2, ...message })); },
    async take(type, matches = () => true) {
      const deadline = signal();
      while (true) {
        const index = inbox.findIndex((entry) => entry.type === type && matches(entry));
        if (index >= 0) return inbox.splice(index, 1)[0];
        await once(arrivals, "frame", { signal: deadline });
      }
    },
    async delivered() {
      const pong = once(socket, "pong", { signal: signal() });
      socket.ping();
      await pong;
    },
  };
}

async function loadView(peer) {
  const reset = await peer.take("reset");
  const takePart = () => peer.take("fullPart", (part) => part.view === reset.view);
  const first = await takePart();
  const parts = [first];
  while (parts.length < first.parts) parts.push(await takePart());
  const json = parts.map(({ data }) => data).join("");
  assert.equal(Buffer.byteLength(json), first.bytes);
  const state = engine.decodeWireState(JSON.parse(json));
  assert.ok(state.snapshot.entities.some(([id]) => id === reset.actor));
  peer.send({ type: "applied", view: reset.view, rev: 0 });
  await peer.delivered();
  return { reset, state, bytes: first.bytes };
}

async function attach(server, username, claim) {
  const peer = await open(server);
  peer.send({ type: "join", ...(claim ? { claim } : { username }) });
  await peer.delivered();
  server.step();
  const welcome = await peer.take("welcome");
  assert.equal(welcome.v, 2);
  return { ...peer, welcome, ...await loadView(peer) };
}

test("v2 packs normal full views into fewer envelopes without splitting Unicode or exceeding the wire cap", async () => {
  const server = await createGameServer({ engine, manual: true, transient: true });
  try {
    const peer = await open(server);
    peer.send({ type: "join", username: "Packed" });
    await peer.delivered();
    server.step();
    const reset = await peer.take("reset");
    const first = await peer.take("fullPart");
    const parts = [first];
    while (parts.length < first.parts) parts.push(await peer.take("fullPart"));
    // Escaping takes some space, but typical menu data fits at least 40 KiB of
    // body per envelope, reducing the number of tasks the browser must handle.
    assert.ok(first.parts <= Math.ceil(first.bytes / (40 * 1024)),
      `${first.bytes} raw bytes required ${first.parts} envelopes`);
    assert.ok(parts.every((part) => Buffer.byteLength(JSON.stringify(part)) <= 65536));
    const json = parts.map(({ data }) => data).join("");
    assert.equal(Buffer.byteLength(json), first.bytes);
    assert.ok(!json.includes("\uFFFD"));
    assert.ok(engine.decodeWireState(JSON.parse(json)).snapshot.entities.some(([id]) => id === reset.actor));
  } finally { await server.close(); }
});

const stageLane = (server, peer, cells = 4) => {
  const world = server.simulation.world;
  const actor = world.getEntityById(peer.reset.actor);
  const size = world.metadata.gameEntity.LEVEL.size;
  for (let x = 1; x < size - cells; x++)
    for (let y = 0; y < size; y++) {
      if (!Array.from({ length: cells }, (_, dx) => engine.isWalkable(world, { x: x + dx, y }, actor)).every(Boolean)) continue;
      engine.moveEntity(world, actor, { x, y });
      const { REFERENCE: ref } = world.getEntityById(actor.MOVABLE.reference);
      ref.delta = ref.tick;
      ref.suspended = true;
      return { world, actor, x, y };
    }
  assert.fail("No clear fixture lane");
};

const axes = (peer, seq, mode, axesEpoch = peer.reset.axesEpoch, scope = peer.reset.scope) =>
  peer.send({ type: "cmd", scope, seq, verb: { kind: "axes", mode, axesEpoch,
    dirs: mode === "neutral" ? [] : ["right"] } });

test("v2 orders a fresh input behind an earlier resume at the same host boundary", async () => {
  let now = 0;
  const server = await createGameServer({ engine, manual: true, transient: true, clock: () => now });
  try {
    const peer = await attach(server, "Resume");
    for (let i = 0; i < 10; i++) server.step(now += 34);
    const { actor, x, y } = stageLane(server, peer);
    const pause = (seq, paused) => peer.send({ type: "cmd", scope: peer.reset.scope, seq,
      verb: { kind: "pause", paused } });
    pause(0, true);
    await peer.delivered();
    server.step(now += 34);
    const { axesEpoch } = await peer.take("axesReset");
    assert.equal((await peer.take("outcome")).status, "applied");
    axes(peer, 1, "edge", axesEpoch);
    assert.equal((await peer.take("outcome")).reason, "paused");
    pause(2, false);
    axes(peer, 3, "edge", axesEpoch);
    await peer.delivered();
    assert.deepEqual(actor.POSITION, { x, y });
    server.step(now += 34);
    const outcomes = [await peer.take("outcome"), await peer.take("outcome")];
    assert.deepEqual(outcomes.map(({ seq, status }) => [seq, status]), [[2, "applied"], [3, "applied"]]);
    assert.deepEqual(actor.POSITION, { x: x + 1, y });
  } finally { await server.close(); }
});

test("v2 expiry fences queued refreshes after a stalled drain and requires a fresh press", async () => {
  let now = 0;
  const server = await createGameServer({ engine, manual: true, transient: true, wireVersion: 2, clock: () => now });
  try {
    const peer = await attach(server, "Lease");
    for (let i = 0; i < 10; i++) server.step(now += 34);
    const { actor, x, y } = stageLane(server, peer);
    axes(peer, 0, "edge");
    await peer.take("receipt");
    now += 34;
    server.step();
    assert.deepEqual(actor.POSITION, { x: x + 1, y });
    assert.match((await peer.take("outcome")).status, /^applied$/);
    for (let seq = 1; seq <= 8; seq++) {
      now += 34;
      axes(peer, seq, "refresh");
      await peer.take("receipt");
    }
    axes(peer, 9, "refresh");
    assert.equal((await peer.take("outcome")).reason, "busy");
    now += 200;
    server.step();
    const reset = await peer.take("axesReset");
    assert.ok(reset.axesEpoch > peer.reset.axesEpoch);
    for (let index = 0; index < 8; index++) assert.equal((await peer.take("outcome")).status, "expired");
    assert.deepEqual(actor.POSITION, { x: x + 1, y });
    axes(peer, 10, "edge");
    await peer.take("receipt");
    server.step();
    assert.equal((await peer.take("outcome")).reason, "lease");
    axes(peer, 11, "edge", reset.axesEpoch);
    await peer.take("receipt");
    for (let i = 0; i < 8 && actor.POSITION.x === x + 1; i++) server.step(now += 34);
    assert.deepEqual(actor.POSITION, { x: x + 2, y });
    assert.equal((await peer.take("outcome")).status, "applied");
    axes(peer, 12, "neutral", reset.axesEpoch);
    await peer.take("receipt");
    for (let i = 0; i < 12; i++) server.step(now += 34);
    assert.deepEqual(actor.POSITION, { x: x + 2, y });
  } finally { await server.close(); }
});

test("v2 sequences deduplicate and stale scopes cannot change a seat", async () => {
  const server = await createGameServer({ engine, manual: true, transient: true, wireVersion: 2 });
  try {
    const peer = await attach(server, "Scope");
    axes(peer, 0, "edge", peer.reset.axesEpoch, peer.reset.scope + 10);
    const denial = await peer.take("outcome");
    assert.equal(denial.reason, "stale-scope");
    axes(peer, 0, "edge");
    assert.deepEqual(await peer.take("outcome"), denial);
    axes(peer, 2, "edge");
    assert.equal((await peer.take("error")).code, "protocol");
  } finally { await server.close(); }
});

test("v2 motion survives pipelined 190–260 ms uplink with no receipt-paced input", async () => {
  let now = 0;
  const server = await createGameServer({ engine, manual: true, transient: true, wireVersion: 2, clock: () => now });
  try {
    const peer = await attach(server, "Pipeline");
    for (let i = 0; i < 10; i++) { now += 34; server.step(); }
    const { actor, x, y } = stageLane(server, peer, 9);
    const start = now;
    const packets = Array.from({ length: 28 }, (_, seq) => ({ seq,
      at: start + seq * 34 + [190, 260, 212, 247][seq % 4], mode: seq ? "refresh" : "edge" }));
    packets.push({ seq: packets.length, at: start + 28 * 34 + 240, mode: "neutral" });
    let peak = x;
    let released;
    for (let frame = 0; frame < 50; frame++) {
      now += 34;
      let dirty = false;
      while (packets[0]?.at <= now) {
        const { seq, mode } = packets.shift();
        if (mode === "neutral") released = actor.POSITION.x;
        axes(peer, seq, mode);
        dirty = true;
      }
      if (dirty) await peer.delivered(); // Synchronize the fixture, never a gameplay receipt/apply ACK.
      server.step();
      peak = Math.max(peak, actor.POSITION.x);
    }
    assert.ok(peak >= x + 3, `Expected sustained motion, moved ${peak - x} cells`);
    assert.equal(actor.POSITION.x, released);
    assert.equal(actor.POSITION.y, y);
    assert.ok(peer.inbox.filter(({ type }) => type === "receipt").length >= 28);
    assert.equal(peer.inbox.filter(({ type }) => type === "axesReset").length, 0);
  } finally { await server.close(); }
});

test("v2 rejoin keeps the actor, cancels uncommitted commands and never replays controls", async () => {
  let now = 0;
  const server = await createGameServer({ engine, manual: true, transient: true, wireVersion: 2, clock: () => now });
  try {
    const first = await attach(server, "Rejoin");
    for (let i = 0; i < 8; i++) { now += 34; server.step(); }
    const { actor, x, y } = stageLane(server, first);
    axes(first, 0, "edge");
    await first.take("receipt");
    const closed = once(first.socket, "close", { signal: AbortSignal.timeout(3000) });
    first.socket.close();
    await closed;
    const { id, token, conn } = first.welcome;
    const resumed = await attach(server, undefined, { id, token });
    assert.equal(resumed.welcome.resumed, true);
    assert.notEqual(resumed.welcome.conn, conn);
    assert.equal(resumed.reset.actor, first.reset.actor);
    assert.notEqual(resumed.reset.scope, first.reset.scope);
    resumed.send({ type: "status", keys: [{ conn, seq: 0 }] });
    assert.deepEqual(await resumed.take("outcome"), { v: 2, type: "outcome", conn, seq: 0,
      scope: first.reset.scope, status: "canceled", reason: "disconnect", attemptTick: null, commitTick: null });
    for (let i = 0; i < 12; i++) { now += 34; server.step(); }
    assert.deepEqual(actor.POSITION, { x, y });
  } finally { await server.close(); }
});

test("v2 full state never includes another seat's private chat, popup or account binding", async () => {
  const server = await createGameServer({ engine, manual: true, transient: true, wireVersion: 2 });
  try {
    const first = await attach(server, "Owner");
    const actor = server.simulation.world.getEntityById(first.reset.actor);
    actor.PLAYER.chatHistory = [[42]];
    server.simulation.reply(first.welcome.id, ["Private output"]);
    const second = await attach(server, "Reader");
    const entities = new Map(second.state.snapshot.entities);
    const other = entities.get(first.reset.actor).PLAYER;
    assert.equal(other.username, "Owner");
    assert.deepEqual(other.chatHistory, []);
    assert.equal(other.accountId, undefined);
    assert.equal(other.popup, undefined);
    assert.equal(entities.has(actor.PLAYER.popup), false);
    assert.equal(entities.get(second.reset.actor).PLAYER.accountId, undefined);
  } finally { await server.close(); }
});

test("v2 portal transfer replaces the actor view and fences the old scope", async () => {
  let now = 0;
  const server = await createGameServer({ engine, manual: true, transient: true, clock: () => now });
  try {
    const traveler = await attach(server, "Traveler");
    const witness = await attach(server, "Witness");
    const menu = server.simulation.world;
    const actor = menu.getEntityById(traveler.reset.actor);
    menu.metadata.warpPlayer(traveler.reset.actor, "LEVEL_TUTORIAL", actor.SPAWNABLE.classKey, actor.SPAWNABLE.hairColor, false);
    now += 34;
    server.step();
    const { reset, state, bytes } = await loadView(traveler);
    assert.equal(reset.reason, "transfer");
    assert.equal(reset.realm, "LEVEL_TUTORIAL");
    assert.notEqual(reset.scope, traveler.reset.scope);
    assert.notEqual(reset.view, traveler.reset.view);
    assert.equal(state.snapshot.entities.find(([id]) => id === reset.actor)[1].PLAYER.username, "Traveler");
    assert.ok(bytes < 1_000_000, `tutorial projection was ${bytes} raw bytes`);
    assert.equal(menu.getEntityById(traveler.reset.actor), undefined);
    assert.equal(server.simulation.worldFor(witness.welcome.id), menu);
    axes(traveler, 0, "edge");
    assert.equal((await traveler.take("outcome")).reason, "stale-scope");
  } finally { await server.close(); }
});

test("v2 transfer waits for already queued chunks instead of closing a responsive reader", async () => {
  let now = 0;
  const server = await createGameServer({ engine, manual: true, transient: true, clock: () => now });
  try {
    const peer = await open(server);
    peer.send({ type: "join", username: "Queued" });
    await peer.delivered();
    server.step(now += 34);

    // Transfer while the join full has queued chunks but before its deflate
    // callbacks can drain them. Only already queued old chunks may survive.
    const world = server.simulation.world;
    const actor = world.getEntities(["PLAYER"]).find((entity) => entity.PLAYER.username === "Queued");
    const actorId = world.getEntityId(actor);
    world.metadata.warpPlayer(actorId, "LEVEL_TUTORIAL", actor.SPAWNABLE.classKey, actor.SPAWNABLE.hairColor, false);
    server.step(now += 34);

    const welcome = await peer.take("welcome");
    const before = await peer.take("reset");
    const old = await peer.take("fullPart");
    await peer.delivered();
    server.step(now += 34);
    const { reset } = await loadView(peer);
    assert.equal(reset.reason, "transfer");
    assert.equal(reset.actor, server.simulation.actorId(welcome.id));
    assert.notEqual(reset.scope, before.scope);
    assert.ok(1 + peer.inbox.filter(({ type, view }) => type === "fullPart" && view === before.view).length < old.parts);
  } finally { await server.close(); }
});

test("v2 persistent restart retains the owned character without retaining a wire view", async () => {
  const file = path.join(directory, "v2-restart.save");
  let server = await createGameServer({ engine, file });
  try {
    const peer = await open(server);
    peer.send({ type: "join", username: "Persistent" });
    const welcome = await peer.take("welcome");
    const { reset } = await loadView(peer);
    const world = server.simulation.worldFor(welcome.id);
    world.getEntityById(reset.actor).STATS.xp = 37;
    await server.close();
    server = await createGameServer({ engine, file });
    const returning = await open(server);
    returning.send({ type: "join", claim: { id: welcome.id, token: welcome.token } });
    const resumed = await returning.take("welcome");
    const { reset: next, state } = await loadView(returning);
    assert.equal(resumed.resumed, true);
    assert.equal(resumed.id, welcome.id);
    assert.equal(next.reason, "resume");
    assert.equal(next.actor, reset.actor);
    assert.equal(state.snapshot.entities.find(([id]) => id === next.actor)[1].STATS.xp, 37);
  } finally { await server.close(); }
});

test("v2 holds just four sent deltas behind ACK stall and starts fresh lineage on repair", async () => {
  let now = 0;
  const limited = [];
  const server = await createGameServer({ engine, manual: true, transient: true, wireVersion: 2, clock: () => now,
    observe: (event) => limited.push(event) });
  try {
    const peer = await attach(server, "Lineage");
    // Let the joined actor finish the menu's initial terrain reveal. The
    // oversized case below separately asserts repair rather than a delta.
    for (let frame = 0; frame < 70; frame++) { now += 34; server.simulation.step(now); }
    peer.send({ type: "resync", view: peer.reset.view, rev: 0 });
    await peer.delivered();
    server.step();
    const { reset: { view, scope } } = await loadView(peer);
    for (let i = 0; i < 12; i++) { now += 100; server.step(); }
    await peer.delivered();
    const sent = peer.inbox.filter(({ type }) => type === "delta");
    assert.deepEqual(sent.map((delta) => [delta.view, delta.base, delta.rev]),
      [[view, 0, 1], [view, 1, 2], [view, 2, 3], [view, 3, 4]]);
    for (let index = 0; index < 4; index++) await peer.take("delta");
    peer.send({ type: "applied", view, rev: 2 });
    await peer.delivered();
    now += 100;
    server.step();
    assert.deepEqual(limited, []);
    const next = await peer.take("delta");
    assert.equal(next.base, 4);
    assert.equal(next.rev, 5);
    peer.send({ type: "resync", view, rev: 2 });
    await peer.delivered();
    now += 100;
    server.step();
    const reset = await peer.take("reset");
    assert.equal(reset.scope, scope);
    assert.equal(reset.reason, "repair");
    assert.notEqual(reset.view, view);
  } finally { await server.close(); }
});

test("v2 repairs a delta larger than the fixed envelope cap without dropping a sent base", async () => {
  let now = 0;
  const limited = [];
  const server = await createGameServer({ engine, manual: true, transient: true,
    clock: () => now, observe: (event) => limited.push(event) });
  try {
    const peer = await attach(server, "LargeDelta");
    const level = server.simulation.world.metadata.gameEntity.LEVEL;
    level.cooperativeRewards = Array.from({ length: 2400 }, () => [{ stackable: "coin", amount: 1 }]);
    now += 100;
    server.step();
    assert.equal(limited[0]?.type, "delta");
    assert.ok(limited[0].bytes > 65536);
    await peer.delivered();
    assert.equal(peer.inbox.find(({ type }) => type === "delta"), undefined);
    now += 100;
    server.step();
    const reset = await peer.take("reset");
    assert.equal(reset.reason, "repair");
    assert.equal(reset.scope, peer.reset.scope);
    assert.notEqual(reset.view, peer.reset.view);
  } finally { await server.close(); }
});

for (const [earlier, ready] of [[1, true], [0, true], [1, false]]) {
  test(`v2 held loot follows first eligible WebSocket receipt: earlier=${earlier}, ready=${ready}`, async () => {
    let now = 0;
    const server = await createGameServer({ engine, manual: true, transient: true, wireVersion: 2, clock: () => now });
    try {
      const peers = [await attach(server, "One"), await attach(server, "Two")];
      const world = server.simulation.world;
      const actors = peers.map(({ reset }) => world.getEntityById(reset.actor));
      for (let i = 0; i < 10; i++) server.simulation.step(now += 34);
      const size = world.metadata.gameEntity.LEVEL.size;
      let target;
      for (let x = 1; x < size - 1 && !target; x++)
        for (let y = 0; y < size && !target; y++)
          if ([-1, 0, 1].every((dx) => engine.isWalkable(world, { x: x + dx, y }, actors[0]))) target = { x, y };
      assert.ok(target);
      for (const [seat, actor] of actors.entries()) {
        engine.moveEntity(world, actor, { x: target.x + (seat === 0 ? -1 : 1), y: target.y });
        const { REFERENCE: ref } = world.getEntityById(actor.MOVABLE.reference);
        ref.delta = seat === earlier && !ready ? 0 : ref.tick;
        ref.suspended = true;
      }
      const drop = engine.placeDrop(world, target, [{ accessory: "boots", material: "iron", amount: 1 }]);
      const [id] = drop.INVENTORY.items;
      const receipts = [];
      for (const seat of [earlier, 1 - earlier]) {
        const peer = peers[seat];
        peer.send({ type: "cmd", scope: peer.reset.scope, seq: 0, verb: { kind: "axes",
          mode: "edge", axesEpoch: peer.reset.axesEpoch, dirs: [seat === 0 ? "right" : "left"],
        }});
        receipts.push(await peer.take("receipt"));
      }
      assert.ok(receipts[0].ordinal < receipts[1].ordinal);
      assert.equal(receipts[0].assignedTick, receipts[1].assignedTick);
      assert.deepEqual(drop.INVENTORY.items, [id]);
      now += 34;
      server.step();
      assert.equal(world.getEntityById(id).ITEM.carrier, peers[ready ? earlier : 1 - earlier].reset.actor);
      for (const peer of peers) {
        const outcome = await peer.take("outcome");
        assert.equal(outcome.status, "applied"); // The control was installed, not a claim about the boots.
        assert.equal(outcome.commitTick, receipts[0].assignedTick);
      }
    } finally { await server.close(); }
  });
}
