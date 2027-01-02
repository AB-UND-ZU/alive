import { actorRandom, waitTurns } from "../decisions";
import { writing } from "../changes";
import { createRng } from "../../game/math/rng";
import { getClosestPlayer, getScriptPlayer } from "../players";
import { PLAYER } from "../components/player";
import { unitDefinitions } from "../../game/balancing/units";
import { recordDefeat } from "./cooperation";
import { RENDERABLE } from "../components/renderable";
import { World } from "../ecs";
import { rewardPetKill } from "./petSkills";
import { checkUnlocks } from "../../game/unlocks";
import { REFERENCE } from "../components/reference";
import { attemptEquipItem, getCollecting, getLootable, isEmpty } from "./collect";
import { LOOTABLE } from "../components/lootable";
import { TAMEABLE } from "../components/tameable";
import { petKnockout } from "./petCare";
import {
  getLimbs,
  getRoot,
  getStructure,
  isAttackable,
  isDead,
  isFriendlyFire,
} from "./damage";
import { entities } from "..";
import { disposeEntity, getCellEntities, registerEntity } from "./map";
import { DROPPABLE, DROPPABLE_PENDING } from "../components/droppable";
import { FOG } from "../components/fog";
import { INVENTORY } from "../components/inventory";
import { Position, POSITION } from "../components/position";
import { SPRITE } from "../components/sprite";
import { none, arrow, charge, egg, eggCrack, ghost } from "../../game/assets/sprites";
import { groundShadow, SHADOWABLE } from "../components/shadowable";
import { Item, ITEM } from "../components/item";
import { SWIMMABLE } from "../components/swimmable";
import { rerenderEntity } from "./renderer";
import { spriteRef } from "../../game/assets/spriteIds";
import { removeFromInventory, spendItem } from "./trigger";
import { LEVEL } from "../components/level";
import {
  combine,
  copy,
  getDistance,
  shuffle,
  signedDistance,
} from "../../game/math/std";
import {
  CollectSequence,
  DecaySequence,
  DisposeSequence,
  EvaporateSequence,
  SEQUENCABLE,
  VanishSequence,
} from "../components/sequencable";
import { createSequence, getSequence } from "./sequence";
import { requireComponent, hasComponent, TypedEntity } from "../entities";
import { slots } from "../components/equippable";
import {
  ORIENTABLE,
  Orientation,
  orientationPoints,
} from "../components/orientable";
import { deathDropDelay, decayTime, getItemBaseSprite, lootSpeed } from "../../game/assets/utils";
import { LAYER } from "../components/layer";
import { RECHARGABLE } from "../components/rechargable";
import { IDENTIFIABLE } from "../components/identifiable";
import { setIdentifier } from "../utils";
import { getBurning } from "./burn";
import { NPC } from "../components/npc";
import { play } from "../../game/sound";
import { STATS } from "../components/stats";
import { updateShoreline } from "./water";
import { isImmersible, isSubmerged } from "./immersion";
import { getClickable } from "./click";
import { POPUP } from "../components/popup";
import { createPopup } from "./popup";
import { HARVESTABLE } from "../components/harvestable";
import { BURNABLE } from "../components/burnable";
import { SHOOTABLE } from "../components/shootable";
import { VANISHABLE } from "../components/vanishable";
import { BELONGABLE } from "../components/belongable";
import { CASTABLE, getEmptyCastable } from "../components/castable";
import { createCell, populateInventory } from "../../bindings/creation";
import { HOOKABLE } from "../components/hookable";
import { FRAGMENT } from "../components/fragment";
import { STRUCTURABLE } from "../components/structurable";
import {
  getHarvestConfig,
  harvestTools,
  pavingResources,
  trenchResources,
} from "../../game/balancing/harvesting";
import { iterateMatrixFromCenter } from "../../game/math/matrix";
import { REMAINABLE } from "../components/remainable";
import { BEHAVIOUR } from "../components/behaviour";
import { MOVABLE } from "../components/movable";
import { startGiantAscension } from "./giantAscension";
import { finishLargeGiant } from "./giantFinal";
import { finishGiantFight } from "./giantBoss";
import { startGiantRevival } from "./giantRevival";
import { graveChest } from "../../game/assets/templates/units";

