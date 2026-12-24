import type { Sprite } from "./components/sprite";
import type { World } from "./ecs";
import { getTab, getVerticalIndex } from "./systems/popup";

export const mapView = new WeakMap<World, { popup: number; zoom: number; revision: number; content: Sprite[][] }>();

export function activeMap(world: World, actor: number | undefined) {
  const hero = world.getEntityById(actor);
  const id = hero?.PLAYER?.popup;
  if (!id || !hero?.EQUIPPABLE?.map) return;
  const popup = world.getEntityByIdAndComponents(id, ["POPUP"]);
  if (!popup?.POPUP.active || popup.POPUP.owner !== actor || getTab(world, popup) !== "map") return;
  const zoom = getVerticalIndex(world, popup);
  return { id, popup, zoom };
}
