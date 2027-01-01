import { writing } from "../changes";
import { getEffectiveStatLimit } from "./consume";
import { TAMEABLE } from "../components/tameable";
import { TRACKABLE } from "../components/trackable";
import { bumpEntity } from "../motion";
import { requireComponent, hasComponent, TypedEntity } from "../entities";
import { World } from "../ecs";
import { Position, POSITION } from "../components/position";
import { RENDERABLE } from "../components/renderable";
import { add, clamp } from "../../game/math/std";
import { REFERENCE } from "../components/reference";
import { MOVABLE } from "../components/movable";
import { disposeEntity, getCellEntities, updateWalkable } from "./map";
import {
  ORIENTABLE,
  Orientation,
  orientationPoints,
} from "../components/orientable";
import { LOOTABLE } from "../components/lootable";
import { equipments, EQUIPPABLE, Gear, slots } from "../components/equippable";
import { checkUnlocks } from "../../game/unlocks";
import { INVENTORY } from "../components/inventory";
import { Item, ITEM } from "../components/item";
import { getEntityGeneration, rerenderEntity } from "./renderer";
import { resetConditionables, removeFromInventory, spendItem } from "./trigger";
import { COLLECTABLE } from "../components/collectable";
import { times } from "../../game/assets/sprites";
import { spriteRef } from "../../game/assets/spriteIds";
import { colors } from "../../game/assets/colors";
import { createSequence, getSequence } from "./sequence";
import { CollectSequence, SEQUENCABLE } from "../components/sequencable";
import { MAX_STAT_VALUE, STATS } from "../components/stats";
import { MELEE } from "../components/melee";
import { entities } from "..";
import { SPRITE } from "../components/sprite";
import { PLAYER } from "../components/player";
import { isControllable } from "./freeze";
import {
  createItemName,
  getItemSprite,
  getItemBaseSprite,
  getLootDelay,
  queueMessage,
} from "../../game/assets/utils";
import { pickupOptions, play } from "../../game/sound";
import { IDENTIFIABLE } from "../components/identifiable";
import { setIdentifier } from "../utils";
import {
  addBackground,
  createSpriteButton,
  createText,
  getMaxCounter,
  recolorSprite,
  underline,
} from "../../game/assets/ui";
import { BUMPABLE } from "../components/bumpable";
import { ACTIONABLE } from "../components/actionable";
import { calculateHealing, isNpc } from "./damage";
import { showStatGain } from "./magic";
import { assignQuickItem } from "./popup";
import { getSkillSlot } from "./action";
import { orderNativeAttempts, reportNativeMotion } from "../nativeOrder";

export const isLootable = (world: World, entity: TypedEntity) =>
  hasComponent(entity, LOOTABLE) &&
  !entity[LOOTABLE].offering &&
  hasComponent(entity, INVENTORY) &&
  entity[INVENTORY].items.length > 0;

export const collectedDrop = (world: World, actor: TypedEntity, id?: number) =>
  id !== undefined && !!actor.PLAYER?.questDrops?.[world.metadata.gameEntity.LEVEL.name]?.[id];

export const getLootable = (world: World, position: Position, actor?: TypedEntity) =>
  getCellEntities(world, position).find((entity) =>
    isLootable(world, entity) &&
    (!actor || !collectedDrop(world, actor, world.getEntityId(entity)))
  ) as TypedEntity<"POSITION" | "INVENTORY" | "LOOTABLE"> | undefined;

export const isCollecting = (world: World, entity: TypedEntity) =>
  hasComponent(entity, LOOTABLE) &&
  hasComponent(entity, INVENTORY) &&
  getSequence(world, entity, "collect");

export const getCollecting = (world: World, position: Position) =>
  getCellEntities(world, position).find((entity) =>
    isCollecting(world, entity)
  ) as TypedEntity<"POSITION" | "INVENTORY" | "LOOTABLE"> | undefined;

// Pets carry collected items while the pickup animation is still playing.
export const carriesLoot = (entity: TypedEntity) =>
  !!entity[TAMEABLE] || entity.NPC?.type === "evilPet";

