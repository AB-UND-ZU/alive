import { colors } from "../assets/colors";
import { saveUpgrades, upgradeSave } from "./upgrades";
import { restoreUpgradedSave } from "../../testing/saves";
import { createSave, restoreSavedWorld } from ".";
import { TOOLTIP } from "../../engine/components/tooltip";
import { waveTower } from "../assets/templates/creatures";
import { boat, mapBoat, rock1, rock2, snowCover } from "../assets/sprites";
import { addBackground, rage2, parseSprite } from "../assets/ui";
import { resolveSprite, spriteRef } from "../assets/spriteIds";
import { deserialize, serialize } from "v8";
import {
  advance,
  advanceUntil,
  assertHero,
  createAreaWorld,
  createTestWorld,
  step,
  walk,
} from "../../testing/harness";
import { createLevel, createSystems, preloadLevel } from "../../engine/ecs";
import { createSnapshot, restoreSnapshot } from "../../engine/snapshot";
import { POSITION } from "../../engine/components/position";
import { SPRITE } from "../../engine/components/sprite";
import { SEQUENCABLE } from "../../engine/components/sequencable";
import { STATS } from "../../engine/components/stats";
import { LEVEL } from "../../engine/components/level";
import { disposeEntity, getCellEntities, moveEntity, registerEntity } from "../../engine/systems/map";
import { World } from "../../engine/ecs";
import { assertIdentifierAndComponents, getIdentifier, setIdentifier } from "../../engine/utils";
import { entities } from "../../engine";
import {
  createItemAsDrop,
  createItemInInventory,
} from "../../engine/systems/drop";
import { INVENTORY } from "../../engine/components/inventory";
import { ITEM } from "../../engine/components/item";
import { FOG } from "../../engine/components/fog";
import { createCell, createNpc } from "../../bindings/creation";
import { brewingRecipes } from "../balancing/brewing";
import { countItems, giveItems } from "../../testing/harness";
import { getTraderDeal } from "../balancing/trading";
import { createPopup } from "../../engine/systems/popup";
import { CASTABLE } from "../../engine/components/castable";
import { REFERENCE } from "../../engine/components/reference";
import { getHasteInterval } from "../../engine/systems/movement";
import { RENDERABLE } from "../../engine/components/renderable";
import {
  castAs,
  createSpellWorld,
  getUnit,
} from "../../features/spells/helpers";
import { none } from "../assets/sprites";
import { giantFountainSites } from "../levels/glacier/giant";
import { removeFromInventory } from "../../engine/systems/trigger";

// IndexedDB stores values with the same structured clone algorithm
const load = (world: World, snapshot = createSnapshot(world)) =>
  restoreUpgradedSave({
    ...createSave(world, undefined, snapshot),
    version: "0.8.0",
  });

const store = (world: World) =>
  load(world, deserialize(serialize(createSnapshot(world))));

const storeAndLoad = (world: World) => {
  const restored = store(world);
  createSystems(restored);
  preloadLevel(restored);
  return restored;
};

