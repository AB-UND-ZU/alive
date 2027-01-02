import { writing } from "../changes";
import { disposeEntity } from "./map";
import { reportNativeVerb } from "../nativeOrder";
import { World } from "../ecs";
import { RENDERABLE } from "../components/renderable";
import { Consumable, ITEM, Material, Stackable } from "../components/item";
import { Inventory, INVENTORY } from "../components/inventory";
import { PLAYER, Player } from "../components/player";
import { play } from "../../game/sound";
import { STATS, UnitStats } from "../components/stats";
import { requireComponent, TypedEntity } from "../entities";
import { rerenderEntity } from "./renderer";
import { removeFromInventory } from "./trigger";
import { none } from "../../game/assets/sprites";
import { createSequence, getSequence } from "./sequence";
import { ConsumeSequence, VisionSequence } from "../components/sequencable";
import { MOVABLE } from "../components/movable";
import { entities } from "..";
import { getEntityHaste, updateMovementInterval } from "./movement";
import { NPC } from "../components/npc";
import { POPUP } from "../components/popup";
import { addToInventory } from "./collect";
import { SPRITE } from "../components/sprite";
import { assignQuickItem, getVerticalIndex } from "./popup";
import { LEVEL } from "../components/level";
import { isInside } from "./enter";
import { calculateVision, getEntityVision } from "./visibility";
import { LIGHT } from "../components/light";
import { createItemAsDrop } from "./drop";
import { POSITION } from "../components/position";
import { getEntityEquipmentStats } from "./damage";
import { clamp } from "../../game/math/std";
import { slots } from "../components/equippable";
import { addBackground, createText, getMaxCounter, getStatColor } from "../../game/assets/ui";
import { createItemName, queueMessage } from "../../game/assets/utils";
import { colors } from "../../game/assets/colors";

export const isConsumable = (world: World, entity: TypedEntity) =>
  !!entity[ITEM]?.consume;

export const getConsumables = (world: World, entity: TypedEntity<"INVENTORY">) =>
  (entity[INVENTORY].items || [])
    .map((itemId: number) => world.assertByIdAndComponents(itemId, [ITEM]))
    .filter(
      (consumable: TypedEntity<"ITEM">) =>
        isConsumable(world, consumable) &&
        (!entity[NPC] || consumable[ITEM].bound)
    ) as TypedEntity<"ITEM">[];

export const defaultLight = calculateVision(0);
export const torchLight = calculateVision(3);
export const spawnLight = calculateVision(6);
export const roomLight = calculateVision(23);

export const consumptionConfigs: Partial<
  Record<
    Consumable,
    Partial<
      Record<
        Material,
        Partial<
          Record<
            keyof UnitStats,
            {
              cooldown: number;
              amount: number;
              countable: "hp" | "mp" | "xp";
              buffer: number; // leave a few countables open so the player can still manually restore stats without wasting consumable
            }
          >
        >
      >
    >
  >
> = {
  potion: {
    wood: {
      hp: { cooldown: 5, amount: 2, countable: "hp", buffer: 2 },
      mp: { cooldown: 5, amount: 1, countable: "mp", buffer: 2 },
    },
    iron: {
      hp: { cooldown: 8, amount: 5, countable: "hp", buffer: 2 },
      mp: { cooldown: 8, amount: 2, countable: "mp", buffer: 2 },
    },
    gold: {
      hp: { cooldown: 10, amount: 8, countable: "hp", buffer: 2 },
      mp: { cooldown: 10, amount: 3, countable: "mp", buffer: 2 },
    },
  },
};

export type StackableConsumption = {
  amount: number;
  percentage?: boolean;
  countable: "hp" | "mp" | "xp";
};
export type ItemConsumption = StackableConsumption & {
  item: TypedEntity<"ITEM">;
};

export const stackableConsumptions: Partial<
  Record<Stackable, StackableConsumption>
