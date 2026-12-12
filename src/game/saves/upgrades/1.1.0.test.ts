import { assignBuilding, createChest } from "../../../bindings/creation";
import type { World } from "../../../engine";
import { createLevel } from "../../../engine/ecs";
import { restoreSnapshot } from "../../../engine/snapshot";
import { getWarpable } from "../../../engine/systems/action";
import { initializeArea } from "../../../engine/systems/initialize";
import { getCellEntities, registerEntity } from "../../../engine/systems/map";
import { openDoor } from "../../../engine/systems/trigger";
import { getIdentifierAndComponents, setIdentifier } from "../../../engine/utils";
import { countItems, createAreaWorld, getItems } from "../../../testing/harness";
import { generateIgloo } from "../../levels/island/igloos";
import { createMatrix, iterateMatrix } from "../../math/matrix";
import { createSave } from "..";
import { saveUpgrades, upgradeSave } from "../upgrades";

function legacyPortalIgloo(world: World, island: boolean) {
  const { LEVEL } = world.metadata.gameEntity;
  iterateMatrix(generateIgloo(5, 3, 0), (x, y, cell) => {
    LEVEL.cells[14 + x][15 + y] = island && cell === "wood_frame" ? "diamond_frame" : cell;
    LEVEL.initialized[14 + x][15 + y] = false;
  });
  LEVEL.objects[17][16] = ["portal"];
  initializeArea(world, { x: 14, y: 15 }, { x: 18, y: 17 });
  const { door } = assignBuilding(world, { x: 16, y: 16 });
  setIdentifier(world, door!, island ? "glacier_port" : "glacier_start_port");
  if (!island) openDoor(world, door!);
  setIdentifier(world, getWarpable(world, { x: 17, y: 16 })!, island ? "glacier_portal" : "island_portal");
  return world.getEntityId(door!);
}

it.each([false, true])("centers the 1.0.0 portal doors and respects an occupied reward spot (%s)", blocked => {
  const world = createAreaWorld("|♀|", { level: "LEVEL_ISLAND", size: 64 });
  const { gameEntity, renderEntity, sequenceEntity } = world.metadata;
  const islandDoor = legacyPortalIgloo(world, true);
  const rewardPosition = { x: 15, y: 16 };
  if (blocked) {
    const chest = createChest(world, "woodChest", rewardPosition, [{ stackable: "stick", amount: 2 }]);
    registerEntity(world, chest);
  }

  const glacier = createLevel(world, "LEVEL_GLACIER", 64);
  glacier.LEVEL.cells = createMatrix(64, 64, "air");
  glacier.LEVEL.initialized = createMatrix(64, 64, false);
  glacier.LEVEL.objects = createMatrix(64, 64, undefined);
  const glacierDoor = legacyPortalIgloo(world, false);
  const oldReward = createChest(world, "diamondChest", { x: 30, y: 30 }, [
    { stackable: "cod", amount: 10 },
    { stackable: "nugget", amount: 10 },
  ]);
  const oldItems = getItems(world, oldReward);
  registerEntity(world, oldReward);
  Object.assign(world.metadata, { gameEntity, renderEntity, sequenceEntity });

  const step = saveUpgrades.find(step => step.version === "1.1.0")!;
  const upgraded = upgradeSave({ ...createSave(world), version: "1.0.0" }, step, new Set());
  const loaded = restoreSnapshot(upgraded.snapshot);
  expect(loaded.metadata.gameEntity.LEVEL.name).toBe("LEVEL_ISLAND");
  const center = { x: 16, y: 17 };
  const west = { x: 15, y: 17 };
  for (const [id, locked, frame] of [
    [islandDoor, true, "diamond_frame"],
    [glacierDoor, false, "wood_frame"],
  ] as const) {
    const door = loaded.assertByIdAndComponents(id, ["LOCKABLE", "POSITION"]);
    expect(door).toMatchObject({ POSITION: center, LOCKABLE: { locked } });
    const name = locked ? "LEVEL_ISLAND" : "LEVEL_GLACIER";
    loaded.metadata.gameEntity = loaded.getEntity(["LEVEL", "REFERENCE", "RENDERABLE"], name)!;
    expect(loaded.metadata.gameEntity.LEVEL.cells[center.x][center.y]).toBe(frame);
    expect(loaded.metadata.gameEntity.LEVEL.cells[west.x][west.y]).toBe("igloo_wall");
    expect(getCellEntities(loaded, center)).toContain(door);
    expect(getCellEntities(loaded, west).some(entity => entity.COLLIDABLE)).toBe(true);
  }
  expect(getItems(loaded, loaded.assertByIdAndComponents(world.getEntityId(oldReward), ["INVENTORY"])))
    .toEqual(oldItems);
  expect(getCellEntities(loaded, rewardPosition).some(e => e.INVENTORY)).toBe(false);
  loaded.metadata.gameEntity = loaded.getEntity(["LEVEL", "REFERENCE", "RENDERABLE"], "LEVEL_ISLAND")!;
  const chest = getCellEntities(loaded, rewardPosition).find(e => e.INVENTORY)!;
  expect(chest.SPRITE?.id).toBe(blocked ? "unit_wood_chest" : "unit_diamond_chest");
  expect(countItems(loaded, loaded.assertComponents(chest, ["INVENTORY"]), blocked
    ? { stackable: "stick" }
    : { stackable: "resource", material: "wood", element: "water" })).toBe(blocked ? 2 : 1);
  expect(getIdentifierAndComponents(loaded, "glacier_portal", ["POSITION"])?.POSITION)
    .toEqual({ x: 17, y: 16 });
  expect(upgradeSave(upgraded, step, new Set()).snapshot).toBe(upgraded.snapshot);
});