export const getStackable = (world: World, entity: TypedEntity, item: Item) => {
  const stackId = requireComponent(entity, INVENTORY).items.find((itemId: number) => {
    const inventoryItem = world.assertByIdAndComponents(itemId, [ITEM]);
    return (
      (!carriesLoot(entity) || !inventoryItem[ITEM].bound) &&
      inventoryItem[ITEM].brewer === item.brewer &&
      inventoryItem[ITEM].stackable === item.stackable &&
      inventoryItem[ITEM].stat === item.stat &&
      inventoryItem[ITEM].consume === item.consume &&
      inventoryItem[ITEM].material === item.material &&
      inventoryItem[ITEM].element === item.element
    );
  });

  return world.getEntityByIdAndComponents(stackId, [ITEM]);
};

export const chickenFeed = (world: World, bird: TypedEntity) =>
  (bird[INVENTORY]?.items ?? [])
    .map((id) => world.assertByIdAndComponents(id, [ITEM]))
    .filter(({ ITEM }) => ITEM.stackable === "grain" || ITEM.stackable === "worm");

export const consumeChickenFeed = (world: World, bird: TypedEntity) => {
  const feed = chickenFeed(world, bird);
  for (const item of feed) spendItem(world, bird, item[ITEM], item);
  return feed.length > 0;
};

const mergeStack = (world: World, entity: TypedEntity, item: TypedEntity<"ITEM">, amount: number) => {
  const stack = getStackable(world, entity, item[ITEM]);
  if (!stack) return;
  writing(stack[ITEM]).amount += amount;
  if (item[IDENTIFIABLE]) setIdentifier(world, stack, item[IDENTIFIABLE].name);
  return stack;
};

export const isEmpty = (world: World, entity: TypedEntity) =>
  hasComponent(entity, INVENTORY) &&
  hasComponent(entity, LOOTABLE) &&
  entity[INVENTORY].items.length === 0 &&
  !isCollecting(world, entity);

const makesSword = (entity: TypedEntity, stackable: Item["stackable"]) =>
  stackable === "stick" && entity[MELEE] && !entity[TAMEABLE] && !entity[EQUIPPABLE]?.weapon;

export const findPickup = (world: World, target: TypedEntity, collector: TypedEntity, selected?: number) => {
  if (target.BREWABLE && !collector.PLAYER) return;
  // handle pick up
  for (
    let itemIndex = requireComponent(target, INVENTORY).items.length - 1;
    itemIndex >= 0;
    itemIndex -= 1
  ) {
    const itemId = requireComponent(target, INVENTORY).items[itemIndex];
    if (selected !== undefined && itemId !== selected) continue;
    const itemEntity = world.assertByIdAndComponents(itemId, [ITEM]);

    // skip bound items and XP
    if (
      itemEntity[ITEM].bound ||
      (itemEntity.ITEM.brewer !== undefined && itemEntity.ITEM.brewer !== collector.PLAYER?.accountId) ||
      (itemEntity[ITEM].stat === "xp" && !itemEntity[ITEM].material)
    )
      continue;

    return itemEntity;
  }
};

export const pickupMessage = (world: World, entity: TypedEntity, item: Item, collectAmount: number) => {
  const { stackable, stat, material } = item;
  const isEquipment = slots.some(slot => item[slot]);
  // The first stick is announced as the sword it becomes.
  const stored = makesSword(entity, stackable) ? collectAmount - 1 : collectAmount;
  if (stored > 0 && !(stat && !material)) {
    const sprite = getItemSprite(item);
    const textColor = isEquipment ? colors.black : colors.silver;
    const backgroundColor = isEquipment ? colors.silver : colors.black;

    return {
      line: [
        ...createText(String(stored), textColor, backgroundColor),
        ...addBackground(
          [
            recolorSprite(times, {
              [colors.white]: textColor,
              [colors.black]: backgroundColor,
            }),
          ],
          backgroundColor
        ),
        ...createText(`${sprite.name}`, textColor, backgroundColor),
      ],
      orientation: "up" as const,
      fast: false,
      delay: getLootDelay(world, entity, 1),
    };
  }
};