export const isDecayed = (world: World, entity: TypedEntity) =>
  entity[DROPPABLE]?.decayed || entity[VANISHABLE]?.decayed;

export const isDecaying = (world: World, entity: TypedEntity) =>
  isDead(world, entity) &&
  !isDecayed(world, entity) &&
  !getSequence(world, entity, "decay") &&
  !getSequence(world, entity, "vanish");

export const isHarvested = (world: World, entity: TypedEntity) =>
  hasComponent(entity, HARVESTABLE) &&
  entity[HARVESTABLE].amount <= 0 &&
  !isDecayed(world, entity) &&
  !getSequence(world, entity, "decay");

export const isDroppable = (world: World, position: Position) =>
  !!world.metadata.gameEntity[LEVEL].walkable[position.x][position.y] &&
  !getBurning(world, position);

export const animateEvaporate = (
  world: World,
  entity: TypedEntity<"POSITION">,
  evaporate = entity[DROPPABLE]?.evaporate || entity[VANISHABLE]?.evaporate
) => {
  // play evaporate animation with own anchor
  if (!evaporate) return;

  const castableEntity = entities.createSpell(world, {
    [BELONGABLE]: { faction: entity[BELONGABLE]?.faction || "nature" },
    [CASTABLE]: getEmptyCastable(world, entity),
    [ORIENTABLE]: {},
    [POSITION]: copy(entity[POSITION]),
    [RENDERABLE]: { generation: 0 },
    [SEQUENCABLE]: { states: {} },
    [SPRITE]: none,
  });
  createSequence<"evaporate", EvaporateSequence>(
    world,
    castableEntity,
    "evaporate",
    "creatureEvaporate",
    { fast: evaporate.fast, sprite: evaporate.sprite }
  );
};

export const placeRemains = (
  world: World,
  entity: TypedEntity,
  position = requireComponent(entity, POSITION)
) => {
  const remains = entity[REMAINABLE]?.cell;

  if (remains && !isImmersible(world, position)) {
    // Replacing an object does not create a new unexplored cell.
    createCell(world, position, remains, entity[FOG]?.visibility ?? "hidden", false);
  }
};

export const MAX_DROP_RADIUS = 5;

const dropSteps = Object.values(orientationPoints);