> = {
  apple: { countable: "hp", amount: 2 },
  shroom: { countable: "mp", amount: 1 },
  banana: { countable: "hp", amount: 5 },
  coconut: { countable: "mp", amount: 2 },
  fruit: { countable: "hp", amount: 5 },
  herb: { countable: "mp", amount: 2 },
  sapling: { countable: "xp", amount: 1 },
  thorn: { countable: "hp", amount: -1 },

  bread: { countable: "hp", amount: 5 },
  egg: { countable: "hp", amount: 5 },
  raw: { countable: "hp", amount: -1 },
  meat: { countable: "hp", amount: 8 },

  salmon: { countable: "hp", amount: 5 },
  pike: { countable: "mp", amount: 2 },
  tuna: { countable: "hp", amount: 8 },
  cod: { countable: "mp", amount: 3 },
  algae: { countable: "xp", amount: 2 },
  eel: { countable: "xp", amount: 4 },

  soup: { countable: "mp", amount: 25, percentage: true },
  curry: { countable: "mp", amount: 20, percentage: true },
  tea: { countable: "mp", amount: 15, percentage: true },
  toast: { countable: "hp", amount: 25, percentage: true },
  juice: { countable: "hp", amount: 20, percentage: true },
  granola: { countable: "hp", amount: 15, percentage: true },
};

export const getConsumption = (
  world: World,
  entity: TypedEntity,
  target: TypedEntity<"POPUP">
) => {
  const bagItems = entity[INVENTORY]
    ? (entity[INVENTORY] as Inventory).items.filter(
        (item) =>
          !slots.some(
            (slot) => world.assertByIdAndComponents(item, [ITEM])[ITEM][slot]
          )
      )
    : [];

  if (bagItems.length === 0 || !target[POPUP]) return;

  const item = world.getEntityByIdAndComponents(
    bagItems[getVerticalIndex(world, target)],
    [ITEM]
  );

  if (!item) return;

  return getItemConsumption(item);
};

const consumptionAmount = (stats: UnitStats, consumption: ItemConsumption) => {
  const stat = consumption.countable;
  const maximum = stats[getMaxCounter(stat) || stat];
  return consumption.percentage
    ? Math.round((maximum * consumption.amount) / 100)
    : consumption.amount;
};

export const isFull = (stats: UnitStats, consumption: ItemConsumption) => {
  const stat = consumption.countable;
  return stat !== "xp" && consumption.amount > 0 && stats[stat] >= stats[getMaxCounter(stat) || stat];
};

export const getItemConsumption = (
  item: TypedEntity<"ITEM">
): ItemConsumption | undefined => {
  const consumption =
    item[ITEM].stackable &&
    stackableConsumptions[item[ITEM].stackable as Stackable];

  return consumption ? { ...consumption, item } : undefined;
};

export const consumeItem = (
  world: World,
  entity: TypedEntity,
  consumption?: ItemConsumption
) => {
  if (!consumption) return false;

  const stat = consumption.countable;
  const stats = requireComponent(entity, STATS);
  if (entity[PLAYER]) {
    if (isFull(stats, consumption)) {
      play(world, undefined, "deny");
      queueMessage(world, entity, {
        line: addBackground(
          [...createItemName({ stat }, getStatColor(stat)), ...createText(" is full!", colors.silver)],
          colors.black
        ),
        orientation: "up",
        fast: false,
        delay: 0,
      });
      return false;
    }
    assignQuickItem(world, entity, consumption.item[ITEM]);
  }

  // remove from inventory
  writing(consumption.item[ITEM]).amount -= 1;

  const consumed = consumption.item[ITEM].amount === 0;
  if (consumed) removeFromInventory(world, entity, consumption.item);

  rerenderEntity(world, entity);

  // add stats
  const amount = consumptionAmount(stats, consumption);
  const itemData = {
    [ITEM]: {
      stat,
      carrier: -1,
      bound: false,
      amount,
    },
    [RENDERABLE]: { generation: 0 },
    [SPRITE]: none,
  };

  // hurt like true damage to shake screen, gains play existing pickup sounds
  if (entity[PLAYER] && amount < 0) {
    writing(entity[PLAYER].receivedStats).true -= amount;
    play(world, entity, "hit", { intensity: -amount, variant: 1 });
  }

  if (stat === "xp") {
    createItemAsDrop(
      world,
      { ...requireComponent(entity, POSITION) },
      entities.createItem,
      itemData,
      false
    );
  } else {
    const countableItem = entities.createItem(world, itemData);
    addToInventory(world, entity, countableItem, itemData[ITEM].amount);
  }

  reportNativeVerb(world, entity);
  return consumed;
};

