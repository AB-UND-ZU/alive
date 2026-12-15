import { assignBuilding, createCell, createChest, createNpc } from "../../../bindings/creation";
import { entities, World } from "../../../engine";
import { createLevel, createSystems, preloadLevel } from "../../../engine/ecs";
import { restoreSnapshot } from "../../../engine/snapshot";
import { giantBody, GiantAscensionSequence, startGiantAscension } from "../../../engine/systems/giantAscension";
import { getWarpable, isUnlockable } from "../../../engine/systems/action";
import { chargeSlash } from "../../../engine/systems/magic";
import { initializeArea } from "../../../engine/systems/initialize";
import { getCellEntities, moveEntity, registerEntity } from "../../../engine/systems/map";
import { getSequence } from "../../../engine/systems/sequence";
import { startGiantRevival } from "../../../engine/systems/giantRevival";
import { castSpell, openDoor } from "../../../engine/systems/trigger";
import { getIdentifierAndComponents, setIdentifier } from "../../../engine/utils";
import { advanceUntil, assertHero, countItems, createAreaWorld, getItems, giveItems } from "../../../testing/harness";
import { ghost, none, shadow } from "../../assets/sprites";
import { colors } from "../../assets/colors";
import { resolveSprite, spriteRef } from "../../assets/spriteIds";
import { mergeSprites, recolorSprite } from "../../assets/ui";
import { getItemSprite } from "../../assets/utils";
import { placeGiantArena } from "../../levels/glacier/giant";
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

it("continues a 1.0.0 Giant revival at the igloo chest", () => {
  const world = createAreaWorld("|♀|", { level: "LEVEL_GLACIER", size: 64 });
  const center = { x: 32, y: 32 };
  world.metadata.gameEntity.LEVEL.biomes = createMatrix(64, 64, "glacier");
  placeGiantArena(world, center, { x: 32, y: 44 });
  const boss = getIdentifierAndComponents(world, "giantBoss", ["POSITION"])!;
  startGiantRevival(world, boss);
  const actor = getIdentifierAndComponents(world, "giant_revival", ["IDENTIFIABLE", "POSITION", "MOVABLE", "SPRITE"])!;
  const id = world.getEntityId(actor);
  actor.IDENTIFIABLE.name = "giant_ghost";
  actor.MOVABLE.flying = true;
  actor.SPRITE = ghost;
  world.removeComponentFromEntity(world.assertComponents(actor, ["LAYER"]), "LAYER", false);
  moveEntity(world, actor, { x: 32, y: 28 });
  const sequence = getSequence(world, actor, "npc")!;
  sequence.args.step = "roam";
  sequence.args.memory.roamTarget = { x: 36, y: 28 };

  const step = saveUpgrades.find(step => step.version === "1.1.0")!;
  const upgraded = upgradeSave({ ...createSave(world), version: "1.0.0" }, step, new Set());
  const loaded = restoreSnapshot(upgraded.snapshot);
  loaded.metadata.initial = false;
  createSystems(loaded);
  preloadLevel(loaded);
  const revival = getIdentifierAndComponents(loaded, "giant_revival", ["POSITION", "SPRITE"])!;
  expect(loaded.getEntityId(revival)).toBe(id);
  expect(revival.POSITION).toEqual({ x: 31, y: 32 });
  expect(revival.SPRITE.id).toBe(none.id);

  const door = getIdentifierAndComponents(loaded, "giant_door", ["LOCKABLE", "POSITION"])!;
  const chest = getIdentifierAndComponents(loaded, "giant_chest", ["STATS"])!;
  expect(door.LOCKABLE.locked).toBe(true);
  openDoor(loaded, door);
  chest.STATS.hp = 0;
  advanceUntil(loaded, () => getSequence(loaded, revival, "npc")?.args.step === "taunt");
  expect(revival.POSITION).toEqual({ x: 31, y: 32 });
  expect(revival.SPRITE).toEqual(ghost);
  expect(door.LOCKABLE.locked).toBe(true);
  expect(isUnlockable(loaded, door)).toBe(false);
});

