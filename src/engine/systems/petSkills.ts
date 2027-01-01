import { writing } from "../changes";
import { getAbilityStats } from "../../game/balancing/abilities";
import { BuffStats, CASTABLE, emptyBuffStats, getEmptyCastable } from "../components/castable";
import { AuraSequence } from "../components/sequencable";
import { getHarvestConfig, harvestTools } from "../../game/balancing/harvesting";
import { add, combine, getDistance } from "../../game/math/std";
import { random, shuffle } from "../decisions";
import { iterations } from "../../game/math/tracing";
import { BEHAVIOUR } from "../components/behaviour";
import { BELONGABLE } from "../components/belongable";
import { BUMPABLE } from "../components/bumpable";
import { HARVESTABLE } from "../components/harvestable";
import { HOOKABLE } from "../components/hookable";
import { NPC } from "../components/npc";
import { MOVABLE } from "../components/movable";
import { SPRITE } from "../components/sprite";
import { INVENTORY } from "../components/inventory";
import { Item, ITEM } from "../components/item";
import { LEVEL } from "../components/level";
import { LOOTABLE } from "../components/lootable";
import {
  orientationPoints,
  orientations,
} from "../components/orientable";
import { PLAYER } from "../components/player";
import { POSITION, Position } from "../components/position";
import { RENDERABLE } from "../components/renderable";
import { STATS } from "../components/stats";
import { TAMEABLE } from "../components/tameable";
import { noteEffect } from "../effectEvents";
import { World } from "../ecs";
import { TypedEntity } from "../entities";
import { bumpEntity } from "../motion";
import {
  isDead,
  isFriendlyFire,
  isNeutral,
} from "./damage";
import { getBurning } from "./burn";
import { dropBagItem } from "./drop";
import { onSameLayer } from "./enter";
import { getSightCells } from "./visibility";
import { getHarvestable, getRefillElement, harvestResource } from "./harvest";
import { shootHoming } from "./homing";
import { getCellEntities } from "./map";
import { feedPet, dropPetXp, getPetConsumption, isPetOffering, setPetDialog, showPetHeart } from "./petCare";
import { isPathable, isWalkable } from "./movement";
import { matchesItem } from "./popup";
import { addToInventory, collectItem, isEmpty } from "./collect";
import { createSequence, getSequence } from "./sequence";

type Pet = TypedEntity<"TAMEABLE" | "POSITION" | "INVENTORY" | "STATS">;

export const petMemory = (pet: TypedEntity) =>
  pet[BEHAVIOUR]?.patterns.find((pattern) => pattern.name === "pet")?.memory;

export function canPetStrike(world: World, pet: TypedEntity<"TAMEABLE">, target: TypedEntity) {
  const id = world.getEntityId(target);
  if (id === pet[TAMEABLE].owner) {
    const stats = target[STATS];
    return !!pet[TAMEABLE].healingHits && !!stats && stats.hp < stats.maxHp;
  }
  return (target[NPC]?.type === "fairy" || target[NPC]?.type === "chick" || pet[TAMEABLE].skills.includes("attack")) && petMemory(pet)?.target === id;
}

const petAuraRadius = 2;

export function inPetAuraRange(world: World, pet: TypedEntity<"POSITION">) {
  const owner = world.getEntityByIdAndComponents(pet[TAMEABLE]?.owner, [POSITION]);
  return !!owner && !owner[PLAYER]?.mount && !isDead(world, owner) && onSameLayer(world, owner, pet) &&
    getDistance(pet[POSITION], owner[POSITION], world.metadata.gameEntity[LEVEL].size, 1) <= petAuraRadius;
}

export function startPetAura(world: World, pet: Pet) {
  if (getSequence(world, pet, "aura") || !inPetAuraRange(world, pet)) return;
  if (!pet[CASTABLE]) {
    const aura = getEmptyCastable(world, pet);
    const totem = getAbilityStats({ skill: "totem" });
    const buffs = (Object.keys(emptyBuffStats) as (keyof BuffStats)[]).filter(stat => totem[stat] > 0);
    for (const stat of shuffle(buffs).slice(0, 2)) writing(aura)[stat] = totem[stat];
    world.addComponentToEntity(pet, CASTABLE, aura);
  }
  createSequence<"aura", AuraSequence>(world, pet, "aura", "totemAura", {
    range: petAuraRadius, areas: [], progress: 0, duration: 0, delay: 0,
  });
}

