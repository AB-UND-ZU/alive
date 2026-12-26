import type { World } from "./ecs";
import type { TypedEntity } from "./entities";
import type { InputAction } from "./network/input";
import { ACTIONABLE } from "./components/actionable";
import { MOVABLE } from "./components/movable";
import { PLAYER } from "./components/player";
import { REFERENCE } from "./components/reference";

// The actor has one action slot. Both local controls and admitted host actions
// use it before the native reference advances.
export const requestAction = (
  world: World,
  hero: TypedEntity,
  action: InputAction
) => {
  if (world.metadata.network) {
    world.metadata.network.action(action);
    return true;
  }
  const actions = hero[ACTIONABLE];
  const player = hero[PLAYER];
  const frame = world.getEntityByIdAndComponents(hero[MOVABLE]?.reference, [REFERENCE]);
  if (!player || !actions || !frame) return false;
  if (actions.spellTriggered || actions.skillTriggered || actions.interactTriggered ||
      (player.actionTriggered && player.actionTriggered !== "scroll")) return false;

  const { kind, index, offset, tab } = action;
  if (kind === "spell") actions.spellTriggered = true;
  else if (kind === "skill") actions.skillTriggered = true;
  else if (kind === "interact") actions.interactTriggered = true;
  else if (kind === "text" || kind === "history" || kind === "complete") return false;
  else {
    player.actionTriggered = kind;
    player.contentTriggered = index;
    player.offsetTriggered = offset;
    player.tabTriggered = tab;
  }
  const reference = frame[REFERENCE];
  if (reference.suspensionCounter !== -1) reference.suspensionCounter = 1;
  reference.suspended = false;
  return true;
};
