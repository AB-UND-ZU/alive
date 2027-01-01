import { CellType, createCell, populateInventory } from "../../../bindings/creation";
import { World } from "../../../engine";
import { registerEntity } from "../../../engine/systems/map";
import { setIdentifier } from "../../../engine/utils";
import { iterateMatrix } from "../../math/matrix";
import { simplexNoiseMatrix } from "../../math/noise";
import { add, Point, shuffle } from "../../math/std";
import { roomSize } from "../tutorial/areas";
import { doorDirection, GlacierRoom } from "./rooms";

export function plantChickenYard(world: World, room: GlacierRoom) {
  const { cells } = world.metadata.gameEntity.LEVEL;
  const sides = room.doors.map(door => doorDirection(room, door));
  const [entrance] = sides;
  const gates = sides.length > 1 ? sides : [...sides, { x: -entrance.x, y: -entrance.y }];
  const pasture = simplexNoiseMatrix(roomSize.x - 1, roomSize.y - 1, 1);
  const lawn: Point[] = [];
  iterateMatrix(pasture, (x, y, density) => {
    const dx = x + 1 - roomSize.x / 2, dy = y + 1 - roomSize.y / 2;
    const ax = Math.abs(dx), ay = Math.abs(dy);
    const fence = (ax === 4 && ay <= 2) || (ay === 2 && ax <= 4);
    const path = sides.some(side =>
      side.x ? dy === 0 && dx * side.x >= 4 : dx === 0 && dy * side.y >= 2
    );
    const edge = ax === roomSize.x / 2 - 1 || ay === roomSize.y / 2 - 1;
    const corner = ax === roomSize.x / 2 - 1 && ay === roomSize.y / 2 - 1;
    let cell: CellType = density > 0.61 ? "bush" : "grass";
    if (edge && (corner || density > 0.75)) cell = "hedge";
    if (path) cell = "path";
    if (fence) {
      const gate = gates.some(side => dx === side.x * 4 && dy === side.y * 2);
      cell = gate ? "fence_door_path" : "fence";
    }
    if (!dx && !dy) cell = "air";
    const p = add(room.center, { x: dx, y: dy });
    cells[p.x][p.y] = cell;
    if (cell === "grass" || cell === "bush") lawn.push(p);
  });
  // Leave open ground for the revenge flock.
  for (const { x, y } of shuffle(lawn).slice(0, 100)) cells[x][y] = "air";
}

export function placeChickenYard(world: World, room: GlacierRoom) {
  for (const side of [-1, 1]) {
    const chick = createCell(world, add(room.center, { x: side, y: side }),
      side < 0 ? "chick_female" : "chick_male", "hidden", false).cell;
    populateInventory(world, world.assertComponents(chick, ["POSITION", "INVENTORY"]), [
      side < 0 ? { consume: "key", material: "iron", amount: 1 } : { consume: "key", element: "water", amount: 1 },
    ]);
    registerEntity(world, chick);
    setIdentifier(world, chick, "glacier:miniboss2:chicken");
  }
}