describe("legacy save upgrades", () => {
  it("places one wild pet on a saved Earth Town street and preserves the hero", () => {
    const world = createAreaWorld("|♀▒▒▒|", { level: "LEVEL_ISLAND" });
    const town = entities.createProcessor(world, {
      [POSITION]: { x: 1, y: 0 }, [SEQUENCABLE]: { states: {} }, [RENDERABLE]: { generation: 0 },
    });
    setIdentifier(world, town, "earth_town");
    const save = { ...createSave(world), version: "0.9.0" };
    const step = saveUpgrades.find(entry => entry.version === "0.10.0")!;
    const upgraded = upgradeSave(save, step, new Set());
    const restored = restoreSnapshot(upgraded.snapshot);
    const companions = restored.getEntities(["TAMEABLE", POSITION, "BEHAVIOUR"]);
    expect(companions).toHaveLength(1);
    expect(companions[0].TAMEABLE.owner).toBeUndefined();
    expect(world.metadata.gameEntity.LEVEL.cellPositions.path).toContainEqual(companions[0].POSITION);
    expect(companions[0].BEHAVIOUR.patterns.find(pattern => pattern.name === "pet")!.memory.walkSpots).toContainEqual(companions[0].POSITION);
    expect(assertHero(restored).POSITION).toEqual(assertHero(world).POSITION);
    const retried = restoreSnapshot(upgradeSave(upgraded, step, new Set()).snapshot);
    expect(retried.getEntities(["TAMEABLE"])).toHaveLength(1);
    const next = saveUpgrades.find(entry => entry.version === "0.11.0")!;
    const balanced = restoreSnapshot(upgradeSave(upgraded, next, new Set()).snapshot);
    expect(balanced.getEntity(["TAMEABLE", STATS])![STATS]).toEqual(companions[0][STATS]);
  });

  it.each([
    { level: 1, hp: 32, maxHp: 38, haste: 2, maxXp: 10, newHp: 32, newMaxHp: 38, newMaxXp: 10 },
    { level: 2, hp: 2, maxHp: 50, haste: 3, maxXp: 25, newHp: 1, newMaxHp: 46, newMaxXp: 25 },
    { level: 3, hp: 54, maxHp: 63, haste: 3, maxXp: Infinity, newHp: 47, newMaxHp: 56, newMaxXp: 50 },
    { level: 3, hp: 0, maxHp: 63, haste: 3, maxXp: Infinity, newHp: 0, newMaxHp: 56, newMaxXp: 50 },
  ])("preserves a released level $level pet with $hp HP through upgrade and reload", ({
    level, hp, maxHp, haste, maxXp, newHp, newMaxHp, newMaxXp,
  }) => {
    const world = createAreaWorld("|♀P|", { legend: { P: "pet" } });
    const pet = world.getEntities(["TAMEABLE", STATS, "MOVABLE", SPRITE])[0];
    Object.assign(pet.TAMEABLE, {
      stat: "hp", attributes: { survival: false, movement: false, distance: false, moody: false },
      owner: world.getEntityId(assertHero(world)), skills: ["disc"],
    });
    assertHero(world).SPAWNABLE!.classKey = "knight";
    pet[FOG]!.type = hp === 0 ? "float" : "object";
    if (hp === 0) pet.TAMEABLE.ghost = pet[SPRITE];
    const power = level >= 3 ? 2 : level === 2 ? 1 : 0;
    Object.assign(pet[STATS], { level, hp, maxHp, haste, power, armor: 1, maxXp, xp: 2 });
    const clock = world.assertByIdAndComponents(pet.MOVABLE.reference, [REFERENCE]);
    clock[REFERENCE].tick = getHasteInterval(world, haste) * 1.1;
    clock[REFERENCE].delta = clock[REFERENCE].tick / 2;

    const save = createSave(world);
    const step = saveUpgrades.find(entry => entry.version === "0.11.0")!;
    const upgraded = upgradeSave({ ...save, version: "0.10.0" }, step, new Set());
    const loaded = restoreSnapshot(deserialize(serialize(upgraded.snapshot)));
    const companion = loaded.assertByIdAndComponents(world.getEntityId(pet), ["TAMEABLE", STATS]);
    expect(companion.TAMEABLE).toEqual(pet.TAMEABLE);
    expect(companion[FOG]?.type).toBe("float");
    expect(companion[STATS]).toEqual({
      ...pet[STATS], hp: newHp, maxHp: newMaxHp, maxXp: newMaxXp, armor: 3, resist: 3, haste: 3,
    });
    const interval = getHasteInterval(loaded, 3) * 1.1;
    expect(loaded.assertByIdAndComponents(pet.MOVABLE.reference, [REFERENCE])[REFERENCE])
      .toMatchObject({ tick: interval, delta: interval / 2 });
  });

  it("removes surviving Oak towers from already-cleared saves", () => {
    const world = createAreaWorld("|♀ O T |", { legend: { T: "oakTower" } });
    const oak = getIdentifier(world, "oak_boss")!;
    const tower = world.getEntities(["NPC", POSITION]).find(entity => entity.NPC.type === "oakTower")!;
    disposeEntity(world, oak);
    setIdentifier(world, tower, "oak:tower");
    const save = { ...createSave(world), version: "0.10.0" };
    const next = saveUpgrades.find(({ version }) => version === "0.11.0")!;
    const restored = restoreSnapshot(upgradeSave(save, next, new Set()).snapshot);
    expect(getIdentifier(restored, "oakRoom")).toBeDefined();
    expect(getIdentifier(restored, "oak:tower")).toBeUndefined();
  });

  it("updates the saved boat marker to match map water, even without a pet", () => {
    const world = createAreaWorld("|♀ ~|");
    const vessel = createCell(world, { x: 2, y: 0 }, "boat", "visible").cell!;
    expect(vessel.POI?.sprite).toEqual(mapBoat);
    vessel.POI!.sprite = addBackground([boat], colors.blue)[0];
    const save = { ...createSave(world), version: "0.10.0" };
    const step = saveUpgrades.find(entry => entry.version === "0.11.0")!;
    const restored = restoreSnapshot(upgradeSave(save, step, new Set()).snapshot);
    const marker = restored.assertByIdAndComponents(world.getEntityId(vessel), ["POI"]).POI.sprite;
    expect(marker.layers).toEqual([{ char: "█", color: colors.navy }, ...boat.layers]);
  });

  it("upgrades released 0.9 custom references and nested artwork with the same label", () => {
    const world = createAreaWorld("|♀|");
    const hero = assertHero(world);
    const save = createSave(world);
    const id = world.getEntityId(hero);
    const parts = save.snapshot.entities.find(([entityId]) => entityId === id)![1];
    // 0.9 wrote its color-prefixed definition as the ID in both forms.
    const suffix = '\x1f{"name":"Sprite #1"}';
    const red = "\x09/" + suffix;
    const green = "\x02/" + suffix;
    parts.SPRITE = { id: red, custom: true };
    parts.TOOLTIP = {
      dialogs: [[{ id: green, name: "Sprite #1", layers: [{ char: "/", color: "#008000" }] }]],
    };
    const released = { ...save, version: "0.9.0" };
    const next = saveUpgrades.find(({ version }) => version === "0.10.0")!;
    const upgraded = upgradeSave(released, next, new Set());
    for (const loaded of [
      restoreSavedWorld(released),
      restoreSnapshot(deserialize(serialize(upgraded.snapshot))),
    ]) {
      const entity = loaded.assertByIdAndComponents(id, [SPRITE, TOOLTIP]);
      const body = resolveSprite(entity.SPRITE);
      const text = entity.TOOLTIP.dialogs[0][0];
      expect(body.id).toMatch(/^custom_[a-z0-9_]+$/);
      expect(text.id).toMatch(/^custom_[a-z0-9_]+$/);
      expect(body.id).not.toBe(text.id);
      expect(body.layers).toEqual([{ char: "/", color: "#ff0000" }]);
      expect(text.layers).toEqual([{ char: "/", color: "#008000" }]);
      expect(body.name).toBe(text.name);
    }
  });

  it.each(["crystal", "mineral"] as const)("only updates the saved Fire Druid %s request during the 0.10.0 upgrade", (stackable) => {
    const world = createAreaWorld("|♀   |");
    const druid = createNpc(world, "fireDruid", { x: 2, y: 0 });
    const deal = {
      prices: [{ stackable, amount: 2 }],
      item: { stackable: "resource", material: "gold", amount: 1 }, stock: 1,
    } as const;
    const owner = createPopup(world, druid, {
      tabs: ["quest"], lines: [[[rock1]]], deals: [{ ...deal, prices: [...deal.prices] }],
    });
    const released = { ...createSave(world), version: "0.9.0" };
    const id = world.getEntityId(owner);
    expect(restoreSavedWorld(released).assertById(id).POPUP.lines[0][0][0].id).toBe(rock1.id);

    const next = saveUpgrades.find(({ version }) => version === "0.10.0")!;
    const upgraded = upgradeSave(released, next, new Set());
    const loaded = restoreSnapshot(deserialize(serialize(upgraded.snapshot)));
    const popup = loaded.assertById(id).POPUP;
    expect(popup.lines[0][0][0].id).toBe(stackable === "crystal" ? rock2.id : rock1.id);
    expect(popup.deals).toEqual([deal]);
  });

  it("upgrades a 0.9 chick and kettle without losing feed or the selected ingredient option", () => {
    const world = createAreaWorld("|♀cK |", { legend: { K: "kettle" } });
    const bird = world.getEntities(["NPC", INVENTORY, POSITION]).find((e) => e.NPC.type === "chick")!;
    const rawId = bird.INVENTORY.items.find((id) => world.assertByIdAndComponents(id, [ITEM]).ITEM.stackable === "raw")!;
    bird.INVENTORY.items.splice(bird.INVENTORY.items.indexOf(rawId), 1);
    world.removeEntity(world.assertById(rawId));
    bird.SPRITE = { id: "unit_chick" };
    const [grain] = giveItems(world, bird, [{ stackable: "grain", amount: 3 }]);
    const kettle = world.getEntity(["BREWABLE", "POPUP"])!;
    const recipes = brewingRecipes.filter((r) => r.item.stackable !== "meat").map((r) => ({
      ...r, options: r.options.filter((parts) => parts.every((p) => p.stackable !== "meat")),
    }));
    const toast = recipes.findIndex((r) => r.item.stackable === "toast");
    kettle.POPUP.recipes = recipes;
    kettle.POPUP.selections[0] = [0, toast];
    kettle.POPUP.verticalIndezes[0] = 2;
    const save = { ...createSave(world), version: "0.9.0" };
    const next = saveUpgrades.find((step) => step.version === "0.10.0")!;
    const upgraded = upgradeSave(save, next, new Set());
    const loaded = restoreSnapshot(deserialize(serialize(upgraded.snapshot)));
    const restored = loaded.assertByIdAndComponents(world.getEntityId(bird), [INVENTORY]);
    expect(restored.INVENTORY.items).toContain(world.getEntityId(grain));
    expect(countItems(loaded, restored, { stackable: "grain" })).toBe(3);
    expect(countItems(loaded, restored, { stackable: "raw" })).toBe(1);
    const { POPUP } = loaded.assertByIdAndComponents(world.getEntityId(kettle), ["POPUP"]);
    expect(POPUP.recipes).toEqual(brewingRecipes);
    expect(POPUP.selections[0]).toEqual([0, toast]);
    expect(POPUP.recipes[toast].options[POPUP.verticalIndezes[0]]).toEqual(recipes[toast].options[2]);
  });

  it("only converts the old movement modifier when upgrading a save", () => {
    const world = createAreaWorld("|♀|");
    const terrain = world.createEntity();
    world.addComponentToEntity(terrain, "TEMPO", { amount: -2 });
    const id = world.getEntityId(terrain);
    const current = createSave(world);
    const legacy = { ...current, version: "0.8.0" };

    expect(restoreSnapshot(current.snapshot).assertById(id).TEMPO?.amount).toBe(
      -2
    );
    expect(restoreSavedWorld(current).assertById(id).TEMPO?.amount).toBe(-2);
    expect(restoreUpgradedSave(legacy).assertById(id).TEMPO?.amount).toBe(-4);
  });

  it("restores missing trader goods while preserving the existing stock and selected row", () => {
    const world = createAreaWorld("|♀     |");
    const sand = getTraderDeal({ stackable: "sand" }, 2);
    const apple = getTraderDeal({ stackable: "apple" }, 4);
    const trader = createNpc(world, "earthTrader", { x: 3, y: 0 });
    createPopup(world, trader, { tabs: ["buy", "sell"], deals: [sand, apple] });
    const id = world.getEntityId(trader);
    world.assertByIdAndComponents(id, ["POPUP"]).POPUP.verticalIndezes[0] = 1;
    const loaded = store(world);
    const popup = loaded.assertByIdAndComponents(id, ["POPUP"]).POPUP;
    expect(popup.deals).toEqual([
      apple,
      sand,
      getTraderDeal({ stackable: "gravel" }),
    ]);
    expect(popup.verticalIndezes[0]).toBe(0);
    expect(
      restoreSavedWorld(createSave(loaded)).assertByIdAndComponents(id, [
        "POPUP",
      ]).POPUP.deals
    ).toEqual(popup.deals);
  });

  it("loads a retired bandit archer as a rogue", () => {
    const world = createAreaWorld("|♀|");
    const bandit = world.createEntity();
    world.addComponentToEntity(bandit, "NPC", { type: "banditRogue" });
    Object.assign(bandit.NPC!, { type: "banditArcher" });
    expect(store(world).assertById(world.getEntityId(bandit)).NPC?.type).toBe(
      "banditRogue"
    );
  });

  it("loads an island with a missing loot item and preserves its remaining items", () => {
    const world = createAreaWorld("| ♀       |", {
      size: 48,
      level: "LEVEL_ISLAND",
    });
    step(world, 30);
    const missing = createItemAsDrop(
      world,
      { x: 4, y: 0 },
      entities.createItem,
      {
        ITEM: { stat: "hp", amount: 1, bound: false },
        SPRITE: none,
      }
    );
    const carrier = world.assertByIdAndComponents(missing[ITEM].carrier, [
      INVENTORY,
      FOG,
      POSITION,
    ]);
    const carrierId = world.getEntityId(carrier);
    const valid = createItemInInventory(world, carrier, entities.createItem, {
      ITEM: { stackable: "apple", amount: 3 },
      SPRITE: none,
    });
    const validId = world.getEntityId(valid);
    carrier[FOG].visibility = "visible";
    registerEntity(world, carrier);
    world.removeEntity(missing);
    const snapshot = createSnapshot(world);
    const loaded = load(world, snapshot);
    createSystems(loaded);
    preloadLevel(loaded);
    expect(loaded.metadata.gameEntity[LEVEL].name).toBe("LEVEL_ISLAND");
    expect(
      loaded.assertByIdAndComponents(carrierId, [INVENTORY])[INVENTORY].items
    ).toEqual([validId]);
    expect(loaded.assertByIdAndComponents(validId, [ITEM])[ITEM].amount).toBe(
      3
    );
    walk(loaded, "right");
    expect(assertHero(loaded)[POSITION]).toEqual({ x: 2, y: 0 });
  });

  it("arms an older unplaced trap on all sides when its caster moves", () => {
    const area = "|  ♀   D|";
    const { world, hero } = createSpellWorld(area, undefined, { size: 32 });
    const target = getUnit(world, area, "D");
    if (target.BEHAVIOUR) target.BEHAVIOUR.patterns = [];
    const spell = castAs(
      world,
      hero,
      { spell: "trap", material: "wood" },
      "right"
    );
    const args = spell[SEQUENCABLE].states.aura!.args;
    Reflect.deleteProperty(args, "delay");
    args.range = 0;
    const loaded = storeAndLoad(world);
    const victim = loaded.assertByIdAndComponents(world.getEntityId(target), [
      POSITION,
      STATS,
    ]);
    moveEntity(loaded, victim, { x: 3, y: 1 });
    const hp = victim[STATS].hp;
    advance(loaded, 600);
    expect(victim[STATS].hp).toBe(hp);
    moveEntity(loaded, assertHero(loaded), { x: 12, y: 0 });
    advanceUntil(loaded, () => victim[STATS].hp < hp, 1500);
  });

  it.each([250, 750])(
    "resumes a saved trap %i ms into its warning and burst",
    (elapsed) => {
      const area = "|  ♀   D|";
      const { world, hero } = createSpellWorld(area, undefined, { size: 32 });
      const target = getUnit(world, area, "D");
      const spell = castAs(
        world,
        hero,
        { spell: "trap", material: "wood" },
        "right"
      );
      const aura = spell[SEQUENCABLE].states.aura!;
      moveEntity(world, hero, { x: 12, y: 0 });
      moveEntity(world, target, { x: 3, y: 0 });
      if (target.BEHAVIOUR) target.BEHAVIOUR.patterns = [];
      const hp = target[STATS].hp;
      if (elapsed < 500) {
        advanceUntil(world, () => !!aura.particles.warning);
      } else {
        advanceUntil(world, () => target[STATS].hp < hp);
      }
      const savedHp = target[STATS].hp;

      // This is the saved clock format before traps shared their aura reference.
      const frame = entities.createFrame(world, {
        [REFERENCE]: {
          tick: 500,
          delta: 250,
          suspended: false,
          suspensionCounter: -1,
        },
        [RENDERABLE]: { generation: elapsed < 500 ? 1 : 2 },
      });
      Object.assign(spell[CASTABLE], {
        trigger: {
          delay: 500,
          duration: 500,
          frame: world.getEntityId(frame),
        },
      });
      delete aura.args.memory;
      Reflect.deleteProperty(aura.args, "delay");
      aura.args.range = 0;
      const oldClock = world.assertByIdAndComponents(aura.reference, [
        REFERENCE,
      ])[REFERENCE];
      oldClock.tick = -1;
      oldClock.delta = 0;
      const loaded = storeAndLoad(world);
      const victim = loaded.assertByIdAndComponents(world.getEntityId(target), [
        STATS,
      ]);
      const trapId = world.getEntityId(spell);
      advance(loaded, 200);
      expect(victim[STATS].hp).toBe(savedHp);
      expect(loaded.getEntityById(trapId)).toBeDefined();
      advance(loaded, 100);
      expect(victim[STATS].hp).toBe(hp - spell[CASTABLE].magic);
      expect(!!loaded.getEntityById(trapId)).toBe(elapsed < 500);
      advance(loaded, 600);
      expect(loaded.getEntityById(trapId)).toBeUndefined();
    }
  );

  it("stores compact sprite references and restores old tokens and inline artwork", () => {
    const world = createTestWorld();
    const hero = assertHero(world);
    world.assertComponents(hero, [SPRITE])[SPRITE] = spriteRef(none);
    const snapshot = createSnapshot(world);
    const components = snapshot.entities.find(
      ([id]) => id === world.getEntityId(hero)
    )![1];
    expect(components.SPRITE).toEqual({ id: none.id });

    components.SPRITE = { $sprite: "snowCover" };
    const { id, ...inline } = rage2;
    components.TOOLTIP = {
      idle: {
        ...inline,
        facing: {
          up: inline.layers,
          right: inline.layers,
          down: inline.layers,
          left: inline.layers,
        },
        amounts: {
          single: inline.layers,
          double: inline.layers,
          multiple: inline.layers,
        },
      },
      dialogs: [],
    };
    const loaded = load(world, snapshot);
    const restored = loaded.assertByIdAndComponents(world.getEntityId(hero), [
      SPRITE,
      TOOLTIP,
    ]);
    expect(restored[SPRITE]).toEqual({ id: snowCover.id });
    expect(restored[TOOLTIP].idle?.id).toBe(id);

    const custom = parseSprite("\x02a\x0fb");
    restored[SPRITE] = spriteRef(custom);
    const reloaded = restoreSavedWorld(
      createSave(loaded)
    ).assertByIdAndComponents(world.getEntityId(hero), [SPRITE]);
    expect(reloaded[SPRITE]).toEqual(spriteRef(custom));
    expect(resolveSprite(reloaded[SPRITE]).layers).toEqual(custom.layers);
  });

  it("restores an uncharged chest tower from pre-ID artwork", () => {
    const world = createAreaWorld("|♀ |");
    const tower = world.createEntity();
    world.addComponentToEntity(tower, SPRITE, waveTower.iron.default);
    const id = world.getEntityId(tower);
    const snapshot = createSnapshot(world);
    const components = snapshot.entities.find(
      ([entityId]) => entityId === id
    )![1];
    const { name, layers } = waveTower.iron.default;
    components.SPRITE = { name, layers };
    expect(
      load(world, snapshot).assertByIdAndComponents(id, [SPRITE])[SPRITE]
    ).toEqual({ id: waveTower.iron.default.id });
  });
});

