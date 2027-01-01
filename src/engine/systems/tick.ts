import { writing } from "../changes";
import { World } from "../ecs";
import { isProcessable, REFERENCE, Reference } from "../components/reference";
import { rerenderEntity } from "./renderer";

// A reference retains the fractional part of its last tick. Prediction advances
// a private copy through exactly the same fixed updates as the simulation.
export const advanceReference = (reference: Reference, delta: number) => {
  if (reference.suspended && isProcessable(reference)) return false;
  writing(reference);
  reference.delta += Math.min(delta, reference.tick);
  if (reference.suspended) {
    reference.delta = Math.min(reference.delta, reference.tick);
    return false;
  }
  if (!isProcessable(reference)) return false;
  if (reference.suspensionCounter === 0) {
    reference.suspended = true;
    return false;
  }
  reference.delta -= reference.tick;
  if (reference.suspensionCounter > 0) reference.suspensionCounter--;
  return true;
};

export default function setupTick(world: World) {
  const onUpdate = (delta: number) => {
    for (const entity of world.getEntities([REFERENCE])) {
      if (advanceReference(entity[REFERENCE], delta)) rerenderEntity(world, entity);
    }
  };

  return { onUpdate };
}
