import { withSoundCause } from "../../game/sound/events";
import { writing } from "../changes";
import { groundShadow } from "../components/shadowable";
import { checkUnlocks, hasUnlock } from "../../game/unlocks";
import { resolveSprite, spriteRef } from "../../game/assets/spriteIds";
import { SPAWNABLE } from "../components/spawnable";
import type { Destination } from "../../game/levels/generation";
import { World } from "../ecs";
import { orderNativeAttempts, reportNativeVerb } from "../nativeOrder";
import { noteEffect } from "../effectEvents";
import { isTestMode } from "../mode";
import { claimQuest } from "./cooperation";
import { grantInventoryItem } from "./collect";
import {
  assertPlayerInterface,
  getInteraction,
  selectViewable,
} from "../players";
import { Position, POSITION } from "../components/position";
import { RENDERABLE } from "../components/renderable";
import { REFERENCE } from "../components/reference";
import { ACTIONABLE } from "../components/actionable";
import { Movable, MOVABLE } from "../components/movable";
import { TOOLTIP } from "../components/tooltip";
import { Inventory, INVENTORY } from "../components/inventory";
import { Item, ITEM, ItemStats, Material } from "../components/item";
import { LOCKABLE } from "../components/lockable";
import { mana, none } from "../../game/assets/sprites";
import { Sprite, SPRITE } from "../components/sprite";
import { LIGHT } from "../components/light";
import { rerenderEntity } from "./renderer";
import {
  disposeEntity,
  disposeSequence,
  moveEntity,
  registerEntity,
  updateWalkable,
  invalidateOcclusion,
} from "./map";
import {
  canUnlock,
  castableSpell,
  castableSkill,
  getPendingTotem,
  getSkillSlot,
  getUnlockKey,
} from "./action";
import {
  createItemName,
  createItemText,
  frameHeight,
  frameWidth,
  getItemBaseSprite,
  getItemSprite,
  hookSpeed,
  queueMessage,
  rewardWidth,
} from "../../game/assets/utils";
import { canRevive, isRevivable, reviveEntity } from "./fate";
import {
  AuraSequence,
  ConditionSequence,
  SEQUENCABLE,
  SequenceState,
  SpellSequence,
  UnlockSequence,
  VisionSequence,
  PortalSequence,
} from "../components/sequencable";
import {
  createSequence,
  replaceSequence,
  getSequence,
} from "./sequence";
import { shootArrow } from "./ballistics";
import { emptyUnitStats, STATS } from "../components/stats";
import { requireComponent, hasComponent, TypedEntity } from "../entities";
import { entities } from "..";
import { BELONGABLE } from "../components/belongable";
import {
  add,
  combine,
  copy,
  repeat,
  signedDistance,
} from "../../game/math/std";
import {
  ORIENTABLE,
  Orientation,
  orientationPoints,
} from "../components/orientable";
import { CASTABLE, getEmptyCastable } from "../components/castable";
import { isDead, isEnemy, isNpc, triggerSpear } from "./damage";
import { canCast, chargeSlash, summonTotem } from "./magic";
import { EQUIPPABLE, slots } from "../components/equippable";
import {
  closePopup,
  getQuickSlot,
  quickMenuAction,
  getDeal,
  getPickedClass,
  getTab,
  getTabSelections,
  isInPopup,
  canOpenMap,
  isPopupAvailable,
  isQuestCompleted,
  matchesItem,
  missingFunds,
  openPopup,
  navigateQuickMenu,
  setVerticalIndex,
  updateInventorySelections,
} from "./popup";
import { POPUP } from "../components/popup";
import { addToInventory, equipItem, stashItem } from "./collect";
import { getAbilityStats } from "../../game/balancing/abilities";
import { PLAYER } from "../components/player";
import { isActionable, isControllable, isInteractable } from "./freeze";
import { colors } from "../../game/assets/colors";
import { NPC } from "../components/npc";
import { pickupOptions, play } from "../../game/sound";
import { LEVEL } from "../components/level";
import { VIEWABLE } from "../components/viewable";
import { getSaveSummaries } from "../../game/saves";
import { portalLight } from "../../game/assets/warp";
import { worldLoading } from "../../game/assets/loading";
import { getSelectedLevel, levelConfig } from "../../game/levels";
import {
  centerLayer,
  hairColors,
  pixelFrame,
} from "../../game/assets/pixels";
import {
  Conditionable,
  CONDITIONABLE,
  ConditionType,
} from "../components/conditionable";
import { FRAGMENT } from "../components/fragment";
import { createItemAsDrop, dropBagItem } from "./drop";
import { populateInventory } from "../../bindings/creation";
import { TRACKABLE } from "../components/trackable";
import { IDENTIFIABLE } from "../components/identifiable";
import { consumeItem, getItemConsumption } from "./consume";
import { getHookable, stowHook } from "./fishing";
import { HOOKABLE } from "../components/hookable";
import { BAITABLE } from "../components/baitable";
import {
  getEquipmentStats,
  getItemStats,
} from "../../game/balancing/equipment";
import { ENTERABLE } from "../components/enterable";
import { FARMABLE } from "../components/farmable";
import { MOUNTABLE } from "../components/mountable";
import { isMounting, mountVessel, stopVessel } from "./vessel";
import { ATTACKABLE } from "../components/attackable";
import {
  createText,
  strikethrough,
  addBackground,
  plot,
} from "../../game/assets/ui";
import {
  buildConstructions,
  Construction,
} from "../../game/balancing/building";
import { BUILDABLE } from "../components/buildable";
import { DROPPABLE } from "../components/droppable";
import { FOG } from "../components/fog";
import { getHarvestConfig } from "../../game/balancing/harvesting";
import { HARVESTABLE } from "../components/harvestable";
import { canPlot, getBuildingDeal } from "./build";

export const canWarp = (world: World, entity: TypedEntity, warp: TypedEntity) => {
  const currentLevel = world.metadata.gameEntity[LEVEL].name;
  const selectedLevel = getSelectedLevel(world, warp);

  if (isNpc(world, entity) || !selectedLevel || currentLevel === selectedLevel)
    return false;

  // allow warping everywhere else in test mode
  if (isTestMode(world, entity)) return true;

  if (!levelConfig[currentLevel].warps.includes(selectedLevel)) return false;
  if (selectedLevel === "LEVEL_GLACIER" ||
      (currentLevel === "LEVEL_MENU" && selectedLevel === "LEVEL_ISLAND"))
    return hasUnlock(selectedLevel, entity);
  return true;
};

