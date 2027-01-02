import { getCellEntities, moveEntity } from "../../engine/systems/map";
import { getIdentifierAndComponents, getIdentifiersAndComponents, setIdentifier } from "../../engine/utils";
import { roomSize } from "../../game/levels/tutorial/areas";
import { addCell } from "../world/helpers";
import { receiveGeneratedWorld, saveAndLoad } from "../../testing/saves";
import { advance, advanceUntil, assertHero, countItems, createAreaWorld, createTestWorld, holdMove, walk } from "../../testing/harness";
import { LevelName } from "../../engine/components/level";
import { levelConfig } from "../../game/levels";
import { initiateWarp } from "../../engine/systems/trigger";
import { getSequence } from "../../engine/systems/sequence";
import { createRng } from "../../game/math/rng";
import { getActiveViewable } from "../../renderers/interface/hooks";

afterEach(() => jest.restoreAllMocks());

it("keeps visited levels across saves and returns a tamed pet through the portal", () => {
  jest.spyOn(Math, "random").mockImplementation(createRng(42));
  const island = createAreaWorld("|♀   |", { level: "LEVEL_ISLAND", size: 32 });
  const portalPosition = { x: 8, y: 8 };
  const portal = addCell(island, portalPosition, "portal")!;
  setIdentifier(island, portal, "glacier_portal");
  const chest = addCell(island, { x: 4, y: 3 }, "woodChest")!;
  const chestId = island.getEntityId(chest);
  const pet = island.assertComponents(addCell(island, { x: 2, y: 0 }, "pet")!, ["TAMEABLE"]);
  const petId = island.getEntityId(pet);
  pet.TAMEABLE.owner = island.getEntityId(assertHero(island));
  assertHero(island).PLAYER.defeatedUnits.rose = 3;

  const travel = (world: typeof island, destination: LevelName) => {
    const currentPortal = world.getEntity(["WARPABLE", "POPUP"])!;
    currentPortal.POPUP.verticalIndezes[0] = levelConfig[destination].mapOffsetY;
    const arrive = receiveGeneratedWorld(world);
    initiateWarp(world, currentPortal, assertHero(world));
    expect(getActiveViewable(world.getEntities(["VIEWABLE", "POSITION"]))?.POSITION)
      .toEqual(currentPortal.POSITION);
    advance(world, 3200);
    return arrive();
  };
  const dungeon = travel(island, "LEVEL_TUTORIAL");
  expect(dungeon.metadata.gameEntity.LEVEL.name).toBe("LEVEL_TUTORIAL");
  expect(getIdentifierAndComponents(dungeon, "unlock_lever", ["CLICKABLE"])!.CLICKABLE.clicked).toBe(true);
  expect(getCellEntities(dungeon, { x: 0, y: roomSize.y / 2 }).some(e => e.COLLIDABLE)).toBe(false);
  const dungeonPortal = dungeon.getEntity(["WARPABLE", "POSITION"])!;
  expect(dungeon.assertById(petId).POSITION).toEqual(dungeonPortal.POSITION);
  advance(dungeon, 1800);
  expect(dungeon.assertById(petId).POSITION).not.toEqual(dungeonPortal.POSITION);

  const returned = travel(saveAndLoad(dungeon), "LEVEL_ISLAND");
  expect(returned.assertById(chestId).POSITION).toEqual({ x: 4, y: 3 });
  expect(assertHero(returned).PLAYER.defeatedUnits.rose).toBe(3);
  expect(assertHero(returned).POSITION).toEqual({ x: 7, y: 8 });
  expect(returned.getEntities(["PLAYER"])).toHaveLength(1);
  expect(returned.getEntities(["TAMEABLE"]).map(p => returned.getEntityId(p))).toEqual([petId]);
  const returnedPortal = returned.getEntity(["WARPABLE"])!;
  expect(getSequence(returned, returnedPortal, "portal")).toBeUndefined();
  expect(returnedPortal.VIEWABLE).toBeUndefined();
  const glacier = travel(returned, "LEVEL_GLACIER");
  const iglooPortal = getIdentifierAndComponents(glacier, "island_portal", ["POSITION"])!;
  const inside = { x: iglooPortal.POSITION.x - 1, y: iglooPortal.POSITION.y };
  expect(assertHero(glacier).POSITION).toEqual(inside);
  expect(glacier.assertById(petId).POSITION).toEqual(iglooPortal.POSITION);
  const door = getIdentifierAndComponents(glacier, "glacier_start_port", ["LOCKABLE"])!;
  expect(door.LOCKABLE.locked).toBe(false);
  // Leave room for the pet to step off the portal inside the igloo.
  moveEntity(glacier, assertHero(glacier), { x: inside.x - 1, y: inside.y }, false);
  advance(glacier, 2000);
  expect(glacier.assertById(petId).POSITION).not.toEqual(iglooPortal.POSITION);
  const keyChest = addCell(glacier, inside, "diamondChest")!;
  const keyChestId = glacier.getEntityId(keyChest);
  const restoredIsland = travel(saveAndLoad(glacier), "LEVEL_ISLAND");
  const restoredGlacier = travel(restoredIsland, "LEVEL_GLACIER");
  expect(restoredGlacier.assertById(keyChestId).POSITION).toEqual(inside);
  const again = travel(restoredGlacier, "LEVEL_TUTORIAL");
  expect(again.getEntityId(again.getEntity(["WARPABLE"])!)).toBe(dungeon.getEntityId(dungeonPortal));
  expect(again.assertById(petId).TAMEABLE?.owner).toBe(again.getEntityId(assertHero(again)));
});