export const petTerrainBonus = (world: World, pet: TypedEntity) => {
  if (!pet[TAMEABLE] || !pet[POSITION]) return 0;
  if (
    pet[TAMEABLE].attributes.water === true &&
    getRefillElement(world, pet[POSITION]) === "water"
  )
    return 1;
  return pet[TAMEABLE].attributes.water === false &&
    getCellEntities(world, pet[POSITION]).some(
      (entity) =>
        entity[HARVESTABLE]?.resource === "sand" ||
        entity[HARVESTABLE]?.resource === "beach"
    )
    ? 1
    : 0;
};

// Use the actual victim or attacker, including spells that hit at a distance.
export const recordPetOpponent = (
  world: World,
  attacker: TypedEntity | undefined,
  victim: TypedEntity
) => {
  if (!attacker) return;
  if (world.metadata.warpPlayer && victim.ATTACKABLE && victim.NPC) {
    const owner = attacker.PLAYER ? world.getEntityId(attacker) : attacker.TAMEABLE?.owner;
    if (owner !== undefined) writing(victim.ATTACKABLE).lastAttacker = owner;
  }
  if (
    victim[TAMEABLE] &&
    attacker[POSITION] && !isFriendlyFire(world, attacker, victim)
  ) {
    const memory = petMemory(victim);
    if (memory) {
      writing(memory);
      memory.attacker = world.getEntityId(attacker);
      memory.hp = Math.max(memory.hp ?? 0, victim[STATS]?.hp ?? 0);
      memory.fleeUntil = world.metadata.gameEntity[RENDERABLE].generation + 4;
      delete memory.heal;
    }
  }
  if (!attacker[PLAYER] && !victim[PLAYER]) return;
  const defending = !!victim[PLAYER];
  const hero = defending ? victim : attacker;
  const enemy = defending ? attacker : victim;
  if (!enemy[POSITION] || isFriendlyFire(world, hero, enemy)) return;
  for (const pet of world.getEntities([TAMEABLE, BEHAVIOUR])) {
    if (pet[TAMEABLE].owner !== world.getEntityId(hero) || pet[TAMEABLE].ghost)
      continue;
    if (!pet[TAMEABLE].skills.includes("disc") &&
      (pet[TAMEABLE].attributes.aggression === false) !== defending) continue;
    const memory = petMemory(pet);
    writing(memory);
    if (memory) memory.opponent = world.getEntityId(enemy);
  }
};

export const rewardPetKill = (
  world: World,
  hero: TypedEntity,
  enemy: TypedEntity
) => {
  if (
    !hero[STATS] ||
    isDead(world, hero) ||
    isFriendlyFire(world, hero, enemy) ||
    isNeutral(world, enemy)
  )
    return;
  for (const pet of world.getEntities([TAMEABLE, POSITION])) {
    const tame = pet[TAMEABLE];
    if (
      tame.owner !== world.getEntityId(hero) ||
      tame.ghost ||
      isDead(world, pet)
    )
      continue;
    if (tame.skills.includes("heal")) {
      writing(tame);
      tame.healingHits = (tame.healingHits ?? 0) + 1;
    }
    if (tame.skills.includes("mana")) {
      writing(tame);
      tame.kills = ((tame.kills || 0) + 1) % 2;
      if (tame.kills === 0) {
        addToInventory(world, pet, { [ITEM]: { stat: "mp", amount: 1 } }, 1);
      }
    }
  }
};

export const shootPetDisc = (
  world: World,
  pet: Pet,
  target: TypedEntity<"POSITION">
) => {
  const memory = petMemory(pet);
  const generation = world.metadata.gameEntity[RENDERABLE].generation;
  if (!memory || memory.nextDisc > generation) return;
  const disc = shootHoming(world, pet, {
    type: "goldDisc",
    target: world.getEntityId(target),
    positions: [],
  });
  writing(disc[BELONGABLE]).faction = pet[BELONGABLE]!.faction;
  writing(disc[CASTABLE]).magic = 4;
  writing(memory);
  memory.nextDisc = generation + 6;
};

const foodStat = (item: TypedEntity<"ITEM">) => {
  const food = getPetConsumption(item);
  return food && food.amount > 0 ? food.countable : undefined;
};

const isRecoveryFood = (stat?: ReturnType<typeof foodStat>) =>
  stat === "hp" || stat === "mp";

type MoveTo = (position: Position, following?: boolean, mustReach?: boolean) => boolean;

const vitalStat = (item: Item) =>
  !item.material && (item.stat === "hp" || item.stat === "mp") ? item.stat : undefined;

