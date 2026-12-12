import {
  assignBuilding,
  createCell,
  createChest,
  populateInventory,
  createNpc,
  CellType,
} from "../../../bindings/creation";
import { entities, World } from "../../../engine";
import { getEmptyCastable } from "../../../engine/components/castable";
import { elements, Item } from "../../../engine/components/item";
import {
  Orientation,
  orientationPoints,
} from "../../../engine/components/orientable";
import { isDead } from "../../../engine/systems/damage";
import { createItemAsDrop } from "../../../engine/systems/drop";
import { shootHoming } from "../../../engine/systems/homing";
import { initializeArea } from "../../../engine/systems/initialize";
import { getCellEntities, registerEntity } from "../../../engine/systems/map";
import { createPopup } from "../../../engine/systems/popup";
import { rerenderEntity } from "../../../engine/systems/renderer";
import { spriteRef, customSprite } from "../../assets/spriteIds";
import { none, spikes } from "../../assets/sprites";
import { getItemSprite } from "../../assets/utils";
import { getTraderDeals } from "../../balancing/trading";
import { relativeOrientations } from "../../math/path";
import { iterateMatrix } from "../../math/matrix";
import { add, choice, Point, random, range, shuffle } from "../../math/std";
import { generateIgloo, plantIglooClearing } from "../island/igloos";
import { roomSize } from "../tutorial/areas";
import { spawnGoldenGolem } from "./combat";
import { iceCave, landings, spikeMaze } from "./paths";
import { doorDirection, GlacierRoom } from "./rooms";

const halfX = roomSize.x / 2 - 1,
  halfY = roomSize.y / 2 - 1;
const at = (room: GlacierRoom, x: number, y: number) =>
  add(room.center, { x, y });
const sideOf = (room: GlacierRoom, p: Point): Orientation => {
  const { x, y } = doorDirection(room, p);
  return x < 0 ? "left" : x > 0 ? "right" : y < 0 ? "up" : "down";
};

function place(world: World, position: Point, kind: string) {
  const { cell, all } = createCell(world, position, kind, "hidden", false);
  for (const entity of all)
    if (entity.POSITION)
      registerEntity(world, world.assertComponents(entity, ["POSITION"]));
  return cell;
}

export function plantCourtyard(world: World, room: GlacierRoom, fountain?: Point) {
  const { cells, objects } = world.metadata.gameEntity.LEVEL;
  // Keep the narrow approaches between houses open all the way to the outer aisle.
  const porches = new Set(world.getEntities(["LOCKABLE", "FRAGMENT", "POSITION"])
    .filter(({ POSITION }) => Math.abs(POSITION.x - room.center.x) < halfX &&
      Math.abs(POSITION.y - room.center.y) < halfY)
    .map(({ POSITION }) => POSITION.y + 1));
  const rubble: Point[] = [];
  for (let dx = -halfX; dx <= halfX; dx++)
    for (let dy = -halfY; dy <= halfY; dy++) {
      const p = at(room, dx, dy);
      if (cells[p.x][p.y] !== "air") continue;
      const occupants = getCellEntities(world, p);
      if (occupants.some(e => e.FRAGMENT)) continue;
      cells[p.x][p.y] = "rubble";
      if (Math.abs(dx) === halfX || Math.abs(dy) === halfY || objects[p.x][p.y]?.length ||
          occupants.some(e => e.INVENTORY || e.BURNABLE?.eternal))
        continue;
      if (fountain && Math.abs(fountain.x - p.x) <= 1 && Math.abs(fountain.y - p.y) <= 1)
        continue;
      if (!porches.has(p.y) && (room.kind !== "workshop" || (dx && dy))) rubble.push(p);
    }
  plantIglooClearing(cells, rubble);
}

