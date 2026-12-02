import { createCell } from "../../../bindings/creation";
import type { World } from "../../../engine/ecs";
import { FRAGMENT } from "../../../engine/components/fragment";
import { LEVEL } from "../../../engine/components/level";
import { Position, POSITION } from "../../../engine/components/position";
import { getFragment } from "../../../engine/systems/enter";
import { registerEntity } from "../../../engine/systems/map";
import { isPathable } from "../../../engine/systems/movement";
import { combine, getDistance } from "../../math/std";

// READ and OPEN both reach one cell diagonally. Keep their ranges disjoint.
export function helpSignSites(
  size: number,
  door: Position,
  frontage: Position[]
) {
  frontage.sort(
    (a, b) => getDistance(a, door, size) - getDistance(b, door, size)
  );
  return [1, 2, 3]
    .flatMap((y) => frontage.map((wall) => combine(size, wall, { x: 0, y })))
    .filter((site) => getDistance(door, site, size, 1, false) > 2);
}

export function placeHelpSign(world: World, door: Position) {
  const level = world.metadata.gameEntity[LEVEL];
  const structure = getFragment(world, door)?.FRAGMENT.structure;
  if (!structure) return;
  const frontage = world
    .getEntities([FRAGMENT, POSITION])
    .filter(
      (tile) =>
        tile.FRAGMENT.structure === structure && tile.POSITION.y === door.y
    )
    .map((tile) => tile.POSITION);
  const site = helpSignSites(level.size, door, frontage).find(
    (p) =>
      ["air", "sand", "rubble", "beach"].includes(level.cells[p.x][p.y]) &&
      isPathable(world, p)
  );
  if (!site) return;
  (level.objects[site.x][site.y] ||= []).push("help_sign");
  const sign = createCell(world, site, "help_sign", "hidden", false).cell;
  registerEntity(world, sign);
  return sign;
}
