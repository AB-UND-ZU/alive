import { createCell } from "../../../bindings/creation";
import { getIdentifierAndComponents } from "../../../engine/utils";
import { freezeTerrain, getUnfrozen } from "../../../engine/systems/freeze";
import { openDoor } from "../../../engine/systems/trigger";
import { matrixFactory } from "../../math/matrix";
import { findPathSimple } from "../../math/path";
import { combine, signedDistance } from "../../math/std";
import { isWalkable } from "../../../engine/systems/movement";
import { getSequence } from "../../../engine/systems/sequence";
import { getCellEntities, moveEntity, registerEntity } from "../../../engine/systems/map";
import {
  advanceUntil,
  createTestWorld,
  assertHero,
  step,
  walk,
} from "../../../testing/harness";
import { seedRandom } from "../../../testing/env";
import {
  biomeRooms,
  doorDirection,
  generateGlacierRooms,
  glacierSize,
  GlacierRoom,
  isInsideGlacierRoom,
} from "./rooms";

function createGlacier(seed: number) {
  seedRandom(seed);
  const world = createTestWorld({ level: "LEVEL_GLACIER" });
  const view = getIdentifierAndComponents(world, "glacier_rooms", [
    "SEQUENCABLE", "VIEWABLE", "POSITION",
  ])!;
  const rooms: GlacierRoom[] = getSequence(world, view, "npc")!.args.memory.rooms;
  return { world, rooms, view };
}

it("connects every slot of the 3 by 5 Glacier and leaves at least five rooms before the Giant", () => {
  const categories = [
    ["flowers", "diamonds", "bandits"], ["knock", "golems"],
    ["discs", "ice", "spikes"], [...biomeRooms],
  ];
  const fixed = ["start", "reward", "workshop", "giant"];
  const minibosses = ["miniboss", "miniboss2"];
  const shapes = new Set<string>();
  const minibossPlacements = new Set<string>();
  const offerings = new Set<string>();
  const slots = [10, 30, 50].flatMap(x => [6, 18, 30, 42, 54].map(y => ({ x, y })));
  for (let seed = 0; seed < 100; seed++) {
    seedRandom(seed);
    const rooms = generateGlacierRooms();
    expect(rooms).toHaveLength(12);
    const kinds = rooms.map(r => r.kind);
    expect(new Set(kinds).size).toBe(12);
    expect(kinds).toEqual(expect.arrayContaining(fixed));
    const counts = categories.map(group => kinds.filter(kind => group.includes(kind)).length);
    expect(Math.min(...counts)).toBeGreaterThanOrEqual(1);
    expect(counts[0] + counts[1]).toBe(3);
    expect(counts[2] + counts[3]).toBe(4);
    const miniboss = rooms.filter(room => minibosses.includes(room.kind));
    expect(miniboss).toHaveLength(1);
    kinds.forEach(kind => offerings.add(kind));

    const occupied = rooms.flatMap(({ kind, center }) => kind === "giant"
      ? [-10, 10].flatMap(x => [-6, 6].map(y => ({ x: center.x + x, y: center.y + y })))
      : [center]);
    expect(occupied).toHaveLength(15);
    expect(occupied).toEqual(expect.arrayContaining(slots));

    const [start] = rooms;
    expect(start.kind).toBe("start");
    const owners = new Map<string, GlacierRoom[]>();
    const key = (p: { x: number; y: number }) => p.x + "," + p.y;
    for (const room of rooms) {
      expect(room.doors.length).toBeGreaterThan(0);
      expect(room.doors.length).toBeLessThanOrEqual(3);
      for (const door of room.doors) {
        owners.set(key(door), [...(owners.get(key(door)) || []), room]);
        if (room.kind === "giant") continue;
        const dx = Math.abs(signedDistance(room.center.x, door.x, glacierSize));
        const dy = Math.abs(signedDistance(room.center.y, door.y, glacierSize));
        expect((dx === 10 && dy === 0) || (dx === 0 && dy === 6)).toBe(true);
      }
    }
    expect([...owners.values()].every(pair => pair.length === 2 && pair[0] !== pair[1])).toBe(true);
    const depths = new Map([[start, 0]]);
    const queue = [start];
    for (const room of queue)
      for (const p of room.doors) {
        const neighbour = owners.get(key(p))!.find((r) => r !== room)!;
        if (depths.has(neighbour)) continue;
        depths.set(neighbour, depths.get(room)! + 1);
        queue.push(neighbour);
      }
    expect(queue).toHaveLength(rooms.length);
    expect(rooms.some(r => r.doors.some(d => d.x === 0))).toBe(true);
    expect(rooms.some(r => r.doors.some(d => d.y === 0))).toBe(true);
    const final = rooms.find(r => r.kind === "giant")!;
    expect(final.doors).toHaveLength(1);
    const guardsEntrance = owners.get(key(final.doors[0]))!.includes(miniboss[0]);
    minibossPlacements.add(miniboss[0].kind + (guardsEntrance ? ":entrance" : ":elsewhere"));
    minibossPlacements.add(miniboss[0].kind + ":" + miniboss[0].doors.length);
    expect(depths.get(final)).toBeGreaterThanOrEqual(5);
    const reward = rooms.find(room => room.kind === "reward")!;
    expect(reward.doors).toHaveLength(1);
    const guardians = rooms.filter(room => room.goldObjective);
    expect(guardians).toHaveLength(1);
    expect(["diamonds", "flowers", "knock", "golems"]).toContain(guardians[0].kind);
    expect(guardians.filter(r => r.kind === "golems" && r.goldObjective !== "golem")).toHaveLength(0);
    expect(owners.get(key(reward.doors[0]))).not.toContain(guardians[0]);
    for (const room of rooms.filter(r => ["ice", "spikes", "discs"].includes(r.kind)))
      expect(room.doors).toHaveLength(2);
    for (const { doors: [first, second] } of rooms.filter(r => r.kind === "discs"))
      expect(first.x === second.x || first.y === second.y).toBe(true);
    shapes.add(rooms.map(r => r.kind + key(r.center)).join());
  }
  for (const kind of minibosses)
    expect([...minibossPlacements]).toEqual(expect.arrayContaining(
      ["entrance", "elsewhere", "1", "2", "3"].map(placement => kind + ":" + placement)
    ));
  expect(shapes.size).toBeGreaterThan(90);
  expect([...offerings].sort()).toEqual([...fixed, ...minibosses, ...categories.flat()].sort());
});