function createDropSearch(
  world: World, center: Position, radius: number, rng = Math.random
) {
  const level = world.metadata.gameEntity[LEVEL];
  const size = level.size;
  const key = ({ x, y }: Position) => x * size + y;
  let hero: TypedEntity<"PLAYER" | "POSITION"> | undefined;
  let source: Position | undefined;
  const reserved = new Set<number>();
  const available = (point: Position) => !reserved.has(key(point)) && isDroppable(world, point);
  let checkedSource = false;
  let flood: { queue: Position[]; head: number; visited: Map<number, boolean> } | undefined;

  // Collectible loot and enemies can be cleared from the route.
  const canCross = (position: Position) => {
    if (!level.initialized[position.x]?.[position.y] || isSubmerged(world, position))
      return false;

    const occupants = getCellEntities(world, position);
    for (const entity of occupants) {
      if (entity.LIGHT?.darkness || entity.BLOCKABLE || entity.LOCKABLE?.locked)
        return false;
      const target = entity.FRAGMENT ? getRoot(world, entity) : entity;
      if (target === hero) continue;
      const attackable = isAttackable(world, target);
      if (!entity.COLLIDABLE && !attackable) continue;
      if (!attackable) return false;
      if (isDead(world, target) && (target.DROPPABLE || target.VANISHABLE)) continue;
      if (!hero || isFriendlyFire(world, hero, target)) return false;
    }
    return !occupants.some(entity => entity.CLICKABLE || entity.FRAGMENT) ||
      !getClickable(world, position, true);
  };

  const hasShortPath = (position: Position, origin: Position) => {
    const dx = signedDistance(origin.x, position.x, size);
    const dy = signedDistance(origin.y, position.y, size);
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1 || !canCross(position)) return false;
    return !dx || !dy || canCross({ x: position.x, y: origin.y }) ||
      canCross({ x: origin.x, y: position.y });
  };

  const canReach = (position: Position, origin: Position) => {
    flood ??= { queue: [origin], head: 0, visited: new Map([[key(origin), true]]) };
    const { visited, queue } = flood;
    const target = key(position);
    while (!visited.has(target) && flood.head < queue.length) {
      const current = queue[flood.head++];
      for (const step of dropSteps) {
        const next = combine(size, current, step);
        const index = key(next);
        if (visited.has(index)) continue;
        const crosses = getDistance(center, next, size, 1, false) <= radius &&
          canCross(next);
        visited.set(index, crosses);
        if (crosses) queue.push(next);
      }
    }
    return visited.get(target) === true;
  };

  const search = (origin: Position, limit: number, reaches: typeof hasShortPath) =>
    iterateMatrixFromCenter(
      level.initialized,
      center,
      (x, y) => {
        if (x === center.x && y === center.y) return false;
        const position = { x, y };
        return available(position) && reaches(position, origin);
      },
      limit,
      rng
    );

  const find = (overrideCenterWalkable?: boolean) => {
    // Generation supplies the drop position before walkability exists.
    if (level.walkable.length === 0 || radius < 1) return center;
    if (overrideCenterWalkable && !reserved.has(key(center)) && !getLootable(world, center) && !getCollecting(world, center))
      return center;

    if (overrideCenterWalkable !== false && available(center) &&
        !getCellEntities(world, center).some(entity => entity.LIGHT?.darkness))
      return center;

    if (!checkedSource) {
      checkedSource = true;
      hero = world.metadata.warpPlayer || world.metadata.localPlayerId !== undefined
        ? getClosestPlayer(world, center, [])
        : world.getEntity([PLAYER, POSITION]);
      if (canCross(center)) source = center;
      // A hero beside a hard blocker establishes which side the drop can reach.
      else if (hero && getDistance(center, hero.POSITION, size, 1) === 1 &&
          canCross(hero.POSITION))
        source = hero.POSITION;
    }
    if (!source) return center;
    return search(source, 1, hasShortPath) ?? search(source, radius, canReach) ?? center;
  };
  return (override?: boolean) => {
    const position = find(override);
    reserved.add(key(position));
    return position;
  };
}

// A replica knows the inventory IDs and collision grid before the killing blow.
// Keep placement independent of cosmetic randomness and of other players' turns.
export const planDrops = (
  world: World, origin: Position, items: number[], overrideCenterWalkable?: boolean,
  radius = MAX_DROP_RADIUS, orientation?: Orientation, rng?: () => number
) => {
  const size = world.metadata.gameEntity.LEVEL.size;
  const random = rng ?? createRng(items[0] ^ (origin.x * size + origin.y));
  const find = createDropSearch(world, origin, radius, random);
  return shuffle(items, random).map((itemId, index) => ({
    itemId,
    position: orientation
      ? combine(size, origin, orientationPoints[orientation])
      : find(overrideCenterWalkable && index > 0 ? undefined : overrideCenterWalkable),
  }));
};

export const findAdjacentDroppable = (
  world: World,
  position: Position,
  maxRadius: number = MAX_DROP_RADIUS,
  overrideCenterWalkable?: boolean
) => createDropSearch(world, position, maxRadius)(overrideCenterWalkable);

// Placement callers supply a target, which does not have to be reachable on foot.
export const findNearbyDroppable = (world: World, position: Position) => {
  const level = world.metadata.gameEntity[LEVEL];
  if (!level.walkable.length || isDroppable(world, position)) return position;
  return iterateMatrixFromCenter(
    level.cells,
    position,
    (x, y) => isDroppable(world, { x, y }),
    MAX_DROP_RADIUS,
    true
  ) ?? position;
};

type InventoryItemData<T> = Omit<T, "ITEM" | "RENDERABLE"> &
  Pick<TypedEntity<"ITEM" | "RENDERABLE">, "ITEM" | "RENDERABLE">;

