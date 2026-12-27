import { combine } from "../../game/math/std";
import { Orientation, orientationPoints } from "../components/orientable";
import type { Position } from "../components/position";
import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import { previewBump } from "../motion";
import { pendingPickups, presentations } from "../presentation";
import { findPickup, getLootable, pickupMessage } from "../systems/collect";
import { createTurnPreview, refresh } from "./turnPreview";

export const previewPickup = (
  world: World, hero: TypedEntity<"POSITION">, origin: Position, facing: Orientation
) => {
  if (!hero.COLLECTABLE || !hero.SEQUENCABLE || hero.SEQUENCABLE.states.collect) return;
  const position = combine(world.metadata.gameEntity.LEVEL.size, origin, orientationPoints[facing]);
  const target = getLootable(world, position);
  if (!target || target.FOG?.visibility !== "visible" || pendingPickups.has(target)) return;
  const item = findPickup(world, target);
  if (!item || !Number.isFinite(item.ITEM.amount)) return;
  const itemId = world.getEntityId(item);
  const amount = item.ITEM.amount;
  const { local, start, settle, announce } = createTurnPreview(world);
  const bump = previewBump(world, hero, facing);
  const collect = start(hero, "collect", "itemCollect", { origin: position, itemId, amount, drop: false });
  const line = pickupMessage(world, hero, item.ITEM, amount);
  const finishMessage = line && announce(hero, line);
  pendingPickups.set(target, itemId);
  refresh(target);

  return {
    target,
    replay(from: Position) {
      return from.x === origin.x && from.y === origin.y && getLootable(world, position) === target &&
        target.INVENTORY.items.includes(itemId);
    },
    settle(confirmed: boolean) {
      const current = hero.SEQUENCABLE?.states.collect;
      const accepted = confirmed && (!current || current.args.itemId === itemId);
      pendingPickups.delete(target);
      refresh(target);
      bump(!accepted);
      if (presentations.get(world) !== local) return;
      settle(accepted)(hero, "collect", collect, current);
      finishMessage?.(accepted);
    },
  };
};