it("applies the new stats to a Mid Giant slash already in progress", () => {
  const world = createAreaWorld("|♀|", { level: "LEVEL_GLACIER", size: 64 });
  const giant = createNpc(world, "giantBoss", { x: 31, y: 33 }, "giant_revived");
  registerEntity(world, giant);
  const cast = chargeSlash(world, giant, { ITEM: {
    skill: "slash", material: "diamond", amount: 1, carrier: world.getEntityId(giant), bound: true,
  } }, false, { sweep: [] })!;
  const id = world.getEntityId(cast);
  Object.assign(cast.CASTABLE, { melee: 5, knock: 4, retrigger: 0 });
  giant.BEHAVIOUR.patterns = [{ name: "giant_revived", memory: { slash: id } }];

  const step = saveUpgrades.find(step => step.version === "1.1.0")!;
  const upgraded = upgradeSave({ ...createSave(world), version: "1.0.0" }, step, new Set());
  const loaded = restoreSnapshot(upgraded.snapshot);
  const slash = loaded.assertByIdAndComponents(id, ["CASTABLE"]);
  expect(slash.CASTABLE).toMatchObject({ melee: 3, knock: 2, retrigger: 3 });
  expect(upgradeSave(upgraded, step, new Set()).snapshot).toBe(upgraded.snapshot);
});

it("keeps the Giant’s health and left bar edge when widening a 1.0.0 save’s health bar", () => {
  const world = createAreaWorld("|♀|", { level: "LEVEL_GLACIER", size: 64 });
  const giant = createNpc(world, "giantBoss", { x: 31, y: 33 }, "giant_large");
  Object.assign(giant.STATS, { hp: 1234, maxHp: 2000, scale: 12, offsetX: 0.5, offsetY: 5 });
  registerEntity(world, giant);

  const step = saveUpgrades.find(step => step.version === "1.1.0")!;
  const upgraded = upgradeSave({ ...createSave(world), version: "1.0.0" }, step, new Set());
  const loaded = restoreSnapshot(upgraded.snapshot);
  const stats = loaded.assertByIdAndComponents(world.getEntityId(giant), ["STATS"]).STATS;
  expect(stats).toMatchObject({ hp: 1234, maxHp: 2000, scale: 14, offsetX: 1.5, offsetY: 5 });
  expect(upgradeSave(upgraded, step, new Set()).snapshot).toBe(upgraded.snapshot);
});

it.each(["quake", "build"] as const)("removes old out-of-footprint knockback during a saved Giant %s", phase => {
  const world = createAreaWorld("|♀|", { level: "LEVEL_GLACIER", size: 64 });
  const center = { x: 32, y: 32 };
  world.metadata.gameEntity.LEVEL.biomes = createMatrix(64, 64, "glacier");
  placeGiantArena(world, center, { x: 32, y: 44 });
  const boss = getIdentifierAndComponents(world, "giantBoss", ["POSITION", "BEHAVIOUR"])!;
  boss.BEHAVIOUR.patterns[0].memory.center = center;
  startGiantAscension(world, boss);
  const anchor = getIdentifierAndComponents(world, "giant_ascension", ["SEQUENCABLE"])!;
  const castable = world.getEntityId(anchor);
  const sequence = getSequence(world, anchor, "npc")!.args as GiantAscensionSequence;
  sequence.step = phase;
  const positions = [giantBody(center)[0].position, { x: 37, y: 27 }];
  const vents = positions.map(position => {
    const vent = entities.createAoe(world, { POSITION: position, EXERTABLE: { castable } });
    registerEntity(world, vent);
    return world.getEntityId(vent);
  });
  sequence.memory.vents = vents;

  const step = saveUpgrades.find(step => step.version === "1.1.0")!;
  const upgraded = upgradeSave({ ...createSave(world), version: "1.0.0" }, step, new Set());
  const loaded = restoreSnapshot(upgraded.snapshot);
  const savedAnchor = loaded.assertByIdAndComponents(castable, ["SEQUENCABLE"]);
  const saved = getSequence(loaded, savedAnchor, "npc")!.args as GiantAscensionSequence;
  expect(saved.step).toBe(phase);
  expect(saved.memory.vents).toEqual(phase === "build" ? [vents[0]] : []);
  expect(loaded.getEntityById(vents[1])).toBeUndefined();
});

it("moves a released dry-world sprite’s baked shadow to the entity", () => {
  const world = createAreaWorld("|♀  |");
  const box = world.assertComponents(createCell(world, { x: 2, y: 0 }, "box", "visible").cell, ["SPRITE", "SHADOWABLE"]);
  const id = world.getEntityId(box);
  const body = resolveSprite(box.SPRITE);
  box.SPRITE = spriteRef(mergeSprites(shadow, body));
  world.removeComponentFromEntity(box, "SHADOWABLE", false);

  const upgrade = saveUpgrades.find(step => step.version === "1.1.0")!;
  const old = { ...createSave(world), version: "1.0.0" };
  const loaded = restoreSnapshot(upgradeSave(old, upgrade, new Set()).snapshot);
  const restored = loaded.assertByIdAndComponents(id, ["SPRITE", "SHADOWABLE"]);
  expect(restored.SPRITE).toEqual({ id: body.id });
  expect(restored.SHADOWABLE.shape).toBe("ground");
});

