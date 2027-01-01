import { none } from "../../game/assets/sprites";
import { spriteRef } from "../../game/assets/spriteIds";
import { deathDropDelay } from "../../game/assets/utils";
import { planDrops } from "../systems/drop";
import { previewDrop } from "./pickup";
import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import type { Position } from "../components/position";
import { getPresentations, presentationSprites } from "../presentation";
import { createTurnPreview, refresh } from "./turnPreview";

export function previewDeath(world: World, target: TypedEntity, position: Position, delta: number) {
  const { local, start, settle } = createTurnPreview(world);
  if (target.SEQUENCABLE?.states.decay || local.get(world.getEntityId(target))?.decay) return;
  // Drop runs after Sequence on the host, so decay starts on the following frame.
  const dying = !target.FRAGMENT && !target.STRUCTURABLE && target.DROPPABLE && !target.PLAYER && !target.TAMEABLE &&
    !target.BURNABLE?.burning && !target.BURNABLE?.combusted;
  // Ilex removes its tulips as soon as the killing blow lands.
  const tulips = target.NPC?.type === "ilexElite"
    ? world.getEntities(["NPC"]).filter(unit => unit.NPC.type === "ilexTulip") : [];
  for (const tulip of tulips) {
    presentationSprites.set(tulip, spriteRef(none));
    refresh(tulip);
  }
  const decay = dying && start(target, "decay", "creatureDecay", { fast: false }, -delta);
  const items = dying ? target.INVENTORY?.items.filter(id => {
    const item = world.getEntityById(id)?.ITEM;
    return item && !item.bound && !(item.weapon === "sword" && item.material === "wood");
  }) : undefined;
  const drops = items?.length ? planDrops(world, position, items).map(({ itemId, position: destination }) =>
    previewDrop(world, target, position, destination, itemId, deathDropDelay, -delta)
  ) : [];

  return (accepted: boolean) => {
    for (const tulip of tulips) {
      presentationSprites.delete(tulip);
      refresh(tulip);
    }
    if (getPresentations(world) !== local) return;
    if (decay) settle(accepted)(target, "decay", decay, target.SEQUENCABLE?.states.decay);
    for (const drop of drops) drop(accepted);
  };
}