export const collectItem = (
  world: World,
  entity: TypedEntity,
  target: TypedEntity,
  orientation?: Orientation,
  selected?: number
) => {
  const carried = carriesLoot(entity);
  if (carried && getSequence(world, entity, "collect")) return false;
  const itemEntity = findPickup(world, target, entity, selected);
  if (!itemEntity) return false;
  if (target.BREWABLE) delete writing(itemEntity.ITEM).brewer;
  const itemId = world.getEntityId(itemEntity);
  // reduce counter items
  const stat = itemEntity[ITEM].stat;
  const material = itemEntity[ITEM].material;
  const consume = itemEntity[ITEM].consume;
  const stackable = itemEntity[ITEM].stackable;
  const isEquipment = slots.some((slot) => itemEntity[ITEM][slot]);
  let collectedId = itemId;
  const collectAmount = isFinite(itemEntity[ITEM].amount)
    ? itemEntity[ITEM].amount
    : 1;

  if (world.metadata.warpPlayer && (target.LOOTABLE?.personal || target.IDENTIFIABLE?.name === "spawn_key")) {
    const id = world.getEntityId(target);
    if (!entity.PLAYER || collectedDrop(world, entity, id)) return false;
    const receipts = writing(entity.PLAYER).questDrops ??= {};
    writing((writing(receipts)[world.metadata.gameEntity.LEVEL.name] ??= {}))[id] = true;
    // Grant with the receipt so a portal or death during the animation
    // cannot leave a character with a claimed but missing quest item.
    grantInventoryItem(world, entity, itemEntity.ITEM);
  } else if (carried || isEquipment) {
    removeFromInventory(world, target, itemEntity);
    writing(itemEntity[ITEM]).carrier = world.getEntityId(entity);
    if (carried) {
      const stack = !isEquipment && mergeStack(world, entity, itemEntity, collectAmount);
      if (stack) {
        collectedId = world.getEntityId(stack);
        disposeEntity(world, itemEntity);
      } else {
        if (stackable && itemEntity[SPRITE]) writing(itemEntity)[SPRITE] = spriteRef(getItemBaseSprite(itemEntity[ITEM]));
        writing(requireComponent(entity, INVENTORY).items).push(itemId);
      }
    }
  } else if (isFinite(itemEntity[ITEM].amount)) {
    // mark stacks as empty
    writing(itemEntity[ITEM]).amount = 0;
    removeFromInventory(world, target, itemEntity);
  }

  // initiate collecting animation on player
  const position = requireComponent(target, POSITION);
  createSequence<"collect", CollectSequence>(
    world,
    entity,
    "collect",
    "itemCollect",
    { origin: position, itemId: collectedId, drop: false, amount: collectAmount }
  );

  const message = orientation && pickupMessage(world, entity, itemEntity[ITEM], collectAmount);
  if (message) queueMessage(world, entity, message);

  // play sound
  if (!(stat && !material)) {
    const options = pickupOptions[(stackable || consume)!];
    play(world, entity, "pickup", { ...options });
  }

  // update walkable
  updateWalkable(world, position);

  rerenderEntity(world, target);
  return true;
};

export const attemptEquipItem = (
  world: World,
  entity: TypedEntity,
  itemEntity: TypedEntity<"ITEM">,
  delay = 0
) => {
  if (!entity[EQUIPPABLE]) return;

  for (const equipment of equipments) {
    if (
      itemEntity[ITEM].accessory !== equipment &&
      !itemEntity[ITEM][equipment as Gear]
    )
      continue;

    const checkedSlots: typeof equipments = ["skill", "tool"].includes(equipment)
      ? ["skill", "tool"]
      : [equipment];
    const hasExisting = checkedSlots.some((slot) => requireComponent(entity, EQUIPPABLE)[slot]);

    if (hasExisting) {
      if (!isNpc(world, entity)) {
        queueMessage(world, entity, {
          line: addBackground(
            [
              ...createText("Swap with ", colors.silver),
              ...createSpriteButton(
                [
                  ...createText("E", colors.black),
                  ...underline(createText("Q", colors.black), colors.black),
                  ...createText("UIP", colors.black),
                ],
                7,
                false,
                false,
                false,
                "yellow"
              ),
            ],
            colors.black
          ),
          orientation: "up",
          fast: false,
          delay,
        });
      }

      if (entity[PLAYER]) {
        assignQuickItem(world, entity, itemEntity[ITEM]);
      }

      return;
    }
  }

  return equipItem(world, entity, itemEntity, delay);
};