it("can leave the Island igloo when returning from a Glacier start", () => {
  jest.spyOn(Math, "random").mockImplementation(createRng(42));
  const glacier = createAreaWorld("|♀  |", { level: "LEVEL_GLACIER", size: 32 });
  const portal = addCell(glacier, { x: 1, y: 0 }, "portal")!;
  portal.POPUP!.verticalIndezes[0] = levelConfig.LEVEL_ISLAND.mapOffsetY;
  const arrive = receiveGeneratedWorld(glacier);
  initiateWarp(glacier, portal, assertHero(glacier));
  advance(glacier, 3200);
  const island = arrive();
  const door = getIdentifierAndComponents(island, "glacier_port", ["LOCKABLE", "POSITION"])!;
  const player = assertHero(island);
  expect(door.LOCKABLE.locked).toBe(false);
  expect(door.POSITION).toEqual({ x: player.POSITION.x, y: player.POSITION.y + 1 });
  const chest = getCellEntities(island, { x: player.POSITION.x - 1, y: player.POSITION.y })
    .find(entity => entity.SPRITE?.id === "unit_diamond_chest")!;
  expect(countItems(island, island.assertComponents(chest, ["INVENTORY"]), {
    stackable: "resource", material: "wood", element: "water",
  })).toBe(1);
  walk(island, "down", 2);
  expect(assertHero(island).POSITION).toEqual({ x: door.POSITION.x, y: door.POSITION.y + 1 });
});


it("keeps Glacier flowers asleep until touched and preserves the awakened group after loading", () => {
  jest.spyOn(Math, "random").mockImplementation(createRng(1));
  const world = createTestWorld({ level: "LEVEL_GLACIER" });
  const flowers = getIdentifiersAndComponents(world, "glacier:flowers:mob", ["BELONGABLE", "POSITION"]);
  expect(flowers).toHaveLength(6);
  expect(getIdentifiersAndComponents(world, "glacier:flowers:spawner", ["POSITION"])).toHaveLength(0);
  const hero = assertHero(world);
  hero.STATS.hp = hero.STATS.maxHp = 99;
  const spawn = flowers[0].POSITION;
  moveEntity(world, hero, { x: spawn.x, y: spawn.y + 1 });
  advance(world, 5000);
  expect(flowers.every(plant => plant.BELONGABLE.faction === "unit")).toBe(true);
  const restored = saveAndLoad(world);
  const ids = flowers.map(plant => world.getEntityId(plant));
  const samePlants = ids.map(id => restored.assertByIdAndComponents(id, ["BELONGABLE"]));
  advance(restored, 1000);
  expect(samePlants.every(plant => plant.BELONGABLE.faction === "unit")).toBe(true);
  holdMove(restored, ["up"]);
  advanceUntil(restored, () => samePlants.every(plant => plant.BELONGABLE.faction === "wild"));
  holdMove(restored, []);
  const awake = saveAndLoad(restored);
  advanceUntil(awake, () => ids.every(id => awake.getEntityById(id)?.ATTACKABLE));
  expect(getIdentifiersAndComponents(awake, "glacier:flowers:mob", ["NPC"])).toHaveLength(6);
  for (const id of ids) {
    expect(awake.assertByIdAndComponents(id, ["ATTACKABLE", "BELONGABLE"]).BELONGABLE.faction).toBe("wild");
  }
});
