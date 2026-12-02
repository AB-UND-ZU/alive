import { entities } from "../../../engine";
import { step } from "../../../testing/harness";
import { npcSequence } from "../../assets/utils";
import { unitDefinitions } from "../../balancing/units";
import { createCell } from "../../../bindings/creation";
import { resolveSprite } from "../../assets/spriteIds";
import { spikes } from "../../assets/sprites";
import { Orientation, orientationPoints } from "../../../engine/components/orientable";
import { Point, add } from "../../math/std";
import { seedRandom } from "../../../testing/env";
import setupMagic from "../../../engine/systems/magic";
import { createLevel } from "../../../engine/ecs";
import { createSnapshot, restoreSnapshot } from "../../../engine/snapshot";
import { createSave } from "../../saves";
import { saveUpgrades, upgradeSave } from "../../saves/upgrades";
import { getSequence } from "../../../engine/systems/sequence";
import { setIdentifier } from "../../../engine/utils";
import { isWalkable } from "../../../engine/systems/movement";
import { initializeArea } from "../../../engine/systems/initialize";
import { getCellEntities, moveEntity, registerEntity } from "../../../engine/systems/map";
import {
  createCreatureWorld,
  advanceTicks,
} from "../../../features/creatures/helpers";
import { iceCave, landings, slideDistances, spikeMaze } from "./paths";
import {
  addKeyChest,
  leaveGlacierPuzzle,
  placeGlacierPuzzle,
  updateGlacierPuzzle,
} from "./puzzles";
import type { GlacierRoom, GlacierRoomKind } from "./rooms";

it("leaves a connected walking route through the spike walls from every approach", () => {
  for (let seed = 0; seed < 12; seed++) {
    seedRandom(seed);
    const floor = spikeMaze();
    const queue: Point[] = [{ x: 1, y: 1 }];
    floor[1][1] = false;
    for (let i = 0; i < queue.length; i++)
      for (const d of [
        { x: 0, y: -1 },
        { x: 0, y: 1 },
        { x: 1, y: 0 },
        { x: -1, y: 0 },
      ]) {
        const p = add(queue[i], d);
        if (!floor[p.y]?.[p.x]) continue;
        floor[p.y][p.x] = false;
        queue.push(p);
      }
    for (const p of landings)
      expect(
        queue.some((q) => Math.abs(p.x - q.x) + Math.abs(p.y - q.y) === 1)
      ).toBe(true);
    expect(floor.flat().some(Boolean)).toBe(false);
  }
});

it("requires several slides to the corner supplies and from there to the exit", () => {
  for (let seed = 0; seed < 12; seed++) {
    seedRandom(seed);
    for (const entrance of landings) {
      for (const exit of landings.filter(p => p !== entrance)) {
        const { rocks, dry, corners } = iceCave([entrance, exit]);
        const width = rocks[0].length;
        const pads = corners.map(({ x, y }) => ({
          x: x ? x - 1 : 1, y: y ? y - 1 : 1,
        }));
        const goals = [entrance, exit, ...pads];
        for (const [i, start] of goals.entries()) {
          const reachable = slideDistances(rocks, start, dry);
          for (const [j, end] of goals.entries()) {
            if (i === j) continue;
            expect(reachable.get(end.y * width + end.x) ?? 0)
              .toBeGreaterThanOrEqual(i < 2 && j < 2 ? 4 : 6);
          }
        }
      }
    }
  }
});

const setup = (kind: GlacierRoomKind, goldObjective?: GlacierRoom["goldObjective"], entrance: Orientation = "up") => {
  const { world, hero } = createCreatureWorld("|♀|", {}, { size: 64, level: "LEVEL_GLACIER" });
  const room: GlacierRoom = {
    kind,
    center: { x: 24, y: 24 },
    goldObjective,
    doors: [1, -1].map((sign) => ({
      x: 24 + sign * orientationPoints[entrance].x * 10,
      y: 24 + sign * orientationPoints[entrance].y * 6,
    })),
  };
  placeGlacierPuzzle(world, room);
  initializeArea(world, { x: 14, y: 18 }, { x: 34, y: 30 });
  return { world, hero, room };
};