// step into portal and close vision before switching worlds
export const enterPortal = (
  world: World,
  portal: TypedEntity,
  entity: TypedEntity<"PLAYER">,
  destination: Destination,
  line: Sprite[]
) => {
  if (!entity[MOVABLE]) return;
  if (portal[POPUP]) closePopup(world, entity, portal);
  // A shared portal can have multiple travelers with different destinations.
  const anchor = world.metadata.warpPlayer ? entity : portal;
  const discovery = getSequence(world, anchor, "discovery");
  if (discovery) {
    writing(discovery.args).idle = none;
  }

  moveEntity(world, entity, requireComponent(portal, POSITION));
  rerenderEntity(world, entity);
  writing(requireComponent(entity, ORIENTABLE)).facing = undefined;
  const movable = entity[MOVABLE] as Movable;
  writing(movable);
  movable.orientations = [];
  delete movable.pendingOrientation;
  delete movable.momentum;
  world.removeComponentFromEntity(entity as TypedEntity<"MOVABLE">, MOVABLE);
  if (!world.metadata.warpPlayer) world.addComponentToEntity(portal, VIEWABLE, { active: true, priority: 90 });
  world.metadata.setLoading?.(line);
  const tooltip = requireComponent(anchor, TOOLTIP);
  if (world.metadata.warpPlayer) {
    disposeSequence(world, anchor, "dialog");
    writing(tooltip);
    delete tooltip.lastTooltip;
    tooltip.nextDialog = 0;
  }
  writing(tooltip);
  tooltip.dialogs = [line];
  tooltip.changed = true;
  tooltip.override = "visible";

  replaceSequence<"vision", VisionSequence>(
    world,
    entity,
    "vision",
    "changeRadius",
    { light: portalLight, fast: false }
  );
  createSequence<"portal", PortalSequence>(world, anchor, "portal", "enterPortal", {
    traveler: world.getEntityId(entity),
    movable,
    destination,
  });
};

export const initiateLoad = (
  world: World,
  portal: TypedEntity<"POPUP">,
  entity: TypedEntity<"PLAYER">,
  saveId: string
) => {
  const saved = getSaveSummaries().find((save) => save.id === saveId);
  enterPortal(
    world,
    portal,
    entity,
    { saveId },
    worldLoading((saved && levelConfig[saved.level]?.name) ?? "save")
  );
};

export const initiateWarp = (world: World, portal: TypedEntity, entity: TypedEntity<"PLAYER">) => {
  const warp = world.assertComponents(portal, [POPUP]);
  const levelName = getSelectedLevel(world, warp);
  if (!levelName) return;

  const styleIndex = warp[POPUP].tabs.indexOf("style");
  const pickedClass = getPickedClass(warp, entity);
  const classUpdated = pickedClass !== undefined;
  const styleUpdated = styleIndex !== -1;
  const spawn = requireComponent(entity, SPAWNABLE);
  const selectedClass = pickedClass ?? spawn.classKey;
  const selectedStyle = styleUpdated
    ? hairColors[warp[POPUP].selections[styleIndex][0] ?? 0].color
    : spawn.hairColor;

  enterPortal(
    world,
    warp,
    entity,
    {
      level: levelName,
      classKey: classUpdated ? selectedClass : undefined,
      hairColor: styleUpdated ? selectedStyle : undefined,
    },
    worldLoading(levelConfig[levelName].name)
  );
};

export const unlockDoor = (world: World, entity: TypedEntity<"POSITION">, lockable: TypedEntity<"LOCKABLE" | "POSITION">) => {
  // open doors without locks
  if (lockable[LOCKABLE].material === "wood") {
    openDoor(world, lockable);
    play(world, lockable, "door", { actor: entity });
    return;
  }

  // consume one key
  const keyEntity = getUnlockKey(world, entity, lockable);
  if (!keyEntity) return;
  spendItem(world, entity, { ...keyEntity[ITEM], amount: 1 });

  // start animation
  createSequence<"unlock", UnlockSequence>(
    world,
    lockable,
    "unlock",
    "doorUnlock",
    {
      origin: entity[POSITION],
      item: requireComponent(keyEntity, ITEM),
    }
  );

  noteEffect(world, "presentation", world.getEntityId(lockable), lockable.POSITION);
  rerenderEntity(world, lockable);
};

export const openDoor = (world: World, entity: TypedEntity) => {
  const lock = requireComponent(entity, LOCKABLE);
  writing(lock).locked = false;
  if (entity.POSITION) noteEffect(world, "presentation", world.getEntityId(entity), entity.POSITION);
  if (entity[IDENTIFIABLE]?.name === "glacier_port") {
    if (world.metadata.warpPlayer) {
      for (const player of world.getEntities([PLAYER]))
        checkUnlocks(world, undefined, player);
    } else checkUnlocks(world);
  }
  writing(entity);
  entity[SPRITE] = spriteRef(lock.sprite || none);
  if (lock.type === "gate" && entity.SHADOWABLE) entity.SHADOWABLE = groundShadow;

  if (entity[LIGHT]) {
    if (requireComponent(entity, LOCKABLE).sprite) {
      writing(entity[LIGHT]).orientation = "left";
    } else {
      writing(entity[LIGHT]).darkness = 0;
    }
  }

  if (entity[ENTERABLE]) {
    writing(entity[ENTERABLE]).orientation = "down";
    const lock = requireComponent(entity, LOCKABLE);
    writing(entity[ENTERABLE]).sprite = getItemSprite({
      materialized: lock.type,
      material: lock.material,
      element: lock.element,
    });
  }

  if (entity[TOOLTIP]) {
    writing(entity[TOOLTIP]).override = "hidden";
  }

  if (entity[ATTACKABLE] && entity[STATS]) {
    world.removeComponentFromEntity(
      entity as TypedEntity<"ATTACKABLE">,
      ATTACKABLE
    );
    world.removeComponentFromEntity(entity as TypedEntity<"STATS">, STATS);
  }

  invalidateOcclusion(world);
  rerenderEntity(world, entity);
  updateWalkable(world, requireComponent(entity, POSITION));
};

export const lockDoor = (world: World, entity: TypedEntity) => {
  const lock = requireComponent(entity, LOCKABLE);
  writing(lock).locked = true;
  writing(entity);
  entity[SPRITE] = spriteRef(
    getItemSprite(
      {
        materialized: lock.type,
        material: lock.material,
        element: lock.element,
      },
      "resource"
    )
  );
  if (entity[ENTERABLE]) {
    writing(entity[ENTERABLE]).sprite = resolveSprite(entity[SPRITE]);
    writing(entity[ENTERABLE]).orientation = undefined;
  }
  writing(requireComponent(entity, LIGHT)).orientation = undefined;
  writing(requireComponent(entity, TOOLTIP)).override = undefined;
  invalidateOcclusion(world);
  rerenderEntity(world, entity);
  updateWalkable(world, requireComponent(entity, POSITION));
};

export const removeFromInventory = (
  world: World,
  entity: TypedEntity,
  item: TypedEntity
) => {
  const itemId = world.getEntityId(item);
  const entityInventory = requireComponent(entity, INVENTORY);
  const itemIndex = entityInventory.items.indexOf(itemId);

  if (itemIndex === -1) {
    console.error(
      Date.now(),
      "Unable to remove item from inventory",
      item,
      entity
    );
    return;
  }

  if (hasComponent(entity, EQUIPPABLE)) {
    for (const slot of slots) {
      const equipmentSlot = slot === "accessory" ? requireComponent(item, ITEM).accessory : slot;
      if (equipmentSlot && requireComponent(item, ITEM)[slot] && entity[EQUIPPABLE][equipmentSlot] === itemId) {
        writing(entity[EQUIPPABLE])[equipmentSlot] = undefined;
      }
    }
  }

  updateInventorySelections(world, entity, itemIndex);
  writing(entityInventory.items).splice(itemIndex, 1);

  writing(requireComponent(item, ITEM)).carrier = undefined;

  if (world.getEntityId(entity)) {
    rerenderEntity(world, entity);
  }
};