function createGroundDrop(
  world: World,
  position: Position,
  item: Pick<Item, "stackable" | "amount">,
  castsShadow: boolean,
  items: number[] = [],
  disposable = true
) {
  const data = {
    [FOG]: { visibility: "fog", type: "unit" } as const,
    [HOOKABLE]: { escaping: false },
    [INVENTORY]: { items },
    [LAYER]: {},
    [LOOTABLE]: { disposable },
    [POSITION]: copy(position),
    [RENDERABLE]: { generation: 0 },
    [SEQUENCABLE]: { states: {} },
    [SPRITE]: none,
    [SHADOWABLE]: castsShadow ? groundShadow : undefined,
    [SWIMMABLE]: { swimming: false },
  };
  return item.stackable === "worm" && item.amount === 1
    ? entities.createMiniature(world, {
        ...data,
        [BEHAVIOUR]: { patterns: [{ name: "worm", memory: {} }] },
        [MOVABLE]: {
          orientations: [],
          reference: world.getEntityId(world.metadata.gameEntity),
          spring: {
            duration: 350,
          },
          lastInteraction: 0,
          flying: false,
          swimming: false,
        },
        [ORIENTABLE]: {},
      })
    : entities.createDrop(world, data);
}

export const createItemAsDrop = <T extends TypedEntity<"ITEM" | "RENDERABLE">>(
  world: World,
  position: Position,
  factory: (world: World, data: InventoryItemData<T>) => T,
  entity: Omit<T, "ITEM" | "RENDERABLE"> & {
    [ITEM]: Omit<Item, "carrier">;
  },
  drop = true
) => {
  const containerEntity = createGroundDrop(world, position, entity[ITEM], drop);
  return createItemInInventory(world, containerEntity, factory, entity);
};

export const createItemInInventory = <
  T extends TypedEntity<"ITEM" | "RENDERABLE">
>(
  world: World,
  carrier: TypedEntity<"INVENTORY" | "POSITION">,
  factory: (world: World, data: InventoryItemData<T>) => T,
  entity: Omit<T, "ITEM" | "RENDERABLE"> & {
    [ITEM]: Omit<Item, "carrier" | "bound">;
  },
  equip: boolean = true
) => {
  const itemEntity = factory(world, {
    ...entity,
    [ITEM]: {
      bound: false,
      ...entity[ITEM],
      carrier: world.getEntityId(carrier),
    },
    [RENDERABLE]: { generation: 0 },
  });

  // add to inventory
  const itemId = world.getEntityId(itemEntity);
  const isEquipment = slots.some((slot) => itemEntity[ITEM][slot]);
  const targetConsume = itemEntity[ITEM].consume;
  const targetStackable = itemEntity[ITEM].stackable;

  if (!equip) {
    writing(carrier[INVENTORY].items).push(itemId);
  } else if (isEquipment) {
    attemptEquipItem(world, carrier, itemEntity);
    writing(carrier[INVENTORY].items).push(itemId);
  } else if (targetConsume || targetStackable) {
    writing(carrier[INVENTORY].items).push(itemId);
  } else {
    writing(carrier[INVENTORY].items).push(itemId);
  }
  return itemEntity;
};

function animateDrop(
  world: World, drop: TypedEntity, item: TypedEntity<"ITEM">, origin: Position, delay?: number
) {
  createSequence<"collect", CollectSequence>(world, drop, "collect", "itemCollect", {
    origin: copy(origin), itemId: world.getEntityId(item), drop: true, amount: item[ITEM].amount, delay,
  });
}

export function dropBagItem(
  world: World,
  carrier: TypedEntity<"INVENTORY" | "POSITION">,
  selected: TypedEntity<"ITEM" | "SPRITE">,
  destination?: Position,
  amount = 1
) {
  const item = { ...selected[ITEM], amount, bound: false };
  const position = destination || findAdjacentDroppable(world, carrier[POSITION], MAX_DROP_RADIUS, false);
  const drop = createGroundDrop(world, position, item, false, [], false);
  writing(drop[LOOTABLE]).droppedBy = world.getEntityId(carrier);
  let dropped = selected;
  if (selected[ITEM].amount === amount) {
    removeFromInventory(world, carrier, selected);
    writing(selected[ITEM]).bound = false;
    writing(selected[ITEM]).carrier = world.getEntityId(drop);
  } else {
    writing(selected[ITEM]).amount -= amount;
    dropped = entities.createItem(world, {
      [ITEM]: { ...item, carrier: world.getEntityId(drop) },
      [RENDERABLE]: { generation: 0 },
      [SPRITE]: getItemBaseSprite(item),
    });
    rerenderEntity(world, carrier);
  }
  animateDrop(world, drop, dropped, carrier[POSITION]);
  registerEntity(world, drop);
  return drop;
}

