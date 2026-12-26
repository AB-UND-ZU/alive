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
