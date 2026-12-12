import type { Castable } from "../../../engine/components/castable";
import { materials } from "../../../engine/components/item";
import { createCell, populateInventory } from "../../../bindings/creation";
import type { Deal, Popup } from "../../../engine/components/popup";
import { orientations } from "../../../engine/components/orientable";
import { Position } from "../../../engine/components/position";
import type { World } from "../../../engine";
import type { ReviveSequence, Sequencable } from "../../../engine/components/sequencable";
import type { Spawnable } from "../../../engine/components/spawnable";
import { disposeEntity, disposeSequence, getCellEntities, registerEntity } from "../../../engine/systems/map";
import { getSequence } from "../../../engine/systems/sequence";
import { removeFromInventory } from "../../../engine/systems/trigger";
import { createSnapshot, restoreSnapshot } from "../../../engine/snapshot";
import { getIdentifier, getIdentifierAndComponents, setIdentifier } from "../../../engine/utils";
import { customSprite, spriteRef } from "../../assets/spriteIds";
import { getAbilityStats } from "../../balancing/abilities";
import { brewingRecipes } from "../../balancing/brewing";
import { craftingIngredients } from "../../balancing/crafting";
import { getTraderDeal } from "../../balancing/trading";
import { unitDefinitions } from "../../balancing/units";
import { giantFountainSites, giantRingTerrain, placeGiantSpawners } from "../../levels/glacier/giant";
import { giantRatio } from "../../levels/glacier/rooms";
import { nomadSchemaPrice, nomadSchemaRequest, waterWallMaterials } from "../../levels/island/quests";
import { add } from "../../math/std";
import { pixelCircle } from "../../math/tracing";
import type { SaveGame } from "..";

type LegacySpawn = Spawnable & { compassId?: number };

function upgradeRevival(world: World) {
  let changed = false;
  for (const player of world.getEntities(["PLAYER", "SPAWNABLE", "INVENTORY", "EQUIPPABLE"])) {
    const spawn: LegacySpawn = player.SPAWNABLE;
    const revive = getSequence(world, player, "revive")?.args as
      (ReviveSequence & { compassId?: number }) | undefined;
    const compassId = spawn.compassId ?? revive?.compassId;
    if (compassId === undefined) continue;
    delete spawn.compassId;
    if (revive) delete revive.compassId;
    changed = true;

    const compass = world.getEntityByIdAndComponents(compassId, ["ITEM"]);
    if (!compass || compass.ITEM.accessory !== "compass") continue;
    const carrier = world.getEntityById(compass.ITEM.carrier);
    if (carrier !== player) {
      if (!carrier?.LOOTABLE || !carrier.INVENTORY) continue;
      const drop = getSequence(world, carrier, "collect")?.args;
      if (drop?.drop && drop.itemId === compassId) disposeSequence(world, carrier, "collect");
      else if (carrier.INVENTORY.items.includes(compassId)) removeFromInventory(world, carrier, compass);
      else continue;
      if (!carrier.INVENTORY.items.length) disposeEntity(world, carrier, false, false);
    }

    if (getSequence(world, player, "collect")?.args.itemId === compassId)
      disposeSequence(world, player, "collect");
    if (!player.INVENTORY.items.includes(compassId)) player.INVENTORY.items.push(compassId);
    compass.ITEM.carrier = world.getEntityId(player);
    if (player.SOUL) {
      player.SOUL.equipment = { ...player.EQUIPPABLE, ...player.SOUL.equipment, compass: compassId };
      player.EQUIPPABLE = {};
    } else player.EQUIPPABLE.compass = compassId;
  }
  return changed;
}