it("starts inside the open return igloo and slides the camera between ordinary rooms", () => {
  const { world, rooms, view } = createGlacier(19);
  const hero = assertHero(world);
  const start = rooms[0],
    second = rooms[1];
  expect(
    getIdentifierAndComponents(world, "glacier_start_port", ["LOCKABLE", "POSITION"])
  ).toMatchObject({
    LOCKABLE: { locked: false },
    POSITION: { x: hero.POSITION.x, y: hero.POSITION.y + 1 },
  });
  expect(getCellEntities(world, { x: hero.POSITION.x - 1, y: hero.POSITION.y })
    .some(entity => entity.SPRITE?.id === "unit_diamond_chest")).toBe(false);
  expect(
    getIdentifierAndComponents(world, "island_portal", [
      "WARPABLE",
      "POSITION",
    ])!.POSITION
  ).toEqual({ x: hero.POSITION.x + 1, y: hero.POSITION.y });
  expect(hero.POSITION).toEqual(start.center);
  for (const [room, key, sprite] of [
    [start, { material: "iron" }, "frame_closed_iron"],
    [rooms.find(room => room.kind === "reward")!, { material: "gold" }, "frame_closed_gold"],
    [rooms.find(room => room.kind === "giant")!, { element: "water" }, "frame_closed_water"],
  ] as const) {
    const door = getCellEntities(world, room.doors[0]).find(e => e.LOCKABLE)!;
    expect(door).toMatchObject({
      LOCKABLE: { ...key, type: "frame", locked: true }, SPRITE: { id: sprite },
    });
    expect(door.LOCKABLE?.sprite).toBeUndefined();
    openDoor(world, door);
    expect(door.SPRITE?.id).toBe("none");
  }
  for (const dx of [-4, 4])
    expect(getCellEntities(world, { x: start.center.x + dx, y: start.center.y })
      .some(e => e.BURNABLE?.burning)).toBe(true);
  const ground = world.metadata.gameEntity.LEVEL.cells;
  const courtyard = ground.slice(start.center.x - 9, start.center.x + 10)
    .flatMap(column => column.slice(start.center.y - 5, start.center.y + 6))
    .filter(cell => !cell.startsWith("igloo") && cell !== "wood_frame");
  expect(courtyard.every(cell => ["rubble", "grass", "bush", "flower", "berry"].includes(cell))).toBe(true);
  expect(courtyard.filter(cell => cell === "rubble").length).toBeGreaterThan(courtyard.length * 0.8);
  expect(view.POSITION).toEqual(start.center);
  const inside = { ...hero.POSITION };
  walk(world, "down", 2);
  expect(hero.POSITION).toEqual({ x: inside.x, y: inside.y + 2 });
  expect(hero.LAYER.structure).toBeUndefined();
  walk(world, "up", 2);
  expect(hero.POSITION).toEqual(inside);
  expect(hero.LAYER.structure).toBeDefined();
  moveEntity(world, hero, start.doors[0]);
  step(world, 2);
  expect(view.POSITION).toEqual(start.center);
  moveEntity(world, hero, second.center);
  step(world, 2);
  expect(view.POSITION).toEqual(second.center);
});

