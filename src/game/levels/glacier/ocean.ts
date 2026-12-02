import type { World } from "../../../engine";
import { choice, shuffle } from "../../math/std";
import { pixelCircle } from "../../math/tracing";
import { roomSize } from "../tutorial/areas";
import { doorDirection, type GlacierRoom } from "./rooms";

export function plantOcean(world: World, room: GlacierRoom) {
  const { center, doors } = room;
  const { cells, objects, biomes } = world.metadata.gameEntity.LEVEL;
  for (let dx = 1 - roomSize.x / 2; dx < roomSize.x / 2; dx++)
    for (let dy = 1 - roomSize.y / 2; dy < roomSize.y / 2; dy++) {
      cells[center.x + dx][center.y + dy] = "sand";
      biomes[center.x + dx][center.y + dy] = "ocean";
    }

  const lake = pixelCircle(center, 4.25, undefined, true);
  for (const { x, y } of lake) {
    const dx = Math.abs(x - center.x),
      dy = Math.abs(y - center.y);
    // The potion room's island has three sand cells above and below a row of five.
    if (dy > 1 || dx + dy > 2) cells[x][y] = "water_deep";
  }

  const entrance = doorDirection(room, doors[0]);
  const side = entrance.x || choice(-1, 1);
  const y = center.y;
  let x = center.x + side * (roomSize.x / 2 - 1);
  while (cells[x][y] === "sand") x -= side;
  cells[x][y] = cells[x - side][y] = "jetty_horizontal";
  objects[x - 2 * side][y] = ["boat"];

  const water = lake.filter(({ x, y }) => cells[x][y] === "water_deep" && !objects[x][y]);
  for (const { x, y } of shuffle(water).slice(0, choice(1, 2)))
    objects[x][y] = ["fish"];

  const corners = shuffle([
    [-1, -1], [1, -1], [-1, 1], [1, 1],
  ]);
  const count = choice(2, 3);
  corners.slice(0, count).forEach(([dx, dy], i) => {
    const x = center.x + dx * (roomSize.x / 2 - 2);
    const y = center.y + dy * (roomSize.y / 2 - 2);
    objects[x][y] = [i === 0 ? "pot" : choice("palm", "palm_fruit", "palm_fruit")];
  });
}