export const equipItem = (
  world: World,
  entity: TypedEntity,
  itemEntity: TypedEntity<"ITEM">,
  delay = 0
) => {
  if (!entity[EQUIPPABLE]) return;
  const itemId = world.getEntityId(itemEntity);

  const activeSlot = getSkillSlot(entity);
  let unequippedId: number | undefined;
  let inactiveId: number | undefined;
  let changed = false;
  for (const equipment of equipments) {
    if (
      itemEntity[ITEM].accessory !== equipment &&
      !itemEntity[ITEM][equipment as Gear]
    )
      continue;

    const existingId = entity[EQUIPPABLE][equipment];

    if (existingId !== itemId) {
      changed = true;
      if (existingId) {
        unequippedId ??= existingId;
        const existingItem = world.assertByIdAndComponents(existingId, [ITEM]);
        writing(requireComponent(itemEntity, RENDERABLE)).generation += getEntityGeneration(
          world,
          existingItem
        );
        unequipItem(world, entity, existingItem);
      }
      writing(entity[EQUIPPABLE])[equipment] = itemId;
    }

    if (equipment === "tool" || equipment === "skill") {
      writing(requireComponent(entity, ACTIONABLE)).toolEquipped = equipment === "tool";
      if (activeSlot !== equipment) {
        inactiveId = entity[EQUIPPABLE][activeSlot];
        if (inactiveId) resetConditionables(world, entity, true);
        changed = true;
      }
    }
  }

  if (!isNpc(world, entity)) {
    if (!changed) {
      queueMessage(world, entity, {
        line: addBackground(
          [
            ...createItemName(itemEntity[ITEM]),
            ...createText(" already worn!", colors.silver),
          ],
          colors.black
        ),
        orientation: "up",
        fast: false,
        delay: 0,
      });
      return;
    } else {
      play(world, undefined, "equip", { actor: entity, notes: 4, spacing: 45, delay });
      queueMessage(world, entity, {
        line: [...createText("Equipped ", colors.silver), ...createItemName(itemEntity[ITEM])],
        orientation: "up",
        fast: !!getSequence(world, entity, "collect") && !getSequence(world, entity, "message"),
        delay,
      });
    }
  }

  const inactive = world.getEntityByIdAndComponents(inactiveId, [ITEM]);
  if (inactive && entity[PLAYER]) assignQuickItem(world, entity, inactive[ITEM]);
  return inactive ?? world.getEntityByIdAndComponents(unequippedId, [ITEM]);
};

export const unequipItem = (
  world: World,
  entity: TypedEntity,
  itemEntity: TypedEntity<"ITEM">
) => {
  if (!entity[EQUIPPABLE]) return;

  const itemId = world.getEntityId(itemEntity);
  if (!Object.values(entity[EQUIPPABLE]).includes(itemId)) return;
  if (entity[PLAYER]) assignQuickItem(world, entity, itemEntity[ITEM]);
  resetConditionables(world, entity, true);

  for (const slot of equipments) {
    if (entity[EQUIPPABLE][slot] === itemId) writing(entity[EQUIPPABLE])[slot] = undefined;
  }
};

export const stashItem = (world: World, hero: TypedEntity, item: TypedEntity<"ITEM">) => {
  unequipItem(world, hero, item);
  play(world, undefined, "back");
  queueMessage(world, hero, {
    line: [...createText("Stashed ", colors.silver), ...createItemName(item[ITEM])],
    orientation: "up",
    fast: false,
    delay: 0,
  });
};

