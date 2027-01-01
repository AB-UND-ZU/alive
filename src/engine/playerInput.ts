import { writing } from "./changes";
import { navigatePopup } from "./systems/popup";
import { isMultiplayer } from "./mode";
import { popupInput } from "./systems/popupInput";
import type { World } from "./ecs";
import type { TypedEntity } from "./entities";
import type { InputAction } from "./network/input";
import { ACTIONABLE } from "./components/actionable";
import { MOVABLE, type Movable } from "./components/movable";
import { PLAYER } from "./components/player";
import { REFERENCE, type Reference } from "./components/reference";

export function wakeActionClock(world: World, movement: Pick<Movable, "orientations" | "momentum">,
  reference: Reference, queued = 1) {
  // Local steering keeps a running clock through an action. Suspending only
  // the actor can put an automatic step through a door one turn ahead.
  writing(reference);
  if (!movement.orientations.length && !movement.momentum &&
      (reference.suspensionCounter !== -1 || isMultiplayer(world)))
    reference.suspensionCounter = queued;
  reference.suspended = false;
}

// The actor has one action slot. Both local controls and admitted host actions
// use it before the native reference advances.
export const requestAction = (
  world: World,
  hero: TypedEntity,
  action: InputAction
) => {
  if (world.metadata.network) {
    const command = popupInput(world, hero, action.kind === "chat" ? { kind: "chat" } : action);
    if (command) world.metadata.network.action(command);
    if (action.kind === "chat" && action.index !== undefined && hero.PLAYER) {
      const view = world.getEntityByIdAndComponents(hero.PLAYER.popup, ["POPUP"]);
      if (view) navigatePopup(world, world.assertComponents(hero, ["PLAYER"]), view, { ...action, kind: "type" });
    }
    return true;
  }
  const actions = hero[ACTIONABLE];
  const player = hero[PLAYER];
  const movement = hero[MOVABLE];
  const frame = world.getEntityByIdAndComponents(movement?.reference, [REFERENCE]);
  if (!player || !actions || !movement || !frame) return false;
  if (world.metadata.dispatchInput) {
    let accepted = false;
    world.metadata.dispatchInput(() => { accepted = requestAction(world, hero, action); }, frame[REFERENCE]);
    return accepted;
  }
  if (actions.spellTriggered || actions.skillTriggered || actions.interactTriggered ||
      (player.actionTriggered && player.actionTriggered !== "scroll")) return false;

  const { kind, index, offset, tab } = action;
  if (kind === "spell") actions.spellTriggered = true;
  else if (kind === "skill") actions.skillTriggered = true;
  else if (kind === "interact") actions.interactTriggered = true;
  else {
    writing(player);
    player.actionTriggered = kind;
    player.contentTriggered = index;
    player.offsetTriggered = offset;
    player.tabTriggered = tab;
  }
  const reference = frame[REFERENCE];
  wakeActionClock(world, movement, reference);
  return true;
};