function upgradeUnstartedGiant(world: World) {
  const previous = world.metadata.gameEntity;
  const glacier = world.getEntity(["LEVEL", "REFERENCE", "RENDERABLE"], "LEVEL_GLACIER");
  if (!glacier) return false;

  world.metadata.gameEntity = glacier;
  try {
    const boss = getIdentifierAndComponents(world, "giantBoss", ["BEHAVIOUR", "INVENTORY", "POSITION", "REMAINABLE", "STATS"]);
    const fight = boss?.BEHAVIOUR.patterns.find(({ name }) => name === "giant_boss");
    const door = getIdentifierAndComponents(world, "giant_door", ["POSITION"]);
    if (!boss || !fight || fight.memory.phase || !door || getIdentifier(world, "giant_spawner_center"))
      return false;

    const center = add(door.POSITION, { x: 0, y: -1 });
    const { cells, objects } = glacier.LEVEL;
    const lay = (position: Position, cell: string) => {
      const existing = getCellEntities(world, position);
      const visibility = existing.find(entity => entity.FOG?.type === "air")?.FOG?.visibility ?? "hidden";
      for (const entity of createCell(world, position, cell, visibility, false).all)
        if (entity.POSITION) registerEntity(world, entity);
    };
    for (const radius of [3.5, 6, 8.5]) for (const position of pixelCircle(center, radius, giantRatio)) {
      const { x, y } = position;
      if (cells[x][y] !== "rubble") continue;
      for (const rubble of getCellEntities(world, position))
        if (rubble.HARVESTABLE?.resource === "rubble") disposeEntity(world, rubble, false);
      cells[x][y] = "air";
    }
    for (const { position, cell } of giantRingTerrain(center)) {
      const { x, y } = position;
      if (cell === "air" || cells[x][y] !== "air" ||
          getCellEntities(world, position).some(entity => entity.FOG?.type !== "air")) continue;
      cells[x][y] = cell;
      lay(position, cell);
    }
    for (const direction of orientations) {
      const spawner = getIdentifier(world, `giant_spawner_${direction}`);
      if (spawner) disposeEntity(world, spawner, false);
    }
    placeGiantSpawners(world, center);
    for (const position of giantFountainSites(center)) {
      const { x, y } = position;
      objects[x][y] = [...(objects[x][y] ?? []), "fountain"];
      lay(position, "fountain");
    }
    const chest = getCellEntities(world, add(center, { x: -1, y: 0 }))
      .find(entity => entity.SPRITE?.id === unitDefinitions.diamondChest.sprite.id);
    if (chest) setIdentifier(world, chest, "giant_chest");

    const { stats, sprite, remains, drops } = unitDefinitions.giantBoss;
    Object.assign(boss.STATS, stats, { maxHp: stats.hp });
    boss.REMAINABLE.cell = remains;
    boss.SPRITE = spriteRef(customSprite({ ...sprite, name: "" }));
    populateInventory(world, boss, drops[0].items);
    return true;
  } finally {
    world.metadata.gameEntity = previous;
  }
}

function upgradeTraps(save: SaveGame): SaveGame {
  let changed = false;
  const entities = save.snapshot.entities.map(entry => {
    const [id, components] = entry;
    const castable = components.CASTABLE as Castable | undefined;
    const aura = (components.SEQUENCABLE as Sequencable | undefined)?.states.aura;
    if (!castable || aura?.name !== "trapAura" || !aura.args.material) return entry;
    const { material, element } = aura.args;
    const level = materials.indexOf(material) + 1;
    // Keep bespoke traps, such as the Bandit Mage's three-damage water trap.
    if (!level || castable.magic !== level * (element === "earth" ? 4 : 5)) return entry;
    const { magic } = getAbilityStats({ spell: "trap", material, element });
    changed = true;
    return [id, { ...components, CASTABLE: { ...castable, magic } }] as typeof entry;
  });
  return changed ? { ...save, snapshot: { ...save.snapshot, entities } } : save;
}

function upgradeBless(world: World) {
  let changed = false;
  for (const player of world.getEntities(["PLAYER", "STATS"])) {
    if (player.STATS.bless !== undefined) continue;
    player.STATS.bless = 0;
    const amulet = world.getEntityById(player.EQUIPPABLE?.amulet)?.ITEM;
    if (amulet?.material && amulet.element === "air") player.STATS.maxHp += 2;
    changed = true;
  }
  return changed;
}

