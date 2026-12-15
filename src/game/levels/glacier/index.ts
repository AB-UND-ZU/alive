import { revealRoom } from "../../../engine/systems/visibility";
import {
  CellType,
  createCell,
  createChest,
  insertArea,
  populateInventory,
  smoothenBeaches,
  smoothenWater,
} from "../../../bindings/creation";
import { entities, World } from "../../../engine";
import { NpcSequence, Sequence } from "../../../engine/components/sequencable";
import { Position } from "../../../engine/components/position";
import { getLockable } from "../../../engine/systems/action";
import { initializeArea } from "../../../engine/systems/initialize";
import { isEmpty } from "../../../engine/systems/collect";
import { spendItem } from "../../../engine/systems/trigger";
import {
  disposeEntity,
  getCellEntities,
  moveEntity,
  registerEntity,
} from "../../../engine/systems/map";
import { setIdentifier } from "../../../engine/utils";
import { worldLoading } from "../../assets/loading";
import { npcSequence } from "../../assets/utils";
import { pixelCircle } from "../../math/tracing";
import { createMatrix } from "../../math/matrix";
import { add, choice, random, shuffle } from "../../math/std";
import { placePortalIgloo } from "../island/giant";
import { centerArea, roomSize, up4Area, up5Area } from "../tutorial/areas";
import { combatSites, placeGlacierCombat, updateGlacierCombat } from "./combat";
import { plantChickenYard } from "./chickenYard";
import { placeGiantArena } from "./giant";
import { plantDesert, plantJungle, varyRoomTrees } from "./biomes";
import { plantOcean } from "./ocean";
import {
  placeGlacierPuzzle,
  updateGlacierPuzzle,
  leaveGlacierPuzzle,
  addKeyChest,
  plantCourtyard,
} from "./puzzles";
import {
  biomeRooms,
  combatKinds,
  doorChest,
  generateGlacierRooms,
  isInsideGlacierRoom,
  GlacierRoom,
} from "./rooms";
export { glacierSize } from "./rooms";

const half = { x: roomSize.x / 2, y: roomSize.y / 2 };
const isCombat = (room: GlacierRoom) =>
  combatKinds.some((kind) => kind === room.kind);
const themes: [CellType, CellType, CellType][] = [
  ["grass", "bush", "hedge"],
  ["grass", "tree", "tree"],
  ["snow", "glacier_tree", "glacier_tree"],
  ["sand", "water_deep", "rock"],
];

function supplySpots(world: World, room: GlacierRoom) {
  const spots: Position[] = [];
  for (const dx of [-7, -4, -2, 2, 4, 7])
    for (const dy of [-4, -2, 2, 4]) {
      const p = add(room.center, { x: dx, y: dy });
      if (free(world, p)) spots.push(p);
    }
  return shuffle(spots);
}

function free(world: World, p: Position) {
  return getCellEntities(world, p).every(
    (e) =>
      !e.COLLIDABLE &&
      !e.FRAGMENT &&
      !e.MOVABLE &&
      !e.ATTACKABLE &&
      !e.BURNABLE?.eternal &&
      !e.LOCKABLE &&
      !e.ENTERABLE &&
      !e.LOOTABLE &&
      !e.IMMERSIBLE &&
      (!e.HARVESTABLE || e.HARVESTABLE.resource === "rubble")
  );
}

function furnish(world: World, room: GlacierRoom) {
  if (["reward", "discs", "ice", "spikes", "workshop", "miniboss2"].includes(room.kind)) return;
  if (biomeRooms.some((kind) => kind === room.kind)) {
    const chest = createChest(world, "ironChest", room.center);
    populateInventory(world, chest, [
      { consume: "key", material: "iron", amount: 1 },
    ]);
    registerEntity(world, chest);
    return;
  }
  const exit = room.doors[room.doors.length - 1];
  const spots = supplySpots(world, room);
  if (room.kind !== "bandits" && room.kind !== "miniboss")
    addKeyChest(world, spots.shift() ?? doorChest(room, exit));
  for (const p of spots.slice(0, random(2, 3))) {
    const container = createCell(
      world,
      p,
      choice("pot", "box", "woodChest", "ironChest"),
      "hidden",
      false
    ).cell;
    registerEntity(world, container);
  }
}