const createLegacyGiantSave = (state: "unstarted" | "stored" | "fighting") => {
  const world = createAreaWorld("|♀|", { level: "LEVEL_GLACIER", size: 110 });
  const glacier = world.metadata.gameEntity;
  const center = { x: 48, y: 48 };
  const boss = createNpc(world, "giantBoss", { x: 49, y: 48 });
  registerEntity(world, boss);
  const key = boss.INVENTORY.items
    .map(id => world.assertByIdAndComponents(id, ["ITEM"]))
    .find(item => item.ITEM.consume === "key")!;
  removeFromInventory(world, boss, key);
  disposeEntity(world, key, false);
  Object.assign(boss.STATS, { hp: 500, maxHp: 500, armor: 0, resist: 0 });
  boss.REMAINABLE.cell = undefined;
  if (state === "fighting") boss.BEHAVIOUR.patterns[1].memory.phase = "towers";

  const place = (position: { x: number; y: number }, cell: string, name?: string) => {
    const entity = createCell(world, position, cell, "hidden", false).cell;
    if (name) setIdentifier(world, entity, name);
    registerEntity(world, entity);
    return world.getEntityId(entity);
  };
  const door = place({ x: 48, y: 49 }, "air_frame", "giant_door");
  const chest = place({ x: 47, y: 48 }, "diamondChest");
  place({ x: 48, y: 42 }, "spawner", "giant_spawner_up");
  place({ x: 48, y: 54 }, "spawner", "giant_spawner_down");
  place({ x: 38, y: 48 }, "spawner", "giant_spawner_left");
  place({ x: 58, y: 48 }, "spawner", "giant_spawner_right");
  const save = { ...createSave(world), version: "0.11.0" };
  if (state === "stored") {
    createLevel(world, "LEVEL_ISLAND", 60);
    save.snapshot = createSnapshot(world);
  }

  return { save, glacierId: world.getEntityId(glacier), center, chest, door };
};