function workshop(world: World, room: GlacierRoom) {
  const sides = shuffle([-1, -1, 1, 1]);
  const stations = shuffle(["trader", "bench", "anvil", "kettle"]);
  const supplies: Point[] = [];
  for (const sideX of [-5, 5]) {
    for (const y of [-random(2, 3), random(2, 3)]) {
      const x = sideX + random(-1, 1);
      const center = at(room, x, y);
      const side = sides.pop()!;
      iterateMatrix(generateIgloo(5, 3, 1 - side), (dx, dy, cell) => {
        world.metadata.gameEntity.LEVEL.cells[center.x + dx - 2][center.y + dy - 1] = cell;
      });
      initializeArea(world, at(room, x - 2, y - 1), at(room, x + 2, y + 1));
      assignBuilding(world, center);
      const station = stations.pop()!;
      const position = at(room, x + side, y);
      if (station === "trader") {
        const trader = createNpc(world, "waterTrader", position);
        registerEntity(world, trader);
        createPopup(world, trader, { tabs: ["buy", "sell"], deals: getTraderDeals() });
      } else {
        place(world, position, station);
      }
      for (const dx of [-3, 3])
        if (Math.abs(x + dx) < halfX) supplies.push(at(room, x + dx, y));
    }
  }
  const [key, ...extra] = shuffle(supplies).slice(0, random(3, 6));
  addKeyChest(world, key);
  for (const p of extra) place(world, p, choice("pot", "box", "woodChest", "ironChest"));
  place(world, room.center, "campfire");
  plantCourtyard(world, room);
}

const prizes: Omit<Item, "bound" | "carrier">[] = [
  { stackable: "resource", material: "diamond", amount: 1 },
  { stackable: "resource", material: "gold", amount: 1 },
  { stackable: "nugget", amount: 10 },
  { stackable: "resource", material: "wood", amount: 10 },
  { consume: "potion", material: "gold", stat: "hp", amount: 10 },
  { consume: "potion", material: "gold", stat: "mp", amount: 10 },
  { stackable: "charge", amount: 20 },
  { stackable: "soup", amount: 5 },
  { stackable: "toast", amount: 5 },
  { stackable: "meat", amount: 10 },
  { stackable: "cod", amount: 10 },
  { stackable: "eel", amount: 3 },
  ...elements.map((element) => ({
    stackable: "resource" as const,
    material: "wood" as const,
    element,
    amount: 1,
  })),
];

function setTerrain(world: World, p: Point, cell: CellType) {
  world.metadata.gameEntity.LEVEL.cells[p.x][p.y] = cell;
}

function placeGoldKey(world: World, room: GlacierRoom) {
  let position = room.center;
  switch (room.goldObjective) {
    case "golem":
      spawnGoldenGolem(world, position);
      return;
    case "trees":
      for (let x = -1; x <= 1; x++)
        for (let y = -1; y <= 1; y++)
          if (x || y) setTerrain(world, at(room, x, y), "tree");
      break;
    case "lake":
      for (let x = -5; x <= 5; x++)
        for (let y = -4; y <= 4; y++) {
          if ((x / 4.5) ** 2 + (y / 3.5) ** 2 <= 1)
            setTerrain(world, at(room, x, y), "water_deep");
          else if ((x / 5.5) ** 2 + (y / 4.5) ** 2 <= 1)
            setTerrain(world, at(room, x, y), "sand");
        }
      break;
    case "mountain": {
      const cornerX = choice(-1, 1),
        cornerY = choice(-1, 1);
      position = at(room, cornerX * halfX, cornerY * halfY);
      for (let x = -halfX; x <= halfX; x++)
        for (let y = -halfY; y <= halfY; y++) {
          if (Math.abs(x) <= 1 || Math.abs(y) <= 1) continue;
          if (Math.abs(x) === halfX && Math.abs(y) === halfY) {
            setTerrain(world, at(room, x, y), "air");
            continue;
          }
          if ((x / halfX) ** 2 + (y / halfY) ** 2 >= 1)
            setTerrain(world, at(room, x, y), "mountain");
        }
      break;
    }
    default:
      return;
  }
  const key = {
    consume: "key",
    material: "gold",
    amount: 1,
    bound: false,
  } as const;
  const item = createItemAsDrop(world, position, entities.createItem, {
    ITEM: key,
    SPRITE: getItemSprite(key),
  });
  registerEntity(
    world,
    world.assertByIdAndComponents(item.ITEM.carrier, ["POSITION"])
  );
}

const restingSpike = spriteRef(spikes);
const spikeFrames = [
  restingSpike,
  ...(["single", "double", "multiple"] as const).map((amount) =>
    spriteRef(customSprite({ layers: spikes.amounts![amount]! }))
  ),
];
const inactive = spriteRef(none);