it("updates the burnability of existing desert plants and awakened plant mobs", () => {
  const world = createAreaWorld("|♀ C T R V|", {
    legend: { C: "cactus", T: "tumbleweed", R: "rose", V: "violet" },
  });
  const cactus = world.getEntities(["BURNABLE", "SPIKABLE", "HARVESTABLE"])[0];
  const tumbleweed = world.getEntities(["BURNABLE", "MOVABLE"])[0];
  const [rose, violet] = world.getEntities(["BURNABLE", "NPC", "BELONGABLE"]);
  const ids = [cactus, tumbleweed, rose, violet].map(entity => world.getEntityId(entity));
  for (const plant of [cactus, tumbleweed])
    world.removeComponentFromEntity(plant, "BURNABLE", false);
  rose.BELONGABLE.faction = "wild";
  rose.BURNABLE.burning = true;

  const step = saveUpgrades.find(step => step.version === "1.1.0")!;
  const migrated = upgradeSave({ ...createSave(world), version: "1.0.0" }, step, new Set());
  const loaded = restoreSnapshot(migrated.snapshot);
  expect(ids.map(id => !!loaded.assertById(id).BURNABLE)).toEqual([true, true, false, true]);
  expect(loaded.assertById(ids[2]).AFFECTABLE?.burn).toBe(2);
  expect(loaded.assertById(ids[3]).AFFECTABLE).toBeUndefined();
});

it.each([
  ["wand", "iron", "water", "earth", colors.white],
  ["spear", "gold", "air", "water", colors.olive],
] as const)("updates saved two-spirit %s artwork without changing the item or equipment slot", (weapon, material, element, element2, replaced) => {
  const world = createAreaWorld("|♀|");
  const hero = assertHero(world);
  const [wand] = giveItems(world, hero, [{
    weapon, skill: weapon, material, element, element2, amount: 1,
  }]);
  const wandId = world.getEntityId(wand);
  const item = { ...wand.ITEM };
  const correct = getItemSprite(item);
  wand.SPRITE = spriteRef(recolorSprite(correct, { [replaced]: colors.silver }));

  const step = saveUpgrades.find(step => step.version === "1.1.0")!;
  const upgraded = upgradeSave({ ...createSave(world), version: "1.0.0" }, step, new Set());
  const loaded = restoreSnapshot(upgraded.snapshot);
  const restored = loaded.assertByIdAndComponents(wandId, ["ITEM", "SPRITE"]);
  expect(restored.ITEM).toEqual(item);
  const restoredHero = loaded.assertByIdAndComponents(world.getEntityId(hero), ["EQUIPPABLE"]);
  expect(restoredHero.EQUIPPABLE.weapon).toBe(wandId);
  expect(restored.SPRITE).toEqual({ id: correct.id });
  expect(resolveSprite(restored.SPRITE).layers).toEqual(correct.layers);
  expect(upgradeSave(upgraded, step, new Set()).snapshot).toBe(upgraded.snapshot);
});

it("applies the new Freeze values to saved Water traps and keeps the Bandit Mage's trap", () => {
  const world = createAreaWorld("|♀|");
  const player = assertHero(world);
  const mage = createNpc(world, "banditMage", { x: 3, y: 1 });
  registerEntity(world, mage);
  const [single, double, bandit] = [player, player, mage].map((caster, index) =>
    castSpell(world, caster, { ITEM: {
      spell: "trap", material: "iron", element: "water",
      ...(index === 1 ? { element2: "water" as const } : {}),
      amount: 1, carrier: world.getEntityId(caster), bound: false,
    } }, "up", { origin: { x: index + 1, y: 1 } })
  );
  single.CASTABLE.freeze = 5;
  double.CASTABLE.freeze = 10;
  const aura = getSequence(world, double, "aura")!;
  aura.args.memory = { triggered: true };
  const ids = [single, double, bandit].map(trap => world.getEntityId(trap));

  const step = saveUpgrades.find(step => step.version === "1.1.0")!;
  const upgraded = upgradeSave({ ...createSave(world), version: "1.0.0" }, step, new Set());
  const loaded = restoreSnapshot(upgraded.snapshot);
  const traps = ids.map(id => loaded.assertByIdAndComponents(id, ["CASTABLE", "SEQUENCABLE"]));
  expect(traps.map(trap => trap.CASTABLE.freeze)).toEqual([4, 8, 3]);
  expect(getSequence(loaded, traps[1], "aura")?.args.memory?.triggered).toBe(true);
  expect(upgradeSave(upgraded, step, new Set()).snapshot).toBe(upgraded.snapshot);
});