const addEquipment = (
  world: World,
  entity: TypedEntity,
  item: TypedEntity<"ITEM">,
  delay: number
) => {
  attemptEquipItem(world, entity, item, delay);
  if (entity[PLAYER]) assignQuickItem(world, entity, item[ITEM]);
  writing(requireComponent(entity, INVENTORY).items).push(world.getEntityId(item));
};

export const addToInventory = (
  world: World,
  entity: TypedEntity,
  itemEntity: TypedEntity<"ITEM">,
  amount: number
) => {
  const entityId = world.getEntityId(entity);
  const isEquipment = slots.some((slot) => itemEntity[ITEM][slot]);
  const targetStat = itemEntity[ITEM].stat;
  const targetMaterial = itemEntity[ITEM].material;
  const targetConsume = itemEntity[ITEM].consume;
  const targetStackable = itemEntity[ITEM].stackable;

  if (makesSword(entity, targetStackable)) {
    const itemData = {
      amount: 1,
      weapon: "sword",
      material: "wood",
      carrier: entityId,
      bound: false,
    } as const;
    const woodSword = entities.createSword(world, {
      [ITEM]: itemData,
      [ORIENTABLE]: {},
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SPRITE]: getItemBaseSprite(itemData),
    });

    addEquipment(world, entity, woodSword, 0);
    amount -= 1;
  }

  if (amount === 0) {
    // empty block
  } else if (isEquipment) {
    addEquipment(world, entity, itemEntity, 400);
  } else if (targetStat && !targetMaterial && !entity[TAMEABLE]) {
    const maxStat = getMaxCounter(targetStat);
    const maximum =
      targetStat === "maxHp" || targetStat === "maxMp"
        ? getEffectiveStatLimit(world.assertComponents(entity, [STATS]), targetStat)
        : maxStat !== targetStat && maxStat
          ? requireComponent(entity, STATS)[maxStat]
          : MAX_STAT_VALUE;
    const stats = requireComponent(entity, STATS);
    const newAmount = stats[targetStat] + amount;
    const overflow = Math.max(newAmount, maximum) - maximum;
    const displayAmount = Math.ceil(amount - overflow);

    writing(stats);
    stats[targetStat] = clamp(newAmount, 0, maximum);

    if (
      entity[PLAYER] &&
      displayAmount <= 0 &&
      (targetStat === "hp" || targetStat === "mp") &&
      !targetMaterial
    ) {
      queueMessage(world, entity, {
        line: createText(
          displayAmount.toString(),
          displayAmount === 0
            ? colors.white
            : targetStat === "hp"
            ? colors.red
            : colors.blue
        ),
        orientation: "up",
        fast: false,
        delay: 0,
      });
    } else if (
      entity[PLAYER] &&
      (targetStat === "hp" || targetStat === "mp" || targetStat === "maxHp" || targetStat === "maxMp") &&
      !targetMaterial
    ) {
      writing(entity[PLAYER].receivedStats)[targetStat] += displayAmount;
    }
  } else if (
    (targetStackable === "grain" || targetStackable === "worm") &&
    (entity.NPC?.type === "hen" || entity.NPC?.type === "rooster") &&
    entity[STATS] && (entity[STATS].hp < entity[STATS].maxHp || entity.BELONGABLE?.faction === "hostile")
  ) {
    consumeChickenFeed(world, entity);
    const { hp, healing } = calculateHealing(entity[STATS], targetStackable === "grain" ? 3 : 5);
    writing(entity[STATS]).hp = hp;
    const bird = entity.BEHAVIOUR?.patterns.find(pattern => pattern.name === "chick");
    if (bird) writing(bird.memory).calmHp = hp;
    showStatGain(world, entity, "hp", healing);
    if (entity.BELONGABLE) writing(entity.BELONGABLE).faction = "animal";
    rerenderEntity(world, entity);
  } else if (targetStackable || targetConsume || (targetStat && entity[TAMEABLE])) {
    if (!mergeStack(world, entity, itemEntity, amount)) {
      const stack = entities.createItem(world, {
        [ITEM]: { ...itemEntity[ITEM], amount, carrier: entityId },
        [SPRITE]: getItemBaseSprite(itemEntity[ITEM]),
        [RENDERABLE]: { generation: 0 },
      });
      writing(requireComponent(entity, INVENTORY).items).push(world.getEntityId(stack));
      if (itemEntity[IDENTIFIABLE]) setIdentifier(world, stack, itemEntity[IDENTIFIABLE].name);
    }
    if (targetStackable === "gem" && entity[PLAYER]) checkUnlocks(world, undefined, entity);
  }

  // delete old stack
  if (
    (targetStat || targetStackable || targetConsume) &&
    itemEntity[ITEM].amount === 0
  ) {
    disposeEntity(world, itemEntity);
  }
};

