import { savePages } from "../journal";
import { restoreGraphs, SaveSegment } from "../saveGraph";
import { deserialize, serialize } from "v8";
import { advance, assertHero, createAreaWorld, FRAME, giveItems } from "../../testing/harness";
import { captureChanges, applyChanges } from "../../testing/checkpoints";
import { seedRandom } from "../../testing/env";
import { firstDivergence, replaySeat } from "../../testing/replay";
import { decisionDraw, lifetime } from "../simulation";
import { createSnapshot } from "../snapshot";
import { ensurePlayerInterface } from "../../bindings/interface";
import { createHost, HostedWorld } from "./host";

const fixture = (): HostedWorld => {
  seedRandom(42);
  const world = createAreaWorld("|       |\n|  █    |\n| ♀ß    |\n|  █    |", { size: 32, level: "LEVEL_ISLAND" });
  const player = world.assertComponents(assertHero(world), ["PLAYER", "POSITION", "SPAWNABLE", "BELONGABLE"]);
  player.PLAYER.accountId = "one";
  ensurePlayerInterface(world, player);
  giveItems(world, player, [{ weapon: "sword", material: "wood", amount: 1 }]);
  const hedge = world.getEntities(["ATTACKABLE", "HARVESTABLE", "STATS"])[0];
  hedge.STATS.armor = 0;
  hedge.STATS.hp = 1;
  advance(world, 2000);
  const { POSITION, SPAWNABLE, BELONGABLE } = player;
  return {
    epoch: 42, commit: 60, elapsed: world.metadata.elapsed,
    realms: [{ snapshot: createSnapshot(world), spawn: { POSITION, SPAWNABLE, BELONGABLE } }],
  };
};

const replay = (saved: HostedWorld, delayed = false) => {
  seedRandom(123);
  const host = createHost(deserialize(serialize(saved)));
  const id = host.join("one");
  const seat = replaySeat(host, "one", 1);
  const actor = lifetime(host.progress, "LEVEL_ISLAND", id);
  const draws: number[] = [];
  const samples = Array.from({ length: 75 }, (_, frame) => {
    const arrival = frame * FRAME;
    if (frame % 9 === 0 && frame < 54) {
      const draw = decisionDraw(123, actor, draws.length, "input offset");
      draws.push(draw);
      seat.send({ kind: "axes", dirs: ["right"] }, arrival + draw * 5);
    }
    host.step(Math.max(arrival + FRAME, delayed ? 100 : 0));
    return seat.sample();
  });
  return { draws, samples };
};

it("replays the same combat, decay, collection and movement from a restored authority", () => {
  const saved = fixture();
  const first = replay(saved);
  const second = replay(saved, true);
  expect(second.draws).toEqual(first.draws);
  expect(firstDivergence(first.samples, second.samples)).toBeUndefined();
  const samples = first.samples;
  expect(samples.flatMap(s => s.effects).filter(e => e.effect === "impact")).toHaveLength(1);
  expect(samples.some(s => s.sounds.length > 0)).toBe(true);
  expect(samples.some(s => s.items.length > samples[0].items.length)).toBe(true);
  expect(samples[samples.length - 1].position.x).toBeGreaterThan(2);
  const actions = samples.filter(s => s.action);
  expect(new Set(actions.map(s => s.action)).size).toBe(actions.length);
  expect(samples.flatMap(s => s.messages).filter(m => m.type === "receipt")).toHaveLength(first.draws.length);
  second.samples[12].position.x++;
  expect(firstDivergence(first.samples, second.samples)?.index).toBe(12);
  expect(firstDivergence(first.samples, first.samples.slice(0, 14))?.index).toBe(14);
});

it("reconstructs a completed checkpoint and matches the following native actions", () => {
  const host = createHost(fixture());
  host.join("one");
  const base = deserialize(serialize(host.save(true))) as HostedWorld;
  for (let i = 0; i < 12; i++) host.step(i * FRAME);
  const full = deserialize(serialize(host.save(true))) as HostedWorld;
  const change = captureChanges(base, full);
  const rows = change.realms[0];
  expect(rows.changed.length).toBeGreaterThan(0);
  expect(rows.changed.length).toBeLessThan(rows.order.length);
  expect(() => applyChanges(full, change)).toThrow("parent");
  expect(() => applyChanges({ ...base, epoch: 100 }, change)).toThrow("parent");
  host.step(500);
  const restored = applyChanges(base, change);
  expect(restored).toEqual(full);
  expect(firstDivergence(replay(full).samples, replay(restored).samples)).toBeUndefined();
});