it("keeps a walkable aisle all around the workshop and an iron key in its supplies", () => {
  const { world, rooms } = createGlacier(0);
  const { center } = rooms.find((room) => room.kind === "workshop")!;
  const blocked = [];
  const clearing = new Set<string>();
  for (let x = -9; x <= 9; x++)
    for (let y = -5; y <= 5; y++) {
      const position = { x: center.x + x, y: center.y + y };
      if (!getCellEntities(world, position).some(e => e.FRAGMENT))
        clearing.add(
          world.metadata.gameEntity.LEVEL.cells[position.x][position.y]
        );
      if (Math.abs(x) !== 9 && Math.abs(y) !== 5 && x !== 0 && y !== 0) continue;
      if (!x && y === 3) continue;
      if (!isWalkable(world, position)) blocked.push(position);
    }
  expect(blocked).toEqual([]);
  expect(clearing.has("rubble")).toBe(true);
  expect(
    [...clearing].every((cell) =>
      ["rubble", "grass", "bush", "flower", "berry"].includes(cell)
    )
  ).toBe(true);

  const insideRoom = (p: { x: number; y: number }) =>
    Math.abs(p.x - center.x) < 10 && Math.abs(p.y - center.y) < 6;
  const doors = world.getEntities(["POSITION", "LOCKABLE", "FRAGMENT"])
    .filter(e => insideRoom(e.POSITION));
  expect(doors).toHaveLength(4);
  const supplies = world.getEntities(["POSITION", "INVENTORY", "SPRITE"])
    .filter(e => insideRoom(e.POSITION) && /^unit_(pot|box|wood_chest|iron_chest)$/.test(e.SPRITE.id));
  expect(supplies.length).toBeGreaterThanOrEqual(3);
  expect(supplies.length).toBeLessThanOrEqual(6);
  const paths = matrixFactory(19, 11, (x, y) =>
    Number(isWalkable(world, { x: center.x + x - 9, y: center.y + y - 5 }))
  );
  const stationOffsets: number[] = [];
  for (const { POSITION, FRAGMENT } of doors) {
    expect(findPathSimple(paths, { x: 0, y: 0 },
      { x: POSITION.x - center.x + 9, y: POSITION.y - center.y + 6 }
    ).length).toBeGreaterThan(0);
    const station = world.getEntities(["POPUP", "POSITION"]).find(e =>
      getCellEntities(world, e.POSITION).some(tile => tile.FRAGMENT?.structure === FRAGMENT.structure)
    )!;
    expect(station.POSITION.y).toBe(POSITION.y - 1);
    stationOffsets.push(station.POSITION.x - POSITION.x);
  }
  expect(stationOffsets.sort()).toEqual([-2, -2, 2, 2]);
  for (const { POSITION } of supplies)
    expect(getCellEntities(world, POSITION).some(e => e.FRAGMENT)).toBe(false);
  expect(getCellEntities(world, center).some(e => e.BURNABLE?.burning)).toBe(false);
  expect(getCellEntities(world, { x: center.x, y: center.y + 3 }).some(e => e.BURNABLE?.burning)).toBe(true);
  const keys = world.getEntities(["ITEM"]).filter(({ ITEM }) => {
    if (ITEM.consume !== "key" || ITEM.material !== "iron") return false;
    const carrier = world.assertByIdAndComponents(ITEM.carrier, ["POSITION"]);
    if (!insideRoom(carrier.POSITION)) return false;
    expect(carrier.SPRITE?.id).toMatch(/^unit_(pot|wood_chest|iron_chest)$/);
    expect(getCellEntities(world, carrier.POSITION).some(e => e.FRAGMENT)).toBe(false);
    return true;
  });
  expect(keys).toHaveLength(1);
});