const upgradeGiantSave = saveUpgrades.find(step => step.version === "0.12.0")!.upgrade;

it.each(["unstarted", "stored"] as const)("upgrades a 0.11 Glacier arena when %s", (state) => {
  const { save, glacierId, center, chest, door } = createLegacyGiantSave(state);
  const upgraded = upgradeGiantSave(save, new Set());
  expect(upgradeGiantSave(upgraded, new Set())).toBe(upgraded);
  const reloaded = restoreSnapshot(deserialize(serialize(upgraded.snapshot)));
  expect(reloaded.metadata.gameEntity.LEVEL.name).toBe(state === "stored" ? "LEVEL_ISLAND" : "LEVEL_GLACIER");
  reloaded.metadata.gameEntity = reloaded.assertByIdAndComponents(glacierId, ["LEVEL", "REFERENCE", "RENDERABLE"]);
  expect(reloaded.getEntityId(getIdentifier(reloaded, "giant_door")!)).toBe(door);
  expect(reloaded.getEntityId(getIdentifier(reloaded, "giant_chest")!)).toBe(chest);
  expect(getIdentifier(reloaded, "giant_spawner_center")?.POSITION).toEqual(center);
  for (const position of giantFountainSites(center))
    expect(getCellEntities(reloaded, position).filter(entity => entity.SPRITE?.id === "fountain")).toHaveLength(1);
  const restored = assertIdentifierAndComponents(reloaded, "giantBoss", ["INVENTORY", "STATS", "REMAINABLE"]);
  expect(restored.STATS).toMatchObject({ hp: 200, maxHp: 200, armor: 2, resist: -2 });
  expect(restored.REMAINABLE.cell).toBe("tombstone2");
  expect(restored.INVENTORY.items.map(id => reloaded.assertByIdAndComponents(id, ["ITEM"]).ITEM))
    .toContainEqual(expect.objectContaining({ consume: "key", element: "air" }));
});