export const tradeMessage = (item: Omit<Item, "bound" | "carrier">) => ({
  line: createText(
    `${item.amount}x ${getItemSprite(item).name}`,
    colors.silver,
    colors.black
  ),
  orientation: "up" as const,
  fast: false,
  delay: 0,
});

const receiveItem = (
  world: World,
  entity: TypedEntity<"INVENTORY">,
  item: Omit<Item, "bound" | "carrier">,
  position: Position,
  instant = false
) => {
  if (item.stat === "xp" && !item.material) {
    const xp = createItemAsDrop(world, copy(position), entities.createItem, {
      [ITEM]: { ...item, bound: false },
      [SPRITE]: none,
    });
    if (world.metadata.warpPlayer) {
      // Credit the reward immediately, even if the player leaves
      // before the dots reach them. No other player can collect it again.
      grantInventoryItem(world, entity, item);
      const drop = world.assertByIdAndComponents(xp[ITEM].carrier, ["LOOTABLE", HOOKABLE]);
      writing(drop.LOOTABLE).offering = { owner: world.getEntityId(entity) };
      world.removeComponentFromEntity(drop, HOOKABLE);
    }
    return;
  }

  const itemData = {
    [ITEM]: { ...item, bound: false, carrier: world.getEntityId(entity) },
    [RENDERABLE]: { generation: 1 },
    [SPRITE]: getItemBaseSprite(item),
  };
  const itemEntity = item.weapon
    ? entities.createSword(world, {
        ...itemData,
        [SEQUENCABLE]: { states: {} },
        [ORIENTABLE]: {},
      })
    : item.accessory === "compass"
    ? entities.createCompass(world, {
        ...itemData,
        [ORIENTABLE]: {},
        [SEQUENCABLE]: { states: {} },
        [TRACKABLE]: {},
      })
    : slots.some(slot => item[slot])
    ? entities.createItem(world, itemData)
    : itemData;

  addToInventory(world, entity, itemEntity, item.amount);
  if (item.stat && !item.material) return;

  const delay = queueMessage(world, entity, tradeMessage(item));
  play(world, undefined, "pickup", {
    actor: entity,
    ...pickupOptions[(item.stackable || item.consume)!],
    delay: instant ? 0 : delay,
  });
};

export const performTrade = (
  world: World,
  entity: TypedEntity<"INVENTORY">,
  shop: TypedEntity<"POPUP" | "POSITION">
) => {
  const deal = getDeal(world, entity, shop);

  if (!deal || deal.stock <= 0) return;

  for (const priceItem of deal.prices) {
    spendItem(world, entity, priceItem);
  }

  const tab = getTab(world, shop);
  receiveItem(world, entity, deal.item, shop[POSITION], tab === "buy" || tab === "sell");

  // reduce stock
  const source = world.getEntityById(shop.POPUP.source);
  if (source?.NPC?.type === "guide" && deal.item.consume === "key" && entity.PLAYER)
    writing((writing(entity.PLAYER).completedQuests ??= {})).guideKey = true;
  writing(deal).stock -= 1;
  if (Number.isFinite(deal.stock) && source?.POPUP?.deals.includes(deal)) {
    // Shared stock changes without changing the offer or resetting cursors.
    noteEffect(world, "presentation", world.getEntityId(source), shop.POSITION);
    rerenderEntity(world, source);
    for (const id of Object.values(source.POPUP.viewers || {})) {
      const reader = world.getEntityById(id);
      if (reader !== shop && reader?.POPUP?.active) rerenderEntity(world, reader);
    }
  }

  // remove from storage
  const carrierEntity = world.getEntityByIdAndComponents(deal.carrier, [
    INVENTORY,
  ]);
  if (carrierEntity) {
    spendItem(world, carrierEntity, deal.item);
  }

  rerenderEntity(world, shop);
};

export const spendItem = (
  world: World,
  entity: TypedEntity,
  item: Omit<Item, "bound" | "carrier">,
  selected?: TypedEntity
) => {
  if (item.stat && !item.material && !selected) {
    if (!entity[STATS] || entity[STATS][item.stat] < item.amount) {
      console.warn("Unable to spend stat", item, "for entity", entity, "!");
      throw Error("Unable to spend stat!");
    }
    writing(entity[STATS])[item.stat] -= item.amount;
    rerenderEntity(world, entity);
    return;
  }

  const inventoryItems =
    (entity[INVENTORY] as Inventory)?.items.map((itemId) =>
      world.assertByIdAndComponents(itemId, [ITEM])
    ) || [];
  const itemEntity = selected ?? inventoryItems.findLast((itemEntity) =>
    matchesItem(world, item, itemEntity[ITEM])
  );

  if (!itemEntity || requireComponent(itemEntity, ITEM).amount < item.amount) {
    console.warn("Unable to spend item", item, "for entity", entity, "!");
    throw Error("Unable to spend item!");
  }

  if (requireComponent(itemEntity, ITEM).amount === item.amount) {
    removeFromInventory(world, entity, itemEntity);
    disposeEntity(world, itemEntity);
  } else {
    writing(requireComponent(itemEntity, ITEM)).amount -= item.amount;
    rerenderEntity(world, entity);
  }
};

export const performPlot = (
  world: World,
  entity: TypedEntity,
  construction: Construction,
  position: Position,
  variant: number
) => {
  // remove parts from inventory
  for (const priceItem of construction.parts) {
    spendItem(world, entity, priceItem);
  }

  const plotEntity = placePlot(world, construction, position, variant);
  play(world, plotEntity, "build", { actor: entity, notes: 4, spacing: 70 });
};

export const placePlot = (
  world: World, construction: Construction, position: Position, variant = 0
) => {
  const constructionVariant = construction.variants[variant];

  const { harvestable } = getHarvestConfig("plot");

  const plotEntity = entities.createPlot(world, {
    [BUILDABLE]: { cell: constructionVariant.cell },
    [DROPPABLE]: { decayed: false },
    [FOG]: { visibility: "hidden", type: "object" },
    [HARVESTABLE]: harvestable,
    [INVENTORY]: { items: [] },
    [POSITION]: position,
    [RENDERABLE]: { generation: 0 },
    [SEQUENCABLE]: { states: {} },
    [STATS]: { ...emptyUnitStats, maxHp: construction.effort + 1, hp: 1 },
    [SPRITE]: plot,
  });
  registerEntity(world, plotEntity);

  populateInventory(world, plotEntity, construction.parts);
  return plotEntity;
};

export const getSelectedConstruction = (world: World, entity: TypedEntity) => {
  const useEntity = assertPlayerInterface(world, entity, "use", [POPUP]);
  const buildIndex = useEntity[POPUP].tabs.indexOf("build");
  const verticalIndex = useEntity[POPUP].verticalIndezes[buildIndex];
  return verticalIndex === 0
    ? undefined
    : buildConstructions[verticalIndex - 1];
};