it.each([[3, "y"], [1, "x"]] as const)(
  "walks through a wrapping door and centers the camera on the next room (seed %i, %s axis)",
  (seed, axis) => {
    const { world, rooms, view } = createGlacier(seed);
    expect(world.metadata.gameEntity.LEVEL.size).toBe(glacierSize);
    const start = rooms.find(room => room.kind === "start")!;
    const gate = start.doors.find(p => p[axis] === 0)!;
    expect(gate[axis]).toBe(0);
    const d = doorDirection(start, gate);
    const next = rooms.find(
      (r) =>
        r !== start && r.doors.some((p) => p.x === gate.x && p.y === gate.y)
    )!;
    const hero = assertHero(world);
    const landing = combine(glacierSize, gate, { x: -d.x, y: -d.y });
    moveEntity(world, hero, landing);
    const pet = world.assertComponents(createCell(world, landing, "pet", "visible", false).cell, [
      "TAMEABLE", "POSITION",
    ]);
    registerEntity(world, pet);
    pet.TAMEABLE.owner = world.getEntityId(hero);
    pet.TAMEABLE.attributes = {};
    step(world, 4);
    openDoor(world, getCellEntities(world, gate).find((e) => e.LOCKABLE)!);
    walk(
      world,
      d.x < 0 ? "left" : d.x > 0 ? "right" : d.y < 0 ? "up" : "down",
      2
    );
    step(world, 2);
    expect(hero.POSITION).toEqual(combine(glacierSize, gate, d));
    expect(view.POSITION).toEqual(next.center);
    moveEntity(world, hero, combine(glacierSize, gate, { x: d.x * 3, y: d.y * 3 }));
    advanceUntil(world, () => isInsideGlacierRoom(next, pet.POSITION));
  }
);

it("stocks the three biome chests and keeps their desert, ocean and jungle features", () => {
  const { world, rooms } = createGlacier(11);
  function biome(kind: typeof biomeRooms[number]) {
    const { center } = rooms.find(r => r.kind === kind)!;
    const inside = (p: { x: number; y: number }) =>
      Math.abs(p.x - center.x) < 10 && Math.abs(p.y - center.y) < 6;
    return { world, center, inside };
  }
  const ocean = biome("ocean");
  const fish = ocean.world.getEntities(["HOOKABLE", "POSITION"]).filter(e => ocean.inside(e.POSITION));
  expect(fish.length).toBeGreaterThanOrEqual(1);
  expect(fish.length).toBeLessThanOrEqual(2);
  const desert = biome("desert");
  const water = desert.world.metadata.gameEntity.LEVEL.cellPositions.water_shallow;
  expect(water.filter(desert.inside)).toHaveLength(6);
  const jungle = biome("jungle");
  const cells = jungle.world.metadata.gameEntity.LEVEL.cells;
  const caches = jungle.world.getEntities(["POSITION", "SPRITE"]).filter(e =>
    /^unit_(pot|wood_chest|iron_chest)$/.test(e.SPRITE.id) && jungle.inside(e.POSITION) &&
    (e.POSITION.x !== jungle.center.x || e.POSITION.y !== jungle.center.y)
  );
  expect(caches.length).toBeGreaterThanOrEqual(1);
  for (const { POSITION: { x, y } } of caches)
    expect([cells[x-1][y], cells[x+1][y], cells[x][y-1], cells[x][y+1]])
      .toEqual(["tree", "tree", "tree", "tree"]);
  for (const kind of biomeRooms) {
    const { world, center } = biome(kind);
    const chest = getCellEntities(world, center).find(e => e.ATTACKABLE && e.INVENTORY)!;
    expect(chest.SPRITE?.id).toBe("unit_iron_chest");
    const items = world.assertComponents(chest, ["INVENTORY"]).INVENTORY.items.map(
      id => world.assertByIdAndComponents(id, ["ITEM"]).ITEM
    );
    expect(items.filter(i => i.consume === "key" && i.material === "iron")).toMatchObject([{ amount: 1 }]);
    expect(items.some(i => i.consume !== "key")).toBe(true);
  }
});