export const grantInventoryItem = (
  world: World,
  player: TypedEntity,
  item: Omit<Item, "carrier" | "bound">
) => {
  const data = {
    ITEM: { ...item, bound: false, carrier: world.getEntityId(player) },
    RENDERABLE: { generation: 1 },
    SPRITE: getItemBaseSprite(item),
  };
  const created = item.weapon
    ? entities.createSword(world, {
        ...data,
        SEQUENCABLE: { states: {} },
        ORIENTABLE: {},
      })
    : item.accessory === "compass"
    ? entities.createCompass(world, {
        ...data,
        ORIENTABLE: {},
        SEQUENCABLE: { states: {} },
        [TRACKABLE]: {},
      })
    : entities.createItem(world, data);
  addToInventory(world, player, created, item.amount);
  if (!requireComponent(player, INVENTORY).items.includes(world.getEntityId(created)))
    disposeEntity(world, created);
  rerenderEntity(world, player);
};

export default function setupCollect(world: World) {
  let referenceGenerations = -1;
  const entityReferences: Record<string, number> = {};

  const onUpdate = (delta: number) => {
    const generation = world
      .getEntities([RENDERABLE, REFERENCE])
      .reduce((total, entity) => entity[RENDERABLE].generation + total, 0);

    if (referenceGenerations === generation) return;

    referenceGenerations = generation;

    // handle units collecting items
    const collectors = world.getEntities([
      POSITION,
      COLLECTABLE,
      MOVABLE,
      INVENTORY,
      STATS,
      RENDERABLE,
    ]);
    for (const entity of orderNativeAttempts(world, collectors, "movement")) {
      const entityId = world.getEntityId(entity);
      const entityReference = world.assertByIdAndComponents(
        entity[MOVABLE].reference,
        [RENDERABLE]
      )[RENDERABLE].generation;

      // skip if reference frame is unchanged
      if (entityReferences[entityId] === entityReference) continue;

      entityReferences[entityId] = entityReference;

      // skip if entity already interacted
      if (entity[MOVABLE].lastInteraction === entityReference) continue;

      // skip if unable to collect or still collecting
      if (
        !isControllable(world, entity) ||
        getSequence(world, entity, "collect")
      )
        continue;

      const targetOrientation: Orientation | null =
        entity[MOVABLE].orientations[0] || entity[MOVABLE].pendingOrientation;

      if (!targetOrientation) continue;

      const delta = orientationPoints[targetOrientation];
      const targetPosition = add(entity[POSITION], delta);
      const targetEntity = getLootable(world, targetPosition, entity);

      if (!targetEntity) continue;

      const collected = collectItem(
        world,
        entity,
        targetEntity,
        targetOrientation
      );

      // perform bump animation
      if (collected && entity[ORIENTABLE]) {
        writing(entity[ORIENTABLE]).facing = targetOrientation;
      }
      if (collected && entity[BUMPABLE]) {
        bumpEntity(world, entity, targetOrientation);
      }

      // mark as interacted
      writing(entity[MOVABLE]).pendingOrientation = undefined;
      writing(entity[MOVABLE]).lastInteraction = entityReference;
      reportNativeMotion(world, entity, entityReference, collected ? "idle" : "blocked");
    }
  };

  return { onUpdate };
}