export const deliverItem = (
  world: World, pet: TypedEntity<"INVENTORY" | "POSITION">, hero: TypedEntity<"POSITION">, item: TypedEntity<"ITEM" | "SPRITE">,
  amount: number, moveTo: MoveTo
) => {
  const destination = planDelivery(world, pet, hero, moveTo);
  if (!destination || destination === true) return !!destination;
  const drop = dropBagItem(world, pet, item, destination, amount);
  const stat = vitalStat(item[ITEM]);
  if (stat) writing(petMemory(pet))[stat + "Drop"] = world.getEntityId(drop);
  return true;
};

export const planDelivery = (
  world: World, pet: TypedEntity<"POSITION">, hero: TypedEntity<"POSITION">, moveTo: MoveTo
) => {
  const level = world.metadata.gameEntity[LEVEL];
  const distance = (p: Position) => getDistance(pet[POSITION], p, level.size, 1);
  const adjacent = (position: Position) => orientations
    .map(side => combine(level.size, position, orientationPoints[side]))
    .sort((a, b) => distance(a) - distance(b));
  for (const destination of adjacent(hero[POSITION])) {
    if (!isWalkable(world, destination, pet) || getBurning(world, destination)) continue;
    if (distance(destination) === 1) return destination;
    if (adjacent(destination).some(p => isPathable(world, p) && moveTo(p, true, true))) return true;
  }
};

export function returnThrownStick(
  world: World, pet: TypedEntity<"INVENTORY" | "POSITION">, hero: TypedEntity<"POSITION">, stick: TypedEntity<"ITEM" | "SPRITE">,
  moveTo: MoveTo, fetch: { step: number; playing: boolean; waitUntil?: number }
) {
  if (followFetchRoute(world, pet, hero, moveTo, fetch, world.metadata.gameEntity[RENDERABLE].generation))
    return true;
  deliverItem(world, pet, hero, stick, stick[ITEM].amount, moveTo);
  return pet[INVENTORY].items.includes(world.getEntityId(stick));
}

export function followFetchRoute(
  world: World, pet: TypedEntity<"POSITION">, hero: TypedEntity<"POSITION">, moveTo: MoveTo,
  fetch: { step: number; playing: boolean; waitUntil?: number }, generation: number
) {
  const fetchRing = iterations.flatMap(({ direction, normal }) => [direction, add(direction, normal)]);
  const last = fetch.playing ? 2 * fetchRing.length : 3;
  while (fetch.step <= last) {
    const offset = fetchRing[fetch.step % fetchRing.length];
    const waypoint = combine(world.metadata.gameEntity[LEVEL].size, hero[POSITION], offset);
    if (pet[POSITION].x !== waypoint.x || pet[POSITION].y !== waypoint.y) {
      if (moveTo(waypoint, true, true)) return true;
      // Skip blocked parts of the ring when playing in a narrow space.
    }
    writing(fetch);
    fetch.step++;
  }
  writing(fetch);
  fetch.waitUntil ??= generation + 2;
  return generation < fetch.waitUntil;
}

export function providePetSupplies(
  world: World, pet: Pet, hero: TypedEntity<"POSITION" | "STATS">, moveTo: MoveTo
) {
  if (getSequence(world, pet, "collect")) return false;
  for (const id of pet[INVENTORY].items) {
    const item = world.assertByIdAndComponents(id, [ITEM, SPRITE]);
    const stat = vitalStat(item[ITEM]);
    if (!stat || item[ITEM].bound) continue;
    if (pet[STATS].hp < pet[STATS].maxHp) return feedPet(world, pet, pet, item);
    if (hero[STATS][stat] >= hero[STATS][stat === "hp" ? "maxHp" : "maxMp"] || getSequence(world, hero, "collect")) continue;
    const offered = world.getEntityByIdAndComponents(petMemory(pet)[stat + "Drop"], [LOOTABLE]);
    if (!offered || isEmpty(world, offered)) {
      if (deliverItem(world, pet, hero, item, 1, moveTo)) return true;
    }
  }
  return false;
}