const conditionConfig: Record<
  ConditionType,
  {
    sequence: SequenceState<{}>["name"];
    modifier?: "range" | "duration";
    stat?: keyof ItemStats;
  }
> = {
  zap: { sequence: "zapCondition", stat: "range", modifier: "duration" },
  block: { sequence: "blockCondition", stat: "absorb", modifier: "duration" },
  axe: { sequence: "toolCondition", stat: "logging" },
  shovel: { sequence: "shovelCondition", stat: "farming" },
  pickaxe: { sequence: "toolCondition", stat: "mining" },
  hook: { sequence: "hookCondition", stat: "fishing", modifier: "range" },
  hammer: { sequence: "toolCondition", stat: "build" },
  build: { sequence: "buildCondition", stat: "build" },
};

export const getConditionAmount = (type: ConditionType, stats: ItemStats, amount: number) => {
  const stat = conditionConfig[type].stat;
  return stat ? stats[stat] : amount;
};

export const applyCondition = (
  world: World,
  entity: TypedEntity,
  item: TypedEntity,
  type: ConditionType,
  material: Material,
  modifier: number,
  amount: number
) => {
  const generation = world.metadata.gameEntity[RENDERABLE].generation;
  writing((entity[CONDITIONABLE] as Conditionable))[type] = {
    modifier,
    item: world.getEntityId(item),
    generation,
    amount,
  };

  replaceSequence<"condition", ConditionSequence>(
    world,
    entity,
    "condition",
    conditionConfig[type].sequence,
    {
      modifier,
      material,
    }
  );
};

export const resetConditionables = (
  world: World,
  entity: TypedEntity,
  all = false
) => {
  if (all) {
    stowHook(world, entity);
    writing(entity);
    entity[CONDITIONABLE] = {};
  } else {
    const conditions = requireComponent(entity, CONDITIONABLE);
    delete writing(conditions).axe;
    delete writing(conditions).pickaxe;
  }
  rerenderEntity(world, entity);
};

export const castConditionable = (
  world: World,
  entity: TypedEntity,
  item: TypedEntity<"ITEM">,
  amount = 1
) => {
  let condition = (item[ITEM].skill || item[ITEM].tool) as ConditionType;
  const material = item[ITEM].material;
  const entityId = world.getEntityId(entity);

  if (
    !material ||
    (condition !== "zap" &&
      condition !== "block" &&
      condition !== "axe" &&
      condition !== "pickaxe" &&
      condition !== "hook" &&
      condition !== "hammer")
  )
    return false;

  // unequip tools if active
  const hookCondition = (entity[CONDITIONABLE] as Conditionable).hook;
  if (condition === "axe" && requireComponent(entity, CONDITIONABLE).axe) {
    delete writing(requireComponent(entity, CONDITIONABLE)).axe;
    play(world, entity, "tool", { variant: 2 });
    return true;
  } else if (condition === "pickaxe" && requireComponent(entity, CONDITIONABLE).pickaxe) {
    delete writing(requireComponent(entity, CONDITIONABLE)).pickaxe;
    play(world, entity, "tool", { variant: 2 });
    return true;
  } else if (condition === "hammer") {
    const conditions = requireComponent(entity, CONDITIONABLE);
    if (conditions.hammer) {
      delete writing(requireComponent(entity, CONDITIONABLE)).hammer;
      play(world, entity, "tool", { variant: 2 });
      return true;
    } else if (conditions.build) {
      delete writing(requireComponent(entity, CONDITIONABLE)).build;
    } else {
      const construction = getSelectedConstruction(world, entity);
      condition = construction ? "build" : "hammer";
    }
  } else if (condition === "hook" && hookCondition) {
    const hookSequence = getSequence(world, entity, "condition");
    if (
      hookSequence &&
      hookCondition.amount === hookCondition.modifier &&
      hookCondition.orientation
    ) {
      // catch wire
      writing(hookSequence.args).modifier = 0;
      writing(hookCondition).generation = hookSequence.elapsed;

      // catch entity
      const baitEntity = world
        .getEntities([BAITABLE, POSITION])
        .find((entity) => entity[BAITABLE].caster === entityId);

      const hookable = baitEntity && getHookable(world, baitEntity[POSITION]);
      if (hookable) {
        // ensure target is movable
        if (!hasComponent(hookable, MOVABLE)) {
          world.addComponentToEntity(hookable, MOVABLE, {
            orientations: [],
            reference: world.getEntityId(world.metadata.gameEntity),
            spring: {
              duration: hookSpeed,
            },
            lastInteraction: 0,
            flying: false,
            swimming: false,
          });
        }

        writing(hookable[HOOKABLE]).hooked = undefined;
        writing(hookable[HOOKABLE]).catching = entityId;
        writing(hookable[HOOKABLE]).escaping = false;
        play(world, hookable, "fish", { actor: entity, variant: 6 });
      }
    } else {
      stowHook(world, entity);
      play(world, entity, "tool", { variant: 2 });
    }

    return true;
  }

  const itemStats = getItemStats(item[ITEM]);

  // consume charges for active skills
  if (condition === "zap" || condition === "block") {
    spendItem(world, entity, { stackable: "charge", amount: 1 });
  } else if (condition === "hook") {
    spendItem(world, entity, { stackable: "worm", amount: 1 });
    // Choose a cast direction after readying the hook.
    const movable = requireComponent(entity, MOVABLE);
    writing(movable);
    movable.orientations = [];
    delete movable.pendingOrientation;
  }

  const modifierStat = conditionConfig[condition].modifier;
  applyCondition(
    world,
    entity,
    item,
    condition,
    material,
    modifierStat ? itemStats[modifierStat] : 0,
    getConditionAmount(condition, itemStats, amount)
  );

  if (condition === "zap") {
    play(world, entity, "zap", { variant: 1 });
  } else if (condition === "block") {
    play(world, entity, "block", { variant: 1 });
  } else {
    play(world, entity, "tool", { variant: 1 });
  }
  return true;
};

export const digShovel = (
  world: World,
  entity: TypedEntity,
  tool: TypedEntity<"ITEM">
) => {
  const toolStats = getEquipmentStats(tool[ITEM], entity[NPC]?.type);
  applyCondition(
    world,
    entity,
    tool,
    "shovel",
    tool[ITEM].material!,
    0,
    toolStats.farming
  );
};

export const canSeed = (world: World, entity: TypedEntity, plant: TypedEntity) =>
  plant[FARMABLE]?.watered;