function createHazardCast(
  world: World,
  center: Point,
  damage: { true: number } | { magic: number }
) {
  const caster = entities.createSpell(world, {
    BELONGABLE: { faction: "hostile" },
    CASTABLE: getEmptyCastable(world, world.metadata.gameEntity),
    ORIENTABLE: {},
    POSITION: { ...center },
    RENDERABLE: { generation: 0 },
    SEQUENCABLE: { states: {} },
    SPRITE: none,
  });
  const id = world.getEntityId(caster);
  caster.CASTABLE.caster = id;
  Object.assign(caster.CASTABLE, damage, { knock: 1, retrigger: 1, reproc: 1 });
  return id;
}

export const createDiscCast = (world: World, center: Point) =>
  createHazardCast(world, center, { magic: 1 });

export function placeGlacierPuzzle(world: World, room: GlacierRoom) {
  if (room.goldObjective) placeGoldKey(world, room);
  if (room.kind === "workshop") return workshop(world, room);
  if (room.kind === "reward") {
    for (const x of choice([0], [-1, 1])) {
      const chest = createChest(
        world,
        "diamondChest",
        at(room, x, 0),
        shuffle(prizes).slice(0, random(2, 3))
      );
      registerEntity(world, chest);
    }
    return;
  }
  const doors = room.doors.map((p) => sideOf(room, p));
  const stops = doors.map(
    (d) => landings[["up", "right", "down", "left"].indexOf(d)]
  );
  if (room.kind === "ice") {
    const { rocks, dry, corners } = iceCave(stops);
    const { cells, objects } = world.metadata.gameEntity.LEVEL;
    rocks.forEach((row, y) => row.forEach((rock, x) => {
      const position = at(room, x - halfX, y - halfY);
      const rubble = dry.some(p => p.x === x && p.y === y);
      let cell: CellType = rubble ? "rubble" : "ice";
      if (rock && !rubble) {
        if (random(1, 8) === 1) cell = "granite";
        else objects[position.x][position.y] = ["fossil_tree"];
      }
      cells[position.x][position.y] = cell;
    }));
    const [key, supply] = corners.map(p => at(room, p.x - halfX, p.y - halfY));
    addKeyChest(world, key);
    place(world, supply, choice("woodChest", "ironChest", "pot"));
    return;
  }
  if (room.kind === "discs") return placeDiscTowers(world, room, doors[0]);
  if (room.kind !== "spikes") return;
  const id = createHazardCast(world, room.center, { true: 2 });
  const ids: number[] = [];
  room.hazards = { caster: id, spikes: ids };
  const floor = spikeMaze();
  stops.forEach((p) => {
    floor[p.y][p.x] = true;
  });
  const deadEnds: Point[] = [];
  place(world, room.center, "iron_key");
  floor.forEach((row, y) =>
    row.forEach((safe, x) => {
      if (landings.some(p => p.x === x && p.y === y) || (x === halfX && y === halfY)) return;
      const position = at(room, x - halfX, y - halfY);
      if (safe && Object.values(orientationPoints).filter(d => floor[y + d.y]?.[x + d.x]).length === 1) {
        deadEnds.push(position);
        return;
      }
      if (Math.random() < 0.28) place(world, position, "snow");
      if (safe) return;
      const tile = entities.createGround(world, {
        POSITION: position,
        RENDERABLE: { generation: 0 },
        FOG: { type: "object", visibility: "hidden" },
        SPRITE: none,
      });
      world.addComponentToEntity(tile, "ORIENTABLE", { facing: doors[0] });
      ids.push(world.getEntityId(tile));
      registerEntity(world, tile);
    })
  );
  for (const p of shuffle(deadEnds).slice(0, random(1, 3)))
    place(world, p, choice("pot", "woodChest", "ironChest", "box"));
}

export function addKeyChest(world: World, p: Point) {
  const chest = createChest(world, choice("pot", "woodChest", "ironChest"), p);
  populateInventory(world, chest, [
    { consume: "key", material: "iron", amount: 1 },
  ]);
  registerEntity(world, chest);
}