export const runPetForaging = (
  world: World,
  pet: Pet,
  hero: TypedEntity<"POSITION" | "STATS">,
  moveTo: MoveTo,
  mode?: "resting" | "combat",
  sight = getSightCells(hero)
) => {
  const memory = petMemory(pet);
  const tame = pet[TAMEABLE];
  if (!memory) return false;
  if (getSequence(world, pet, "collect")) return true;

  if (memory.offering !== undefined) {
    const offering = world.getEntityByIdAndComponents(memory.offering, [ITEM]);
    writing(memory);
    delete memory.offering;
    if (offering && feedPet(world, pet, hero, offering)) return true;
  }

  const { ownFood, carried, isHungry, needsHp } = petFood(world, pet, mode);
  if (ownFood && feedPet(world, pet, pet, ownFood)) return true;
  if (mode !== "combat" && memory.fetch && !tame.ghost) {
    const stick = carried.find(item => item[ITEM].stackable === "stick" && !item[ITEM].bound);
    if (stick) {
      if (!returnThrownStick(world, pet, hero, stick, moveTo, memory.fetch)) {
        if (memory.fetch.playing) {
          dropPetXp(world, pet, world.getEntityId(hero), 1);
          showPetHeart(world, pet);
        }
        writing(memory);
        delete memory.fetch;
      }
      return true;
    }
    writing(memory);
    delete memory.fetch;
  }
  const level = world.metadata.gameEntity[LEVEL];
  const generation = world.metadata.gameEntity[RENDERABLE].generation;
  const resting = mode === "resting";
  const { candidates, full, cargo, canGather, heroId, wantLoot, reserve } =
    petLoot(world, pet, hero, sight, { carried, isHungry, needsHp }, mode);
  writing(memory);
  if (full) memory.delivering = true;
  for (const candidate of candidates) {
    if (candidate.distance > 1) {
      const position = candidate.carrier[POSITION];
      if (
        (tame.ghost ||
          orientations.some((side) =>
            isPathable(
              world,
              combine(level.size, position, orientationPoints[side])
            )
          )) &&
        moveTo(position, false, true)
      )
        return true;
    } else if (
      collectItem(world, pet, candidate.carrier, undefined, candidate.id)
    ) {
      noteEffect(world, "launch", world.getEntityId(pet), pet.POSITION);
      const collected = getSequence(world, pet, "collect")?.args.itemId;
      writing(memory);
      if (candidate.priority === 0) memory.offering = collected;
      if (!tame.ghost && candidate.carrier[LOOTABLE]?.droppedBy === heroId &&
        world.getEntityById(collected)?.[ITEM]?.stackable === "stick") {
        writing(memory);
        memory.fetch = { step: 0, playing: canGather && memory.playSince !== undefined };
        if (memory.fetch.playing) {
          writing(memory);
          delete memory.playSince;
          setPetDialog(world, pet);
        }
      }
      return true;
    }
  }
  if (tame.ghost || (resting && !memory.delivering) || (mode === "combat" && !wantLoot)) return false;

  reserve.clear();
  for (const item of cargo) {
    if (memory.fetch && item[ITEM].stackable === "stick") continue;
    if (!canGather && item[ITEM].stackable !== "stick") continue;
    const stat = foodStat(item);
    let keep = 0;
    if (
      tame.attributes.hunger === false &&
      (stat === "hp" || stat === "mp") &&
      !reserve.has(stat)
    ) {
      reserve.add(stat);
      if (
        hero[STATS][stat] >=
        hero[STATS][stat === "hp" ? "maxHp" : "maxMp"] / 2
      )
        keep = 1;
    }
    if (item[ITEM].amount <= keep) continue;
    writing(memory);
    memory.delivering = true;
    const amount = item[ITEM].stat && !item[ITEM].material ? 1 : item[ITEM].amount - keep;
    return deliverItem(world, pet, hero, item, amount, moveTo);
  }
  delete memory.delivering;

  if (mode === "combat" || !tame.skills.includes("harvest") || memory.nextHarvest > generation)
    return false;
  delete memory.dug;
  memory.nextHarvest = generation + random(49, 101);
  const harvest = planPetHarvest(world, pet);
  if (!harvest) return false;
  const { target, position, facing, stackable } = harvest;
  if (stackable) {
    addToInventory(world, pet, { [ITEM]: { stackable, amount: 1 } }, 1);
  } else {
    harvestResource(world, target, 1);
    writing(memory);
    memory.dug = position;
  }
  if (pet[BUMPABLE]) bumpEntity(world, pet, facing);
  if (target[BUMPABLE]) bumpEntity(world, target, facing);
  return true;
};

export const planPetHarvest = (world: World, pet: TypedEntity<"POSITION">) => {
  const level = world.metadata.gameEntity[LEVEL];
  for (const facing of orientations) {
    const position = combine(
      level.size,
      pet[POSITION],
      orientationPoints[facing]
    );
    const target = getHarvestable(world, position);
    if (!target || !target[HARVESTABLE].amount) continue;
    const resource = target[HARVESTABLE].resource;
    const tree = ["tree", "glacier_tree", "birch", "oak", "palm"].includes(
      resource
    );
    const stackable = tree ? "stick" : resource === "mountain" ? "ore" : undefined;
    if (stackable || (harvestTools[resource] === "shovel" && resource !== "beach" &&
        getHarvestConfig(resource).yields.length))
      return { target, position, facing, stackable } as const;
  }
};

