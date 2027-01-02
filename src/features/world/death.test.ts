import { getInteraction, selectViewable } from "../../engine/players";
import { VIEWABLE } from "../../engine/components/viewable";
import { ensurePlayerInterface } from "../../bindings/interface";
import {
  advanceUntil,
  createAreaWorld,
  findInArea,
  getHero,
  getItems,
  giveItems,
  holdMove,
  step,
  walk,
} from "../../testing/harness";
import { entities, World } from "../../engine";
import { createSystems, preloadLevel } from "../../engine/ecs";
import { getMotion, sampleMotion } from "../../engine/motion";
import { restoreSnapshot } from "../../engine/snapshot";
import { createItemAsDrop } from "../../engine/systems/drop";
import { getSequence } from "../../engine/systems/sequence";
import { moveEntity, registerEntity } from "../../engine/systems/map";
import { getItemSprite } from "../../game/assets/utils";
import { graveChest } from "../../game/assets/templates/units";
import { generateUnitData } from "../../game/balancing/units";
import { createSave } from "../../game/saves";
import { saveUpgrades, upgradeSave } from "../../game/saves/upgrades";
import { saveAndLoad } from "../../testing/saves";
import { EQUIPPABLE } from "../../engine/components/equippable";
import { FOG } from "../../engine/components/fog";
import { FOCUSABLE } from "../../engine/components/focusable";
import { INVENTORY } from "../../engine/components/inventory";
import { ITEM } from "../../engine/components/item";
import { LOOTABLE } from "../../engine/components/lootable";
import { PLAYER } from "../../engine/components/player";
import { POSITION } from "../../engine/components/position";
import { REVIVABLE } from "../../engine/components/revivable";
import { SOUL } from "../../engine/components/soul";
import { STATS } from "../../engine/components/stats";
import { TAMEABLE } from "../../engine/components/tameable";
import { TOOLTIP } from "../../engine/components/tooltip";
import { TypedEntity } from "../../engine/entities";
import { isGhost } from "../../engine/systems/fate";
import { getIdentifierAndComponents } from "../../engine/utils";
import { assertPlayer, assertUnit, interactAsPlayer, tryMove } from "./helpers";

// ♀ hero
const area = `
|           |
|           |
|  ♀        |
|           |
|           |
`;

// φ compass
const compassArea = `
|           |
|           |
|  ♀φ       |
|           |
|           |
`;

const spawn = findInArea(area, "♀");
const grave = { x: spawn.x + 4, y: spawn.y };

const getTombstone = (world: World) =>
  world.getEntity([REVIVABLE, POSITION, TOOLTIP]) as
    | TypedEntity<"REVIVABLE" | "POSITION" | "TOOLTIP">
    | undefined;

const isTombstoneReady = (world: World) =>
  !!getTombstone(world)?.[REVIVABLE].available;

const getDrops = (world: World) =>
  world.getEntities([LOOTABLE, INVENTORY, POSITION]).flatMap((drop) =>
    drop[INVENTORY].items.map((itemId) => ({
      position: drop[POSITION],
      item: world.assertByIdAndComponents(itemId, [ITEM])[ITEM],
    }))
  );

// walk away from spawn and die there
const die = (world: World) => {
  const hero = assertUnit(world);
  walk(world, "right", 4);
  hero[STATS].hp = 0;
  return hero;
};

const respawn = (world: World) => {
  advanceUntil(world, () => isTombstoneReady(world));
  advanceUntil(
    world,
    () => !!getInteraction(world, assertPlayer(world)).active,
    1000
  );
  interactAsPlayer(world);
  advanceUntil(world, () => !!getHero(world));
  return assertUnit(world);
};