it("uses rubble landings and solid, nonflammable fossil trees among the granite ice stops", () => {
  seedRandom(4);
  const { world, room } = setup("ice");
  const trees = world.getEntities(["SPRITE", "POSITION"])
    .filter(e => e.SPRITE.id.startsWith("fossil_"));
  expect(new Set(trees.map(t => t.SPRITE.id)).size).toBe(2);
  for (const tree of trees) {
    expect(tree.COLLIDABLE).toBeDefined();
    expect(tree.LIGHT).toBeUndefined();
    expect(tree.HARVESTABLE).toBeUndefined();
    expect(tree.BURNABLE).toBeUndefined();
    expect(getCellEntities(world, tree.POSITION).some(e => e.FREEZABLE?.frozen)).toBe(true);
  }
  const cells = world.metadata.gameEntity.LEVEL.cells;
  expect(cells[room.center.x][room.center.y - 5]).toBe("rubble");
  const granite = cells.flat().filter(c => c === "granite").length;
  expect(granite).toBeGreaterThan(0);
  expect(trees.length).toBeGreaterThan(granite);
});

it("renders every spike pose to the player and restarts the pulse on room entry", () => {
  const { world, room, hero } = setup("spikes");
  const view = entities.createWorld(world, {
    POSITION: { ...room.center },
    VIEWABLE: { active: true, priority: 30 },
    RENDERABLE: { generation: 0 },
    SEQUENCABLE: { states: {} },
  });
  registerEntity(world, view);
  npcSequence(world, view, "glacierRoomsNpc", { rooms: [room], fights: {} });
  const tile = world.assertByIdAndComponents(room.hazards!.spikes[0], ["SPRITE"]);
  const expected = [[], spikes.layers, spikes.amounts!.single, spikes.amounts!.double,
    spikes.amounts!.multiple, spikes.amounts!.double, spikes.amounts!.single, spikes.layers, []];
  const seen: typeof expected = [];
  world.metadata.listeners[999] = () => {
    const layers = resolveSprite(tile.SPRITE).layers;
    if (layers !== seen[seen.length - 1]) seen.push(layers);
  };
  moveEntity(world, hero, room.center);
  step(world, 90);
  expect(seen).toEqual([...expected, ...expected.slice(1)]);
  moveEntity(world, hero, room.doors[0]);
  step(world, 1);
  seen.length = 0;
  moveEntity(world, hero, room.center);
  step(world, 25);
  expect(seen).toEqual(expected);
});

it("knocks toward the entrance and keeps a struck spike visible between pulses", () => {
  const { world, room, hero } = setup("spikes");
  updateGlacierPuzzle(world, room, 0);
  const id = room.hazards!.spikes.find(id => {
    const { POSITION } = world.assertByIdAndComponents(id, ["POSITION"]);
    const next = add(POSITION, orientationPoints.up);
    return isWalkable(world, next) && !getCellEntities(world, next).some(e => e.EXERTABLE) &&
      POSITION.y > room.center.y - 4 && POSITION.y < room.center.y + 4;
  })!;
  const tile = world.assertByIdAndComponents(id, ["SPRITE", "POSITION"]);
  expect(tile.SPRITE.id).toBe("none");
  hero.STATS.hp = hero.STATS.maxHp = 20;
  hero.STATS.resist = 30;
  moveEntity(world, hero, tile.POSITION);
  advanceTicks(world, 1);
  expect(hero.STATS.hp).toBe(18);
  const landed = add(tile.POSITION, orientationPoints.up);
  expect(hero.POSITION).toEqual(landed);
  expect(tile.SPRITE.id).toBe("spikes");
  moveEntity(world, hero, room.center);
  advanceTicks(world, 3);
  moveEntity(world, hero, tile.POSITION);
  advanceTicks(world, 1);
  expect(hero.POSITION).toEqual(landed);
  leaveGlacierPuzzle(world, room);
  expect(tile.EXERTABLE).toBeUndefined();
  expect(tile.SPRITE.id).toBe("spikes");
  updateGlacierPuzzle(world, room, 0);
  expect(tile.SPRITE.id).toBe("spikes");
});

it("clears snow when a spike knocks the hero against it, then knocks through", () => {
  const { world, room, hero } = setup("spikes");
  updateGlacierPuzzle(world, room, 0);
  const tile = room.hazards!.spikes.map(id => world.assertByIdAndComponents(id, ["POSITION"]))
    .find(e => e.POSITION.y > room.center.y - 4 && isWalkable(world, add(e.POSITION, orientationPoints.up)))!;
  const landing = add(tile.POSITION, orientationPoints.up);
  const snow = createCell(world, landing, "snow", "visible").cell;
  registerEntity(world, snow);
  hero.STATS.hp = hero.STATS.maxHp = 40;
  moveEntity(world, hero, tile.POSITION);
  advanceTicks(world, 1);
  expect(hero.POSITION).toEqual(tile.POSITION);
  advanceTicks(world, 1);
  expect(hero.POSITION.y).toBeLessThan(tile.POSITION.y);
});