type EquipmentLimits = Pick<UnitStats, "maxHp" | "maxMp">;

export function rememberEquipmentLimits(
  entity: TypedEntity<"PLAYER">,
  { maxHp, maxMp }: EquipmentLimits
): NonNullable<Player["appliedStats"]> {
  const applied = { maxHp, maxMp };
  writing(entity[PLAYER]).appliedStats = applied;
  return applied;
}

export const restorePlayerConsumption = (
  world: World,
  entity: TypedEntity<"PLAYER" | "STATS">
) => {
  const applied = entity[PLAYER].appliedStats ??
    rememberEquipmentLimits(entity, getEntityEquipmentStats(world, entity));
  writing(applied).visibility =
    getSequence(world, entity, "vision")?.args.light?.visibility ??
    getEntityVision(world, entity).visibility;
  delete applied.haste;
};

export function getEffectiveStatLimit(entity: TypedEntity<"STATS">, stat: "maxHp" | "maxMp") {
  return entity[STATS][stat === "maxHp" ? "maxHpCap" : "maxMpCap"] +
    (entity[PLAYER]?.appliedStats?.[stat] ?? 0);
}

export default function setupConsume(world: World) {
  let worldGeneration = -1;
  if (world.metadata.regional) world.metadata.restoreClocks.push(() => { worldGeneration = world.metadata.gameEntity.RENDERABLE.generation; });
  let worldName = world.metadata.gameEntity[LEVEL]?.name || "";

  // A view can arrive either side of the turn that applies new equipment.
  // Preserve the bonuses already included in its stats across every replay.
  if (!world.metadata.regional)
    for (const entity of world.getEntities([PLAYER, STATS]))
      if (!entity[PLAYER].appliedStats) restorePlayerConsumption(world, entity);

  const onUpdate = (delta: number) => {
    const generation = world.metadata.gameEntity[RENDERABLE].generation;

    if (worldGeneration === generation) return;

    worldGeneration = generation;

    if (worldName !== world.metadata.gameEntity[LEVEL].name) {
      worldName = world.metadata.gameEntity[LEVEL].name;
      for (const entity of world.getEntities([PLAYER, INVENTORY])) {
        delete writing(entity[INVENTORY]).consumeAt;
        const applied = entity[PLAYER].appliedStats;
        if (applied) {
          delete writing(applied).haste;
          delete applied.visibility;
        }
      }
    }

    // process consumable items in inventory
    for (const entity of world.getEntities([INVENTORY, STATS])) {
      // skip if currently consuming or unit
      if (
        entity[PLAYER]?.connected === false ||
        getSequence(world, entity, "consume") ||
        (!entity[PLAYER] && !entity[NPC])
      )
        continue;

      const inventory = entity[INVENTORY];
      const consumptions = [];
      for (const consumable of getConsumables(world, entity)) {
        const consumableId = world.getEntityId(consumable);
        const consumptionConfig =
          consumptionConfigs[consumable[ITEM].consume!]?.[
            consumable[ITEM].material!
          ]?.[consumable[ITEM].stat!];
        const maxCounter =
          consumptionConfig && getMaxCounter(consumptionConfig.countable);

        if (!consumptionConfig || !maxCounter) continue;

        // ensure consumable is needed
        const currentCountable = entity[STATS][consumptionConfig.countable];
        const maxCountable = entity[STATS][maxCounter];
        const nextConsumption = inventory.consumeAt?.[consumableId];

        if (
          currentCountable +
            consumptionConfig.amount +
            consumptionConfig.buffer >
          maxCountable
        ) {
          if (nextConsumption) {
            delete writing(inventory.consumeAt!)[consumableId];
          }
          continue;
        }

        // ensure consumable is not already scheduled
        if (nextConsumption && nextConsumption <= worldGeneration) {
          consumptions.push({
            consumable,
            countable: consumptionConfig.countable,
            amount: consumptionConfig.amount,
            percentage: currentCountable / maxCountable,
          });
        } else if (!nextConsumption) {
          const deadlines = inventory.consumeAt ?? (writing(inventory).consumeAt = {});
          writing(deadlines)[consumableId] =
            worldGeneration + consumptionConfig.cooldown * 3;
        }
      }

      consumptions.sort((left, right) => left.percentage - right.percentage);
      const consumption = consumptions[0];

      if (!consumption) continue;

      const { consume, material, stat } = consumption.consumable[ITEM];
      writing(consumption.consumable[ITEM]).amount -= 1;
      rerenderEntity(world, entity);
      delete writing(inventory).consumeAt;

      if (consumption.consumable[ITEM].amount === 0) {
        removeFromInventory(world, entity, consumption.consumable);
        disposeEntity(world, consumption.consumable);
      }

      createSequence<"consume", ConsumeSequence>(
        world,
        entity,
        "consume",
        "flaskConsume",
        { consume: consume!, material: material!, stat: stat! }
      );
    }

    // process changes in stats
    for (const entity of world.getEntities([PLAYER, STATS, MOVABLE])) {
      if (entity[PLAYER].connected === false) continue;
      const previous = entity[PLAYER].appliedStats;
      const applied = previous ?? rememberEquipmentLimits(entity, { maxHp: 0, maxMp: 0 });
      const haste = getEntityHaste(world, entity);
      const vision = getEntityVision(world, entity);
      const equipmentStats = getEntityEquipmentStats(world, entity);
      if (haste !== applied.haste) {
        updateMovementInterval(world, entity);
        writing(applied).haste = haste;
        rerenderEntity(world, entity);
      }

      if (
        vision.visibility !== applied.visibility &&
        entity[LIGHT] &&
        !isInside(world, entity) &&
        !getSequence(world, entity, "vision")
      ) {
        if (entity[LIGHT].visibility !== vision.visibility) {
          createSequence<"vision", VisionSequence>(
            world,
            entity,
            "vision",
            "changeRadius",
            { fast: false, light: vision }
          );
        }
        writing(applied).visibility = vision.visibility;
        rerenderEntity(world, entity);
      }

      const { maxHp, maxMp } = equipmentStats;
      if (maxHp !== previous?.maxHp) {
        const hpDelta = maxHp - applied.maxHp;
        writing(applied).maxHp = maxHp;
        writing(entity[STATS]).maxHp = clamp(
          entity[STATS].maxHp + hpDelta,
          1,
          entity[STATS].maxHpCap + maxHp
        );
        writing(entity[STATS]).hp = clamp(entity[STATS].hp, 0, entity[STATS].maxHp);
        rerenderEntity(world, entity);
      }

      if (maxMp !== previous?.maxMp) {
        const mpDelta = maxMp - applied.maxMp;
        writing(applied).maxMp = maxMp;
        writing(entity[STATS]).maxMp = clamp(
          entity[STATS].maxMp + mpDelta,
          0,
          entity[STATS].maxMpCap + maxMp
        );
        writing(entity[STATS]).mp = clamp(entity[STATS].mp, 0, entity[STATS].maxMp);
        rerenderEntity(world, entity);
      }
    }
  };

  return { onUpdate };
}