it("keeps aliasing, cycles, ordered replacements and unbounded values across a cut", () => {
  const base = fixture();
  const next: HostedWorld = { ...deserialize(serialize(base)), commit: base.commit + 1 };
  const snapshot = next.realms[0].snapshot;
  const shared: Record<string, unknown> = { cap: Infinity };
  shared.self = shared;
  const a = snapshot.nextId++;
  const b = snapshot.nextId++;
  snapshot.entities.unshift([b, { value: shared }], [a, { value: shared }]);
  const delta = captureChanges(base, next);
  shared.cap = 0;
  const copy = applyChanges(base, delta);
  const [first, second] = copy.realms[0].snapshot.entities;
  expect([first[0], second[0]]).toEqual([b, a]);
  expect(first[1].value).toBe(second[1].value);
  expect(first[1].value).toMatchObject({ cap: Infinity });
  expect((first[1].value as typeof shared).self).toBe(first[1].value);
  snapshot.entities.shift();
  const after = { ...next, commit: next.commit + 1 };
  expect(applyChanges(copy, captureChanges(copy, after)).realms[0].snapshot.entities[0][0]).toBe(a);
});

it("matches one hundred more input outcomes after full and incremental restore", () => {
  const original = createHost(fixture());
  const id = original.join("one");
  const chain: SaveSegment[] = [];
  const capture = () => {
    const { cuts, progress, realms } = original.captureSave(!chain.length);
    chain.push(deserialize(serialize({
      parent: chain.length || null, commit: chain.length + 1,
      headers: cuts.map(cut => cut.header), pages: savePages(cuts),
    })));
    cuts.forEach(cut => cut.finish());
    const snapshots = restoreGraphs(chain);
    return { ...progress, realms: realms.map(({ spawn }, i) => ({ spawn, snapshot: snapshots[i] })) };
  };
  expect(capture()).toEqual(original.save());
  const input = replaySeat(original, "one", 1);
  input.send({ kind: "axes", dirs: ["right"] }, 0);
  for (let i = 0; i < 9; i++) original.step(i * FRAME);
  const full = original.save();
  const restored = capture();
  expect(restored).toEqual(full);
  const run = (saved?: HostedWorld) => {
    seedRandom(42);
    const host = saved ? createHost(deserialize(serialize(saved))) : original;
    expect(saved ? host.join("one") : host.actorId("one")).toBe(id);
    const seat = replaySeat(host, "one", 2);
    const actor = lifetime(host.progress, "LEVEL_ISLAND", id);
    return Array.from({ length: 100 }, (_, decision) => {
      const direction = decisionDraw(42, actor, decision, "walk") < 0.5 ? "left" : "right";
      const time = decision * 400;
      seat.send({ kind: "axes", dirs: [direction] }, time);
      for (let i = 1; i <= 12; i++) host.step(time + i * FRAME);
      return seat.sample();
    });
  };
  const expected = run(full);
  // A new connection starts its own command scope and receipt numbering.
  const decisions = (samples: typeof expected) => samples.map(sample => ({
    actor: sample.actor, turn: sample.turn, position: sample.position,
    items: sample.items, result: sample.result, commit: sample.commit,
    effects: sample.effects.map(({ effect, targets, cells }) => ({ effect, targets, cells })),
    outcomes: sample.messages.map(message => message.type === "receipt"
      ? [message.seq, message.assignedTick]
      : [message.seq, message.status, message.reason, message.attemptTick, message.commitTick]),
  }));
  expect(decisions(run())).toEqual(decisions(expected));
  expect(expected.flatMap(s => s.messages).filter(m => m.type === "outcome")).toHaveLength(100);
  expect(firstDivergence(expected, run(restored))).toBeUndefined();
});

it("distinguishes commands after a restart that reuses a connection and sequence number", () => {
  const attempt = (saved: HostedWorld) => {
    const host = createHost(saved);
    host.join("one");
    const seat = replaySeat(host, "one", 1);
    seat.send({ kind: "axes", dirs: ["right"] }, 0);
    for (let i = 0; i < 22; i++) {
      host.step(i * FRAME);
      const sample = seat.sample();
      if (sample.action) return { sample, saved: host.save() };
    }
    throw new Error("Expected a native turn");
  };
  const first = attempt(fixture());
  const next = attempt(first.saved);
  expect(next.sample.actor).toEqual(first.sample.actor);
  expect(next.sample.action).not.toBe(first.sample.action);
});