// Together these seeds include every optional room.
it.each([0, 31])("stocks the iron keys before the player leaves spawn (seed %i)", seed => {
  const { world, rooms } = createGlacier(seed);
  const carriers = world.getEntities(["ITEM"])
    .filter(({ ITEM }) => ITEM.consume === "key" && ITEM.material === "iron")
    .map(({ ITEM }) => world.assertByIdAndComponents(ITEM.carrier, ["POSITION"]));
  const [entry] = rooms.find(room => room.kind === "giant")!.doors;
  for (const { kind, center, doors } of rooms) {
    if (kind === "reward" || kind === "giant") continue;
    const inside = carriers.filter(({ POSITION }) =>
      Math.abs(POSITION.x - center.x) < 10 && Math.abs(POSITION.y - center.y) < 6
    );
    const approach = doors.some(door => door.x === entry.x && door.y === entry.y);
    expect(inside).toHaveLength(approach ? 0 : 1);
    if (approach) continue;
    const carrier = inside[0];
    const expected = kind === "spikes" || kind === "discs" || kind === "miniboss2" ? /^loose$/ :
      kind === "miniboss" ? /^pet$/ :
      kind === "bandits" ? /^unit_gold_chest$/ : /^unit_(pot|wood_chest|iron_chest)$/;
    expect(carrier.LOOTABLE ? "loose" : carrier.SPRITE?.id).toMatch(expected);
  }
});

it("keeps spawner formations symmetric on clear ground", () => {
  const fixtures = [0, 31].map(createGlacier);
  for (const kind of ["diamonds", "flowers", "knock", "golems"]) {
    const { world, rooms } = fixtures.find(f => f.rooms.some(room => room.kind === kind))!;
    const { center } = rooms.find(room => room.kind === kind)!;
    const spawners = world.getEntities(["IDENTIFIABLE", "POSITION"]);
    const sites = spawners.filter(e => e.IDENTIFIABLE.name === `glacier:${kind}:spawner`)
      .map(e => e.POSITION);
    expect(sites).toHaveLength(kind === "flowers" ? 6 : 4);
    for (const { x, y } of sites) {
      expect(sites).toContainEqual({ x: 2 * center.x - x, y });
      expect(sites).toContainEqual({ x, y: 2 * center.y - y });
      expect(world.metadata.gameEntity.LEVEL.cells[x][y]).toBe("air");
      expect(world.metadata.gameEntity.LEVEL.objects[x][y]).toBeUndefined();
    }
  }
});