describe("death and respawn", () => {
  it("replaces the dead hero by a tombstone and a ghost", () => {
    const world = createAreaWorld(area);
    const hero = die(world);

    advanceUntil(world, () => !!getTombstone(world));

    const ghost = world.assertComponents(assertPlayer(world), [SOUL]);
    expect(getHero(world)).toBeUndefined();
    expect(world.getEntityId(hero)).toBeUndefined();
    expect(getTombstone(world)?.[POSITION]).toEqual(grave);
    expect(isGhost(world, ghost)).toBe(true);
    expect(ghost[POSITION]).toEqual(grave);
    expect(ghost[SOUL].tombstoneId).toBe(
      world.getEntityId(getTombstone(world)!)
    );
  });

  it("shows RIP before the tombstone can be used to respawn", () => {
    const world = createAreaWorld(area);
    die(world);

    advanceUntil(
      world,
      () => getTombstone(world)?.[TOOLTIP].dialogs.length === 1
    );
    expect(isTombstoneReady(world)).toBe(false);

    advanceUntil(world, () => isTombstoneReady(world));
    expect(getTombstone(world)?.[TOOLTIP].dialogs).toHaveLength(0);
  });

  it("keeps the ghost waiting until it interacts with its tombstone", () => {
    const world = createAreaWorld(area);
    die(world);
    advanceUntil(world, () => isTombstoneReady(world));

    step(world, 100);

    expect(getHero(world)).toBeUndefined();
    expect(isGhost(world, assertPlayer(world))).toBe(true);
  });

  it("cannot walk as a ghost", () => {
    const world = createAreaWorld(area);
    die(world);
    advanceUntil(world, () => isTombstoneReady(world));

    tryMove(world, "left");

    expect(assertPlayer(world)[POSITION]).toEqual(grave);
  });

  it("respawns a fresh hero at the spawn point", () => {
    const world = createAreaWorld(area);
    const hero = die(world);
    const stats = { ...hero[STATS] };

    const revived = respawn(world);

    expect(revived).not.toBe(hero);
    expect(revived[POSITION]).toEqual(spawn);
    expect(revived[STATS]).toEqual({ ...stats, hp: stats.maxHp });
    expect(isGhost(world, revived)).toBe(false);
    expect(world.getEntities([PLAYER])).toEqual([revived]);
    expect(getTombstone(world)?.[REVIVABLE].available).toBe(false);
  });

  it("preserves server identity and admin permission through death and respawn", () => {
    const world = createAreaWorld(area);
    const hero = assertUnit(world);
    hero[PLAYER].accountId = "owned-player";
    hero[PLAYER].username = "Alice";
    hero[PLAYER].admin = true;
    hero[VIEWABLE]!.owner = world.getEntityId(hero);
    const interfaceIds = ensurePlayerInterface(world, hero);
    die(world);
    advanceUntil(world, () => !!getTombstone(world));
    expect(assertPlayer(world)[PLAYER]).toMatchObject({
      accountId: "owned-player",
      username: "Alice",
      admin: true,
    });
    const revived = respawn(world);
    expect(revived[PLAYER]).toMatchObject({
      accountId: "owned-player",
      username: "Alice",
      admin: true,
    });
    expect(revived[PLAYER].interface).toBe(interfaceIds);
    world.metadata.localPlayerId = world.getEntityId(revived);
    expect(selectViewable(world.getEntities([VIEWABLE, POSITION]), world)).toBe(
      revived
    );
  });

  it("revives the same pet at full health when its owner respawns", () => {
    const world = createAreaWorld(area.replace("|           |", "| P         |"), { legend: { P: "pet" } });
    const pet = world.getEntities([TAMEABLE, STATS, POSITION, FOG, "SPRITE", "MOVABLE"])[0];
    const original = pet.SPRITE;
    pet[STATS].xp = 1;
    pet[TAMEABLE].owner = world.getEntityId(assertUnit(world));
    die(world);
    advanceUntil(world, () => !!pet[TAMEABLE].ghost);
    moveEntity(world, pet, { x: grave.x + 3, y: grave.y }, false);
    advanceUntil(world, () => pet[POSITION].x === grave.x + 2);
    expect(isTombstoneReady(world)).toBe(false);
    advanceUntil(world, () => isTombstoneReady(world));
    expect(pet[POSITION]).toEqual({ ...grave, x: grave.x + 1 });
    expect(pet[FOG]).toEqual({ type: "float", visibility: "visible", fixed: true });
    expect(pet[STATS].hp).toBe(0);
    expect(pet[TAMEABLE].ghost).toBeDefined();
    const hero = respawn(world);
    expect(pet[POSITION]).toEqual({ ...spawn, x: spawn.x + 1 });
    expect(pet[TAMEABLE].ghost).toBeUndefined();
    expect(pet[TAMEABLE].owner).toBe(world.getEntityId(hero));
    expect(pet[STATS]).toMatchObject({ hp: pet[STATS].maxHp, xp: 1 });
    expect(pet.SPRITE).toEqual(original);
    expect(pet[FOG].fixed).toBeUndefined();
    expect(pet.MOVABLE.flying).toBe(false);
    expect(pet.ATTACKABLE).toBeDefined();
    expect(pet.AFFECTABLE).toBeDefined();
  });

  it.each([0, 16])("carries the pet as a soul particle across a reload (vertical travel %i)", down => {
    const world = createAreaWorld("| P♀                           |", { size: 64, legend: { P: "pet" } });
    const hero = assertUnit(world);
    const pet = world.getEntities([TAMEABLE, POSITION, "SPRITE"])[0];
    pet[TAMEABLE].owner = world.getEntityId(hero);
    walk(world, "right", 22);
    if (down) walk(world, "down", down);
    hero[STATS].hp = 0;
    advanceUntil(world, () => isTombstoneReady(world) && !!world.metadata.interact.active);
    const ghost = assertPlayer(world);
    moveEntity(world, pet, { x: 22, y: down }, false);
    interactAsPlayer(world);
    advanceUntil(world, () => !!getSequence(world, ghost, "revive")?.args.origin);
    const behind = { x: 25, y: down ? down + 1 : 0 };
    expect(pet[POSITION]).toEqual(behind);
    expect(getSequence(world, ghost, "revive")!.particles.pet).toBeUndefined();
    const approach = getMotion(pet)!;
    const midway = sampleMotion(approach, approach.startedAt + 80);
    expect(midway.x).toBeGreaterThan(22);
    expect(midway.x).toBeLessThan(behind.x);
    advanceUntil(world, () => !!getSequence(world, ghost, "revive")?.particles.pet);
    expect(sampleMotion(approach, world.metadata.elapsed)).toMatchObject(behind);
    advanceUntil(world, () => ghost[POSITION].x === 14);
    expect(pet[POSITION]).toBeUndefined();
    const id = getSequence(world, ghost, "revive")!.particles.pet;
    const particle = world.assertByIdAndComponents(id, ["PARTICLE", "SPRITE"]);
    expect(particle.SPRITE).toEqual(pet.SPRITE);
    expect(particle.PARTICLE.offsetX).toBe(1);
    expect(particle.PARTICLE.offsetY).toBeCloseTo(down ? 1 : 0);
    const loaded = saveAndLoad(world);
    expect(getSequence(loaded, assertPlayer(loaded), "revive")!.particles.pet).toBe(id);
    advanceUntil(loaded, () => !!getHero(loaded));
    const companion = loaded.getEntities([TAMEABLE, STATS, POSITION])[0];
    expect(companion[POSITION]).toEqual({ x: 3, y: down ? 1 : 0 });
    expect(companion[TAMEABLE].ghost).toBeUndefined();
    expect(companion[STATS].hp).toBe(companion[STATS].maxHp);
    expect(loaded.getEntityById(id)).toBeUndefined();
  });

  it("keeps equipped gear and puts every other item in one normal wood chest by the grave", () => {
    const world = createAreaWorld(area);
    const hero = assertUnit(world);
    hero[PLAYER].defeatedUnits = { prism: 2 };
    const [sticks, sword, spareSword, key] = giveItems(world, hero, [
      { stackable: "stick", amount: 3 },
      { weapon: "sword", material: "iron", amount: 2 },
      { weapon: "sword", material: "wood", amount: 1 },
      { consume: "key", material: "iron", amount: 1, bound: true },
    ]);
    const swordId = world.getEntityId(sword);
    die(world);
    advanceUntil(world, () => isTombstoneReady(world));
    const chest = world.getEntities([INVENTORY, POSITION, STATS, "SPRITE"])
      .find(entity => entity.SPRITE.id === graveChest.id)!;
    expect(chest).toBeDefined();
    expect(chest[STATS]).toEqual(generateUnitData("woodChest").stats);
    expect(chest[INVENTORY].items).toEqual([sticks, spareSword, key].map(item => world.getEntityId(item)));
    const chestId = world.getEntityId(chest);
    expect([sticks, spareSword, key].every(item => item[ITEM].carrier === chestId)).toBe(true);
    expect(key[ITEM].bound).toBe(false);
    expect(Math.max(Math.abs(chest[POSITION].x - grave.x), Math.abs(chest[POSITION].y - grave.y))).toBe(1);
    expect(getDrops(world)).toEqual([]);

    const revived = respawn(world);
    expect(revived[EQUIPPABLE].weapon).toBe(swordId);
    expect(revived[INVENTORY].items).toEqual([swordId]);
    expect(revived[PLAYER].defeatedUnits).toEqual({ prism: 2 });
    expect(world.getEntityById(chestId)).toBe(chest);
  });

  it("requires a weapon to recover belongings from the chest", () => {
    const world = createAreaWorld(area);
    const hero = assertUnit(world);
    giveItems(world, hero, [{ stackable: "coin", amount: 5 }]);
    die(world);
    const revived = respawn(world);
    const chest = world.getEntities([POSITION, STATS, "SPRITE"]).find(e => e.SPRITE.id === graveChest.id)!;
    const { x, y } = chest[POSITION];
    const hp = chest[STATS].hp;
    expect(revived[EQUIPPABLE].weapon).toBeUndefined();
    moveEntity(world, revived, { x: x - 1, y });
    holdMove(world, ["right"]);
    step(world, 90);
    holdMove(world, []);
    expect(chest[STATS].hp).toBe(hp);
    expect(revived[INVENTORY].items).toEqual([]);
  });

  it("keeps a backup wood sword intact when the recovery chest is broken", () => {
    const world = createAreaWorld(area);
    const hero = assertUnit(world);
    giveItems(world, hero, [
      { weapon: "sword", material: "iron", amount: 1 },
      { weapon: "sword", material: "wood", amount: 1 },
    ]);
    die(world);
    const revived = respawn(world);
    const chest = world.getEntities([POSITION, STATS, "SPRITE"]).find(e => e.SPRITE.id === graveChest.id)!;
    const { x, y } = chest[POSITION];
    // Approach the chest normally so the ordinary melee and drop systems open it.
    moveEntity(world, revived, { x: x - 1, y });
    holdMove(world, ["right"]);
    advanceUntil(world, () => chest[STATS].hp === 0);
    holdMove(world, []);
    advanceUntil(world, () => getDrops(world).some(({ item }) => item.weapon === "sword" && item.material === "wood"));
    expect(getDrops(world).some(({ item }) => item.stackable === "stick")).toBe(false);
  });

  it.each(["skill", "tool"] as const)("restores the same equipped items, including the %s slot, from a saved ghost", ability => {
    const world = createAreaWorld(area);
    const hero = assertUnit(world);
    giveItems(world, hero, [
      { weapon: "sword", material: "wood", amount: 1, bound: true },
      { offhand: "shield", material: "wood", amount: 1 },
      { spell: "beam", material: "wood", element: "fire", amount: 1 },
      ability === "skill" ? { skill: "block", material: "wood", amount: 1 } :
        { tool: "axe", material: "iron", amount: 1 },
      { accessory: "ring", material: "iron", amount: 1 },
      { accessory: "amulet", material: "gold", amount: 1 },
      { accessory: "boots", material: "iron", amount: 1 },
      { accessory: "torch", material: "iron", amount: 1 },
      { accessory: "map", amount: 1 },
      { accessory: "compass", material: "iron", amount: 1 },
    ]);
    step(world, 45);
    const equipment = { ...hero[EQUIPPABLE] };
    expect(equipment[ability]).toBeDefined();
    const items = getItems(world, hero).map(({ carrier, ...item }) => item);
    const { maxHp, maxMp } = hero[STATS];
    die(world);
    advanceUntil(world, () => isTombstoneReady(world));
    const halo = world.assertComponents(assertPlayer(world), [SOUL, EQUIPPABLE, INVENTORY]);
    expect(halo[EQUIPPABLE]).toEqual({});
    expect(halo[SOUL].equipment).toEqual(equipment);
    expect([...halo[INVENTORY].items].sort()).toEqual(Object.values(equipment).sort());
    expect(world.getEntities(["SPRITE"]).some(e => e.SPRITE.id === graveChest.id)).toBe(false);
    expect(getDrops(world)).toEqual([]);

    const loaded = saveAndLoad(world);
    const revived = respawn(loaded);
    const revivedId = loaded.getEntityId(revived);
    expect(revived[EQUIPPABLE]).toEqual(equipment);
    expect(getItems(loaded, revived)).toEqual(items.map(item => ({ ...item, carrier: revivedId })));
    step(loaded, 45);
    expect(revived[STATS]).toMatchObject({ hp: maxHp, maxHp, maxMp });
  });

  it("keeps a reserved loose compass when upgrading a saved 0.11.0 halo", () => {
    const world = createAreaWorld(area);
    die(world);
    advanceUntil(world, () => isTombstoneReady(world));
    const halo = world.assertComponents(assertPlayer(world), ["SPAWNABLE", SOUL]);
    delete halo[SOUL].equipment;
    const item = { accessory: "compass", material: "iron", amount: 1 } as const;
    const compass = createItemAsDrop(world, { x: grave.x + 1, y: grave.y }, entities.createCompass, {
      ITEM: { ...item, bound: false },
      SPRITE: getItemSprite(item),
      ORIENTABLE: {},
      SEQUENCABLE: { states: {} },
      TRACKABLE: {},
    });
    const compassId = world.getEntityId(compass);
    registerEntity(world, world.assertByIdAndComponents(compass[ITEM].carrier, [POSITION]));
    Object.assign(halo.SPAWNABLE, { compassId });
    const upgrade = saveUpgrades.find(entry => entry.version === "1.0.0")!;
    const save = { ...createSave(world), version: "0.11.0" };
    const loaded = restoreSnapshot(upgradeSave(save, upgrade, new Set()).snapshot);
    loaded.metadata.initial = false;
    createSystems(loaded);
    preloadLevel(loaded);
    const loadedHalo = loaded.assertComponents(assertPlayer(loaded), [SOUL, EQUIPPABLE, INVENTORY]);
    expect(loadedHalo[EQUIPPABLE]).toEqual({});
    expect(loadedHalo[SOUL].equipment).toEqual({ compass: compassId });
    expect(loadedHalo[INVENTORY].items).toEqual([compassId]);
    const revived = respawn(loaded);
    expect(revived[EQUIPPABLE].compass).toBe(compassId);
    expect(getSequence(loaded, revived, "collect")).toBeUndefined();
    expect(getDrops(loaded)).toEqual([]);
  });

  it("guides the respawned hero back to the grave until reaching it", () => {
    const world = createAreaWorld(area);
    die(world);
    respawn(world);
    step(world, 5);

    const focus = getIdentifierAndComponents(world, "focus", [
      FOCUSABLE,
      POSITION,
    ])!;
    expect(focus[FOCUSABLE]).toMatchObject({
      highlight: "tombstone",
      target: world.getEntityId(getTombstone(world)!),
    });
    expect(focus[POSITION]).toEqual(grave);

    walk(world, "right", 3);
    step(world, 5);

    expect(focus[FOCUSABLE].highlight).toBeUndefined();
    expect(focus[FOCUSABLE].target).toBeUndefined();
  });

  it("returns a carried compass to the respawned hero", () => {
    const world = createAreaWorld(compassArea);
    const hero = assertUnit(world);
    tryMove(world, "right");
    const compassId = hero[EQUIPPABLE].compass;
    expect(compassId).toBeDefined();
    walk(world, "left");

    die(world);
    const revived = respawn(world);

    expect(revived[EQUIPPABLE].compass).toBe(compassId);
    expect(revived[INVENTORY].items).toEqual([compassId]);
    expect(getDrops(world)).toEqual([]);
  });
});