function plantRoom(world: World, room: GlacierRoom) {
  if (room.kind === "miniboss2") return plantChickenYard(world, room);
  if (room.kind === "desert") return plantDesert(world, room);
  if (room.kind === "ocean") return plantOcean(world, room);
  if (room.kind === "jungle") return plantJungle(world, room);
  const { cells } = world.metadata.gameEntity.LEVEL;
  if (room.kind === "reward") {
    const rows = up5Area.replace(/[^,τß\n]/g, " ").split("\n");
    const lower = rows.slice(half.y + 1);
    const garden = [...lower.slice().reverse(), rows[half.y], ...lower].join("\n");
    insertArea(world, garden, room.center.x, room.center.y);
    return;
  }
  // These rooms place their own terrain and obstacles.
  if (["start", "workshop", "ice", "spikes", "discs"].includes(room.kind)) return;
  // Use the Dungeon's corner borders and four garden beds with local terrain.
  const theme: CellType[] = room.kind === "golems" ? ["grass", "rubble", "grass"] : choice(...themes);
  if (theme[0] === "sand" && room.kind === "diamonds" && !room.goldObjective) {
    const water = pixelCircle(room.center, 2, 0.7);
    for (const { x, y } of water) cells[x][y] = "water_deep";
    for (const { x, y } of shuffle(water).slice(0, 2))
      world.metadata.gameEntity.LEVEL.objects[x][y] = ["rock"];
    return;
  }
  // Leave the bandits' camp and the four diamond spawner sites on bare ground.
  const garden = room.kind === "diamonds" ? centerArea :
    room.kind === "bandits" || room.kind === "miniboss" ? up4Area : choice(centerArea, up4Area);
  const sites = combatSites(room);
  const radius = room.kind === "golems" || room.kind === "bandits" ? 1 : 0;
  const reserved = (x: number, y: number, margin = 0) =>
    (room.goldObjective === "golem" && Math.abs(x) <= 1 + margin && Math.abs(y) <= 1 + margin) || sites.some(site =>
    Math.abs(site.x - x) <= radius + margin && Math.abs(site.y - y) <= radius + margin
  );
  const beds = garden.split("\n");
  beds.forEach((row, y) => [...row].forEach((glyph, x) => {
    const band = ",τß".indexOf(glyph);
    const dx = x - half.x, dy = y - half.y;
    if (band < 0 || reserved(dx, dy)) return;
    const p = add(room.center, { x: dx, y: dy });
    let cell = theme[band];
    // Leave a shore between open spawn sites and decorative water.
    if ((cell === "water_deep" || cell === "rock") && reserved(dx, dy, 1))
      cell = "sand";
    if (cell === "rock") {
      cells[p.x][p.y] = "water_deep";
      if (!room.goldObjective) world.metadata.gameEntity.LEVEL.objects[p.x][p.y] = ["rock"];
    } else {
      cells[p.x][p.y] = cell;
    }
  }));
}

