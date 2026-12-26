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
      contents: `export { popupTarget } from "./src/engine/systems/popupInput";
        export { submitChat } from "./src/engine/systems/popup";
        export * from "./src/engine/protocol/server";
        export { decodeWireState } from "./src/engine/network/codec";
        export { placeDrop } from "./src/features/items/helpers";
        export { moveEntity } from "./src/engine/systems/map";
        export { createCell } from "./src/bindings/creation";
        export { giveItems } from "./src/testing/harness";
        export { buildMapView } from "./src/game/assets/sequences";
        export { entities } from "./src/engine";
        export { none } from "./src/game/assets/sprites";
        export { createSequence } from "./src/engine/systems/sequence";
        export { registerEntity } from "./src/engine/systems/map";
        export { isWalkable } from "./src/engine/systems/movement";`,
      resolveDir: process.cwd(), loader: "ts",
    }, outfile,
  });
  engine = require(outfile);
});
after(async () => rm(directory, { recursive: true, force: true }));

async function open(server) {
  const socket = new WebSocket(`ws://127.0.0.1:${server.address.port}`);
  let extensions;
  socket.once("upgrade", ({ headers }) => { extensions = headers["sec-websocket-extensions"]; });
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
    socket, inbox, extensions,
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

async function attach(server, username, claim, manual = true) {
  const peer = await open(server);
  peer.send({ type: "join", ...(claim ? { claim } : { username }) });
  await peer.delivered();
  if (manual) server.step();
  const welcome = await peer.take("welcome");
  assert.equal(welcome.v, 2);
  return { ...peer, welcome, ...await loadView(peer) };
}

test("rejects unsupported protocol versions", async () => {
  const server = await createGameServer({ engine, manual: true, transient: true });
  try {
    const peer = await open(server);
    peer.socket.send(JSON.stringify({ v: 1, type: "join", username: "OldClient" }));
    assert.equal((await peer.take("error")).code, "version");
    assert.ok(!peer.inbox.some(({ type }) => type === "welcome"));
  } finally { await server.close(); }
});

test("publishes quiet world state once per 350 ms but does not wait on a native footstep", async () => {
  let now = 0;
  const server = await createGameServer({ engine, manual: true, transient: true, clock: () => now });
  try {
    const peer = await attach(server, "WorldCadence");
    const { simulation } = server;
    simulation.step(now = 349);
    server.publish(0);
    await peer.delivered();
    assert.ok(!peer.inbox.some(({ type }) => type === "delta"), "early idle publication");
    simulation.step(now = 350);
    server.publish(0);
    const idle = await peer.take("delta");
    assert.equal(idle.tick, simulation.tick);
    const { actor, x, y } = stageLane(server, peer);
    axes(peer, 0, "edge");
    await peer.take("receipt");
    simulation.step(now += 34);
    assert.deepEqual(actor.POSITION, { x: x + 1, y });
    server.publish(0);
    const moved = await peer.take("delta");
    assert.equal(moved.tick, simulation.tick);
  } finally { await server.close(); }
});

test("keeps repeated wall holds on the world clock without delaying a new edge or pose", async () => {
  let now = 0;
  const server = await createGameServer({ engine, manual: true, transient: true, clock: () => now });
  try {
    const peer = await attach(server, "WallCadence");
    const { simulation } = server;
    const { world, actor, x, y } = stageLane(server, peer, 5);
    const { REFERENCE: ref } = world.getEntityById(actor.MOVABLE.reference);
    for (const dx of [2, 4]) {
      const position = { x: x + dx, y };
      const { cell } = engine.createCell(world, position, "rock", "visible", false);
      engine.registerEntity(world, cell);
      assert.equal(engine.isWalkable(world, position, actor), false);
    }
    engine.moveEntity(world, actor, { x: x + 1, y });
    const step = (at, seq) => {
      ref.delta = ref.tick;
      simulation.step(now = at);
      const { motion } = simulation.frame(peer.welcome.id);
      assert.deepEqual([motion.tick, motion.axisSeq, motion.result], [simulation.tick, seq, "blocked"]);
      server.publish(0);
    };
    const edge = async (seq) => {
      axes(peer, seq, "edge");
      await peer.take("receipt", (message) => message.seq === seq);
    };
    const delta = async (seq) => {
      const message = await peer.take("delta");
      const state = engine.decodeWireState(message.data);
      assert.equal(message.tick, simulation.tick);
      assert.equal(state.motion.axisSeq, seq);
      assert.equal(state.motion.result, "blocked");
      peer.send({ type: "applied", view: peer.reset.view, rev: message.rev });
      await peer.delivered();
      return state;
    };

    await edge(0);
    const first = 34;
    step(first, 0);
    await delta(0);
    step(first + 100, 0);
    await peer.delivered();
    assert.ok(!peer.inbox.some(({ type }) => type === "delta"), "early duplicate blocked state");
    step(first + 349, 0);
    await peer.delivered();
    assert.ok(!peer.inbox.some(({ type }) => type === "delta"), "quiet interval advanced before 350 ms");
    step(first + 350, 0);
    await delta(0);

    axes(peer, 1, "neutral");
    await peer.take("receipt", ({ seq }) => seq === 1);
    simulation.step(now += 34);
    assert.equal((await peer.take("outcome", ({ seq }) => seq === 1)).status, "applied");
    await edge(2);
    step(now + 34, 2);
    await delta(2);
    engine.moveEntity(world, actor, { x: x + 3, y });
    step(now + 34, 2);
    const { snapshot } = await delta(2);
    assert.deepEqual(snapshot.entities.find(([id]) => id === peer.reset.actor)[1].POSITION, { x: x + 3, y });
  } finally { await server.close(); }
});

test("observers agree on targeted rain and wet soil through repair", async () => {
  const server = await createGameServer({ engine, manual: true, transient: true });
  try {
    const a = await attach(server, "RainA"), b = await attach(server, "RainB");
    const { simulation } = server;
    const world = simulation.world;
    const actor = world.getEntityById(a.reset.actor);
    const position = { ...actor.POSITION };
    const target = { x: position.x + 2, y: position.y };
    const soil = engine.createCell(world, target, "soil", "visible", false).cell;
    engine.registerEntity(world, soil);
    const soilId = world.getEntityId(soil);
    const cell = target.x * world.metadata.gameEntity.LEVEL.size + target.y;
    const anchor = engine.entities.createAnchor(world, {
      POSITION: position, RENDERABLE: { generation: 0 }, SEQUENCABLE: { states: {} }, SPRITE: engine.none,
    });
    engine.registerEntity(world, anchor);
    const source = world.getEntityId(anchor);
    engine.createSequence(world, anchor, "weather", "weatherStorm", {
      local: { targets: [target], perTick: 1 }, position, generation: -1,
      intensity: 1, drops: [], type: "rain", start: 0, end: Infinity,
    });
    for (let i = 0; i < 10; i++) simulation.step();
    const drop = Object.values(anchor.SEQUENCABLE.states.weather.particles)[0];
    assert.ok(drop > 0);
    assert.equal(soil.FARMABLE.watered, false);

    const sample = async (peer, tick) => {
      const message = await peer.take("delta", (frame) => frame.tick === tick);
      peer.send({ type: "applied", view: peer.reset.view, rev: message.rev });
      await peer.delivered();
      return engine.decodeWireState(message.data);
    };
    server.publish();
    const [startedA, startedB] = await Promise.all([sample(a, simulation.tick), sample(b, simulation.tick)]);
    const weather = (body) => body.events.find((event) => event.effect === "targeted-weather" && event.source === source);
    const start = weather(startedA);
    assert.ok(start && start.tick <= simulation.tick);
    assert.deepEqual(start.cells, [cell]);
    assert.deepEqual(weather(startedB), start);
    assert.ok(startedA.snapshot.entities.some(([id]) => id === drop));
    assert.ok(startedB.snapshot.entities.some(([id]) => id === drop));

    for (let i = 0; i < 250 && !soil.FARMABLE.watered; i++) simulation.step();
    assert.equal(soil.FARMABLE.watered, true);
    const committedTick = simulation.tick;
    server.publish();
    const [wetA, wetB] = await Promise.all([sample(a, committedTick), sample(b, committedTick)]);
    const impact = (body) => body.events.find((event) => event.effect === "terrain" && event.targets.includes(soilId));
    const wet = (body) => body.snapshot.entities.find(([id]) => id === soilId)?.[1].FARMABLE?.watered;
    assert.equal(wet(wetA), true);
    assert.equal(wet(wetB), true);
    assert.deepEqual(impact(wetA), { kind: "effect", id: impact(wetA)?.id, tick: committedTick,
      effect: "terrain", source, targets: [soilId], cells: [cell] });
    assert.deepEqual(impact(wetB), impact(wetA));
    assert.ok(wetA.removed.includes(drop) && wetB.removed.includes(drop));

    a.send({ type: "resync", view: a.reset.view, rev: null });
    await a.delivered();
    server.publish();
    const repaired = await loadView(a);
    assert.ok(repaired.reset.view > a.reset.view);
    assert.equal(wet(repaired.state), true);
    assert.deepEqual(impact(repaired.state), impact(wetA));
  } finally { await server.close(); }
});

test("peers see the same spell start, mana cost and native hit", async () => {
  const server = await createGameServer({ engine, manual: true, transient: true });
  try {
    const caster = await attach(server, "Caster"), witness = await attach(server, "SpellWitness");
    const { simulation } = server;
    for (let i = 0; i < 80; i++) simulation.step();
    const { world, actor, x, y } = stageLane(server, caster, 8);
    engine.moveEntity(world, world.getEntityById(witness.reset.actor), { x, y: y + 1 });
    const dummy = engine.createCell(world, { x: x + 1, y }, "dummy", "visible", false).cell;
    engine.registerEntity(world, dummy);
    const target = world.getEntityId(dummy);
    const health = dummy.STATS.hp;
    engine.giveItems(world, actor, [{ spell: "beam", material: "wood", amount: 1 }]);
    actor.STATS.mp = actor.STATS.maxMp = 20;
    actor.ORIENTABLE.facing = "right";
    for (let i = 0; i < 10; i++) simulation.step();
    assert.ok(actor.ACTIONABLE.spell, JSON.stringify({ equipped: actor.EQUIPPABLE.spell, popup: actor.PLAYER.popup }));
    const peers = [caster, witness];
    for (const peer of peers) peer.send({ type: "resync", view: peer.reset.view, rev: 0 });
    await Promise.all(peers.map((peer) => peer.delivered()));
    server.publish();
    const views = await Promise.all(peers.map(loadView));
    caster.send({ type: "cmd", scope: views[0].reset.scope, seq: 0, verb: { kind: "spell" } });
    await caster.delivered();
    for (let i = 0; i < 100 && dummy.STATS.hp === health; i++) simulation.step();
    const result = await caster.take("outcome");
    assert.equal(result.status, "started", JSON.stringify(result));
    assert.ok(actor.STATS.mp < 20 && dummy.STATS.hp < health);
    const impactTick = simulation.tick;
    server.publish();
    const [a, b] = await Promise.all(peers.map(async (peer, i) => engine.decodeWireState((await peer.take("delta",
      (frame) => frame.tick === impactTick && frame.view === views[i].reset.view)).data)));
    const start = (body) => body.events.find(({ effect, source }) => effect === "launch" && source === result.effectId);
    const hit = (body) => body.events.find((event) => event.effect === "impact" && event.targets.includes(target));
    assert.equal(start(a)?.tick, result.commitTick);
    assert.deepEqual(start(a), start(b));
    assert.equal(hit(a)?.tick, impactTick);
    assert.deepEqual(hit(a), hit(b));
    for (const state of [a, b]) {
      const byId = new Map(state.snapshot.entities);
      assert.equal(byId.get(target).STATS.hp, dummy.STATS.hp);
      assert.equal(byId.get(caster.reset.actor).STATS.mp, actor.STATS.mp);
    }
  } finally { await server.close(); }
});

test("packs normal full views into fewer envelopes without splitting Unicode or exceeding the wire cap", async () => {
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

test("uses the negotiated compression context and sends a small unchanged delta", async () => {
  const server = await createGameServer({ engine, manual: true, transient: true });
  try {
    const { frame } = server.simulation;
    let initial;
    // Keep the installed world contents fixed for one tick so the follow-up
    // is a small envelope regardless of the menu's ongoing terrain reveal.
    server.simulation.frame = (...args) => {
      initial ??= frame(...args);
      return { ...initial, sequence: server.simulation.tick };
    };
    const peer = await attach(server, "Context");
    assert.match(peer.extensions, /^permessage-deflate/);
    assert.ok(!peer.extensions.includes("server_no_context_takeover"));
    server.step();
    const delta = await peer.take("delta");
    assert.deepEqual(engine.decodeWireState(delta.data).snapshot.entities, []);
    assert.ok(Buffer.byteLength(JSON.stringify(delta)) < 1024);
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

const renew = (peer, seq) =>
  peer.send({ type: "hold", scope: peer.reset.scope, axesEpoch: peer.reset.axesEpoch, seq });

for (const refresh of [false, true]) {
  test(`drains a newer release behind an admitted edge${refresh ? " and refresh" : ""}`, async (t) => {
    let now = 0;
    const server = await createGameServer({ engine, manual: true, transient: true, clock: () => now });
    try {
      const peer = await attach(server, "OrderedRelease");
      const { world, actor, x, y } = stageLane(server, peer, 8);
      const reference = world.getEntityById(actor.MOVABLE.reference).REFERENCE;
      const outcomes = [];
      peer.socket.on("message", (bytes) => {
        const message = JSON.parse(bytes);
        if (message.type === "outcome") outcomes.push(message);
      });
      const pose = () => ({ ...actor.POSITION, held: [...actor.MOVABLE.orientations] });
      axes(peer, 0, "edge");
      await peer.delivered();
      server.step(now += 34);
      assert.deepEqual(pose(), { x: x + 1, y, held: ["right"] });

      const release = 3;
      const firstTick = server.simulation.tick + 1;
      axes(peer, 1, "neutral");
      axes(peer, 2, "edge");
      if (refresh) renew(peer, 2);
      axes(peer, release, "neutral");
      await peer.delivered();
      const receipts = peer.inbox.filter(({ type }) => type === "receipt");
      const before = pose();

      reference.delta = reference.tick;
      server.step(now += 34);
      const { motion } = engine.decodeWireState((await peer.take("delta", (frame) => frame.tick === firstTick)).data);
      const boundary = pose();
      reference.delta = reference.tick;
      server.simulation.step(now += 34);
      const next = pose();
      for (let i = 0; i < 12; i++) server.simulation.step(now += 34);
      const sustained = pose();
      await peer.delivered();
      const trace = { receipts, outcomes, before, boundary, next, sustained, motion };
      t.diagnostic(JSON.stringify(trace));

      assert.deepEqual(receipts.map(({ seq }) => seq), Array.from({ length: release + 1 }, (_, seq) => seq));
      assert.ok(receipts.every((receipt, i) => !i || receipt.ordinal > receipts[i - 1].ordinal));
      assert.ok(receipts.slice(1).every(({ assignedTick }) => assignedTick === firstTick));
      assert.deepEqual(outcomes.map(({ seq, status, commitTick }) => [seq, status, commitTick]),
        receipts.map(({ seq, assignedTick }) => [seq, "applied", assignedTick]));
      assert.deepEqual(before, { x: x + 1, y, held: ["right"] });
      assert.deepEqual(boundary, { x: x + 2, y, held: [] });
      assert.deepEqual(motion && [motion.axisSeq, motion.tick, motion.result], [2, firstTick, "moved"]);
      assert.deepEqual(next, boundary);
      assert.deepEqual(sustained, next);
      assert.equal(peer.socket.readyState, WebSocket.OPEN);
    } finally { await server.close(); }
  });
}

for (const pressure of ["rate", "busy"]) {
  test(`held refreshes reserve a direction change under ${pressure} pressure`, async () => {
    let now = 0;
    const server = await createGameServer({ engine, manual: true, transient: true, clock: () => now });
    try {
      const peer = await attach(server, `Reserve${pressure}`);
      const { world, actor, x, y } = stageLane(server, peer);
      const ref = world.getEntityById(actor.MOVABLE.reference).REFERENCE;
      axes(peer, 0, "edge");
      await peer.delivered();
      server.step(now);
      assert.deepEqual(actor.POSITION, { x: x + 1, y });

      const refreshes = pressure === "rate" ? 7 : 8;
      for (let seq = 1; seq <= refreshes; seq++) {
        if (pressure === "busy") now += 34;
        renew(peer, 0);
        await peer.delivered();
        if (pressure === "rate") server.step(now);
      }
      const reversal = 1;
      peer.send({ type: "cmd", scope: peer.reset.scope, seq: reversal,
        verb: { kind: "axes", mode: "edge", axesEpoch: peer.reset.axesEpoch, dirs: ["left"] } });
      await peer.delivered();
      ref.delta = ref.tick;
      const before = actor.POSITION.x;
      server.step(now);
      const applied = await peer.take("outcome", (frame) => frame.seq === reversal);
      assert.equal(applied.status, "applied", `direction change returned ${applied.reason}`);
      assert.deepEqual(actor.POSITION, { x: before - 1, y });
      assert.deepEqual(actor.MOVABLE.orientations, ["left"]);
      assert.equal(peer.inbox.filter(frame => frame.type === "receipt").length, 2);
      assert.equal(peer.inbox.some((frame) => frame.type === "axesReset"), false);
    } finally { await server.close(); }
  });
}

test("bounds ordered releases and pause under queue pressure", async (t) => {
  let now = 0;
  const server = await createGameServer({ engine, manual: true, transient: true, clock: () => now });
  try {
    const peer = await attach(server, "ControlPressure");
    const { actor, x, y } = stageLane(server, peer, 8);
    const hold = [];
    peer.socket.on("message", (bytes) => {
      const { type, seq, reason } = JSON.parse(bytes);
      if (type === "receipt" || type === "outcome") hold.push({ type, seq, reason });
    });
    const send = (seq, verb) => peer.send({ type: "cmd", scope: peer.reset.scope, seq, verb });
    for (let seq = 0; seq < 16; seq++) {
      if (seq >= 8) now += 50;
      send(seq, { kind: "backtab" });
      await peer.delivered();
    }
    // Fill both queues with redundant inputs. Rapid taps now coalesce.
    for (let seq = 16; seq <= 22; seq++) axes(peer, seq, "neutral");
    for (let seq = 23; seq <= 30; seq++) axes(peer, seq, "edge");
    for (let seq = 31; seq <= 34; seq++) axes(peer, seq, "neutral");
    send(35, { kind: "pause", paused: true });
    send(36, { kind: "backtab" });
    await peer.delivered();
    const receipts = () => hold.filter(({ type }) => type === "receipt").map(({ seq }) => seq);
    const outcomes = () => hold.filter(({ type }) => type === "outcome");
    t.diagnostic(JSON.stringify({ queued: receipts(), refused: outcomes() }));
    assert.deepEqual(receipts(), Array.from({ length: 33 }, (_, seq) => seq));
    assert.deepEqual(outcomes().map(({ seq, reason }) => [seq, reason]),
      [33, 34, 35, 36].map((seq) => [seq, "busy"]));
    server.step(now += 34);
    assert.deepEqual(actor.POSITION, { x: x + 1, y });
    assert.deepEqual(actor.MOVABLE.orientations, []);

    // Refill the axes budget without draining the native verb FIFO. Pause
    // still has a reserved slot when directions are full; resume follows it.
    now += 300;
    for (let seq = 37; seq < 44; seq++) axes(peer, seq, "edge");
    axes(peer, 44, "edge");
    send(45, { kind: "pause", paused: true });
    send(46, { kind: "pause", paused: false });
    await peer.delivered();
    assert.deepEqual(receipts().slice(-9), Array.from({ length: 9 }, (_, i) => i + 37));
    assert.equal(outcomes().find(({ seq }) => seq === 46)?.reason, "busy");
    server.step(now += 34);
    const { axesEpoch } = await peer.take("axesReset");
    // Wait out the first step's cooldown before the fresh tap.
    for (let i = 0; i < 12; i++) server.simulation.step(now += 34);
    send(47, { kind: "pause", paused: false });
    axes(peer, 48, "edge", axesEpoch);
    axes(peer, 49, "neutral", axesEpoch);
    await peer.delivered();
    server.step(now += 34);
    for (let i = 0; i < 12; i++) server.simulation.step(now += 34);
    await peer.delivered();
    t.diagnostic(JSON.stringify({ receipts: receipts(), outcomes: outcomes(), pose: actor.POSITION }));
    assert.deepEqual(receipts().slice(-3), [47, 48, 49]);
    assert.deepEqual(outcomes().filter(({ seq }) => seq >= 47).map(({ seq, reason }) => [seq, reason]),
      [47, 48, 49].map((seq) => [seq, "ok"]));
    assert.deepEqual(outcomes().map(({ seq }) => seq).sort((a, b) => a - b), Array.from({ length: 50 }, (_, seq) => seq));
    assert.deepEqual(actor.POSITION, { x: x + 2, y });
    assert.deepEqual(actor.MOVABLE.orientations, []);
  } finally { await server.close(); }
});

test("orders a fresh input behind an earlier resume at the same host boundary", async () => {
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

test("expiry fences queued refreshes after a stalled drain and requires a fresh press", async () => {
  let now = 0;
  const server = await createGameServer({ engine, manual: true, transient: true, clock: () => now });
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
      renew(peer, 0);
      axes(peer, seq, "edge");
      await peer.take("receipt");
    }
    axes(peer, 9, "edge");
    assert.equal((await peer.take("outcome")).reason, "busy");
    now += 1000;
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

test("reports an already-fenced release even when its control slot is occupied", async () => {
  let now = 0;
  const server = await createGameServer({ engine, manual: true, transient: true, clock: () => now });
  try {
    const peer = await attach(server, "OldRelease");
    for (let i = 0; i < 10; i++) server.step(now += 34);
    stageLane(server, peer);
    axes(peer, 0, "edge");
    await peer.take("receipt");
    server.step(now += 34);
    assert.equal((await peer.take("outcome")).status, "applied");
    server.step(now += 1000);
    const { axesEpoch } = await peer.take("axesReset");
    assert.ok(axesEpoch > peer.reset.axesEpoch);

    axes(peer, 1, "neutral");
    await peer.take("receipt", ({ seq }) => seq === 1);
    axes(peer, 2, "edge");
    await peer.take("receipt", ({ seq }) => seq === 2);
    axes(peer, 3, "neutral");
    assert.deepEqual(await peer.take("outcome", ({ seq }) => seq === 3), {
      v: 2, type: "outcome", conn: peer.welcome.conn, scope: peer.reset.scope,
      seq: 3, status: "rejected", reason: "lease", attemptTick: null, commitTick: null,
    });

    // A current release still runs in order even when the queued edge and
    // release belong to an expired grant.
    axes(peer, 4, "neutral", axesEpoch);
    await peer.delivered();
    const queued = peer.inbox.find(({ seq }) => seq === 4);
    assert.equal(queued?.type, "receipt", JSON.stringify(queued));
    server.step(now += 34);
    for (const seq of [1, 2]) {
      const result = await peer.take("outcome", (entry) => entry.seq === seq);
      assert.equal(result.reason, "lease");
      assert.equal(result.commitTick, null);
    }
    assert.equal((await peer.take("outcome", ({ seq }) => seq === 4)).status, "applied");
  } finally { await server.close(); }
});

test("sequences deduplicate and stale scopes cannot change a seat", async () => {
  const server = await createGameServer({ engine, manual: true, transient: true });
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

test("motion survives pipelined 190–260 ms uplink with no receipt-paced input", async () => {
  let now = 0;
  const server = await createGameServer({ engine, manual: true, transient: true, clock: () => now });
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
        if (mode === "refresh") renew(peer, 0);
        else axes(peer, mode === "neutral" ? 1 : seq, mode);
        dirty = true;
      }
      if (dirty) await peer.delivered(); // Synchronize the fixture, never a gameplay receipt/apply ACK.
      server.step();
      peak = Math.max(peak, actor.POSITION.x);
    }
    assert.ok(peak >= x + 3, `Expected sustained motion, moved ${peak - x} cells`);
    assert.equal(actor.POSITION.x, released);
    assert.equal(actor.POSITION.y, y);
    assert.ok(peer.inbox.filter(({ type }) => type === "receipt").length === 2);
    assert.equal(peer.inbox.filter(({ type }) => type === "axesReset").length, 0);
  } finally { await server.close(); }
});

test("rejoin keeps the actor, cancels uncommitted commands and never replays controls", async () => {
  let now = 0;
  const server = await createGameServer({ engine, manual: true, transient: true, clock: () => now });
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

test("full state never includes another seat's private chat, popup or account binding", async () => {
  const server = await createGameServer({ engine, manual: true, transient: true });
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

test("Map sends native DOS rows with the first publication after a committed action", async () => {
  let now = 0;
  const limits = [];
  const server = await createGameServer({ engine, manual: true, transient: true, clock: () => now,
    observe: (event) => { if (event.kind === "state-limit") limits.push(event); } });
  try {
    const owner = await attach(server, "MapOwner"), witness = await attach(server, "MapWitness");
    const { simulation } = server;
    for (let i = 0; i < 80; i++) simulation.step(now);
    const world = simulation.world;
    const hero = world.getEntityById(owner.reset.actor);
    engine.giveItems(world, hero, [{ accessory: "map", material: "gold", amount: 1 }]);
    assert.ok(hero.EQUIPPABLE.map);
    owner.send({ type: "resync", view: owner.reset.view, rev: 0 });
    witness.send({ type: "resync", view: witness.reset.view, rev: 0 });
    await Promise.all([owner.delivered(), witness.delivered()]);
    server.publish();
    const views = await Promise.all([loadView(owner), loadView(witness)]);
    const [main, other] = views.map(({ reset }) => reset.view);
    owner.send({ type: "cmd", scope: views[0].reset.scope, seq: 0, verb: { kind: "map" } });
    await owner.delivered();
    for (let i = 0; i < 18; i++) simulation.step(now);
    const outcome = await owner.take("outcome");
    assert.equal(outcome.status, "applied");
    const popup = world.getEntityById(hero.PLAYER.popup);
    assert.equal(popup.POPUP.tabs[popup.POPUP.horizontalIndex], "map");
    now = 50;
    server.publish(0);
    await owner.delivered();
    const messages = owner.inbox.map(({ type }) => type);
    assert.ok(messages.includes("delta"));
    assert.ok(!messages.includes("mapPart") || messages.indexOf("delta") < messages.indexOf("mapPart"));
    now = 350;
    server.publish(0);
    server.publish(1);
    assert.deepEqual(limits, [], "Map must not exceed the gameplay state envelope");
    const [delta, side] = await Promise.all([
      owner.take("delta", (frame) => frame.view === main),
      witness.take("delta", (frame) => frame.view === other),
    ]);
    assert.equal(delta.view, main);
    assert.equal(side.view, other);
    assert.equal(delta.base, 0);
    assert.equal(engine.decodeWireState(delta.data).snapshot.entities.some(([, parts]) => parts.LEVEL?.cells?.length), false);
    const first = await owner.take("mapPart");
    assert.equal(first.view, main);
    assert.equal(first.atRev, delta.rev);
    const parts = [first];
    while (parts.length < first.parts) parts.push(await owner.take("mapPart"));
    const packed = parts.map(({ data }) => data).join("");
    assert.equal(Buffer.byteLength(packed), first.bytes);
    const map = JSON.parse(packed);
    assert.equal(map.popup, hero.PLAYER.popup);
    assert.deepEqual(map.rows.map((row) => row.map((index) => map.palette[index])),
      JSON.parse(JSON.stringify(engine.buildMapView(world, popup).content)));
    await witness.delivered();
    assert.equal(witness.inbox.some(({ type }) => type === "mapPart"), false);
  } finally { await server.close(); }
});

for (const contextChange of ["close", "chat", "backtab"]) {
  test(`one-shot Map zoom cannot pass an earlier ${contextChange}`, async () => {
    let now = 0;
    const server = await createGameServer({ engine, manual: true, transient: true, clock: () => now });
    try {
      const owner = await attach(server, "MapOwner");
      const { simulation } = server;
      for (let i = 0; i < 80; i++) simulation.step(now);
      const world = simulation.world, hero = world.getEntityById(owner.reset.actor);
      engine.giveItems(world, hero, [{ accessory: "map", material: "gold", amount: 1 }]);
      const { scope } = owner.reset;
      const send = (seq, verb) => owner.send({ type: "cmd", scope, seq, verb });
      const outcome = (seq) => owner.take("outcome", (frame) => frame.seq === seq);
      const advance = async () => {
        await owner.delivered();
        for (let i = 0; i < 17; i++) simulation.step(now += 30);
      };
      send(0, { kind: "map" });
      await advance();
      assert.equal((await outcome(0)).status, "applied");
      const popup = world.getEntityById(hero.PLAYER.popup);
      const tab = popup.POPUP.horizontalIndex, position = { ...hero.POSITION };
      assert.equal(popup.POPUP.tabs[tab], "map");
      send(1, { kind: "down" });
      await advance();
      assert.equal((await outcome(1)).status, "applied");
      assert.equal(popup.POPUP.verticalIndezes[tab], 1);

      const change = contextChange === "close"
        ? { kind: "close", target: engine.popupTarget(world, hero, popup) }
        : { kind: contextChange };
      send(2, change);
      send(3, { kind: "down" });
      await advance();
      assert.equal((await outcome(2)).status, "applied");
      assert.equal((await outcome(3)).reason, "invalid-target");
      assert.equal(popup.POPUP.verticalIndezes[tab], 1);
      assert.deepEqual(hero.POSITION, position);
    } finally { await server.close(); }
  });
}

test("one-shot Map zoom advances once while Right is held", async () => {
  let now = 0;
  const server = await createGameServer({ engine, manual: true, transient: true, clock: () => now });
  try {
    const owner = await attach(server, "MapOwner");
    const { simulation } = server;
    for (let i = 0; i < 80; i++) simulation.step(now);
    const world = simulation.world, hero = world.getEntityById(owner.reset.actor);
    engine.giveItems(world, hero, [{ accessory: "map", material: "gold", amount: 1 }]);
    const send = (seq, verb) => owner.send({ type: "cmd", scope: owner.reset.scope, seq, verb });
    const advance = async (ticks) => {
      await owner.delivered();
      for (let i = 0; i < ticks; i++) simulation.step(now += 30);
    };
    send(0, { kind: "map" });
    await advance(17);
    assert.equal((await owner.take("outcome", ({ seq }) => seq === 0)).status, "applied");
    const popup = world.getEntityById(hero.PLAYER.popup);
    const tab = popup.POPUP.horizontalIndex, position = { ...hero.POSITION };
    assert.equal(popup.POPUP.tabs[tab], "map");
    axes(owner, 1, "edge");
    send(2, { kind: "down" });
    await advance(10);
    assert.equal((await owner.take("outcome", ({ seq }) => seq === 2)).status, "applied");
    assert.deepEqual(hero.MOVABLE.orientations, ["right"]);
    assert.equal(popup.POPUP.verticalIndezes[tab], 1);
    axes(owner, 3, "neutral");
    await advance(17);
    assert.equal(popup.POPUP.verticalIndezes[tab], 1);
    assert.deepEqual(hero.POSITION, position);
  } finally { await server.close(); }
});

test("portal transfer replaces the actor view and fences the old scope", async () => {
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

test("transfer waits for already queued chunks instead of closing a responsive reader", async () => {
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

test("only the owner can reclaim a full server seat", async () => {
  const server = await createGameServer({ engine, manual: true, transient: true });
  try {
    const owner = await attach(server, "Owner");
    const { id, token } = owner.welcome;
    for (let i = 0; i < 9; i++) await attach(server, `Player${i}`);
    const denied = async (message, code) => {
      const peer = await open(server);
      const closed = once(peer.socket, "close", { signal: AbortSignal.timeout(3000) });
      peer.send({ type: "join", ...message });
      await peer.delivered();
      server.step();
      assert.equal((await closed)[0], code);
    };
    await denied({ claim: { id, token: "x".repeat(43) } }, 1008);
    await denied({ username: "Extra" }, 1008);
    const closed = once(owner.socket, "close", { signal: AbortSignal.timeout(3000) });
    const resumed = await attach(server, undefined, { id, token });
    assert.equal((await closed)[0], 1008);
    assert.equal(resumed.reset.actor, owner.reset.actor);
  } finally { await server.close(); }
});

test("returns to the same owned character and retains earned classes after a restart", async () => {
  const file = path.join(directory, "restart.save");
  let server = await createGameServer({ engine, file });
  try {
    const peer = await open(server);
    peer.send({ type: "join", username: "Persistent" });
    const welcome = await peer.take("welcome");
    const { reset } = await loadView(peer);
    const world = server.simulation.worldFor(welcome.id);
    const hero = world.getEntityById(reset.actor);
    hero.STATS.xp = 37;
    hero.PLAYER.defeatedUnits.fireNomad = 1;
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
    const components = state.snapshot.entities.find(([id]) => id === next.actor)[1];
    assert.equal(components.STATS.xp, 37);
    assert.ok(components.PLAYER.unlockedClasses.includes("knight"));
  } finally { await server.close(); }
});

test("only startup admins can ban players and bans survive a restart", async () => {
  const file = path.join(directory, "administration.save");
  let server = await createGameServer({ engine, file });
  const claim = ({ id, token }) => ({ id, token });
  try {
    const alice = await attach(server, "Alice", undefined, false);
    const bob = await attach(server, "Bob", undefined, false);
    await server.close();
    server = await createGameServer({ engine, file, adminIds: [alice.welcome.id] });
    const admin = await attach(server, undefined, claim(alice.welcome), false);
    const guest = await attach(server, undefined, claim(bob.welcome), false);
    const world = server.simulation.worldFor(admin.welcome.id);
    const hero = world.getEntityById(admin.reset.actor);
    assert.equal(hero.PLAYER.admin, true);
    assert.equal(world.metadata.serverCommand(guest.welcome.id, ["ban", "Alice"]), "Commands disabled!");
    const closed = once(guest.socket, "close", { signal: AbortSignal.timeout(3000) });
    engine.submitChat(world, hero, "/server ban Bob");
    assert.equal((await closed)[0], 1008);
    const restarted = once(admin.socket, "close", { signal: AbortSignal.timeout(3000) });
    engine.submitChat(world, hero, "/server restart");
    assert.equal((await restarted)[0], 1012);
    const deadline = AbortSignal.timeout(3000);
    while (server.simulation.world === world)
      await require("node:timers/promises").setTimeout(20, undefined, { signal: deadline });
    const returning = await attach(server, undefined, claim(alice.welcome), false);
    const resumed = server.simulation.worldFor(returning.welcome.id);
    assert.equal(resumed.metadata.gameEntity.LEVEL.serverPlayers.find(({ id }) => id === bob.welcome.id).status, "banned");
  } finally { await server.close(); }
});

test("sends small sight changes relative to the installed view", async () => {
  const server = await createGameServer({ engine, manual: true, transient: true });
  try {
    const peer = await attach(server, "Sight");
    for (let frame = 0; frame < 80; frame++) server.simulation.step();
    peer.send({ type: "resync", view: peer.reset.view, rev: 0 });
    await peer.delivered();
    server.publish();
    const { reset, state } = await loadView(peer);
    const before = state.cells.filter((_, index) => index % 2 === 0);
    assert.ok(before.length >= 50, "fixture needs a noncontiguous sight mask");
    server.simulation.step();
    const { world } = server.simulation;
    world.metadata.visibleCells = new Set(before);
    server.publish();
    const middle = await peer.take("delta", frame => frame.view === reset.view);
    peer.send({ type: "applied", view: reset.view, rev: middle.rev });
    await peer.delivered();
    const removed = before[7], added = state.cells[3];
    server.simulation.step();
    world.metadata.visibleCells = new Set([...before.filter(cell => cell !== removed), added]);
    server.publish();
    const delta = await peer.take("delta", frame => frame.view === reset.view);
    const body = engine.decodeWireState(delta.data);
    assert.deepEqual(body.sight, [[removed], [added]]);
    assert.equal(body.visibleCells, null);
    assert.equal(delta.base, middle.rev);
  } finally { await server.close(); }
});

test("advances an unchanged sequence with its exact clock rather than its entire component", async () => {
  const server = await createGameServer({ engine, manual: true, transient: true });
  try {
    const world = server.simulation.world;
    const entity = world.createEntity();
    const id = world.getEntityId(entity);
    const pointer = { name: "pointerArrow", args: {}, particles: {}, elapsed: 9.5, reference: 1 };
    world.addComponentToEntity(entity, "SEQUENCABLE", { states: { pointer } });
    world.addComponentToEntity(entity, "LEVEL_MENU", {});
    world.cleanup();
    const peer = await attach(server, "Clocks");
    assert.deepEqual(new Map(peer.state.snapshot.entities).get(id).SEQUENCABLE.states.pointer, pointer);
    pointer.elapsed = 99.25;
    server.step();
    const delta = await peer.take("delta");
    const body = engine.decodeWireState(delta.data);
    assert.deepEqual(body.clocks.find(([owner]) => owner === id), [id, "pointer", 99.25]);
    assert.equal(new Map(body.snapshot.entities).get(id)?.SEQUENCABLE, undefined);

    // A structural change still sends the complete component, not a timer patch.
    pointer.args = { updated: true };
    pointer.elapsed = 107.75;
    server.step();
    const changed = engine.decodeWireState((await peer.take("delta")).data);
    assert.equal(changed.clocks?.some(([owner]) => owner === id) || false, false);
    assert.deepEqual(new Map(changed.snapshot.entities).get(id).SEQUENCABLE.states.pointer, pointer);
  } finally { await server.close(); }
});

test("updates retained dialog timing without resending its unchanged text", async () => {
  const server = await createGameServer({ engine, manual: true, transient: true });
  try {
    const world = server.simulation.world;
    const entity = world.createEntity();
    const id = world.getEntityId(entity);
    const initialArgs = { text: [engine.none], timestamp: 0, active: true, lengthOffset: 0 };
    const dialog = { name: "dialogText", args: { ...initialArgs }, initialArgs,
      particles: {}, elapsed: 9.5, started: 0, reference: 1 };
    world.addComponentToEntity(entity, "SEQUENCABLE", { states: { dialog } });
    world.addComponentToEntity(entity, "LEVEL_MENU", {});
    world.cleanup();
    const peer = await attach(server, "DialogClock");
    assert.deepEqual(new Map(peer.state.snapshot.entities).get(id).SEQUENCABLE.states.dialog, dialog);
    dialog.args.timestamp = 99.25;
    dialog.args.active = false;
    dialog.elapsed = 101.25;
    server.step();
    const body = engine.decodeWireState((await peer.take("delta")).data);
    assert.deepEqual(body.clocks?.find(([owner]) => owner === id),
      [id, "dialog", 101.25, { timestamp: 99.25, active: false }]);
    assert.equal(new Map(body.snapshot.entities).get(id)?.SEQUENCABLE, undefined);

    dialog.args.text = [engine.none, engine.none];
    server.step();
    const changed = engine.decodeWireState((await peer.take("delta")).data);
    assert.equal(changed.clocks?.some(([owner]) => owner === id) || false, false);
    assert.deepEqual(new Map(changed.snapshot.entities).get(id).SEQUENCABLE.states.dialog, dialog);
  } finally { await server.close(); }
});

test("holds just four sent deltas behind ACK stall and starts fresh lineage on repair", async () => {
  let now = 0;
  const limited = [];
  const server = await createGameServer({ engine, manual: true, transient: true, clock: () => now,
    observe: (event) => limited.push(event) });
  try {
    const peer = await attach(server, "Lineage");
    // Let the joined actor finish the menu's initial terrain reveal.
    for (let frame = 0; frame < 70; frame++) { now += 34; server.simulation.step(now); }
    peer.send({ type: "resync", view: peer.reset.view, rev: 0 });
    await peer.delivered();
    server.step();
    const { reset: { view, scope } } = await loadView(peer);
    // Keep the first write in progress while step advances the dirty view.
    // These are not four ready-to-send packets waiting on the same deflater.
    for (let i = 0; i < 3; i++) { now += 100; server.step(); }
    const first = await peer.take("delta");
    await peer.delivered();
    assert.equal(first.rev, 1);
    assert.equal(peer.inbox.filter(({ type }) => type === "delta").length, 0);
    const sent = [first];
    for (let i = 0; i < 3; i++) {
      now += 100;
      server.step();
      sent.push(await peer.take("delta"));
    }
    assert.equal(sent[1].tick, first.tick + 3);
    for (let i = 0; i < 6; i++) { now += 100; server.step(); }
    await peer.delivered();
    assert.equal(peer.inbox.filter(({ type }) => type === "delta").length, 0);
    assert.deepEqual(sent.map((delta) => [delta.view, delta.base, delta.rev]),
      [[view, 0, 1], [view, 1, 2], [view, 2, 3], [view, 3, 4]]);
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

test("keeps the native Dungeon room crossing in the current view", async () => {
  const server = await createGameServer({ engine, manual: true, transient: true });
  try {
    const peer = await attach(server, "RoomCrossing");
    const { simulation } = server;
    const actor = simulation.world.getEntityById(peer.reset.actor);
    simulation.world.metadata.warpPlayer(peer.reset.actor, "LEVEL_TUTORIAL",
      actor.SPAWNABLE.classKey, actor.SPAWNABLE.hairColor, false);
    server.step();
    const { reset } = await loadView(peer);
    const world = simulation.worldFor(peer.welcome.id);
    const hero = world.getEntityById(reset.actor);
    const cameraId = hero.PLAYER.interface.camera;
    const camera = world.getEntityById(cameraId);
    const door = world.getEntities(["IDENTIFIABLE"]).find((entity) => entity.IDENTIFIABLE.name === "center:door");
    const { size } = world.metadata.gameEntity.LEVEL;
    const wrap = (value) => (value + size) % size;
    for (let i = 0; i < 10; i++) simulation.step();
    door.LOCKABLE.locked = false;
    let rev = 0;
    const step = async (position) => {
      engine.moveEntity(world, hero, position);
      for (let i = 0; i < 4; i++) simulation.step();
      server.step();
      const delta = await peer.take("delta");
      assert.deepEqual([delta.view, delta.base, delta.rev], [reset.view, rev, rev + 1]);
      peer.send({ type: "applied", view: reset.view, rev: ++rev });
      await peer.delivered();
      return engine.decodeWireState(delta.data);
    };
    for (let y = wrap(hero.POSITION.y - 1);; y = wrap(y - 1)) {
      await step({ x: door.POSITION.x, y });
      if (y === door.POSITION.y) break;
      assert.ok(rev < size);
    }
    const oldRoom = { ...camera.POSITION };
    const next = { x: door.POSITION.x, y: wrap(door.POSITION.y - 1) };
    const body = await step(next);
    assert.notDeepEqual(camera.POSITION, oldRoom);
    assert.deepEqual(new Map(body.snapshot.entities).get(reset.actor).POSITION, next);
    const cells = new Set(body.cells);
    const { renderedColumns, renderedRows } = world.metadata.dimensions;
    for (let dx = -Math.ceil(renderedColumns / 2); dx <= Math.ceil(renderedColumns / 2); dx++)
      for (let dy = -Math.ceil(renderedRows / 2); dy <= Math.ceil(renderedRows / 2); dy++)
        assert.ok(cells.has(wrap(camera.POSITION.x + dx) * size + wrap(camera.POSITION.y + dy)));
  } finally { await server.close(); }
});

test("splits a large delta without resetting the view or dropping its base", async () => {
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
    const parts = [await peer.take("deltaPart")];
    while (parts.length < parts[0].parts) parts.push(await peer.take("deltaPart"));
    const data = engine.decodeWireState(JSON.parse(parts.map(part => part.data).join("")));
    assert.equal(data.snapshot.entities.find(([, row]) => row.LEVEL)[1].LEVEL.cooperativeRewards.length, 2400);
    peer.send({ type: "applied", view: peer.reset.view, rev: parts[0].rev });
    await peer.delivered();
    now += 100;
    server.step();
    const next = await peer.take("delta");
    assert.equal(next.base, parts[0].rev);
    assert.equal(next.view, peer.reset.view);
  } finally { await server.close(); }
});

for (const [earlier, ready] of [[1, true], [0, true], [1, false]]) {
  test(`held loot follows first eligible WebSocket receipt: earlier=${earlier}, ready=${ready}`, async () => {
    let now = 0;
    const server = await createGameServer({ engine, manual: true, transient: true, clock: () => now });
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