it("damages a box on a spike and marks the tile after the box is knocked away", () => {
  const { world, room } = setup("spikes");
  world.metadata.gameEntity.RENDERABLE.generation = 8;
  updateGlacierPuzzle(world, room, 0);
  const tile = world.assertByIdAndComponents(room.hazards!.spikes[0], ["POSITION","SPRITE"]);
  const box = world.assertComponents(createCell(world, room.center, "box", "visible").cell, ["POSITION", "STATS"]);
  registerEntity(world, box);
  const hp = box.STATS.hp;
  moveEntity(world, box, tile.POSITION);
  advanceTicks(world, 1);
  expect(box.STATS.hp).toBe(hp - 2);
  expect(tile.SPRITE.id).toBe("spikes");
});

it.each(["up", "right", "down", "left"] as const)(
  "eye towers facing the %s entrance fire across the room and miss the supply containers",
  (entrance) => {
    const { world, room } = setup("discs", undefined, entrance);
    const clock = world.metadata.gameEntity;
    const towers = world.getEntities(["NPC", "STATS", "POSITION", "ORIENTABLE"])
      .filter((unit) => unit.NPC.type === "discTower");
    expect(towers.length).toBeGreaterThan(0);
    for (const tower of towers) {
      expect(
        Math.abs(tower.POSITION.x - room.center.x) === 9 ||
        Math.abs(tower.POSITION.y - room.center.y) === 5
      ).toBe(true);
      expect(tower.STATS).toMatchObject({ hp: 150, armor: 2, resist: -2 });
      expect(tower.TOOLTIP).toBeUndefined();
      expect(resolveSprite(tower.SPRITE!).name).toBe("");
    }
    const volley = () => {
      for (let tick = 0; tick < 7; tick++) {
        clock.RENDERABLE.generation++;
        updateGlacierPuzzle(world, room, 0);
      }
    };
    volley();
    const shots = world.getEntities(["HOMING", "CASTABLE", "POSITION", "ORIENTABLE", "EXERTABLE"]);
    const castId = room.discLanes!.castable!;
    expect(world.assertByIdAndComponents(castId, ["CASTABLE"]).CASTABLE)
      .toMatchObject({ magic: 1, knock: 1, retrigger: 1 });
    for (const tower of towers) {
      const lane = shots.filter((s) => s.CASTABLE.caster === world.getEntityId(tower));
      expect(lane).toHaveLength(5);
      const facing = tower.ORIENTABLE.facing!;
      expect(lane[0].POSITION).toEqual(tower.POSITION);
      expect(lane[0].HOMING.type).toBe("ironDisc");
      expect(lane.every(shot => shot.EXERTABLE.castable === castId)).toBe(true);
      expect(lane[0].ORIENTABLE.facing).toBe(facing);
      const end = lane[0].HOMING.positions[0];
      const along = orientationPoints[facing].x ? "x" : "y";
      expect(end[along] - room.center[along]).toBe(room.center[along] - tower.POSITION[along]);
      const across = along === "x" ? "y" : "x";
      expect(Math.abs(tower.POSITION[across] - room.center[across]) % 2).toBe(1);
    }
    const containers = world.getEntities(["POSITION", "SPRITE", "INVENTORY"]).filter(e =>
      ["unit_box", "unit_pot", "unit_wood_chest", "unit_iron_chest"].includes(e.SPRITE.id)
    );
    expect(containers).toHaveLength(2);
    for (const { POSITION } of containers)
      for (const door of room.doors)
        expect(Math.abs(POSITION.x - door.x) + Math.abs(POSITION.y - door.y)).toBeGreaterThan(2);
    const keys = world.getEntities(["ITEM"]).filter(e => e.ITEM.consume === "key" && e.ITEM.material === "iron");
    expect(keys).toHaveLength(1);
    const carrier = world.assertByIdAndComponents(keys[0].ITEM.carrier, ["POSITION","LOOTABLE"]);
    expect(carrier.POSITION).toEqual(room.center);
    expect(carrier.LOOTABLE.disposable).toBe(true);
    for (const { POSITION } of containers) {
      const x = POSITION.x - room.center.x, y = POSITION.y - room.center.y;
      expect(Math.abs(x) === 9 || Math.abs(y) === 5).toBe(true);
      const adjacent = { x: POSITION.x - (Math.abs(x) === 9 ? Math.sign(x) : 0),
        y: POSITION.y - (Math.abs(y) === 5 ? Math.sign(y) : 0) };
      for (const shot of shots) {
        const across = orientationPoints[shot.ORIENTABLE.facing!].x ? "y" : "x";
        expect(adjacent[across]).not.toBe(shot.POSITION[across]);
      }
    }
    for (const shot of shots) {
      const across = orientationPoints[shot.ORIENTABLE.facing!].x ? "y" : "x";
      for (const container of containers)
        expect(container.POSITION[across]).not.toBe(shot.POSITION[across]);
    }
    const directions = new Set(towers.map((t) => t.ORIENTABLE.facing));
    expect(directions.has(entrance)).toBe(true);
    expect(directions.size).toBe(3);
    towers[0].STATS.hp = 0;
    volley();
    expect(world.getEntities(["HOMING", "CASTABLE"]).filter((s) =>
      s.CASTABLE.caster === world.getEntityId(towers[0]))).toHaveLength(5);
  }
);

