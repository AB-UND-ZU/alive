import { advance, assertHero, createAreaWorld, holdMove, step } from "../../testing/harness";
import { systemsFrame } from "../../renderers/interface/clock";
import { createSteering, stepWindow } from "./axes";
import type { Orientation } from "../components/orientable";

it.each([1, 3, 6, 7, 8, 9, 15, 30])("matches native press and release timing for taps %i frames apart", interval => {
  const world = createAreaWorld("|          |\n|    ♀     |\n|          |");
  advance(world, 2500);
  const actor = assertHero(world);
  world.metadata.localPlayerId = world.getEntityId(actor);
  const steering = createSteering(world);
  for (let frame = 0; frame < 60; frame++) {
    if (frame % interval <= 1) {
      const dirs: Orientation[] = frame % interval ? [] : [frame % (interval * 2) ? "left" : "right"];
      steering.move(dirs);
      holdMove(world, dirs);
    }
    const before = actor.POSITION.x;
    const sampled = steering.sample(systemsFrame);
    step(world);
    const dx = actor.POSITION.x - before;
    expect(sampled).toEqual(dx ? [dx > 0 ? "right" : "left"] : undefined);
  }
});

it("keeps the same hold cadence after an idle paint gap as after regular updates", () => {
  const world = createAreaWorld("|          |\n|    ♀     |\n|          |");
  advance(world, 2500);
  world.metadata.localPlayerId = world.getEntityId(assertHero(world));
  const turns = (missed: boolean) => {
    const steering = createSteering(world);
    steering.move(["down"]);
    steering.sample(systemsFrame);
    steering.move([]);
    if (missed) steering.sample(36 * systemsFrame);
    else for (let i = 0; i < 36; i++) steering.sample(systemsFrame);
    steering.move(["right"]);
    return Array.from({ length: 20 }, () => steering.sample(systemsFrame));
  };
  expect(turns(true)).toEqual(turns(false));
});

it("keeps the native stride phase after waking a suspended clock with an action", () => {
  const world = createAreaWorld("|          |\n|    ♀     |\n|          |");
  const actor = assertHero(world);
  world.metadata.localPlayerId = world.getEntityId(actor);
  const reference = world.assertByIdAndComponents(actor.MOVABLE.reference, ["REFERENCE"]).REFERENCE;
  Object.assign(reference, { tick: 300, delta: 270, suspended: true, suspensionCounter: -1 });
  const steering = createSteering(world);
  steering.reserve(1, systemsFrame);
  step(world);
  reference.suspended = false;
  for (let frame = 0; frame < 24; frame++) {
    if (frame === 11) {
      steering.move(["right"]);
      holdMove(world, ["right"]);
    }
    const before = actor.POSITION.x;
    const sampled = steering.sample(systemsFrame);
    step(world);
    expect(sampled).toEqual(actor.POSITION.x === before ? undefined : ["right"]);
  }
});

it("predicts contact before a simultaneous world move and follows the exact 250 ms cooldown", () => {
  const world = createAreaWorld("|    ♀     |");
  const actor = assertHero(world);
  world.metadata.localPlayerId = world.getEntityId(actor);
  const ref = world.assertByIdAndComponents(actor.MOVABLE.reference, ["REFERENCE"]).REFERENCE;
  Object.assign(ref, { tick: 250, delta: 250, suspended: true });
  const game = world.metadata.gameEntity.REFERENCE;
  game.delta = game.tick - 250;
  for (const time of [249.999, 250, 250.001]) {
    const result = stepWindow(world, 0, [{ arrival: { early: time, late: time } }]);
    expect(result?.inReach).toBe(time <= 250);
    expect(result?.moved).toBe(time > 250);
  }
  const steering = createSteering(world);
  steering.move(["right"]);
  expect(steering.sample(0)).toEqual(["right"]);
  expect(steering.sample(249.999)).toBeUndefined();
  expect(steering.sample(0.001)).toEqual(["right"]);
});

it("keeps the second queued walking deadline across two world turns during decay", () => {
  const world = createAreaWorld("|    ♀     |");
  const actor = assertHero(world);
  world.metadata.localPlayerId = world.getEntityId(actor);
  const ref = world.assertByIdAndComponents(actor.MOVABLE.reference, ["REFERENCE"]).REFERENCE;
  Object.assign(ref, { tick: 293, delta: 0, suspended: false });
  const game = world.metadata.gameEntity.REFERENCE;
  Object.assign(game, { tick: 350, delta: 158.816, suspended: false });
  const at = 2958.816;
  const window = stepWindow(world, at, [
    { arrival: { early: 3091, late: 3251.149 } },
    { arrival: { early: 3391, late: 3551.149 } },
  ]);
  expect(window?.turns).toBe(2);
  expect(window?.earliest).toBeGreaterThan(at + 500);
  expect(window?.moved).toBe(false);
});

it("does not lose a tap after an idle multiplayer tool action", () => {
  const world = createAreaWorld("| ♀    |");
  world.metadata.role = "authority";
  const hero = assertHero(world);
  world.metadata.localPlayerId = world.getEntityId(hero);
  const ref = world.assertByIdAndComponents(hero.MOVABLE.reference, ["REFERENCE"]).REFERENCE;
  Object.assign(ref, { tick: 293, delta: 293, suspended: true, suspensionCounter: -1 });
  const steering = createSteering(world);
  steering.reserve(1);
  for (let frame = 0; frame < 18; frame++) expect(steering.sample(systemsFrame)).toBeUndefined();
  steering.move(["right"]);
  expect(steering.sample(systemsFrame)).toEqual(["right"]);
  steering.move([]);
  expect(steering.sample(systemsFrame)).toBeUndefined();
});