function upgradeEconomy(world: World) {
  let changed = false;
  const updateTraderDeals = (deals: Deal[]) => {
    const worm = deals.find(({ item }) => item.stackable === "worm");
    if (worm?.prices[0]?.stackable === "coin" && worm.prices[0].amount === 1) {
      worm.prices = getTraderDeal(worm.item).prices;
      changed = true;
    }

    const iron = deals.findIndex(({ item }) => item.stackable === "resource" && item.material === "iron");
    if (iron < 0 || deals.some(({ item }) => item.stackable === "steel")) return -1;
    const position = iron + 1;
    deals.splice(position, 0, getTraderDeal({ stackable: "steel" }));
    changed = true;
    return position;
  };

  for (const entity of world.metadata.ecs.entities) {
    const popup = entity.POPUP;
    const buy = popup?.tabs.indexOf("buy") ?? -1;
    if (popup && buy >= 0) {
      const position = updateTraderDeals(popup.deals);
      if (position >= 0 && popup.verticalIndezes[buy] >= position) {
        popup.verticalIndezes[buy] += 1;
      }
    }
    if (entity.NPC?.type === "waterTrader") {
      const deals = getSequence(world, entity, "npc")?.args.memory.traderDeals;
      if (deals) updateTraderDeals(deals);
    }
    if (!popup) continue;

    const brew = popup.tabs.indexOf("brew");
    if (entity.BREWABLE && brew >= 0 && popup.recipes.length < brewingRecipes.length) {
      popup.recipes = brewingRecipes;
      changed = true;
    }

    const craft = popup.tabs.indexOf("craft");
    if (entity.CRAFTABLE && craft >= 0 && !popup.ingredients.some(({ item }) => item.stackable === "steel")) {
      const iron = popup.ingredients.findIndex(({ item }) => item.stackable === "resource" && item.material === "iron");
      const steel = craftingIngredients.find(({ item }) => item.stackable === "steel")!;
      const position = iron < 0 ? popup.ingredients.length : iron + 1;
      popup.ingredients = [...popup.ingredients.slice(0, position), steel, ...popup.ingredients.slice(position)];
      const shift = (row: number) => row >= position ? row + 1 : row;
      popup.verticalIndezes[craft] = shift(popup.verticalIndezes[craft]);
      popup.selections[craft] = popup.selections[craft].map(shift);
      changed = true;
    }

    const quest = popup.tabs.indexOf("quest");
    const deal = popup.deals[0];
    if (quest < 0 || !deal) continue;
    const [first, second] = deal.prices;
    if (entity.NPC?.type === "fireNomad" && deal.item.stackable === "schema" &&
        first?.stackable === "resource" && first.material === "iron" && first.amount === 8) {
      deal.prices = [nomadSchemaPrice];
      const lines = popup.lines[quest];
      if (lines?.length) lines[lines.length - 1] = nomadSchemaRequest();
      changed = true;
    }
    if (entity.NPC?.type === "waterChief" && first?.stackable === "resource" &&
        first.material === "wood" && first.amount === 10 && second?.stackable === "resource" &&
        second.material === "iron" && second.amount === 10) {
      deal.prices = [...waterWallMaterials, ...deal.prices.slice(2)];
      changed = true;
    }
  }
  return changed;
}

export default function upgrade(save: SaveGame): SaveGame {
  save = upgradeTraps(save);
  if (!save.snapshot.entities.some(([, components]) =>
    (components.IDENTIFIABLE as { name: string } | undefined)?.name === "giantBoss" ||
    (components.SPAWNABLE as LegacySpawn | undefined)?.compassId !== undefined ||
    components.SOUL || components.PLAYER ||
    (components.POPUP as Popup | undefined)?.tabs.some(tab => ["brew", "craft", "quest", "buy"].includes(tab))
  )) return save;

  const world = restoreSnapshot(save.snapshot);
  const revival = upgradeRevival(world);
  const giant = upgradeUnstartedGiant(world);
  const bless = upgradeBless(world);
  const economy = upgradeEconomy(world);
  return revival || giant || bless || economy
    ? { ...save, snapshot: createSnapshot(world) }
    : save;
}