it("lets only one disc damage and knock the hero during a tick", () => {
  const { world, room, hero } = setup("discs");
  const clock = world.metadata.gameEntity;
  clock.RENDERABLE.generation = 2;
  updateGlacierPuzzle(world, room, 0);
  const [first, second] = world.getEntities(["HOMING", "CASTABLE", "POSITION", "ORIENTABLE"]);
  const start = add(room.center, { x: -2, y: -2 });
  const landing = add(start, orientationPoints.right);
  moveEntity(world, hero, start);
  moveEntity(world, first, start);
  moveEntity(world, second, landing);
  first.ORIENTABLE.facing = "right";
  second.ORIENTABLE.facing = "down";
  hero.STATS.hp = hero.STATS.maxHp = 20;
  hero.STATS.resist = 0;

  const magic = setupMagic(world);
  magic.onUpdate(0);
  expect(hero.STATS.hp).toBe(19);
  expect(hero.POSITION).toEqual(landing);
  const heroId = world.getEntityId(hero);
  expect(first.CASTABLE.affected[heroId]).toBeDefined();
  expect(second.CASTABLE.affected[heroId]).toBeUndefined();

  clock.RENDERABLE.generation++;
  magic.onUpdate(0);
  expect(hero.STATS.hp).toBe(18);
  expect(hero.POSITION).toEqual(add(landing, orientationPoints.down));
  expect(second.CASTABLE.affected[heroId]).toBeDefined();
});

it.each(["active", "parked"])("links in-flight discs in a %s Glacier when upgrading a 0.11.0 save", (state) => {
  const { world, room, hero } = setup("discs");
  updateGlacierPuzzle(world, room, 0);
  const lanes = room.discLanes!;
  const view = entities.createWorld(world, {
    POSITION: { ...room.center },
    VIEWABLE: { active: true, priority: 30 },
    RENDERABLE: { generation: 0 },
    SEQUENCABLE: { states: {} },
  });
  setIdentifier(world, view, "glacier_rooms");
  npcSequence(world, view, "glacierRoomsNpc", { rooms: [room], fights: {} });
  // Recreate the released layout, with hit history and exertion on each shot.
  world.removeEntity(world.assertById(lanes.castable), false);
  delete lanes.castable;
  const oldDiscs = world.getEntities(["HOMING", "CASTABLE", "EXERTABLE"]);
  for (const disc of oldDiscs) {
    disc.EXERTABLE.castable = world.getEntityId(disc);
    disc.CASTABLE.knock = 1;
  }
  const heroId = world.getEntityId(hero);
  oldDiscs[0].CASTABLE.affected[heroId] = { generation: 4, delta: 40 };
  oldDiscs[1].CASTABLE.affected[heroId] = { generation: 4, delta: 80 };

  const next = saveUpgrades.find(entry => entry.version === "0.12.0")!;
  const save = { ...createSave(world), version: "0.11.0" };
  if (state === "parked") {
    createLevel(world, "LEVEL_ISLAND", 64);
    world.addComponentToEntity(hero, "LEVEL_ISLAND", {});
    world.removeComponentFromEntity(world.assertComponents(hero, ["LEVEL_GLACIER"]), "LEVEL_GLACIER", false);
    save.level = "LEVEL_ISLAND";
    save.snapshot = createSnapshot(world);
  }
  const upgraded = upgradeSave(save, next, new Set());
  const loaded = restoreSnapshot(upgraded.snapshot);
  const loadedView = loaded.assertByIdAndComponents(world.getEntityId(view), ["SEQUENCABLE"]);
  const [loadedRoom]: GlacierRoom[] = getSequence(loaded, loadedView, "npc")!.args.memory.rooms;
  const castId = loadedRoom.discLanes!.castable;
  const cast = loaded.assertByIdAndComponents(castId, ["CASTABLE", "LEVEL_GLACIER"]);
  expect(cast.LEVEL_ISLAND).toBeUndefined();
  expect(cast.CASTABLE.affected).toEqual({ [heroId]: { generation: 4, delta: 80 } });
  for (const old of oldDiscs) {
    const disc = loaded.assertByIdAndComponents(world.getEntityId(old), ["HOMING", "EXERTABLE", "CASTABLE"]);
    expect(disc.EXERTABLE.castable).toBe(castId);
    expect(disc.CASTABLE).toEqual(old.CASTABLE);
    expect(disc.HOMING).toEqual(old.HOMING);
  }
});

