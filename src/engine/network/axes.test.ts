import { advance, assertHero, createAreaWorld, holdMove, step } from "../../testing/harness";
import { systemsFrame } from "../../renderers/interface/clock";
import { createSteering } from "./axes";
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