export const dropEntity = (
  world: World,
  entity: TypedEntity,
  position: Position,
  overrideCenterWalkable?: boolean,
  maxRadius: number = MAX_DROP_RADIUS,
  orientation?: Orientation,
  delay?: number
) => {
  const inventory = entity[INVENTORY]?.items || [];

  placeRemains(world, entity, position);

  // convert wood sword back to stick
  const stickId = entity[SPRITE]?.id !== graveChest.id && inventory.find((itemId: number) => {
    const itemEntity = world.assertByIdAndComponents(itemId, [ITEM]);
    return (
      !itemEntity[ITEM].bound &&
      itemEntity[ITEM].weapon === "sword" &&
      itemEntity[ITEM].material === "wood" &&
      !itemEntity[ITEM].element
    );
  });
  if (stickId) {
    const swordEntity = world.assertById(stickId);
    removeFromInventory(world, entity, swordEntity);

    disposeEntity(world, swordEntity);

    const stickEntity = entities.createItem(world, {
      [ITEM]: {
        amount: 1,
        stackable: "stick",
        carrier: -1,
        bound: false,
      },
      [RENDERABLE]: { generation: 0 },
      [SPRITE]: getItemBaseSprite({ stackable: "stick" }),
    });
    writing(requireComponent(entity, INVENTORY).items).push(world.getEntityId(stickEntity));
  }

  const recoverAmmo = entity[DROPPABLE]?.recoverAmmo !== false;
  const arrowHits = recoverAmmo ? entity[SHOOTABLE]?.shots || 0 : 0;
  const recharge = recoverAmmo && entity[RECHARGABLE]?.hit;
  const items = [
    ...(inventory.filter(
      (itemId: number) =>
        !world.assertByIdAndComponents(itemId, [ITEM])[ITEM].bound
    ) || []),
    ...(arrowHits > 0
      ? [
          world.getEntityId(
            entities.createItem(world, {
              [ITEM]: {
                amount: arrowHits,
                stackable: "arrow",
                carrier: -1,
                bound: false,
              },
              [RENDERABLE]: { generation: 0 },
              [SPRITE]: arrow,
            })
          ),
        ]
      : []),
    ...(recharge
      ? [
          world.getEntityId(
            entities.createItem(world, {
              [ITEM]: {
                amount: 1,
                stackable: "charge",
                carrier: -1,
                bound: false,
              },
              [RENDERABLE]: { generation: 0 },
              [SPRITE]: charge,
            })
          ),
        ]
      : []),
  ];

  if (!items.length) return [];
  const drops = planDrops(
    world, position, items, overrideCenterWalkable, maxRadius, orientation,
    entity[DROPPABLE] && isDead(world, entity) ? undefined : Math.random
  );
  return drops.map(({ itemId, position: dropPosition }) => {
    const isCentered =
      dropPosition.x === position.x &&
      dropPosition.y === position.y &&
      !(overrideCenterWalkable && delay);

    const itemEntity = world.assertByIdAndComponents(itemId, [ITEM]);
    const previousCarrier = itemEntity[ITEM].carrier;
    const carrierEntity = world.getEntityByIdAndComponents(previousCarrier, [
      POSITION,
    ]);

    // assign identifiers to all unnamed drops
    const identifier =
      carrierEntity?.[IDENTIFIABLE]?.name || entity[IDENTIFIABLE]?.name;
    if (identifier && !itemEntity[IDENTIFIABLE]?.name) {
      setIdentifier(world, itemEntity, `${identifier}:drop`);
    }

    const containerEntity = createGroundDrop(
      world, dropPosition, itemEntity[ITEM],
      isCentered,
      isCentered ? [itemId] : [], isCentered
    );

    // Only original, finite quest sources are personal. Dropping or losing
    // an item already in a bag must never make another copy of it.
    const { stackable } = itemEntity.ITEM;
    if (world.metadata.warpPlayer && (
      (stackable === "book" && entity.SPRITE?.id === unitDefinitions.goldChest.sprite.id) ||
      (stackable === "golem" && (entity.NPC?.type === "golem" || entity.NPC?.type === "goldGolem")) ||
      (stackable === "schema" && identifier === "nomadChest") ||
      (world.metadata.gameEntity.LEVEL.name === "LEVEL_TUTORIAL" && identifier === "dummy" && stackable === "coin")
    )) {
      writing(containerEntity.LOOTABLE).personal = true;
      world.removeComponentFromEntity(containerEntity, HOOKABLE);
    }

    if (itemEntity[POPUP]) {
      const { viewpoint, ...popup } = itemEntity[POPUP];
      createPopup(world, containerEntity, popup);
    }

    // reset orientable e.g. from using sword
    if (itemEntity[ORIENTABLE]?.facing) {
      writing(itemEntity[ORIENTABLE]).facing = undefined;
    }

    // animate drop if not on center position
    if (!isCentered) {
      animateDrop(world, containerEntity, itemEntity, carrierEntity?.[POSITION] || position, delay);
    }

    if (carrierEntity) {
      removeFromInventory(world, carrierEntity, itemEntity);
    }

    const containerId = world.getEntityId(containerEntity);
    writing(itemEntity[ITEM]).carrier = containerId;

    registerEntity(world, containerEntity);

    return containerEntity;
  });
};

