import { World } from "../ecs";
import { isProcessable, REFERENCE } from "../components/reference";
import { rerenderEntity } from "./renderer";

// A restored actor has already consumed its current turn. Seed the system's
// cursor from the restored reference before replaying any subsequent inputs.
export function trackTurns(world: World, invalidate: () => void) {
  const turns: Record<string, number> = {};
  if (world.metadata.controlled) {
    world.metadata.restoreClocks.push((current) => {
      invalidate();
      for (const key in turns) delete turns[key];
      Object.assign(turns, current);
    });
  }
  return turns;
}

export default function setupTick(world: World) {
  const onUpdate = (delta: number) => {
    // add delta to reference frames
    for (const entity of world.getEntities([REFERENCE])) {
      const reference = entity[REFERENCE];

      if (reference.tick < 0 && world.metadata.multiplayer) continue;
      const frameSkipped = Math.min(delta, reference.tick);

      // skip if suspended reference has passed
      if (isProcessable(reference) && reference.suspended) continue;

      reference.delta += frameSkipped;

      // clamp suspended references
      if (reference.suspended && reference.delta > reference.tick) {
        reference.delta = reference.tick;
      }

      // tick reference frames
      if (!isProcessable(reference) || reference.suspended) continue;

      if (reference.suspensionCounter === 0) {
        reference.suspended = true;
      } else {
        reference.delta -= reference.tick;
        rerenderEntity(world, entity);
      }

      if (reference.suspensionCounter > 0) {
        reference.suspensionCounter -= 1;
      }
    }
  };

  return { onUpdate };
}