export const completeQuest = (world: World, entity: TypedEntity<"INVENTORY">, owner: TypedEntity) => {
  const target = world.assertComponents(owner, [POPUP, POSITION]);
  const popup = target[POPUP];
  const choiceIndex = getTabSelections(world, target)[1];
  if (world.metadata.warpPlayer && popup.questId &&
      (!isQuestCompleted(world, entity, target) ||
       (popup.choices.length && !popup.choices[choiceIndex]) ||
       !claimQuest(world, entity, popup))) return;

  // apply selected choice
  const choice = popup.choices[choiceIndex];
  if (choice) {
    receiveItem(world, entity, choice, target[POSITION]);
  }

  popup.deals.forEach((_, index) => {
    setVerticalIndex(world, target, index);
    performTrade(world, entity, target);
  });
  setVerticalIndex(world, target, 0);

  writing(popup);
  popup.lines = [
    centerLayer(
      [
        ...repeat(
          [],
          Math.floor(
            (frameHeight - 2 - popup.deals.length - 4 - (choice ? 1 : 0)) / 2
          )
        ),
        createText("Quest complete!"),
        [],
        ...pixelFrame(
          rewardWidth,
          popup.deals.length + 2 + (choice ? 1 : 0),
          colors.lime,
          "solid",
          [
            ...(choice ? [choice] : []),
            ...popup.deals.map((deal) => deal.item),
          ].map((item) => {
            const text = createItemText(item);
            return strikethrough([
              ...text,
              ...repeat(none, rewardWidth - text.length - 2),
            ]);
          }),
          createText("Reward", colors.lime)
        ),
      ],
      frameWidth - 2
    ),
  ];
  popup.deals = [];
  popup.choices = [];
  delete popup.builds;
  popup.targets = [];
  popup.focuses = [];
};

export const castSpell = (
  world: World,
  entity: TypedEntity<"POSITION">,
  item: TypedEntity<"ITEM">,
  orientation?: Orientation,
  { origin = entity[POSITION], silent = false, volume }: { origin?: Position; silent?: boolean; volume?: number } = {}
) => {
  // use overriden damage values for NPCs and mobs
  const castableEntity =
    (entity[FRAGMENT] &&
      world.getEntityByIdAndComponents(entity[FRAGMENT].structure, [
        BELONGABLE,
        STATS,
        INVENTORY,
      ])) ||
    (entity as TypedEntity<"BELONGABLE">);

  const spellStats = getAbilityStats(item[ITEM], castableEntity[NPC]?.type);
  const targetOrientation = orientation || entity[ORIENTABLE]?.facing || "up";

  const spellEntity = entities.createSpell(world, {
    [BELONGABLE]: { faction: castableEntity[BELONGABLE].faction },
    [CASTABLE]: {
      ...getEmptyCastable(world, castableEntity),
      ...spellStats,
      ...(item[ITEM].element3 === "fire" && item[ITEM].weapon
        ? { burn: 0, burstBurn: spellStats.burn } : {}),
      ...(silent ? { silent: true } : {}),
    },
    [ORIENTABLE]: { facing: targetOrientation },
    [POSITION]: copy(origin),
    [RENDERABLE]: { generation: 0 },
    [SEQUENCABLE]: { states: {} },
    [SPRITE]: none,
  });

  if (item[ITEM].spell === "beam") {
    createSequence<"spell", SpellSequence>(
      world,
      spellEntity,
      "spell",
      "castBeam1",
      {
        memory: { heard: play(world, spellEntity, "beam", { actor: entity, variant: 3 }) },
        progress: 0,
        range: spellStats.range,
        duration: spellStats.duration,
        areas: [],
        material: item[ITEM].material,
        element: item[ITEM].element,
      }
    );
  } else if (item[ITEM].spell === "bolt" || item[ITEM].skill === "wand") {
    // ensure wand proccing only once like melee weapons
    if (item[ITEM].skill === "wand") {
      writing(spellEntity[CASTABLE]).cascade = world.getEntityId(entity);
    }

    createSequence<"aura", AuraSequence>(
      world,
      spellEntity,
      "aura",
      "castBolt1",
      {
        progress: 0,
        range: spellStats.range,
        duration: spellStats.duration,
        delay: spellStats.delay,
        areas: [],
        material: item[ITEM].material,
        element: item[ITEM].element,
      }
    );
    withSoundCause(spellEntity, "bolt", () => play(world, entity, "bolt"));
  } else if (item[ITEM].spell === "blast") {
    createSequence<"spell", SpellSequence>(
      world,
      spellEntity,
      "spell",
      "castBlast",
      {
        memory: { speed: castableEntity[NPC]?.type === "giantBoss" ? 2 : 1 },
        progress: 0,
        range: spellStats.range,
        duration: spellStats.duration,
        areas: [],
        material: item[ITEM].material,
        element: item[ITEM].element,
      }
    );
    play(world, entity, "blast");
  } else if (item[ITEM].spell === "trap") {
    createSequence<"aura", AuraSequence>(
      world,
      spellEntity,
      "aura",
      "trapAura",
      {
        progress: 0,
        range: spellStats.range,
        duration: spellStats.duration,
        delay: spellStats.delay,
        areas: [],
        material: item[ITEM].material,
        element: item[ITEM].element,
      }
    );
    registerEntity(world, spellEntity);
    play(world, entity, "trap", { notes: 8, spacing: 70 });
  } else if (item[ITEM].spell === "dash") {
    createSequence<"spell", SpellSequence>(
      world,
      spellEntity,
      "spell",
      "castDash",
      {
        progress: 0,
        range: spellStats.range,
        duration: spellStats.duration,
        areas: [],
        material: item[ITEM].material,
        element: item[ITEM].element,
      }
    );
  } else if (item[ITEM].spell === "wave") {
    createSequence<"spell", SpellSequence>(
      world,
      spellEntity,
      "spell",
      "castWave1",
      {
        memory: {
          innerRadius: 0,
          elemental: castableEntity[NPC]?.type === "wormBoss",
          double:
            castableEntity[NPC]?.type === "wormBoss" &&
            item[ITEM].material === "gold",
        },
        progress: 0,
        range: spellStats.range,
        duration: spellStats.duration,
        areas: [],
        material: item[ITEM].material,
        element: item[ITEM].element,
      }
    );
    if (!silent) play(world, origin === entity[POSITION] ? entity : spellEntity, "wave", {
      ...(volume === undefined ? {} : { volume }),
      intensity:
        castableEntity[NPC]?.type === "wormBoss" || castableEntity[NPC]?.type === "giantBoss"
          ? Math.min(spellStats.duration / 7, 1.25)
          : spellStats.duration / 7,
    });
  }

  if (
    castableEntity[STATS] &&
    !isEnemy(world, castableEntity) &&
    item[ITEM].skill !== "wand"
  ) {
    writing(castableEntity[STATS]).mp -= 1;
    rerenderEntity(world, castableEntity);
  }
  if (entity.NPC) noteEffect(world, "launch", world.getEntityId(spellEntity), origin);
  return spellEntity;
};

export const castSkill = (world: World, entity: TypedEntity, skill: TypedEntity<"ITEM">) => {
  if (skill[ITEM].skill === "bow") {
    return shootArrow(world, entity, skill);
  } else if (skill[ITEM].skill === "spear") {
    return triggerSpear(world, entity, skill, entity[ORIENTABLE]?.facing);
  } else if (skill[ITEM].skill === "wand") {
    return castSpell(
      world,
      entity as TypedEntity<"POSITION">,
      skill as TypedEntity<"ITEM">
    );
  } else if (skill[ITEM].skill === "slash") {
    return chargeSlash(world, entity, skill);
  } else if (skill[ITEM].skill === "totem") {
    return summonTotem(world, entity, skill);
  }
};