it("leaves open ground for all four golems and their gold guardian, with the usual supplies", () => {
  const { world, rooms } = createGlacier(0);
  const { center, goldObjective } = rooms.find(r => r.kind === "golems")!;
  expect(goldObjective).toBe("golem");
  const cells = world.metadata.gameEntity.LEVEL.cells.slice(center.x - 9, center.x + 10)
    .flatMap(column => column.slice(center.y - 5, center.y + 6));
  expect(new Set(cells)).toEqual(new Set(["air", "grass", "rubble"]));
  const inside = world.getEntities(["NPC", "POSITION"]).filter(e =>
    Math.abs(e.POSITION.x - center.x) < 10 && Math.abs(e.POSITION.y - center.y) < 6);
  expect(inside.filter(e => e.NPC.type === "golem")).toHaveLength(4);
  const gold = inside.find(e => e.NPC.type === "goldGolem")!;
  expect(gold.POSITION).toEqual(center);
  expect(gold.INVENTORY!.items.map(id => world.assertByIdAndComponents(id, ["ITEM"]).ITEM))
    .toContainEqual(expect.objectContaining({ consume: "key", material: "gold" }));
  const containers = world.getEntities(["POSITION", "SPRITE", "INVENTORY"]).filter(e =>
    Math.abs(e.POSITION.x - center.x) < 10 && Math.abs(e.POSITION.y - center.y) < 6 &&
    ["unit_pot", "unit_box", "unit_wood_chest", "unit_iron_chest"].includes(e.SPRITE.id));
  expect(containers.length).toBeGreaterThanOrEqual(3);
  expect(containers.flatMap(e => e.INVENTORY.items.map(id => world.assertByIdAndComponents(id, ["ITEM"]).ITEM)))
    .toContainEqual(expect.objectContaining({ consume: "key", material: "iron" }));
});

it("surrounds the diamond treasure with hedges, bushes and two open grass arcs", () => {
  const { world, rooms } = createGlacier(5);
  const { center } = rooms.find(room => room.kind === "reward")!;
  const ground = world.metadata.gameEntity.LEVEL.cells;
  for (const sign of [-1, 1]) {
    expect(ground[center.x][center.y + 5 * sign]).toBe("air");
    expect(ground[center.x][center.y + 4 * sign]).toBe("bush");
    expect(ground[center.x][center.y + 2 * sign]).toBe("hedge");
  }
});

it("forms beaches and shallows around the ocean island and the gold-key lake", () => {
  const oceanMap = createGlacier(1);
  const ocean = oceanMap.rooms.find(room => room.kind === "ocean")!.center;
  const shore = oceanMap.world.metadata.gameEntity.LEVEL.cells[ocean.x];
  expect(shore[ocean.y]).toBe("sand");
  expect(shore[ocean.y + 1]).toBe("beach");
  expect(shore[ocean.y + 2]).toBe("water_shallow");
  const { world, rooms } = createGlacier(4);
  const lake = rooms.find(room => room.goldObjective === "lake")!.center;
  const cells = world.metadata.gameEntity.LEVEL.cells;
  expect(cells[lake.x][lake.y]).toBe("water_deep");
  expect(cells[lake.x][lake.y + 3]).toBe("water_shallow");
  expect(cells[lake.x][lake.y + 4]).toBe("beach");
  freezeTerrain(world, getUnfrozen(world, lake)[0]);
  expect(cells[lake.x][lake.y]).toBe("ice");
});

it("leaves a walkable approach to the sleeping Evil Pet from every entrance", () => {
  const { world, rooms } = createGlacier(0);
  const room = rooms.find(r => r.kind === "miniboss")!;
  const floor = matrixFactory(19, 11, (x, y) => Number(isWalkable(world, {
    x: room.center.x + x - 9, y: room.center.y + y - 5,
  })));
  const adjacent = [{ x: 8, y: 5 }, { x: 10, y: 5 }, { x: 9, y: 4 }, { x: 9, y: 6 }];
  for (const door of room.doors) {
    const { x, y } = doorDirection(room, door);
    const inside = { x: 9 + x * 9, y: 5 + y * 5 };
    expect(adjacent.some(p => floor[p.x][p.y] && findPathSimple(floor, inside, p).length)).toBe(true);
  }
});

it("walks into the Giant's room in Glacier and releases the room camera", () => {
  const { world, view } = createGlacier(1);
  const hero = assertHero(world);
  const gate = getIdentifierAndComponents(world, "giant_entry", ["POSITION", "LOCKABLE"])!;
  moveEntity(world, hero, { x: gate.POSITION.x, y: gate.POSITION.y + 1 });
  step(world, 2);
  expect(view.VIEWABLE.active).toBe(true);
  openDoor(world, gate);
  walk(world, "up", 2);
  expect(hero.POSITION).toEqual({ x: gate.POSITION.x, y: gate.POSITION.y - 1 });
  expect(world.metadata.gameEntity.LEVEL.name).toBe("LEVEL_GLACIER");
  expect(view.VIEWABLE.active).toBe(false);
});