export function hatchEgg(world: World, drop: TypedEntity<"LOOTABLE" | "POSITION">, start = false) {
  const item = world.getEntityByIdAndComponents(drop[INVENTORY]?.items[0], [ITEM, SPRITE]);
  const loot = drop[LOOTABLE];
  const id = item && world.getEntityId(item);
  if (!item || !id || item[ITEM].stackable !== "egg" || !Number.isFinite(item[ITEM].amount)) {
    if (loot.hatch) delete writing(loot).hatch;
    return;
  }

  const stage = loot.crack || 0;
  if (!stage && !start) {
    const now = world.metadata.gameEntity[RENDERABLE].generation;
    if (loot.hatch?.item !== id) {
      const turns = waitTurns(0.001, actorRandom(world, drop, "hatch")());
      writing(loot);
      loot.hatch = { item: id, generation: now + turns - 1 };
    }
    if (now < loot.hatch.generation) return;
  }
  if (loot.hatch) delete writing(loot).hatch;
  if (stage < 3) {
    writing(drop[LOOTABLE]).crack = stage + 1;
    writing(item);
    item[SPRITE] = { id: eggCrack.id, amount: stage + 1 };
  } else {
    delete writing(drop[LOOTABLE]).crack;
    writing(item);
    item[SPRITE] = spriteRef(egg);
    spendItem(world, drop, { ...item[ITEM], amount: 1 }, item);
    const chick = createCell(world, drop[POSITION], "chick", drop[FOG]?.visibility || "fog", false).cell;
    rerenderEntity(world, drop);
    return chick;
  }
  rerenderEntity(world, drop);
}

export function playDeath(world: World, entity: TypedEntity) {
  play(world, entity, "die", {
    variant: entity[NPC] ? 1 : 2,
    intensity: entity[STATS]?.maxHp,
  });
}