it("leaves a 0.11 Glacier arena with an in-progress fight untouched", () => {
  const { save } = createLegacyGiantSave("fighting");
  expect(upgradeGiantSave(save, new Set())).toBe(save);
});

it("updates damage on released traps without changing their cast state", () => {
  const { world, hero } = createSpellWorld("|  ♀   D|", undefined);
  const traps = [
    castAs(world, hero, { spell: "trap", material: "wood" }, "right"),
    castAs(world, hero, { spell: "trap", material: "diamond", element: "earth" }, "right"),
    castAs(world, hero, { spell: "trap", material: "iron", element: "water" }, "right"),
  ];
  [5, 16, 3].forEach((damage, index) => { traps[index].CASTABLE.magic = damage; });
  traps[1].SEQUENCABLE.states.aura!.elapsed = 250;
  const save = { ...createSave(world), version: "0.11.0" };
  const upgraded = upgradeGiantSave(save, new Set());
  expect(upgradeGiantSave(upgraded, new Set())).toBe(upgraded);
  const reloaded = restoreSnapshot(deserialize(serialize(upgraded.snapshot)));
  const restored = traps.map(trap => reloaded.assertByIdAndComponents(world.getEntityId(trap), [CASTABLE, SEQUENCABLE]));
  expect(restored.map(trap => trap.CASTABLE.magic)).toEqual([4, 15, 3]);
  expect(restored[1].SEQUENCABLE.states.aura!.elapsed).toBe(250);
});