export const petFood = (world: World, pet: Pet, mode?: "combat" | "resting") => {
  const tame = pet[TAMEABLE];
  const isHungry =
    !mode &&
    !tame.ghost &&
    pet[STATS].hp <
      pet[STATS].maxHp * (tame.attributes.hunger === true ? 1 : 0.5);
  const carried = pet[INVENTORY].items.map((id) =>
    world.assertByIdAndComponents(id, [ITEM, SPRITE])
  );
  const needsHp = !tame.ghost && pet[STATS].hp < pet[STATS].maxHp;
  const ownFood = (needsHp && carried.find(item => vitalStat(item[ITEM]))) ||
    (isHungry && carried.find(item => isRecoveryFood(foodStat(item))));
  return { ownFood, carried, isHungry, needsHp };
};

export const petLoot = (
  world: World, pet: Pet, hero: TypedEntity<"POSITION" | "STATS">, sight: Position[],
  { carried, isHungry, needsHp }: Omit<ReturnType<typeof petFood>, "ownFood">, mode?: "combat" | "resting"
) => {
  const tame = pet[TAMEABLE];
  const memory = petMemory(pet);
  const level = world.metadata.gameEntity[LEVEL];
  const resting = mode === "resting";
  const distance = (p: Position) => getDistance(pet[POSITION], p, level.size, 1);
  const canGather = tame.owner !== undefined && !tame.ghost;
  const cargo = carried.filter((item) => !item[ITEM].bound && !vitalStat(item[ITEM]));
  const types: typeof cargo = [];
  for (const item of cargo) {
    if (!types.some((other) => matchesItem(world, item[ITEM], other[ITEM])))
      types.push(item);
  }
  const full = canGather && types.length >= 4;
  const wantLoot = canGather && tame.skills.includes("collect");
  const reserve = new Set(carried.map(foodStat));
  const dig = memory.dug as Position | undefined;
  const heroId = world.getEntityId(hero);
  const candidates: {
    carrier: TypedEntity<"POSITION">;
    id: number;
    distance: number;
    priority: number;
  }[] = [];
  for (const position of sight) {
    for (const carrier of getCellEntities(world, position)) {
      const loot = carrier[LOOTABLE];
      if (
        !loot?.disposable ||
        !carrier[INVENTORY] ||
        !onSameLayer(world, pet, carrier) ||
        carrier[MOVABLE]?.swimming ||
        carrier[HOOKABLE]?.hooked ||
        carrier[HOOKABLE]?.catching
      )
        continue;
      const awayFromOwner = getDistance(hero[POSITION], position, level.size, 1, false) > 2;
      const collect = wantLoot && awayFromOwner;
      for (const id of carrier[INVENTORY].items) {
        const item = world.assertByIdAndComponents(id, [ITEM]);
        if (
          item[ITEM].bound ||
          !Number.isFinite(item[ITEM].amount) ||
          (item[ITEM].stat === "xp" && !item[ITEM].material)
        )
          continue;
        const vital = vitalStat(item[ITEM]);
        // Only leave a fight for a heart or mana.
        const steps = distance(position);
        if (mode === "combat" && !vital && (!wantLoot || steps > 1)) continue;
        const reclaim = vital && loot.droppedBy === world.getEntityId(pet) &&
          hero[STATS][vital] >= hero[STATS][vital === "hp" ? "maxHp" : "maxMp"];
        if (loot.droppedBy !== undefined && loot.droppedBy !== heroId && !reclaim) continue;
        const offering =
          loot.droppedBy === heroId && isPetOffering(world, pet, hero, item);
        const stat = foodStat(item);
        const food = (isHungry && isRecoveryFood(stat)) || (needsHp && !!vital);
        const dug = dig && dig.x === position.x && dig.y === position.y;
        const supply =
          canGather &&
          !resting &&
          tame.attributes.hunger === false &&
          (stat === "hp" || stat === "mp") &&
          !reserve.has(stat);
        const gather =
          !memory.delivering && !full &&
          (collect || supply || (!tame.ghost && item[ITEM].stackable === "stick") || (canGather && !resting && dug));
        if (vital && !awayFromOwner && !reclaim && !food && !offering) continue;
        if (!(canGather && vital) && (types.length >= 4 || (!offering && !food && !gather))) continue;
        const priority = offering ? 0 : food || (mode === "combat" && vital) ? 1 : 2;
        candidates.push({
          carrier,
          id,
          distance: steps,
          priority,
        });
      }
    }
  }
  candidates.sort((a, b) => a.priority - b.priority || a.distance - b.distance);
  return { candidates, full, cargo, canGather, heroId, wantLoot, reserve };
};