export function* generateGlacier(world: World) {
  yield worldLoading("Glacier");
  const level = world.metadata.gameEntity.LEVEL;
  const { size } = level;
  level.cells = createMatrix<CellType>(size, size, "glacier_granite");
  level.biomes = createMatrix(size, size, "glacier");
  level.objects = createMatrix(size, size, undefined);
  level.initialized = createMatrix(size, size, false);
  const rooms = generateGlacierRooms();
  const start = rooms[0];
  for (const room of rooms) {
    if (room.kind === "giant") continue;
    for (let dx = 1 - half.x; dx < half.x; dx++)
      for (let dy = 1 - half.y; dy < half.y; dy++)
        level.cells[room.center.x + dx][room.center.y + dy] = "air";
    for (const door of room.doors) level.cells[door.x][door.y] = "iron_frame";
  }
  const reward = rooms.find((room) => room.kind === "reward")!.doors[0];
  level.cells[reward.x][reward.y] = "gold_frame";

  const fountain = add(start.center, { x: choice(-5, 5), y: half.y - 2 });
  level.objects[start.center.x][start.center.y] = ["player"];
  level.objects[fountain.x][fountain.y] = ["fountain"];
  placePortalIgloo(world, start.center, false);
  plantCourtyard(world, start, fountain);

  for (const room of rooms) {
    if (room.kind === "giant") continue;
    plantRoom(world, room);
    placeGlacierPuzzle(world, room);
    varyRoomTrees(world, room);
  }
  level.cells = smoothenBeaches(smoothenWater(level.cells), true);
  const giant = rooms.find(room => room.kind === "giant")!;
  const entry = giant.doors[0];
  const approach = rooms.find(room => room !== giant &&
    room.doors.some(door => door.x === entry.x && door.y === entry.y))!;
  placeGiantArena(world, giant.center, giant.doors[0]);
  for (const room of rooms) {
    if (room === giant) continue;
    initializeArea(
      world,
      add(room.center, { x: -half.x, y: -half.y }),
      add(room.center, half)
    );
    placeGlacierCombat(world, room);
    furnish(world, room);
  }
  for (const room of rooms) for (const position of room.doors) {
    const door = getLockable(world, position);
    if (door) delete door.LOCKABLE.sprite;
  }
  const view = entities.createWorld(world, {
    POSITION: { ...start.center },
    RENDERABLE: { generation: 0 },
    SEQUENCABLE: { states: {} },
    VIEWABLE: { active: true, priority: 30, spring: { duration: 0 } },
  });
  setIdentifier(world, view, "glacier_rooms");
  npcSequence(world, view, "glacierRoomsNpc", { rooms, fights: {} });
  // Drops create carriers, and structures have non-cell children.
  world.getEntities(["POSITION"]).forEach((e) => registerEntity(world, e));
  // The arena door takes a Water Key. The approach has no iron-key exit.
  for (const item of world.getEntities(["ITEM"])) {
    if (item.ITEM.consume !== "key" || item.ITEM.material !== "iron") continue;
    const carrier = world.getEntityByIdAndComponents(item.ITEM.carrier, ["POSITION", "INVENTORY"]);
    if (!carrier || !isInsideGlacierRoom(approach, carrier.POSITION)) continue;
    spendItem(world, carrier, item.ITEM, item);
    if (carrier.LOOTABLE?.disposable && isEmpty(world, carrier)) disposeEntity(world, carrier, false);
  }
}

export const glacierRoomsNpc: Sequence<NpcSequence, "POSITION" | "VIEWABLE"> = (
  world,
  view,
  state
) => {
  const { memory } = state.args;
  const rooms: GlacierRoom[] = memory.rooms;
  const hero = world.getEntity(["PLAYER", "POSITION"]);
  if (!hero) return { finished: false, updated: false };
  const here = rooms.find(room => isInsideGlacierRoom(room, hero.POSITION));
  const last = rooms.find((room) => room.kind === memory.current);
  if (last && last !== here) {
    leaveGlacierPuzzle(world, last);
    if (memory.fights[last.kind])
      updateGlacierCombat(world, last, memory.fights[last.kind]);
  }
  if (!here) {
    delete memory.current;
    return { finished: false, updated: !!last };
  }
  const changed = last !== here;
  if (changed) {
    state.elapsed = 0;
    memory.current = here.kind;
    delete view.VIEWABLE.spring;
    view.VIEWABLE.active = here.kind !== "giant";
    if (view.VIEWABLE.active) moveEntity(world, view, here.center);
    const bounds = here.kind === "giant" ? roomSize : half;
    revealRoom(
      world,
      add(here.center, { x: -bounds.x, y: -bounds.y }),
      add(here.center, bounds)
    );
  }
  const pulseChanged = updateGlacierPuzzle(world, here, state.elapsed);
  if (isCombat(here)) {
    const fight = (memory.fights[here.kind] ||= {});
    updateGlacierCombat(world, here, fight);
  }
  return { finished: false, updated: changed || pulseChanged };
};