it("hits a box pushed into an iron disc lane", () => {
  const { world, room } = setup("discs");
  updateGlacierPuzzle(world, room, 0);
  const shot = world.getEntity(["HOMING", "POSITION", "ORIENTABLE"])!;
  const position = add(shot.POSITION, orientationPoints[shot.ORIENTABLE.facing!]);
  const box = world.assertComponents(createCell(world, position, "box", "visible").cell, ["STATS"]);
  registerEntity(world, box);
  const before = box.STATS.hp;
  advanceTicks(world, 3);
  expect(box.STATS.hp).toBeLessThan(before);
});

it("adds the room key to each container’s usual loot", () => {
  const { world } = createCreatureWorld("|♀|", {}, { size: 64 });
  const containers = [unitDefinitions.pot, unitDefinitions.woodChest, unitDefinitions.ironChest];
  const seen = new Set<string>();
  for (let x = 1; x <= 32; x++) {
    const p = { x, y: 2 };
    addKeyChest(world, p);
    const chest = getCellEntities(world, p).find(e => e.ATTACKABLE && e.INVENTORY)!;
    const definition = containers.find(unit => unit.sprite.id === chest.SPRITE?.id)!;
    const items = chest.INVENTORY!.items.map(id => world.assertByIdAndComponents(id, ["ITEM"]).ITEM);
    expect(items.filter(i => i.consume === "key")).toMatchObject([{ material: "iron", amount: 1 }]);
    const loot = items.filter(i => i.consume !== "key").map(({ carrier, bound, ...item }) => item);
    expect(definition.drops.map(drop => drop.items)).toContainEqual(loot);
    seen.add(definition.sprite.id);
  }
  expect(seen.size).toBe(containers.length);
});

it("stocks two or three supplies in each diamond chest and opens all four workshop services", () => {
  const { world, room } = setup("reward");
  const chests = world
    .getEntities(["INVENTORY", "SPRITE", "POSITION"])
    .filter((e) => e.SPRITE.id.includes("chest"));
  expect(chests.map(chest => chest.POSITION.x - room.center.x).sort((a, b) => a - b))
    .toEqual(chests.length === 2 ? [-1, 1] : [0]);
  expect(chests.length).toBeGreaterThanOrEqual(1);
  expect(chests.length).toBeLessThanOrEqual(2);
  for (const chest of chests) {
    expect(chest.SPRITE.id).toBe("unit_diamond_chest");
    expect(chest.INVENTORY.items.length).toBeGreaterThanOrEqual(2);
    expect(chest.INVENTORY.items.length).toBeLessThanOrEqual(3);
  }
  const shop = setup("workshop");
  const tabs = shop.world.getEntities(["POPUP"]).flatMap((e) => e.POPUP.tabs);
  expect(tabs).toEqual(
    expect.arrayContaining(["buy", "sell", "craft", "forge", "brew"])
  );
  expect(
    getCellEntities(shop.world, shop.room.center).some((e) => e.BURNABLE?.burning)
  ).toBe(true);
});