function placeDiscTowers(world: World, room: GlacierRoom, side: Orientation) {
  const forward = orientationPoints[side];
  const across = { x: forward.y, y: -forward.x };
  const length = forward.x ? halfX : halfY;
  const width = forward.x ? halfY : halfX;
  const point = (along: number, acrossBy: number) =>
    at(room, along * forward.x + acrossBy * across.x, along * forward.y + acrossBy * across.y);
  const towers: NonNullable<GlacierRoom["discLanes"]>["towers"] = [];
  const placeTower = (origin: Point, target: Point, phase: number) => {
    const tower = world.assertComponents(place(world, origin, "discTower"), [
      "ORIENTABLE", "MOVABLE",
    ]);
    tower.ORIENTABLE.facing = relativeOrientations(world, origin, target)[0];
    world.removeComponentFromEntity(tower, "MOVABLE", false);
    towers.push({ id: world.getEntityId(tower), target, phase: Math.abs(phase * 3) });
  };
  const along = range(-length, length);
  const cross = range(-width, width);
  const forwardLanes = cross.filter(n => Math.abs(n) < width && n % 2 !== 0);
  const crossLanes = along.filter(n => Math.abs(n) < length && n % 2 !== 0);
  for (const n of forwardLanes) placeTower(point(-length, n), point(length, n), n);
  for (const n of crossLanes) {
    const start = ((n % 4 + 4) % 4 === 1 ? 1 : -1) * width;
    placeTower(point(n, start), point(n, -start), n + length);
  }

  // The two outer cells of each even lane are safe. Leave the inner one clear.
  const wallSpots = shuffle([
    ...along.filter(n => n % 2 === 0 && Math.abs(n) < length - 1)
      .flatMap(n => [point(n, width), point(n, -width)]),
    ...cross.filter(n => n % 2 === 0 && Math.abs(n) < width - 1 && n !== 0)
      .flatMap(n => [point(length, n), point(-length, n)]),
  ]);
  for (const spot of wallSpots.slice(0, 2))
    place(world, spot, choice("pot", "box", "woodChest", "ironChest"));
  place(world, room.center, "iron_key");
  room.discLanes = { towers, castable: createDiscCast(world, room.center) };
}

export function updateGlacierPuzzle(world: World, room: GlacierRoom, elapsed: number) {
  const clock = world.metadata.gameEntity;
  const tick = clock.RENDERABLE.generation;
  if (room.discLanes) {
    if (room.discLanes.lastTick === tick) return false;
    room.discLanes.lastTick = tick;
    let audible = true;
    for (const { id, target, phase } of room.discLanes.towers) {
      if ((tick + phase) % 7 < 2) continue;
      const tower = world.getEntityByIdAndComponents(id, ["POSITION", "ORIENTABLE"]);
      const facing = tower?.ORIENTABLE.facing;
      if (!tower || !facing || isDead(world, tower)) continue;
      const origin = tower.POSITION;
      const ttl = Math.abs(target.x - origin.x) + Math.abs(target.y - origin.y);
      const disc = shootHoming(world, tower, { type: "ironDisc", positions: [target], ttl }, origin, audible);
      audible = false;
      disc.BELONGABLE.faction = tower.BELONGABLE!.faction;
      disc.EXERTABLE.castable = room.discLanes.castable;
      disc.ORIENTABLE.facing = facing;
    }
    return false;
  }
  const state = room.hazards;
  if (!state) return false;
  // A pulse lasts seven quarter-ticks and repeats every six world ticks.
  const phase = Math.floor(elapsed / (clock.REFERENCE.tick / 4)) % 24;
  const frame = Math.max(-1, Math.min(phase - 1, 7 - phase));
  if (state.lastTick === frame) return false;
  for (const id of state.spikes) {
    const tile = world.assertByIdAndComponents(id, ["SPRITE"]);
    if (!tile.EXERTABLE)
      world.addComponentToEntity(tile, "EXERTABLE", {
        castable: state.caster,
        revealOnHit: tile.SPRITE.id === spikes.id ? undefined : restingSpike,
      });
    tile.SPRITE = spikeFrames[frame] || (tile.EXERTABLE!.revealOnHit ? inactive : restingSpike);
    rerenderEntity(world, tile);
  }
  state.lastTick = frame;
  return true;
}

export function leaveGlacierPuzzle(world: World, room: GlacierRoom) {
  const state = room.hazards;
  if (state?.lastTick === undefined) return;
  for (const id of state.spikes) {
    const tile = world.assertByIdAndComponents(id, ["SPRITE", "EXERTABLE"]);
    tile.SPRITE = tile.EXERTABLE.revealOnHit ? inactive : restingSpike;
    world.removeComponentFromEntity(tile, "EXERTABLE", false);
    rerenderEntity(world, tile);
  }
  delete state.lastTick;
}