export default function setupDrop(world: World) {
  let worldGeneration = world.metadata.gameEntity[RENDERABLE]?.generation;
  if (world.metadata.regional) world.metadata.restoreClocks.push(() => { worldGeneration = world.metadata.gameEntity.RENDERABLE.generation; });
  let referencesGeneration = -1;
  if (world.metadata.regional) world.metadata.restoreClocks.push(() => { referencesGeneration = -1; });

  const onUpdate = (delta: number) => {
    const generation = world
      .getEntities([RENDERABLE, REFERENCE])
      .reduce((total, entity) => entity[RENDERABLE].generation + total, 0);

    if (referencesGeneration === generation) return;

    referencesGeneration = generation;

    // create decay animation
    for (const entity of world.getEntities([
      DROPPABLE,
      STATS,
      RENDERABLE,
      SEQUENCABLE,
      POSITION,
    ])) {
      if (entity[BURNABLE]?.burning || entity[BURNABLE]?.combusted) continue;
      if (isDecaying(world, entity)) {
        if (entity[TAMEABLE]?.owner !== undefined) {
          petKnockout(world, entity);
          continue;
        }
        if (entity[NPC] && getRoot(world, entity) === entity) {
          const hero = getScriptPlayer(world, entity, [PLAYER]);
          if (hero) rewardPetKill(world, hero, entity);
        }
        if (entity[TAMEABLE] && entity[INVENTORY]) {
          populateInventory(world, world.assertComponents(entity, [INVENTORY, POSITION]), [
            { stackable: "resource", material: "wood", element: "air", amount: 1 },
          ]);
        }
        playDeath(world, entity);
        createSequence<"decay", DecaySequence>(
          world,
          entity,
          "decay",
          "creatureDecay",
          { fast: false }
        );
        if (!entity[PLAYER])
          dropEntity(
            world,
            entity,
            entity[POSITION],
            undefined,
            MAX_DROP_RADIUS,
            undefined,
            deathDropDelay
          );
      }
    }

    // create vanish animation
    for (const entity of world.getEntities([
      POSITION,
      RENDERABLE,
      SEQUENCABLE,
      VANISHABLE,
    ])) {
      const rootEntity = getRoot(world, entity);

      if (isDecaying(world, entity)) {
        if (entity[NPC]?.type === "ilexElite") {
          for (const add of world.getEntities([NPC])) {
            if (add[NPC].type === "ilexTulip") disposeEntity(world, add);
          }
        }
        if (entity[NPC] && rootEntity === entity) {
          const hero = getScriptPlayer(world, entity, [PLAYER]);
          if (hero) rewardPetKill(world, hero, entity);
        }
        play(world, entity, "die", {
          variant: entity[NPC] ? 1 : 2,
          intensity: entity[STATS]?.maxHp,
        });
        createSequence<"vanish", VanishSequence>(
          world,
          entity,
          "vanish",
          "creatureVanish",
          {
            generation: 0,
            grow: true,
            remaining: 0,
            type: entity[VANISHABLE].type,
          }
        );
      } else if (isDead(world, rootEntity) && isDecayed(world, entity)) {
        // dropping items is handled by vanish sequence
        if (entity[IDENTIFIABLE]?.name === "giant_revived") startGiantAscension(world, entity);
        if (entity[IDENTIFIABLE]?.name === "giant_large") finishLargeGiant(world, entity);
        disposeEntity(world, entity, true, false);

        const unitKey = entity[NPC]?.type;
        if (unitKey) recordDefeat(world, unitKey, entity.ATTACKABLE?.lastAttacker);

        // create spawns and remains for vanished units
        const size = world.metadata.gameEntity[LEVEL].size;

        entity[VANISHABLE].cells.forEach((cell) => {
          const cellEntity = createCell(
            world,
            combine(size, entity[POSITION], cell.delta),
            cell.cell,
            "hidden"
          ).cell;
          registerEntity(world, cellEntity);
        });
      }
    }

    // drop harvested resources
    for (const entity of world.getMarkedEntities(
      [DROPPABLE, HARVESTABLE, RENDERABLE, SEQUENCABLE, POSITION], DROPPABLE_PENDING
    )) {
      if (isHarvested(world, entity)) {
        const { yields, harvestable } = getHarvestConfig(
          entity[HARVESTABLE].resource
        );
        const isDigging = harvestTools[harvestable.resource] === "shovel";

        if (isDigging) {
          const limbs = getLimbs(world, entity);
          limbs.forEach((limb) => {
            disposeEntity(world, limb, undefined, false);
          });
          if (
            pavingResources.includes(harvestable.resource) ||
            trenchResources.includes(harvestable.resource)
          ) {
            const { x, y } = entity[POSITION];
            writing(world.metadata.gameEntity[LEVEL].cells[x])[y] = "air";
            updateShoreline(world, entity[POSITION]);
          }
        } else {
          play(world, entity, "harvest", { variant: 4 });
          const limbs = getLimbs(world, entity);
          limbs.forEach((limb) => {
            createSequence<"decay", DecaySequence>(
              world,
              limb,
              "decay",
              "creatureDecay",
              { fast: false }
            );
          });
        }

        const facing = entity[HARVESTABLE].dropFacing;
        const direction = facing && isDroppable(world,
          combine(world.metadata.gameEntity.LEVEL.size, entity[POSITION], orientationPoints[facing]))
          ? facing : undefined;
        if (yields.length > 0) {
          const placeholder: TypedEntity<
            "INVENTORY" | "POSITION" | "LOOTABLE"
          > = {
            [LOOTABLE]: { disposable: true },
            [INVENTORY]: { items: [] },
            [POSITION]: copy(entity[POSITION]),
            [RENDERABLE]: { generation: 0 },
          };
          populateInventory(world, placeholder, yields);
          dropEntity(
            world,
            placeholder,
            placeholder[POSITION],
            !isDigging,
            undefined,
            direction,
            isDigging ? 0 : lootSpeed + decayTime
          );
        }

        dropEntity(
          world,
          entity,
          entity[POSITION],
          yields.length === 0 && !isDigging,
          undefined,
          direction,
          isDigging ? 0 : lootSpeed + decayTime / (yields.length === 0 ? 1 : 2)
        );
      } else if (
        isDecayed(world, entity) &&
        !entity[BURNABLE]?.combusted &&
        !isDead(world, entity)
      ) {
        disposeEntity(world, entity, true);
      }
    }

    // decay harvested limbs
    for (const entity of world.getEntities([
      FRAGMENT,
      RENDERABLE,
      SEQUENCABLE,
      POSITION,
    ])) {
      if (hasComponent(entity, STRUCTURABLE)) continue;

      const rootEntity = getStructure(world, entity);

      if (rootEntity && !hasComponent(rootEntity, HARVESTABLE)) continue;

      if (!rootEntity || isDecayed(world, rootEntity) || isDecayed(world, entity)) {
        disposeEntity(world, entity);
      }
    }

    // replace decayed entities, increase slay counter and evaporate unit
    for (const entity of world.getMarkedEntities([DROPPABLE, RENDERABLE, POSITION], DROPPABLE_PENDING)) {
      if (!isDecayed(world, entity) || entity[BURNABLE]?.combusted) continue;
      if (world.metadata.regional && entity[PLAYER]) continue;
      const rootEntity = getRoot(world, entity);

      if (isDead(world, entity) || isDead(world, rootEntity)) {
        const unitKey = entity[NPC]?.type;
        const giant = unitKey === "giantBoss" && entity[IDENTIFIABLE]?.name === "giantBoss" &&
          world.getEntityId(entity) === world.getEntityId(rootEntity) &&
          hasComponent(entity, BEHAVIOUR) && hasComponent(entity, MOVABLE);
        if (giant) finishGiantFight(world, entity);
        disposeEntity(world, entity, true, false);
        if (giant) startGiantRevival(world, entity);
        animateEvaporate(world, entity, giant ? { sprite: ghost, fast: false } : undefined);

        if (unitKey && entity === rootEntity) {
          recordDefeat(world, unitKey, entity.ATTACKABLE?.lastAttacker);
          if (unitKey === "tutorialBoss" && !world.metadata.warpPlayer)
            checkUnlocks(world);
        }
      }
    }

    const tick = world.metadata.gameEntity[RENDERABLE].generation;
    const worldTick = worldGeneration !== undefined && tick !== worldGeneration;
    worldGeneration = tick;

    // Loose eggs hatch on world ticks. Empty drops use the normal loot cleanup.
    for (const entity of world.getEntities([LOOTABLE, RENDERABLE])) {
      if (!entity[LOOTABLE].disposable) continue;
      if (worldTick && entity[HOOKABLE] && hasComponent(entity, POSITION)) {
        hatchEgg(world, entity);
      }
      if (
        isEmpty(world, entity) &&
        !getSequence(world, entity, "dispose")
      ) {
        createSequence<"dispose", DisposeSequence>(
          world,
          entity,
          "dispose",
          "entityDispose",
          {}
        );
      }
    }
  };

  return { onUpdate };
}
