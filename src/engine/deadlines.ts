import type { World } from "./ecs";
import { sequenceDelay } from "../game/assets/sequences";

// Rebuild from the live owners at commit boundaries. Replaced and disposed
// references cannot leave a callback in the queue, including after restore.
export function nextDelay(world: World) {
  // Sequence runs after magic. New impact cells must be observed before
  // a later projectile step removes or moves them.
  if (world.metadata.pendingMagic) return 0.001;
  let delay = Infinity;
  for (const { REFERENCE: ref } of world.getEntities(["REFERENCE"])) {
    // A suspended reference only accumulates credit. Input or another
    // event will advance it before it can spend that credit.
    if (ref.tick <= 0 || ref.suspended || ref.suspensionCounter === 0) continue;
    delay = Math.min(delay, Math.max(0.001, ref.tick - ref.delta));
  }
  for (const owner of world.getMarkedEntities(["SEQUENCABLE", "RENDERABLE"], "SEQUENCABLE_ACTIVE")) {
    for (const state of Object.values(owner.SEQUENCABLE.states)) {
      if (!state) continue;
      const due = sequenceDelay(world, owner, state);
      if (due > 0 && due < delay) delay = due;
    }
  }
  return delay;
}
