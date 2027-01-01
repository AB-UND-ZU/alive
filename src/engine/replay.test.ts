import { createReplay } from "./replay";
import { assertHero, createTestWorld, advance } from "../testing/harness";

const reset = { realm: "LEVEL_ISLAND", scope: 4, actor: 8, view: 5, tick: 16 } as const;

it("orders casts by receipt, waits for eligibility and retires only on the committed state", () => {
  const world = createTestWorld();
  advance(world, 2500);
  const actor = assertHero(world);
  world.metadata.localPlayerId = world.getEntityId(actor);
  const ref = world.assertByIdAndComponents(actor.MOVABLE.reference, ["REFERENCE"]).REFERENCE;
  Object.assign(ref, { tick: 250, delta: 50 });
  const replay = createReplay(world);
  replay.install(reset, 16);
  const time = world.metadata.elapsed;
  const casts: number[] = [];
  for (const seq of [1, 2]) {
    replay.record(seq, { kind: "spell" }, seq, time);
    replay.queue(seq, () => casts.push(seq));
    replay.receipt(seq, 17, 3 - seq, time);
    replay.receipt(seq, 17, seq, time + 4000);
  }
  replay.advance(time + 199);
  expect(casts).toEqual([]);
  replay.advance(time + 200);
  expect(casts).toEqual([2]);
  replay.settle(1, 3, null);
  expect(replay.size).toBe(2);
  replay.settle(1, 4, null);
  replay.settle(2, 4, 20);
  replay.settle(2, 4, null);
  replay.advance(time + 1000);
  replay.install(reset, 19);
  expect(replay.size).toBe(1);
  replay.install(reset, 20);
  expect(replay.size).toBe(0);
  expect(casts).toEqual([2]);
});

it("bounds movement and discards old work across a new viewer baseline", () => {
  const replay = createReplay(createTestWorld());
  replay.install(reset, 16);
  for (let seq = 1; seq < 8; seq++)
    replay.record(seq, { kind: "axes", dirs: ["right"] }, seq, seq);
  expect(replay.size).toBe(3);
  replay.install(reset, 17, 2);
  expect(replay.size).toBe(1);
  replay.install({ ...reset, scope: 5 }, 1);
  expect(replay.size).toBe(0);
});

it("cancels an ineligible dependent launch while still tracking its server decision", () => {
  const world = createTestWorld();
  advance(world, 2500);
  const actor = assertHero(world);
  world.metadata.localPlayerId = world.getEntityId(actor);
  const ref = world.assertByIdAndComponents(actor.MOVABLE.reference, ["REFERENCE"]).REFERENCE;
  Object.assign(ref, { tick: 250, delta: 50 });
  const replay = createReplay(world);
  replay.install(reset, 16);
  const at = world.metadata.elapsed;
  replay.record(1, { kind: "spell" }, 0, at);
  const launch = jest.fn();
  const cancel = replay.queue(1, launch);
  cancel!();
  replay.advance(at + 400);
  expect(launch).not.toHaveBeenCalled();
  expect(replay.size).toBe(1);
  replay.settle(1, 4, 20);
  replay.install(reset, 20);
  expect(replay.size).toBe(0);
});
