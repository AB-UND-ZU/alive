import { writing } from "../changes";
import { World } from "../ecs";
import { isProcessable, REFERENCE, Reference } from "../components/reference";
import { rerenderEntity } from "./renderer";

export const turnDelay = (reference: Reference) =>
  reference.tick > 0 && !reference.suspended ? Math.max(0, reference.tick - reference.delta) : Infinity;

// A reference retains the fractional part of its last tick. Prediction advances
// a private copy through the same deadlines as the simulation.
export const advanceReference = (reference: Reference, delta: number) => {
  if (reference.suspended && isProcessable(reference)) return false;
  if (reference.tick <= 0) return false;
  writing(reference);
  // Preserve the signed rounding error of a fractional deadline.
  reference.delta += delta <= reference.tick + 0.001 ? delta : reference.tick;
  const ready = reference.delta >= reference.tick - 0.0005;
  if (reference.suspended) {
    if (ready) reference.delta = reference.tick;
    return false;
  }
  if (!ready) return false;
  if (reference.suspensionCounter === 0) {
    reference.delta = reference.tick;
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
