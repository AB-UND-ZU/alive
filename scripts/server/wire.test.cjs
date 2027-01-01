const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { once, EventEmitter } = require("node:events");
const { mkdir, mkdtemp, rm, rmdir } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const path = require("node:path");
const { WebSocket } = require("ws");
const { buildServer } = require("./build.cjs");
const { createGameServer } = require("./transport.cjs");
const { createPersistence } = require("./persistence.cjs");

let directory, engine;
before(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "alive-wire-"));
  const outfile = path.join(directory, "engine.cjs");
  await buildServer({
    stdin: {
      contents: `export { writing } from "./src/engine/changes";
        export { popupTarget } from "./src/engine/systems/popupInput";
        export { submitChat } from "./src/engine/systems/popup";
        export * from "./src/engine/protocol/server";
        export { appendPart, envelopeBytes } from "./src/engine/protocol/parts";
        export { decodeFrame } from "./src/engine/network/networkState";
        export { placeDrop } from "./src/features/items/helpers";
        export { moveEntity } from "./src/engine/systems/map";
        export { createCell } from "./src/bindings/creation";
        export { giveItems } from "./src/testing/harness";
        export { mapCellBase } from "./src/engine/mapPresentation";
        export { cellNames } from "./src/bindings/creation";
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
    send(message) { socket.send(JSON.stringify(message)); },
    async take(type, matches = () => true) {
      const deadline = signal();
      while (true) {
        const index = inbox.findIndex((entry) =>
          (Array.isArray(type) ? type.includes(entry.type) : entry.type === type) && matches(entry));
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
  const state = engine.decodeFrame(JSON.parse(json));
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
  return { ...peer, welcome, ...await loadView(peer) };
}

test("rejects malformed joins", async () => {
  const server = await createGameServer({ engine, manual: true, transient: true });
  try {
    const peer = await open(server);
    peer.socket.send(JSON.stringify({ type: "join", username: 42 }));
    assert.equal((await peer.take("error")).code, "protocol");
    assert.ok(!peer.inbox.some(({ type }) => type === "welcome"));
  } finally { await server.close(); }
});

test("pongs and receipts carry monotonic event time through idle gaps", async () => {
  let now = 0;
  const server = await createGameServer({ engine, transient: true, clock: () => now });
  try {
    const peer = await open(server);
    peer.send({ type: "join", username: "Timing" });
    await peer.delivered();
    now = 42;
    await peer.take("welcome");
    const { reset } = await loadView(peer);
    peer.send({ type: "ping", id: 12 });
    const pong = await peer.take("pong");
    assert.equal(pong.id, 12);
    assert.equal(pong.tick, 1);
    assert.equal(pong.time, 42);
    assert.ok(pong.next > pong.time);
    now += 5;
    axes(peer, 0, reset.scope);
    const receipt = await peer.take("receipt");
    assert.equal(receipt.assignedTick, pong.tick + 1);
    assert.equal(receipt.time, 47);
    assert.equal(receipt.backlog, 0);
  } finally { await server.close(); }
});

async function finishOpening(server, peer) {
  const { simulation } = server;
  const hero = simulation.world.getEntityById(peer.reset.actor);
  assert.ok(hero.SEQUENCABLE.states.vision);
  for (let tick = 0; tick < 65; tick++) simulation.step(0);
  assert.ok(!hero.SEQUENCABLE.states.vision);
  // A change in sight publishes even before the quiet interval expires.
  server.publish(350);
  const delta = await peer.take("delta");
  assert.equal(delta.tick, simulation.tick);
  peer.send({ type: "applied", view: peer.reset.view, rev: delta.rev });
  await peer.delivered();
}

test("publishes quiet world state once per 350 ms but does not wait on a native footstep", async () => {
  let now = 0;
  const server = await createGameServer({ engine, manual: true, transient: true, clock: () => now });
  try {
    const peer = await attach(server, "WorldCadence");
    await finishOpening(server, peer);
    const { simulation } = server;
    simulation.step(now = 349);
    server.publish(350);
    await peer.delivered();
    assert.ok(!peer.inbox.some(({ type }) => type === "delta"), "early idle publication");
    simulation.step(now = 350);
    server.publish(350);
    const idle = await peer.take("delta");
    assert.equal(idle.tick, simulation.tick);
    const { actor, x, y } = stageLane(server, peer);
    // A push or a teleport moves the actor without an input sequence.
    simulation.step(now += 34);
    server.publish(350);
    const displaced = engine.decodeFrame((await peer.take("delta")).data);
    assert.deepEqual(displaced.snapshot.entities.find(([id]) => id === peer.reset.actor)[1].POSITION, { x, y });
    axes(peer, 0);
    await peer.take("receipt");
    simulation.step(now += 34);
    assert.deepEqual(actor.POSITION, { x: x + 1, y });
    server.publish(350);
    const moved = await peer.take("delta");
    assert.equal(moved.tick, simulation.tick);
  } finally { await server.close(); }
});

test("keeps repeated blocked steps on the world clock without delaying a new pose", async () => {
  let now = 0;
  const server = await createGameServer({ engine, manual: true, transient: true, clock: () => now });
  try {
    const peer = await attach(server, "WallCadence");
    await finishOpening(server, peer);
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
      server.publish(350);
    };
    const edge = async (seq) => {
      axes(peer, seq);
      await peer.take("receipt", (message) => message.seq === seq);
    };
    const delta = async (seq) => {
      const message = await peer.take("delta");
      const state = engine.decodeFrame(message.data);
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
    await edge(1);
    step(first + 100, 1);
    await peer.delivered();
    assert.ok(!peer.inbox.some(({ type }) => type === "delta"), "early duplicate blocked state");
    await edge(2);
    step(first + 349, 2);
    await peer.delivered();
    assert.ok(!peer.inbox.some(({ type }) => type === "delta"), "quiet interval advanced before 350 ms");
    await edge(3);
    step(first + 350, 3);
    await delta(3);
    engine.moveEntity(world, actor, { x: x + 3, y });
    await edge(4);
    step(now + 34, 4);
    const { snapshot } = await delta(4);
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
    const drop = anchor.SEQUENCABLE.states.weather.args.drops[0];
    assert.deepEqual(drop.position, target);
    assert.deepEqual(anchor.SEQUENCABLE.states.weather.particles, {});
    // Targeted rain sends explicit drops. Only ambient rain uses seeded batches.
    const drops = body => new Map(body.snapshot.entities).get(source).SEQUENCABLE.states.weather.args.drops;
    const rain = [{ ...drop, position: { ...target } }];
    assert.equal(soil.FARMABLE.watered, false);

    const sample = async (peer, tick) => {
      const message = await peer.take("delta", (frame) => frame.tick === tick);
      peer.send({ type: "applied", view: peer.reset.view, rev: message.rev });
      await peer.delivered();
      return engine.decodeFrame(message.data);
    };
    server.publish();
    const [startedA, startedB] = await Promise.all([sample(a, simulation.tick), sample(b, simulation.tick)]);
    const weather = (body) => body.events.find((event) => event.effect === "targeted-weather" && event.source === source);
    const start = weather(startedA);
    assert.ok(start && start.tick <= simulation.tick);
    assert.deepEqual(start.cells, [cell]);
    assert.deepEqual(weather(startedB), start);
    assert.deepEqual(drops(startedA), rain);
    assert.deepEqual(drops(startedB), rain);

    for (let i = 0; i < 250 && !soil.FARMABLE.watered; i++) simulation.step();
    assert.equal(soil.FARMABLE.watered, true);
    const committedTick = simulation.tick;
    server.publish();
    const [wetA, wetB] = await Promise.all([sample(a, committedTick), sample(b, committedTick)]);
    const impact = (body) => body.events.find((event) => event.effect === "terrain" && event.targets.includes(soilId));
    const wet = (body) => body.snapshot.entities.find(([id]) => id === soilId)?.[1].FARMABLE?.watered;
    assert.equal(wet(wetA), true);
    assert.equal(wet(wetB), true);
    const cue = impact(wetA).cue;
    assert.equal(cue.action.actor[2], source);
    assert.deepEqual(cue, { action: cue.action, commit: committedTick, phase: "terrain", occurrence: 0 });
    assert.equal(impact(wetA).time, simulation.serverTime);
    assert.deepEqual(impact(wetA), { cue, time: simulation.serverTime, kind: "effect", id: impact(wetA)?.id, tick: committedTick,
      effect: "terrain", source, targets: [soilId], cells: [cell] });
    assert.deepEqual(impact(wetB), impact(wetA));
    // The same drop carries the splash. No impact entity is sent.
    for (const frame of [wetA, wetB])
      assert.ok(!frame.snapshot.entities.some(([, entity]) => entity.LIQUID));

    a.send({ type: "resync", view: a.reset.view, rev: null });
    await a.delivered();
    server.publish();
    const repaired = await loadView(a);
    assert.ok(repaired.reset.view > a.reset.view);
    assert.equal(wet(repaired.state), true);
    assert.deepEqual(drops(repaired.state), [{ ...rain[0], landed: true }]);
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
    server.pausePublication(true);
    server.publish();
    for (let i = 0; i < 100 && dummy.STATS.hp === health; i++) server.step();
    const result = await caster.take("outcome");
    assert.equal(result.status, "started", JSON.stringify(result));
    assert.ok(actor.STATS.mp < 20 && dummy.STATS.hp < health);
    const impactTick = simulation.tick;
    for (const [i, peer] of peers.entries()) {
      const first = await peer.take("hint", m => m.rows.some(r => r.kind === "launch"));
      assert.equal(first.view, views[i].reset.view);
      assert.equal(first.tick, result.commitTick);
      const launch = first.rows.find(r => r.kind === "launch");
      assert.equal(launch.actor, caster.reset.actor);
      assert.equal(launch.cast.id, result.effectId);
      assert.equal(launch.cast.name, "castBeam1");
      assert.ok(first.rows.every(r => r.next >= first.time));
    }
    server.pausePublication(false);
    server.publish();
    const [a, b] = await Promise.all(peers.map(async (peer, i) => engine.decodeFrame((await peer.take("delta",
      (frame) => frame.tick === impactTick && frame.view === views[i].reset.view)).data)));
    const start = (body) => body.events.find(({ effect, source }) => effect === "launch" && source === result.effectId);
    const hit = (body) => body.events.find((event) => event.effect === "impact" && event.targets.includes(target));
    assert.equal(start(a)?.tick, result.commitTick);
    assert.deepEqual(start(a).cue.action, result.action);
    assert.equal(start(a).cue.commit, result.commit);
    assert.equal(start(a).cue.action.command.seq, 0);
    assert.equal(start(b).cue.action.command, undefined);
    assert.deepEqual(start(a).cue.action.actor, start(b).cue.action.actor);
    assert.equal(start(a).id, start(b).id);
    assert.equal(hit(a)?.tick, impactTick);
    assert.equal(hit(a).id, hit(b).id);
    assert.equal(hit(b).cue?.action.command, undefined);
    assert.deepEqual(hit(a).targets, hit(b).targets);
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
    assert.ok(parts.every((part) => Buffer.byteLength(JSON.stringify(part)) <= engine.envelopeBytes));
    const json = parts.map(({ data }) => data).join("");
    assert.equal(Buffer.byteLength(json), first.bytes);
    assert.ok(!json.includes("\uFFFD"));
    assert.ok(engine.decodeFrame(JSON.parse(json)).snapshot.entities.some(([id]) => id === reset.actor));
  } finally { await server.close(); }
});

test("uses the negotiated compression context and sends a small unchanged delta", async () => {
  const server = await createGameServer({ engine, manual: true, transient: true });
  try {
    const { capturePublication } = server.simulation;
    // Hold the worker model fixed. No world rows change between these
    // two committed clock samples, regardless of menu terrain reveal.
    server.simulation.capturePublication = (...args) => {
      const cut = capturePublication(...args);
      if (!args[0]) for (const page of cut.cuts) {
        page.read = ({ realm }) => ({ realm, rows: [], first: 2, rootsDone: true });
      }
      return cut;
    };
    const peer = await attach(server, "Context");
    assert.match(peer.extensions, /^permessage-deflate/);
    assert.ok(!peer.extensions.includes("server_no_context_takeover"));
    server.step();
    const delta = await peer.take("delta");
    assert.deepEqual(engine.decodeFrame(delta.data).snapshot.entities, []);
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

const axes = (peer, seq, scope = peer.reset.scope) =>
  peer.send({ type: "cmd", scope, seq, verb: { kind: "axes", dirs: ["right"] } });

test("bounds movement independently of pause and cancels outstanding steps", async () => {
  let now = 0;
  const server = await createGameServer({ engine, manual: true, transient: true, clock: () => now });
  try {
    const peer = await attach(server, "Pressure");
    const { actor, x, y } = stageLane(server, peer);
    for (let seq = 0; seq < 10; seq++) axes(peer, seq);
    peer.send({ type: "cmd", scope: peer.reset.scope, seq: 10, verb: { kind: "pause", paused: true } });
    await peer.delivered();
    server.step(now += 34);
    for (let i = 0; i <= 10; i++) {
      const result = await peer.take("outcome", frame => frame.seq === i);
      assert.equal(result.reason, i < 3 ? "paused" : i === 10 ? "ok" : "busy");
    }
    assert.deepEqual(actor.POSITION, { x, y });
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
    assert.equal((await peer.take("outcome")).status, "applied");
    axes(peer, 1);
    assert.equal((await peer.take("outcome")).reason, "paused");
    pause(2, false);
    axes(peer, 3);
    await peer.delivered();
    assert.deepEqual(actor.POSITION, { x, y });
    server.step(now += 34);
    const outcomes = [await peer.take("outcome"), await peer.take("outcome")];
    assert.deepEqual(outcomes.map(({ seq, status }) => [seq, status]), [[2, "applied"], [3, "applied"]]);
    assert.deepEqual(actor.POSITION, { x: x + 1, y });
  } finally { await server.close(); }
});

test("expires a stale step after a stalled drain and accepts a fresh one", async () => {
  let now = 0;
  const server = await createGameServer({ engine, manual: true, transient: true, clock: () => now });
  try {
    const peer = await attach(server, "Stall");
    const { actor, x, y } = stageLane(server, peer);
    axes(peer, 0);
    await peer.take("receipt");
    server.step(now += 1000);
    assert.equal((await peer.take("outcome")).status, "expired");
    assert.deepEqual(actor.POSITION, { x, y });
    axes(peer, 1);
    await peer.take("receipt");
    server.step(now += 34);
    assert.equal((await peer.take("outcome")).status, "applied");
    assert.deepEqual(actor.POSITION, { x: x + 1, y });
  } finally { await server.close(); }
});

test("sequences deduplicate and stale scopes cannot change a seat", async () => {
  const server = await createGameServer({ engine, manual: true, transient: true });
  try {
    const peer = await attach(server, "Scope");
    axes(peer, 0, peer.reset.scope + 10);
    const denial = await peer.take("outcome");
    assert.equal(denial.reason, "stale-scope");
    axes(peer, 0);
    assert.deepEqual(await peer.take("outcome"), denial);
    const closed = once(peer.socket, "close", { signal: AbortSignal.timeout(3000) });
    axes(peer, 2);
    assert.equal((await peer.take("error")).code, "sequence");
    assert.equal((await closed)[0], 1013);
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
    const packets = [190, 260, 212, 247].map((delay, seq) => ({ seq, at: start + seq * 293 + delay }));
    for (let frame = 0; frame < 60; frame++) {
      now += 34;
      while (packets[0]?.at <= now) {
        axes(peer, packets.shift().seq);
        await peer.delivered();
      }
      server.step();
    }
    assert.deepEqual(actor.POSITION, { x: x + 4, y });
    assert.equal(peer.inbox.filter(({ type }) => type === "receipt").length, 4);
  } finally { await server.close(); }
});

test("rejoin keeps the actor, cancels uncommitted commands and never replays controls", async () => {
  let now = 0;
  const server = await createGameServer({ engine, manual: true, transient: true, clock: () => now });
  try {
    const first = await attach(server, "Rejoin");
    for (let i = 0; i < 8; i++) { now += 34; server.step(); }
    const { actor, x, y } = stageLane(server, first);
    axes(first, 0);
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
    assert.deepEqual(await resumed.take("outcome"), { type: "outcome", conn, seq: 0,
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

test("a shared view keeps movement clocks and private replies with their owner", async () => {
  const server = await createGameServer({ engine, manual: true, transient: true });
  try {
    const owner = await attach(server, "Owner");
    const reader = await attach(server, "Reader");
    const { simulation } = server;
    const peers = [owner, reader];
    // Let both opening vision animations settle before testing shared encoding.
    for (let frame = 0; frame < 80; frame++) simulation.step();
    for (const peer of peers) peer.send({ type: "resync", view: peer.reset.view, rev: 0 });
    await Promise.all(peers.map(peer => peer.delivered()));
    server.publish();
    const views = await Promise.all(peers.map(loadView));
    simulation.step();
    const actor = simulation.world.getEntityById(owner.reset.actor);
    simulation.reply(owner.welcome.id, ["Private output"]);
    actor.MOVABLE.lastInteraction = 1234;
    actor.MOVABLE.orientations = ["up"];
    const clock = actor.MOVABLE.reference;
    simulation.world.getEntityById(clock).REFERENCE.delta = 17;
    server.publish();
    const deltas = await Promise.all(peers.map((peer, i) =>
      peer.take("delta", message => message.view === views[i].reset.view)));
    assert.ok(Array.isArray(deltas[0].data));
    assert.equal(deltas[0].data[0], deltas[1].data[0]);
    const [mine, theirs] = deltas.map(delta => new Map(engine.decodeFrame(delta.data).snapshot.entities));
    assert.deepEqual(mine.get(owner.reset.actor).MOVABLE.orientations, ["up"]);
    assert.equal(mine.get(clock).REFERENCE.delta, 17);
    assert.ok(mine.has(actor.PLAYER.popup));
    assert.equal(theirs.get(owner.reset.actor)?.MOVABLE, undefined);
    const publicClock = theirs.get(clock)?.REFERENCE ?? new Map(views[1].state.snapshot.entities).get(clock).REFERENCE;
    assert.equal(publicClock.delta, 0);
    assert.ok(!theirs.has(actor.PLAYER.popup));
  } finally { await server.close(); }
});

test("Map sends explored terrain once to the owner after opening the reader", async () => {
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
    server.publish(350);
    await owner.delivered();
    const messages = owner.inbox.map(({ type }) => type);
    assert.ok(messages.includes("delta"));
    assert.ok(!messages.includes("mapPart") || messages.indexOf("delta") < messages.indexOf("mapPart"));
    now = 350;
    server.publish(350);
    assert.deepEqual(limits, [], "Map must not exceed the gameplay state envelope");
    const [delta, side] = await Promise.all([
      owner.take("delta", (frame) => frame.view === main),
      witness.take("delta", (frame) => frame.view === other),
    ]);
    assert.equal(delta.view, main);
    assert.equal(side.view, other);
    assert.equal(delta.base, 0);
    assert.equal(engine.decodeFrame(delta.data).snapshot.entities.some(([, parts]) => parts.LEVEL?.cells?.length), false);
    const first = await owner.take("mapPart");
    assert.equal(first.view, main);
    assert.equal(first.atRev, delta.rev);
    const parts = [first];
    while (parts.length < first.parts) parts.push(await owner.take("mapPart"));
    const packed = parts.map(({ data }) => data).join("");
    assert.equal(Buffer.byteLength(packed), first.bytes);
    const map = JSON.parse(packed);
    assert.equal(map.popup, hero.PLAYER.popup);
    const { x, y } = hero.POSITION;
    const level = world.metadata.gameEntity.LEVEL;
    assert.equal(map.terrain.length, level.size);
    assert.equal(engine.cellNames[map.terrain[x].charCodeAt(y) - engine.mapCellBase], level.cells[x][y]);
    assert.equal(map.zoom, undefined);
    now += 350;
    server.publish();
    await owner.delivered();
    assert.equal(owner.inbox.some(({ type }) => type === "mapPart"), false);
    await witness.delivered();
    assert.equal(witness.inbox.some(({ type }) => type === "mapPart"), false);
  } finally { await server.close(); }
});

for (const kind of ["down", "up", "tab", "backtab"]) {
  test(`rejects client-only ${kind} navigation on the wire`, async () => {
    const server = await createGameServer({ engine, manual: true, transient: true });
    try {
      const owner = await attach(server, "MapOwner");
      const closed = once(owner.socket, "close", { signal: AbortSignal.timeout(3000) });
      owner.send({ type: "cmd", scope: owner.reset.scope, seq: 0, verb: { kind } });
      assert.equal((await closed)[0], 1008);
    } finally { await server.close(); }
  });
}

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
    axes(traveler, 0);
    assert.equal((await traveler.take("outcome")).reason, "stale-scope");
  } finally { await server.close(); }
});

test("transfer fences a large unfinished join before it can write an obsolete scene", async () => {
  let now = 0;
  const server = await createGameServer({ engine, manual: true, transient: true, clock: () => now });
  try {
    const peer = await open(server);
    // Built-in signs fit in the initial write window. Use a custom sign to
    // guarantee the old view still has unsent parts when the player transfers.
    const sign = server.simulation.world.getEntities(["IDENTIFIABLE", "POPUP"])
      .find(entity => entity.IDENTIFIABLE.name === "updates_sign");
    sign.POPUP.dialogs = [{ title: "x".repeat(256 * 1024), content: [] }];
    server.pausePublication(true);
    peer.send({ type: "join", username: "Queued" });
    await peer.delivered();
    server.step(now += 34);

    // Transfer while the join cut is frozen on the authority.
    const world = server.simulation.world;
    const actor = world.getEntities(["PLAYER"]).find((entity) => entity.PLAYER.username === "Queued");
    const actorId = world.getEntityId(actor);
    world.metadata.warpPlayer(actorId, "LEVEL_TUTORIAL", actor.SPAWNABLE.classKey, actor.SPAWNABLE.hairColor, false);
    server.step(now += 34);

    const welcome = await peer.take("welcome");
    server.pausePublication(false);
    const { reset } = await loadView(peer);
    assert.equal(reset.reason, "transfer");
    assert.equal(reset.realm, "LEVEL_TUTORIAL");
    assert.equal(reset.actor, server.simulation.actorId(welcome.id));
    assert.ok(!peer.inbox.some(message => message.type === "fullPart" && message.view !== reset.view));
  } finally { await server.close(); }
});

test("only the owner can reclaim a full server seat", async () => {
  const server = await createGameServer({ engine, manual: true, transient: true, maxPlayers: 2 });
  try {
    const owner = await attach(server, "Owner");
    const { id, token } = owner.welcome;
    await attach(server, "Other");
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
    // Restart now also installs the four world indexes on the publication worker.
    const deadline = AbortSignal.timeout(15000);
    while (server.simulation.world === world)
      await require("node:timers/promises").setTimeout(20, undefined, { signal: deadline });
    const returning = await attach(server, undefined, claim(alice.welcome), false);
    const resumed = server.simulation.worldFor(returning.welcome.id);
    assert.equal(resumed.metadata.gameEntity.LEVEL.serverPlayers.find(({ id }) => id === bob.welcome.id).status, "banned");
  } finally { await server.close(); }
});

test("keeps different exploration in the same window when two peers regain identical sight", async () => {
  const server = await createGameServer({ engine, manual: true, transient: true });
  try {
    const peers = [await attach(server, "Scout"), await attach(server, "Witness")];
    const { simulation } = server;
    const { world, actor, x, y } = stageLane(server, peers[0]);
    const other = world.getEntityById(peers[1].reset.actor);
    engine.moveEntity(world, other, { x, y });
    const target = engine.createCell(world, { x: x + 3, y }, "rock", "hidden", false).cell;
    engine.registerEntity(world, target);
    const id = world.getEntityId(target);
    for (const player of [actor, other]) {
      delete player.SEQUENCABLE.states.vision;
      player.LIGHT.visibility = 1;
    }
    actor.LIGHT.visibility = 4;
    simulation.step();
    for (const peer of peers) peer.send({ type: "resync", view: peer.reset.view, rev: 0 });
    await Promise.all(peers.map(peer => peer.delivered()));
    server.publish();
    const views = await Promise.all(peers.map(loadView));
    const fog = state => new Map(state.snapshot.entities).get(id)?.FOG?.visibility;
    assert.deepEqual(views.map(view => fog(view.state)), ["visible", "hidden"]);

    actor.LIGHT.visibility = 1;
    simulation.step();
    server.publish();
    const deltas = await Promise.all(peers.map((peer, i) =>
      peer.take("delta", message => message.view === views[i].reset.view)));
    const updates = deltas.map(delta => engine.decodeFrame(delta.data));
    assert.deepEqual(actor.PLAYER.sight, other.PLAYER.sight);
    assert.deepEqual(updates.map(fog), ["fog", undefined]);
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
    const actor = world.getEntityById(peer.reset.actor);
    engine.writing(actor.PLAYER).sight = Object.fromEntries(before.map(cell => [cell, true]));
    server.publish();
    const middle = await peer.take("delta", frame => frame.view === reset.view);
    peer.send({ type: "applied", view: reset.view, rev: middle.rev });
    await peer.delivered();
    const removed = before[7], added = state.cells[3];
    server.simulation.step();
    engine.writing(actor.PLAYER).sight = Object.fromEntries(before.map(cell => [cell, true]));
    delete actor.PLAYER.sight[removed];
    actor.PLAYER.sight[added] = true;
    server.publish();
    const delta = await peer.take("delta", frame => frame.view === reset.view);
    const body = engine.decodeFrame(delta.data);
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
    const dispose = { name: "entityDispose", args: {}, particles: {}, elapsed: 9.5, reference: 1 };
    world.addComponentToEntity(entity, "SEQUENCABLE", { states: { dispose } });
    world.addComponentToEntity(entity, "LEVEL_MENU", {});
    world.cleanup();
    const peer = await attach(server, "Clocks");
    assert.deepEqual(new Map(peer.state.snapshot.entities).get(id).SEQUENCABLE.states.dispose, dispose);
    engine.writing(dispose).elapsed = 99.25;
    server.step();
    const delta = await peer.take("delta");
    const body = engine.decodeFrame(delta.data);
    assert.deepEqual(body.clocks.find(([owner]) => owner === id), [id, "dispose", 99.25]);
    assert.equal(new Map(body.snapshot.entities).get(id)?.SEQUENCABLE, undefined);

    // A structural change still sends the complete component, not a timer patch.
    engine.writing(dispose).args = { delay: 200 };
    dispose.elapsed = 107.75;
    server.step();
    const changed = engine.decodeFrame((await peer.take("delta")).data);
    assert.equal(changed.clocks?.some(([owner]) => owner === id) || false, false);
    assert.deepEqual(new Map(changed.snapshot.entities).get(id).SEQUENCABLE.states.dispose, dispose);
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
    engine.writing(dialog.args).timestamp = 99.25;
    dialog.args.active = false;
    engine.writing(dialog).elapsed = 101.25;
    server.step();
    const body = engine.decodeFrame((await peer.take("delta")).data);
    assert.deepEqual(body.clocks?.find(([owner]) => owner === id),
      [id, "dialog", 101.25, { timestamp: 99.25, active: false }]);
    assert.equal(new Map(body.snapshot.entities).get(id)?.SEQUENCABLE, undefined);

    engine.writing(dialog.args).text = [engine.none, engine.none];
    server.step();
    const changed = engine.decodeFrame((await peer.take("delta")).data);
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
    // While the first cut is in flight the other two coalesce. The
    // successor starts on worker credit without requiring another step.
    const sent = [first, await peer.take("delta")];
    for (let i = 0; i < 2; i++) {
      now += 100;
      server.step();
      sent.push(await peer.take("delta"));
    }
    assert.equal(sent[1].tick, first.tick + 2);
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
      const delta = await peer.take(["delta", "deltaPart"]);
      assert.deepEqual([delta.view, delta.rev], [reset.view, rev + 1]);
      let data = delta.data;
      if (delta.type === "delta") assert.equal(delta.base, rev);
      else {
        const parts = engine.appendPart(delta);
        assert.ok(parts);
        while (parts.chunks.length < parts.parts) {
          const part = await peer.take("deltaPart");
          assert.deepEqual([part.view, part.rev, part.tick], [delta.view, delta.rev, delta.tick]);
          assert.ok(engine.appendPart(part, parts));
        }
        data = JSON.parse(parts.chunks.join(""));
      }
      peer.send({ type: "applied", view: reset.view, rev: ++rev });
      await peer.delivered();
      return engine.decodeFrame(data);
    };
    const oldRoom = { ...camera.POSITION };
    for (let y = wrap(hero.POSITION.y - 1); y !== door.POSITION.y; y = wrap(y - 1)) {
      await step({ x: door.POSITION.x, y });
      assert.deepEqual(camera.POSITION, oldRoom);
      assert.ok(rev < size);
    }
    const body = await step({ ...door.POSITION });
    const newRoom = { ...camera.POSITION };
    assert.notDeepEqual(newRoom, oldRoom);
    const crossing = new Map(body.snapshot.entities);
    assert.deepEqual(crossing.get(cameraId).POSITION, newRoom);
    assert.deepEqual(crossing.get(reset.actor).POSITION, door.POSITION);
    const cells = new Set(body.cells);
    const { renderedColumns, renderedRows } = world.metadata.dimensions;
    for (let dx = -Math.ceil(renderedColumns / 2); dx <= Math.ceil(renderedColumns / 2); dx++)
      for (let dy = -Math.ceil(renderedRows / 2); dy <= Math.ceil(renderedRows / 2); dy++)
        assert.ok(cells.has(wrap(camera.POSITION.x + dx) * size + wrap(camera.POSITION.y + dy)));
    const next = { x: door.POSITION.x, y: wrap(door.POSITION.y - 1) };
    const inside = await step(next);
    assert.deepEqual(camera.POSITION, newRoom);
    assert.deepEqual(new Map(inside.snapshot.entities).get(reset.actor).POSITION, next);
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
    engine.writing(level).cooperativeRewards = Array.from({ length: 4800 }, () => [{ stackable: "coin", amount: 1 }]);
    now += 100;
    server.step();
    const parts = [await peer.take("deltaPart")];
    assert.equal(limited[0]?.type, "delta");
    assert.ok(limited[0].bytes > engine.envelopeBytes);
    while (parts.length < parts[0].parts) parts.push(await peer.take("deltaPart"));
    const data = engine.decodeFrame(JSON.parse(parts.map(part => part.data).join("")));
    assert.equal(data.snapshot.entities.find(([, row]) => row.LEVEL)[1].LEVEL.cooperativeRewards.length, 4800);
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
  test(`loot follows first eligible WebSocket receipt: earlier=${earlier}, ready=${ready}`, async () => {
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
          dirs: [seat === 0 ? "right" : "left"],
        }});
        receipts.push(await peer.take("receipt"));
      }
      assert.ok(receipts[0].ordinal < receipts[1].ordinal);
      assert.equal(receipts[0].assignedTick, receipts[1].assignedTick);
      assert.deepEqual(drop.INVENTORY.items, [id]);
      now += 34;
      server.step();
      assert.equal(world.getEntityById(id).ITEM.carrier, peers[ready ? earlier : 1 - earlier].reset.actor);
      for (let frame = 0; frame < 12; frame++) server.step(now += 34);
      for (const [seat, peer] of peers.entries()) {
        const outcome = await peer.take("outcome");
        assert.equal(outcome.status, "applied");
        assert.equal(outcome.commitTick === receipts[0].assignedTick, ready || seat !== earlier);
      }
    } finally { await server.close(); }
  });
}

test("tracks completed saves independently of steps, failed writes and restarts", async () => {
  const file = path.join(directory, "checkpoints.save");
  const start = () => createGameServer({ engine, file, manual: true });
  let server = await start();
  try {
    const initial = server.simulation.progress;
    assert.deepEqual(server.checkpoint, initial);
    const pending = server.save();
    server.step();
    const captured = server.simulation.progress;
    server.step();
    assert.deepEqual(server.checkpoint, initial);
    await pending;
    assert.deepEqual(server.checkpoint, captured);
    assert.equal(server.simulation.progress.commit, captured.commit + 1);

    // Block replacement of the test file without touching a live server.
    await rm(file);
    await mkdir(file);
    try {
      const failure = server.save();
      server.step();
      await assert.rejects(failure);
      assert.deepEqual(server.checkpoint, captured);
    } finally {
      await rmdir(file);
    }

    const last = server.simulation.progress;
    await server.close();
    assert.deepEqual(server.checkpoint, last);
    server = await start();
    assert.deepEqual(server.checkpoint, last);
    server.step();
    assert.equal(server.simulation.progress.commit, last.commit + 1);
    assert.deepEqual(server.checkpoint, last);
  } finally {
    await server.close();
  }
});

for (const count of process.env.ALIVE_BENCHMARK ? [1, 2, 5, 10, 50] : [1, 10]) {
  test(`retains committed movement through a checkpoint for a group of ${count}`, async () => {
    const file = path.join(directory, `group-${count}.save`);
    let now = 0;
    const start = () => createGameServer({ engine, manual: true, file, clock: () => now });
    let server = await start();
    const step = () => {
      now += 1000 / 30;
      server.step();
    };
    const connect = async (claims) => {
      const peers = await Promise.all(Array.from({ length: count }, () => open(server)));
      await Promise.all(peers.map(async (peer, i) => {
        peer.send({ type: "join", ...(claims ? { claim: claims[i] } : { username: `Seat${i}` }) });
        await peer.delivered();
      }));
      if (!claims) {
        const onboard = server.save();
        step();
        await onboard;
        await new Promise(resolve => setImmediate(resolve));
      }
      step();
      return Promise.all(peers.map(async peer => ({
        ...peer, welcome: await peer.take("welcome"), ...await loadView(peer),
      })));
    };
    try {
      const peers = await connect();
      const claims = peers.map(({ welcome: { id, token } }) => ({ id, token }));
      for (let i = 0; i < 10; i++) step();
      const lane = stageLane(server, peers[0]);
      for (const peer of peers.slice(1)) {
        const player = lane.world.assertById(peer.reset.actor);
        engine.moveEntity(lane.world, player, { x: lane.x, y: lane.y });
        const frame = lane.world.assertById(player.MOVABLE.reference).REFERENCE;
        frame.delta = frame.tick;
        frame.suspended = true;
      }
      await Promise.all(peers.map(async peer => {
        axes(peer, 0);
        await peer.take("receipt");
      }));
      const saving = server.save();
      step();
      const point = server.simulation.progress;
      await saving;
      assert.deepEqual(server.checkpoint, point);
      const position = { x: lane.x + 1, y: lane.y };
      // Closing also saves. Verify the requested checkpoint before that flush.
      const saved = await createPersistence(file).load();
      const restored = engine.createHost(saved.world);
      assert.deepEqual(restored.progress, point);
      for (const peer of peers) {
        assert.deepEqual(restored.world.assertById(peer.reset.actor).POSITION, position);
        const outcome = await peer.take("outcome");
        assert.equal(outcome.status, "applied");
        assert.deepEqual(lane.world.assertById(peer.reset.actor).POSITION, position);
      }
      await server.close();
      server = await start();
      assert.deepEqual(server.simulation.progress, point);
      const resumed = await connect(claims);
      for (const [i, peer] of resumed.entries()) {
        assert.equal(peer.reset.actor, peers[i].reset.actor);
        const actor = peer.state.snapshot.entities.find(([id]) => id === peer.reset.actor);
        assert.deepEqual(actor[1].POSITION, position);
      }
    } finally {
      await server.close();
    }
  });
}

test("keeps outcomes independent of paused publication and rebuilds the latest cut after worker failure", async () => {
  const server = await createGameServer({ engine, manual: true, transient: true });
  try {
    const host = server.simulation;
    for (const method of ["beginPublication", "frame", "feedback", "nearbyActivity", "mapProjection"])
      host[method] = () => assert.fail("Projection on authority: " + method);
    const peers = [await attach(server, "Paused"), await attach(server, "Unaffected")];
    server.pausePublication(true);
    const { actor, x, y } = stageLane(server, peers[0]);
    axes(peers[0], 0);
    peers[1].send({ type: "cmd", scope: peers[1].reset.scope, seq: 0, verb: { kind: "pause", paused: true } });
    await Promise.all(peers.map(peer => peer.take("receipt")));
    server.step();
    for (const peer of peers) assert.equal((await peer.take("outcome")).status, "applied");
    assert.deepEqual(actor.POSITION, { x: x + 1, y });
    for (let i = 0; i < 30; i++) server.step();
    assert.equal(server.publicationStats.backlog, 2);
    assert.ok(server.publicationStats.coalesced >= 29);
    const hint = await peers[0].take("hint", m => m.rows.some(r => r.actor === peers[0].reset.actor));
    assert.equal(hint.scope, peers[0].reset.scope);
    assert.equal(hint.rows.find(r => r.actor === peers[0].reset.actor).kind, "move");
    await server.restartPublication();
    const repaired = await Promise.all(peers.map(loadView));
    for (const [i, { reset }] of repaired.entries()) {
      assert.equal(reset.reason, "repair");
      assert.ok(reset.view > peers[i].reset.view);
      assert.equal(reset.tick, host.tick);
      assert.equal(reset.scope, peers[i].reset.scope);
      assert.equal(peers[i].inbox.filter(m => m.type === "outcome").length, 0);
    }
    assert.deepEqual(new Map(repaired[0].state.snapshot.entities).get(peers[0].reset.actor).POSITION, actor.POSITION);
    axes(peers[0], 1);
    await peers[0].take("receipt");
    for (let i = 0; i < 12; i++) server.step();
    assert.equal((await peers[0].take("outcome")).seq, 1);
  } finally { await server.close(); }
});

test("a receiver five seconds behind cannot stall another actor", async () => {
  let now = 0;
  const server = await createGameServer({ engine, manual: true, transient: true, clock: () => now });
  try {
    const fast = await attach(server, "Fast");
    const slow = await attach(server, "Slow");
    const { world, actor, x, y } = stageLane(server, fast);
    const dummy = engine.createCell(world, { x: x + 2, y }, "dummy", "visible", false).cell;
    engine.registerEntity(world, dummy);
    const health = dummy.STATS.hp;
    engine.giveItems(world, actor, [{ weapon: "sword", material: "wood", amount: 1 }]);
    server.step();
    await slow.take("delta");
    const delta = await fast.take("delta", m => m.tick === server.simulation.tick);
    fast.send({ type: "applied", view: delta.view, rev: delta.rev });
    await fast.delivered();
    const closed = once(slow.socket, "close");
    now += 1000;
    axes(fast, 0);
    await fast.take("receipt");
    server.step();
    assert.equal((await fast.take("outcome")).status, "applied");
    assert.deepEqual(actor.POSITION, { x: x + 1, y });
    const moved = await fast.take("delta", m => m.tick === server.simulation.tick);
    fast.send({ type: "applied", view: moved.view, rev: moved.rev });
    now += 1000;
    axes(fast, 1);
    await fast.take("receipt");
    for (let i = 0; i < 15 && dummy.STATS.hp === health; i++) server.step();
    assert.equal((await fast.take("outcome")).seq, 1);
    assert.ok(dummy.STATS.hp < health);
    const hit = await fast.take("delta", m => m.tick === server.simulation.tick);
    fast.send({ type: "applied", view: hit.view, rev: hit.rev });
    await fast.delivered();
    now += 3000;
    server.step();
    await fast.take("delta", m => m.tick === server.simulation.tick);
    assert.equal((await closed)[0], 1013);
  } finally { await server.close(); }
});

test("repair blocks commands until the replacement scene is acknowledged", async () => {
  const server = await createGameServer({ engine, manual: true, transient: true });
  try {
    const peer = await attach(server, "Repair");
    peer.send({ type: "resync", view: peer.reset.view, rev: null });
    await peer.delivered();
    server.step();
    const reset = await peer.take("reset");
    assert.equal(reset.reason, "repair");
    await peer.take("fullPart", part => part.view === reset.view && part.part === part.parts - 1);
    // A duplicate acknowledgement of the old scene must not rearm the actor.
    peer.send({ type: "applied", view: peer.reset.view, rev: 0 });
    axes(peer, 0);
    const denied = await peer.take(["receipt", "outcome"]);
    assert.equal(denied.reason, "not-ready");
    peer.send({ type: "applied", view: reset.view, rev: 0 });
    axes(peer, 1);
    assert.equal((await peer.take("receipt")).seq, 1);
  } finally { await server.close(); }
});