export const usesMovementTurn = (kind?: string) =>
  !!kind && ["spell", "skill", "interact", "inspect", "equip", "use", "map", "gear", "stats"].includes(kind);

export default function setupTrigger(world: World) {
  let referenceGenerations = -1;
  const entityReferences: Record<string, number> = {};

  const onUpdate = (delta: number) => {
    const size = world.metadata.gameEntity[LEVEL].size;
    const generation = world
      .getEntities([RENDERABLE, REFERENCE])
      .reduce((total, entity) => entity[RENDERABLE].generation + total, 0);

    if (referenceGenerations === generation || world.metadata.initial) return;

    referenceGenerations = generation;

    const actionable = world.getEntities([
      ACTIONABLE,
      MOVABLE,
      POSITION,
      RENDERABLE,
    ]);
    for (const entity of orderNativeAttempts(world, actionable, "action")) {
      const entityId = world.getEntityId(entity);
      const entityReference = world.assertByIdAndComponents(
        entity[MOVABLE].reference,
        [RENDERABLE]
      )[RENDERABLE].generation;

      // skip if reference frame is unchanged
      if (entityReferences[entityId] === entityReference) continue;

      entityReferences[entityId] = entityReference;

      const triggered = entity[PLAYER]?.actionTriggered;
      const takesTurn = entity[ACTIONABLE].spellTriggered ||
        entity[ACTIONABLE].skillTriggered ||
        entity[ACTIONABLE].interactTriggered ||
        usesMovementTurn(triggered);
      if (
        entity[MOVABLE].lastInteraction === entityReference ||
        (!isActionable(world, entity) && !isDead(world, entity)) ||
        (!takesTurn && triggered !== "content" && triggered !== "chat")
      )
        continue;

      if (takesTurn) {
        writing(entity[MOVABLE]).lastInteraction = entityReference;
      }

      // prevent sliding away while in popup
      const mount = world.getEntityByIdAndComponents(entity[PLAYER]?.mount, [
        MOUNTABLE,
        MOVABLE,
      ]);
      if (isMounting(world, entity) && mount) {
        stopVessel(world, mount);
      }

      // remove dangling actions
      const spawnEntity = world.getEntityById(entity[ACTIONABLE].spawn);
      if (
        (entity[ACTIONABLE].spellTriggered ||
          entity[ACTIONABLE].skillTriggered ||
          entity[ACTIONABLE].interactTriggered) &&
        !isInteractable(world, entity) &&
        !(
          entity[ACTIONABLE].interactTriggered &&
          spawnEntity &&
          isDead(world, entity)
        )
      ) {
        writing(entity[ACTIONABLE]).spellTriggered = false;
        writing(entity[ACTIONABLE]).skillTriggered = false;
        writing(entity[ACTIONABLE]).interactTriggered = false;
        continue;
      }

      if (entity[ORIENTABLE]) {
        writing(requireComponent(entity, ORIENTABLE)).facing =
          entity[MOVABLE].orientations[0] ||
          entity[MOVABLE].pendingOrientation ||
          entity[ORIENTABLE].facing;
      }

      const unlockEntity = world.getEntityByIdAndComponents(
        entity[ACTIONABLE].unlock,
        [LOCKABLE, POSITION]
      );
      const plantEntity = world.getEntityByIdAndComponents(
        entity[ACTIONABLE].plant,
        [FARMABLE, POSITION]
      );
      const mountEntity = world.getEntityByIdAndComponents(
        entity[ACTIONABLE].mount,
        [MOUNTABLE, POSITION]
      );
      const popupEntity = world.getEntityById(entity[ACTIONABLE].popup);
      const spellEntity = world.getEntityByIdAndComponents(
        entity[ACTIONABLE].spell,
        [ITEM]
      );
      const skillEntity = world.getEntityByIdAndComponents(
        entity[ACTIONABLE].skill,
        [ITEM]
      );
      const toolEntity = world.getEntityByIdAndComponents(
        entity[ACTIONABLE].tool,
        [ITEM]
      );

      if (entity[ACTIONABLE].skillTriggered) {
        writing(entity[ACTIONABLE]).toolEquipped = getSkillSlot(entity) === "tool";
      }

      const currentPopup = world.getEntityByIdAndComponents(
        entity[PLAYER]?.popup,
        [POPUP]
      );
      const useEntity = assertPlayerInterface(world, entity, "use", [
        POPUP,
        VIEWABLE,
      ]);

      if (entity[PLAYER]?.actionTriggered === "content" && currentPopup === useEntity) {
        const player = entity[PLAYER];
        if (getTab(world, useEntity) !== "use" || getTabSelections(world, useEntity).length === 2)
          continue;
        const action = quickMenuAction(world, entity, player.contentTriggered, player.offsetTriggered);
        if (!action) continue;
        writing(player);
        player.actionTriggered = action.kind;
        player.contentTriggered = action.kind === "use" ? action.index : undefined;
        player.offsetTriggered = undefined;
        writing(entity[MOVABLE]).lastInteraction = entityReference;
      } else if (
        entity[PLAYER] &&
        entity[ACTIONABLE].skillTriggered &&
        toolEntity &&
        entity[ACTIONABLE].toolEquipped &&
        toolEntity[ITEM].tool === "hammer" &&
        !entity[CONDITIONABLE]?.hammer &&
        !entity[CONDITIONABLE]?.build
      ) {
        // trigger hammer dialog
        writing(entity[PLAYER]).actionTriggered = "build";
        writing(entity[ACTIONABLE]).skillTriggered = false;
      }

      if (
        entity[PLAYER]?.actionTriggered === "inspect" ||
        entity[PLAYER]?.actionTriggered === "map" ||
        entity[PLAYER]?.actionTriggered === "equip" ||
        entity[PLAYER]?.actionTriggered === "gear" ||
        entity[PLAYER]?.actionTriggered === "stats" ||
        entity[PLAYER]?.actionTriggered === "chat" ||
        entity[PLAYER]?.actionTriggered === "build" ||
        entity[PLAYER]?.actionTriggered === "use"
      ) {
        const targetTab = entity[PLAYER].actionTriggered;
        const contentIndex = entity[PLAYER].contentTriggered;
        const offsetIndex = entity[PLAYER].offsetTriggered;
        const tabIndex = entity[PLAYER].tabTriggered;

        writing(entity[PLAYER]).actionTriggered = undefined;
        writing(entity[PLAYER]).contentTriggered = undefined;
        writing(entity[PLAYER]).offsetTriggered = undefined;
        writing(entity[PLAYER]).tabTriggered = undefined;

        if (targetTab === "map" && !canOpenMap(world, entity)) {
          continue;
        } else if (targetTab === "use" && contentIndex !== undefined) {
          // prevent while viewing other popups or editing
          const hotKey = contentIndex;
          const selections = getTabSelections(world, useEntity);
          if (
            (currentPopup && currentPopup !== useEntity) ||
            selections.length === 2
          ) {
            continue;
          }

          // handle edit selections
          if (selections.length === 1) {
            if (!navigateQuickMenu(world, entity, useEntity, { kind: "use", index: hotKey })) {
              // clear previous selection
              delete writing(entity[PLAYER].quickItems)[hotKey];
              rerenderEntity(world, useEntity);
              play(world, undefined, "back", { actor: entity });
            }
            reportNativeVerb(world, entity);
            continue;
          }

          // handle hotkey clicks
          const { item, available: owned, selected } = getQuickSlot(world, entity, hotKey);
          if (!item) continue;
          if (!owned) {
            play(world, undefined, "deny");
            queueMessage(world, entity, {
              line: addBackground(
                [
                  ...createText("No ", colors.silver),
                  ...createItemName(item),
                  ...createText(" left!", colors.silver),
                ],
                colors.black
              ),
              orientation: "up",
              fast: false,
              delay: 0,
            });
            continue;
          }
          if (item.type === "drop") {
            dropBagItem(
              world,
              world.assertComponents(entity, [INVENTORY, POSITION]),
              world.assertComponents(owned, [ITEM, SPRITE])
            );
            play(world, undefined, "back");
          } else {
            const consumption = getItemConsumption(owned);
            if (consumption) {
              consumeItem(world, entity, consumption);
              rerenderEntity(world, useEntity);
              continue;
            } else if (selected) stashItem(world, entity, owned);
            else equipItem(world, entity, owned);
          }
          reportNativeVerb(world, entity);
          rerenderEntity(world, useEntity);
          continue;
        }

        // close any popup but preserve selections
        const currentTab = getTab(world, useEntity);
        const targetIndex = useEntity[POPUP].tabs.indexOf(targetTab);
        const shouldClose =
          currentPopup &&
          (targetTab === currentTab ||
            currentPopup !== useEntity ||
            (targetTab === "use" && currentTab !== "use"));

        if (currentPopup && shouldClose) {
          const selections = currentPopup[POPUP].selections;
          closePopup(world, entity, currentPopup);

          // ensure popup was not removed when closed, or reset index
          if (currentPopup[POPUP]) {
            if (currentPopup === useEntity) {
              writing(currentPopup[POPUP].verticalIndezes)[targetIndex] = 0;
            } else {
              writing(currentPopup[POPUP]).selections = selections;
            }
          }
        }

        const shouldOpen = currentPopup !== useEntity;

        if (currentPopup && !shouldOpen && shouldClose) {
          play(world, undefined, "close", { actor: entity });
        } else if (currentPopup && !shouldOpen) {
          play(world, undefined, "tab", { actor: entity });
        }

        writing(useEntity[POPUP]).horizontalIndex = targetIndex;
        rerenderEntity(world, useEntity);

        if (shouldOpen) {
          const inspectEntity = assertPlayerInterface(
            world,
            entity,
            "inspect",
            []
          );

          // move viewpoints
          const viewables = world.getEntities([VIEWABLE, POSITION]);
          const viewable = selectViewable(
            viewables,
            world,
            entity[PLAYER]?.accountId ? world.getEntityId(entity) : undefined
          )!;
          moveEntity(world, inspectEntity, viewable[POSITION]);
          moveEntity(
            world,
            useEntity,
            add(viewable[POSITION], { x: 0, y: (frameHeight + 1) / 2 })
          );
          openPopup(world, entity, useEntity, true);
        }

        if (targetTab === "chat") {
          // reset history index
          setVerticalIndex(world, useEntity, 0);

          // handle typing command slash
          if (
            contentIndex !== undefined &&
            offsetIndex !== undefined &&
            tabIndex !== undefined
          ) {
            writing(entity[PLAYER]).actionTriggered = "type";
            writing(entity[PLAYER]).contentTriggered = contentIndex;
            writing(entity[PLAYER]).offsetTriggered = offsetIndex;
            writing(entity[PLAYER]).tabTriggered = tabIndex;
            continue;
          }
        }

        if (entity[PLAYER].popup !== undefined || currentPopup)
          reportNativeVerb(world, entity);
        writing(entity[MOVABLE]).lastInteraction = entityReference;
      } else if (entity[ACTIONABLE].interactTriggered) {
        writing(entity[ACTIONABLE]).interactTriggered = false;
        const buildCondition = entity[CONDITIONABLE]?.build;
        const construction = getSelectedConstruction(world, entity);

        if (!getInteraction(world, entity).active && entity[PLAYER]) {
          // skip
        } else if (buildCondition && construction) {
          const orientation = entity[ORIENTABLE]?.facing || "up";
          const target = combine(
            size,
            entity[POSITION],
            orientationPoints[orientation]
          );

          if (!canPlot(world, entity, target)) continue;
          const missingItem = missingFunds(
            world,
            entity,
            getBuildingDeal(construction)
          )[0];
          if (missingItem) {
            if (entity[PLAYER]) play(world, undefined, "deny", { actor: entity });
            queueMessage(world, entity, {
              line: addBackground(
                [
                  ...createText("Need ", colors.silver),
                  ...createItemName(missingItem),
                  ...createText("!", colors.silver),
                ],
                colors.black
              ),
              orientation: "up",
              fast: false,
              delay: 0,
            });
            continue;
          } else {
            performPlot(
              world,
              entity,
              construction,
              target,
              buildCondition.modifier
            );
            reportNativeVerb(world, entity);
          }
          if (entity[PLAYER]) {
            writing(getInteraction(world, entity)).last = world.getEntityId(entity);
          }
        } else if (
          spawnEntity &&
          isRevivable(world, spawnEntity) &&
          canRevive(world, spawnEntity, entity)
        ) {
          reviveEntity(world, spawnEntity, entity);
          reportNativeVerb(world, entity, getSequence(world, spawnEntity, "revive")?.reference);
          if (entity[PLAYER]) {
            writing(getInteraction(world, entity)).last = world.getEntityId(spawnEntity);
          }
        } else if (unlockEntity) {
          if (canUnlock(world, entity, unlockEntity)) {
            unlockDoor(world, entity, unlockEntity);
            if (!unlockEntity[LOCKABLE].locked) reportNativeVerb(world, entity);
            else {
              const animation = getSequence(world, unlockEntity, "unlock");
              if (animation) reportNativeVerb(world, entity, animation.reference);
            }
            if (entity[PLAYER]) {
              writing(getInteraction(world, entity)).last =
                world.getEntityId(unlockEntity);
            }
          } else {
            if (entity[PLAYER]) play(world, undefined, "deny", { actor: entity });
            queueMessage(world, entity, {
              line: addBackground(
                [
                  ...createText("Need ", colors.silver),
                  ...createItemName({
                    consume: "key",
                    material: unlockEntity[LOCKABLE].material,
                    element: unlockEntity[LOCKABLE].element,
                  }),
                  ...createText("!", colors.silver),
                ],
                colors.black
              ),
              orientation:
                signedDistance(
                  entity[POSITION].y,
                  unlockEntity[POSITION].y,
                  size
                ) >= 0
                  ? "up"
                  : "down",
              fast: false,
              delay: 0,
            });
            continue;
          }
        } else if (plantEntity) {
          if (canSeed(world, entity, plantEntity)) {
            const targetIndex = useEntity[POPUP].tabs.indexOf("plant");
            writing(useEntity[POPUP]).horizontalIndex = targetIndex;
            rerenderEntity(world, useEntity);

            const inspectEntity = assertPlayerInterface(
              world,
              entity,
              "inspect",
              []
            );

            // move viewpoints
            const viewables = world.getEntities([VIEWABLE, POSITION]);
            const viewable = selectViewable(
              viewables,
              world,
              entity[PLAYER]?.accountId ? world.getEntityId(entity) : undefined
            )!;
            moveEntity(world, inspectEntity, viewable[POSITION]);
            moveEntity(
              world,
              useEntity,
              add(viewable[POSITION], { x: 0, y: (frameHeight + 1) / 2 })
            );
            openPopup(world, entity, useEntity, true);
            if (entity[PLAYER]?.popup === world.getEntityId(useEntity)) reportNativeVerb(world, entity);
            if (entity[PLAYER]) {
              writing(getInteraction(world, entity)).last =
                world.getEntityId(plantEntity);
            }
          } else {
            if (entity[PLAYER]) play(world, undefined, "deny", { actor: entity });
            queueMessage(world, entity, {
              line: addBackground(
                [
                  ...createText("Need ", colors.silver),
                  ...createItemName({
                    consume: "bucket",
                    material: "iron",
                    element: "water",
                  }),
                  ...createText("!", colors.silver),
                ],
                colors.black
              ),
              orientation: "up",
              fast: false,
              delay: 0,
            });
            continue;
          }
        } else if (mountEntity) {
          mountVessel(world, entity, mountEntity);
          if (entity[PLAYER]?.mount === world.getEntityId(mountEntity)) reportNativeVerb(world, entity);
          if (entity[PLAYER]) {
            writing(getInteraction(world, entity)).last = world.getEntityId(mountEntity);
          }
        } else if (popupEntity && isPopupAvailable(world, popupEntity, entity)) {
          if (openPopup(world, entity, popupEntity) !== false) reportNativeVerb(world, entity);
          if (entity[PLAYER]) {
            writing(getInteraction(world, entity)).last = world.getEntityId(popupEntity);
          }
        }

        if (entity[PLAYER]) {
          writing(getInteraction(world, entity)).active = undefined;
        }
      } else if (entity[ACTIONABLE].spellTriggered) {
        writing(entity[ACTIONABLE]).spellTriggered = false;

        if (spellEntity) {
          const castReady = canCast(world, entity, spellEntity);

          if (
            castReady &&
            castableSpell(
              world,
              entity as TypedEntity<"INVENTORY">,
              spellEntity
            )
          ) {
            const effect = castSpell(world, entity, spellEntity);
            const id = world.getEntityId(effect);
            reportNativeVerb(world, entity, id);
            noteEffect(world, "launch", id, entity[POSITION]);
          } else if (!isInPopup(world, entity)) {
            if (entity[PLAYER]) play(world, undefined, "deny", { actor: entity });
            queueMessage(world, entity, {
              line: addBackground(
                castReady
                  ? [
                      ...createText("Need ", colors.silver),
                      mana,
                      ...createText("MP", colors.blue),
                      ...createText("!", colors.silver),
                    ]
                  : createText("Not ready!", colors.silver),
                colors.black
              ),
              orientation: "up",
              fast: false,
              delay: 0,
            });
            continue;
          }
        }
      } else if (entity[ACTIONABLE].skillTriggered) {
        writing(entity[ACTIONABLE]).skillTriggered = false;

        if (skillEntity && !entity[ACTIONABLE].toolEquipped) {
          if (
            !castableSkill(
              world,
              entity as TypedEntity<"INVENTORY" | "POSITION">,
              skillEntity
            )
          ) {
            if (
              !isInPopup(world, entity) &&
              skillEntity[ITEM].tool !== "axe" &&
              skillEntity[ITEM].tool !== "shovel" &&
              skillEntity[ITEM].tool !== "pickaxe" &&
              !(
                skillEntity[ITEM].skill === "zap" && entity[CONDITIONABLE]?.zap
              ) &&
              !(
                skillEntity[ITEM].skill === "block" &&
                entity[CONDITIONABLE]?.block
              ) &&
              !(
                skillEntity[ITEM].skill === "totem" &&
                getPendingTotem(world, entity)
              )
            ) {
              if (entity[PLAYER]) play(world, undefined, "deny", { actor: entity });
              queueMessage(world, entity, {
                line: addBackground(
                  [
                    ...createText("Need ", colors.silver),
                    ...createItemName(
                      skillEntity[ITEM].skill === "slash" &&
                        !entity[EQUIPPABLE]?.weapon
                        ? {
                            weapon: "sword",
                            material: "wood",
                          }
                        : {
                            stackable:
                              skillEntity[ITEM].skill === "bow"
                                ? "arrow"
                                : "charge",
                          }
                    ),
                    ...createText("!", colors.silver),
                  ],
                  colors.black
                ),
                orientation: "up",
                fast: false,
                delay: 0,
              });
            }
            continue;
          } else if (
            skillEntity[ITEM].skill === "zap" ||
            skillEntity[ITEM].skill === "block"
          ) {
            if (castConditionable(world, entity, skillEntity)) reportNativeVerb(world, entity);
          } else if (skillEntity[ITEM].skill) {
            const effect = castSkill(world, entity, skillEntity);
            if (effect) {
              const id = world.getEntityId(effect);
              reportNativeVerb(world, entity, id);
              noteEffect(world, "launch", id, entity[POSITION]);
            }
          }
        } else if (toolEntity && entity[ACTIONABLE].toolEquipped) {
          if (
            !castableSkill(
              world,
              entity as TypedEntity<"INVENTORY" | "POSITION">,
              toolEntity
            ) &&
            isControllable(world, entity)
          ) {
            if (
              toolEntity[ITEM].tool === "hook" &&
              !entity[CONDITIONABLE]?.hook
            ) {
              if (entity[PLAYER]) play(world, undefined, "deny", { actor: entity });
              queueMessage(world, entity, {
                line: addBackground(
                  [
                    ...createText("Need ", colors.silver),
                    ...createItemName({
                      stackable: "worm",
                    }),
                    ...createText("!", colors.silver),
                  ],
                  colors.black
                ),
                orientation: "up",
                fast: false,
                delay: 0,
              });
            }
            continue;
          }

          if (
            toolEntity[ITEM].tool === "axe" ||
            toolEntity[ITEM].tool === "pickaxe" ||
            toolEntity[ITEM].tool === "hook" ||
            toolEntity[ITEM].tool === "hammer"
          ) {
            if (castConditionable(world, entity, toolEntity)) reportNativeVerb(world, entity);
          } else if (toolEntity[ITEM].tool === "shovel") {
            digShovel(world, entity, toolEntity);
            reportNativeVerb(world, entity);
          }
        }
      }
    }
  };

  return { onUpdate };
}
