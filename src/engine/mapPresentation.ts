import type { Sprite } from "./components/sprite";
import type { World } from "./ecs";
import { getPlayerInterface } from "./players";
import { cellNames } from "../bindings/creation";
import { getCellEntities } from "./systems/map";

export const mapCellBase = 65;
export const mapView = new WeakMap<World, ReturnType<typeof mapData> & { revision: number }>();

// The player can enter the Map tab locally from any personal tab.
export function activeMap(world: World, actor: number | undefined) {
  const hero = world.getEntityById(actor);
  const item = hero?.EQUIPPABLE?.map;
  if (!hero || !item) return;
  const open = world.getEntityByIdAndComponents(hero.PLAYER?.popup, ["POPUP"]);
  const popup = open?.POPUP.tabs.includes("map")
    ? open
    : getPlayerInterface(world, hero, "use", ["POPUP"]);
  if (!popup || !popup.POPUP.tabs.includes("map")) return;
  return { id: world.getEntityId(popup), item, reference: popup.SEQUENCABLE?.states.popup?.reference };
}

// Send only explored terrain and visible landmarks. A space is unexplored.
// Other characters index the shared cell list, one per square at any zoom.
export function mapData(world: World, popup: number) {
  const level = world.metadata.gameEntity.LEVEL;
  const codes = new Map(cellNames.map((name, i) => [name, String.fromCharCode(mapCellBase + i)]));
  const terrain = level.initialized.map((column, x) => {
    let line = "";
    for (let y = 0; y < column.length; y++) {
      if (!column[y] || getCellEntities(world, { x, y }).some(e =>
        e.FOG?.type === "air" && e.FOG.visibility === "hidden")) continue;
      // Level-specific signs and structures use the same map color as open ground.
      line = line.padEnd(y) + (codes.get(level.cells[x][y]) ?? codes.get("air")!);
    }
    return line;
  });
  const points: Record<number, Sprite> = {};
  for (const { FOG, POI, POSITION } of world.getEntities(["FOG", "POI", "POSITION"])) {
    if (FOG.visibility !== "hidden") points[POSITION.x * level.size + POSITION.y] = POI.sprite;
  }
  return { popup, terrain, points };
}
