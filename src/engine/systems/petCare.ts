import { writing } from "../changes";
import {
  craftedFavourites,
  fishFavourites,
  getPetLevelStats,
  petLevels,
  startingFavourites,
} from "../../game/balancing/pets";
import { createCell, populateItems } from "../../bindings/creation";
import { choice, shuffle, signedDistance } from "../../game/math/std";
import { colors } from "../../game/assets/colors";
import { petHeartColor } from "../../game/assets/pets";
import { disc } from "../../game/assets/templates/particles";
import { shovel, totem } from "../../game/assets/templates/equipments";
import { halo, heart, mana, none, shadow, woodChest } from "../../game/assets/sprites";
import { customSprite, resolveSprite, spriteRef } from "../../game/assets/spriteIds";
import {
  addBackground,
  createDialog,
  mergeSprites,
  getStatSprite,
  recolorSprite,
} from "../../game/assets/ui";
import { World } from "../ecs";
import { Position } from "../components/position";
import { entities } from "..";
import { REFERENCE } from "../components/reference";
import { RENDERABLE } from "../components/renderable";
import { getHasteInterval } from "./movement";
import { hasComponent, requireComponent, TypedEntity } from "../entities";
import { AFFECTABLE, getEmptyAffectable } from "../components/affectable";
import { ATTACKABLE } from "../components/attackable";
import { BELONGABLE } from "../components/belongable";
import { INVENTORY } from "../components/inventory";
import { ITEM } from "../components/item";
import { EQUIPPABLE } from "../components/equippable";
import { FOG } from "../components/fog";
import { MOVABLE } from "../components/movable";
import { PLAYER } from "../components/player";
import { SPAWNABLE } from "../components/spawnable";
import { Sprite, SPRITE } from "../components/sprite";
import { STATS, Stats } from "../components/stats";
import {
  PetFood,
  PetSkill,
  petSkills,
  petTraits,
  Tameable,
  TAMEABLE,
} from "../components/tameable";
import { TOOLTIP } from "../components/tooltip";
import { addToInventory } from "./collect";
import {
  consumptionConfigs,
  getItemConsumption,
  StackableConsumption,
} from "./consume";
import { matchesItem } from "./popup";
import { showStatGain } from "./magic";
import { rerenderEntity } from "./renderer";
import { spendItem } from "./trigger";
import { createItemAsDrop } from "./drop";
import { disposeSequence } from "./map";
import { replaceSequence } from "./sequence";
import { ProgressSequence } from "../components/sequencable";
import { classDefinitions } from "../../game/balancing/classes";

export function petSkillSprite(skill: PetSkill): Sprite {
  switch (skill) {
    case "collect": return woodChest;
    case "attack": return getStatSprite("melee");
    case "heal": return heart;
    case "mana": return mana;
    case "harvest": return shovel.iron.default;
    case "disc": return disc.gold.default;
    case "aura": return totem.wood.default;
  }
}

export function setPetDialog(
  world: World,
  pet: TypedEntity,
  message?: string | Sprite | Sprite[],
  ticks?: number,
  portrait = false
) {
  const tooltip = requireComponent(pet, TOOLTIP);
  const state = requireComponent(pet, TAMEABLE);
  if (!message && !tooltip.dialogs.length && !tooltip.idle && !tooltip.override && state.expressionUntil === undefined) return;
  writing(tooltip);
  tooltip.idle = undefined;
  tooltip.override = ticks ? "visible" : undefined;
  writing(state);
  state.expressionUntil = ticks ? world.metadata.gameEntity[RENDERABLE].generation + ticks : undefined;
  disposeSequence(world, pet, "dialog");
  if (message) delete tooltip.lastTooltip;
  tooltip.dialogs = message
    ? [createDialog(typeof message === "string" ? message : addBackground(
        (Array.isArray(message) ? message : [message]).map(sprite =>
          portrait ? mergeSprites(shadow, sprite) : recolorSprite(sprite, {
            [colors.black]: colors.white,
            [colors.white]: colors.black,
            [colors.yellow]: colors.olive,
          })
        )
      ))]
    : [];
  tooltip.changed = true;
}

function petInterval(world: World, stats: Stats, state: Tameable) {
  return (
    getHasteInterval(world, stats.haste) *
    (state.attributes.moody === false ? 1.1 : 1)
  );
}

export function refreshPetClock(world: World, pet: TypedEntity, stats: Stats, state: Tameable) {
  const clock = world.assertByIdAndComponents(
    requireComponent(pet, MOVABLE).reference, [REFERENCE]
  )[REFERENCE];
  const interval = petInterval(world, stats, state);
  writing(clock);
  clock.delta = Math.min(clock.delta / clock.tick, 1) * interval;
  clock.tick = interval;
}

export function refreshOwnedPetStats(world: World, owner: TypedEntity<"SPAWNABLE">) {
  const ownerId = world.getEntityId(owner);
  for (const pet of world.getEntities([TAMEABLE, STATS, MOVABLE])) {
    const state = pet[TAMEABLE];
    if (state.owner !== ownerId) continue;
    const stats = pet[STATS];
    const next = getPetLevelStats(state, stats.level, classDefinitions[owner[SPAWNABLE].classKey].stats);
    const hasteChanged = stats.haste !== next.haste;
    writing(stats);
    Object.assign(stats, next);
    if (hasteChanged) refreshPetClock(world, pet, stats, state);
    rerenderEntity(world, pet);
  }
}

export function placeTownPet(world: World, streets: Position[]) {
  const walkSpots = shuffle(streets).slice(0, 6);
  if (!walkSpots.length) return;
  const pet = createCell(world, walkSpots[0], "pet", "hidden", false).cell;
  writing(pet.BEHAVIOUR!.patterns.find(pattern => pattern.name === "pet")!.memory).walkSpots = walkSpots;
}

export function initializePet(world: World, pet: TypedEntity) {
  const stats = requireComponent(pet, STATS);
  const traits = shuffle([...petTraits]);
  const state: Tameable = {
    favourites: [choice(...startingFavourites)],
    heartColor: petHeartColor(resolveSprite(requireComponent(pet, SPRITE))),
    stat: choice("hp", "melee", "armor", "haste"),
    attributes: {
      [traits[0]]: true,
      [traits[1]]: true,
      [traits[2]]: false,
      [traits[3]]: false,
    },
    skills: [],
  };
  writing(stats);
  Object.assign(stats, getPetLevelStats(state, stats.level));
  stats.hp = stats.maxHp;
  const frame = entities.createFrame(world, {
    [REFERENCE]: {
      tick: petInterval(world, stats, state),
      delta: 0,
      suspended: false,
      suspensionCounter: -1,
    },
    [RENDERABLE]: { generation: 0 },
  });
  writing(requireComponent(pet, MOVABLE)).reference = world.getEntityId(frame);
  world.addComponentToEntity(pet, TAMEABLE, state);
}

export function ensurePetWeapon(world: World, pet: TypedEntity) {
  if (!pet[EQUIPPABLE]?.weapon) {
    populateItems(world, world.assertComponents(pet, [INVENTORY, "POSITION"]), [
      { weapon: "sword", material: "iron", amount: 0, bound: true },
    ]);
  }
}

function learnPetLevel(
  world: World,
  pet: TypedEntity,
  state: Tameable,
  stats: Stats,
  owner: number
) {
  writing(stats);
  stats.xp -= stats.maxXp;
  stats.level++;
  const classKey = world.getEntityById(owner)?.[SPAWNABLE]?.classKey;
  const next = getPetLevelStats(state, stats.level, classKey && classDefinitions[classKey].stats);
  const hpGain = next.maxHp - stats.maxHp;
  const hasteChanged = stats.haste !== next.haste;
  Object.assign(stats, next);
  stats.hp += hpGain;
  if (hasteChanged) refreshPetClock(world, pet, stats, state);
  replaceSequence<"progress", ProgressSequence>(
    world,
    pet,
    "progress",
    "levelUp",
    {
      level: stats.level,
      ring: 0,
      note: 0,
      xp: 0,
      maxHp: hpGain,
      maxMp: 0,
      maxXp: stats.maxXp,
    }
  );
  if (stats.level > 3) return;

  const skill = choice(
    ...petSkills.filter((skill) => !state.skills.includes(skill))
  );
  writing(state.skills).push(skill);
  if (skill === "attack" || skill === "heal") ensurePetWeapon(world, pet);
  const choices = stats.level === 1 ? fishFavourites
    : stats.level === 2 ? craftedFavourites
    : [...fishFavourites, ...craftedFavourites];
  writing(state.favourites).push(
    choice(...choices.filter(({ item }) => !petFavourite(world, state, item)))
  );
}

export function petRespawnOffset(size: number, origin: Position, target: Position) {
  const x = signedDistance(origin.x, target.x, size);
  const y = signedDistance(origin.y, target.y, size);
  const distance = Math.hypot(x, y) || 1;
  return { x: Math.round(-x / distance), y: Math.round(-y / distance) };
}

export function petKnockout(world: World, pet: TypedEntity) {
  const state = requireComponent(pet, TAMEABLE);
  if (state.ghost) return;
  writing(state);
  delete state.requestedFood;
  state.ghost = requireComponent(pet, SPRITE);
  const sprite = resolveSprite(state.ghost);
  writing(pet);
  pet[SPRITE] = spriteRef(customSprite({
    ...mergeSprites(recolorSprite(sprite, colors.grey), halo),
    name: sprite.name,
  }));
  writing(requireComponent(pet, MOVABLE)).flying = true;
  setPetDialog(world, pet);
  if (hasComponent(pet, ATTACKABLE))
    world.removeComponentFromEntity(pet, ATTACKABLE);
  if (hasComponent(pet, AFFECTABLE))
    world.removeComponentFromEntity(pet, AFFECTABLE);
  rerenderEntity(world, pet);
}

export function revivePet(world: World, pet: TypedEntity) {
  const state = requireComponent(pet, TAMEABLE);
  if (!state.ghost) return;
  writing(pet);
  pet[SPRITE] = state.ghost;
  writing(state);
  delete state.ghost;
  writing(requireComponent(pet, MOVABLE)).flying = false;
  world.addComponentToEntity(pet, ATTACKABLE, { scratchColor: colors.grey });
  world.addComponentToEntity(pet, AFFECTABLE, getEmptyAffectable());
  const stats = requireComponent(pet, STATS);
  writing(stats);
  stats.hp = stats.maxHp;
  setPetDialog(world, pet);
  rerenderEntity(world, pet);
}

export function petFavourite(world: World, state: Tameable, food: PetFood) {
  return state.favourites.find(({ item }) => matchesItem(world, item, food));
}

export function fedStat(value: number, max: number, consumption: StackableConsumption, favourite: boolean) {
  const amount = consumption.percentage
    ? Math.round((max * consumption.amount) / 100)
    : consumption.amount;
  return Math.min(max, value + amount * (favourite ? 2 : 1));
}

export function getPetConsumption(
  food: TypedEntity<"ITEM">
): StackableConsumption | undefined {
  const item = food[ITEM];
  if ((item.stat === "hp" || item.stat === "mp") && !item.material)
    return { countable: item.stat, amount: 1 };
  return item.consume === "potion" && item.material && item.stat
    ? consumptionConfigs.potion?.[item.material]?.[item.stat]
    : getItemConsumption(food);
}

const isWaterBucket = (item: PetFood) =>
  item.consume === "bucket" && item.element === "water";

export function isPetOffering(
  world: World,
  pet: TypedEntity,
  giver: TypedEntity,
  food: TypedEntity<"ITEM">
) {
  const state = pet[TAMEABLE];
  const stats = pet[STATS];
  if (
    !state ||
    !stats ||
    !giver[PLAYER] ||
    food[ITEM].amount < 1 ||
    (!state.ghost && stats.hp <= 0) ||
    (state.owner !== undefined && state.owner !== world.getEntityId(giver))
  )
    return false;
  const favourite = petFavourite(world, state, food[ITEM]);
  if (state.ghost || state.owner === undefined) return !!favourite;
  if (favourite) return true;
  if (isWaterBucket(food[ITEM])) return state.thirsty || stats.hp < stats.maxHp;
  const effect = getPetConsumption(food);
  return (
    !!effect &&
    effect.amount > 0 &&
    (effect.countable === "hp" || effect.countable === "mp") &&
    stats.hp < stats.maxHp
  );
}

export function dropPetXp(world: World, pet: TypedEntity, owner: number, amount: number) {
  if (requireComponent(pet, STATS).level >= petLevels.length - 1) return;
  const xp = createItemAsDrop(world, requireComponent(pet, "POSITION"), entities.createItem, {
    [ITEM]: { stat: "xp", amount },
    [SPRITE]: none,
  }, false);
  const drop = world.assertByIdAndComponents(xp[ITEM].carrier, ["LOOTABLE", "HOOKABLE"]);
  writing(drop.LOOTABLE).offering = { pet: world.getEntityId(pet), owner };
  world.removeComponentFromEntity(drop, "HOOKABLE");
}

export function gainPetXp(
  world: World,
  pet: TypedEntity,
  owner: number,
  amount: number
) {
  const state = pet[TAMEABLE];
  const stats = pet[STATS];
  if (!state || !stats || stats.hp <= 0 || stats.level >= petLevels.length - 1)
    return;
  writing(stats);
  stats.xp += amount;
  if (stats.xp < stats.maxXp) return;
  learnPetLevel(world, pet, state, stats, state.owner ?? owner);
  if (state.owner === undefined) {
    writing(state);
    state.owner = owner;
    writing(requireComponent(pet, FOG)).type = "float";
    writing(requireComponent(pet, BELONGABLE)).faction = "settler";
    setPetDialog(world, pet);
  }
}

export function feedPet(
  world: World,
  pet: TypedEntity,
  giver: TypedEntity,
  food: TypedEntity<"ITEM">
): boolean {
  const state = pet[TAMEABLE];
  const self = giver === pet;
  if (
    !state ||
    food[ITEM].amount < 1 ||
    !pet[INVENTORY]?.items.includes(world.getEntityId(food)) ||
    (!self && !isPetOffering(world, pet, giver, food))
  )
    return false;
  const item = food[ITEM];
  const favourite = petFavourite(world, state, item);
  if ((state.ghost || (!self && state.owner === undefined)) && !favourite)
    return false;
  const water = isWaterBucket(item);
  const consumption = getPetConsumption(food);
  if (!water && (!consumption || consumption.amount <= 0)) return false;
  const stats = requireComponent(pet, STATS);
  if (
    self &&
    (state.ghost ||
      !consumption ||
      consumption.countable === "xp" ||
      stats.hp >= stats.maxHp)
  )
    return false;

  const requested = !self && state.requestedFood && matchesItem(world, state.requestedFood, item);
  writing(state);
  if (requested || state.ghost) delete state.requestedFood;
  const stat = !state.ghost && consumption?.countable === "xp" ? "xp" : "hp";
  const before = stats[stat];
  spendItem(world, pet, { ...item, amount: 1 }, food);
  if (water) {
    addToInventory(
      world,
      pet,
      { [ITEM]: { consume: "bucket", material: item.material, amount: 1 } },
      1
    );
    writing(stats);
    stats.hp = Math.min(
      stats.maxHp,
      stats.hp + (state.attributes.thirst === true ? 4 : 2)
    );
    writing(state);
    state.thirsty = false;
    dropPetXp(world, pet, world.getEntityId(giver), 1);
  } else if (state.ghost) {
    revivePet(world, pet);
  } else if (consumption) {
    const max =
      stat === "hp" ? stats.maxHp : stats.maxXp;
    writing(stats);
    stats[stat] = fedStat(stats[stat], max, consumption, !!favourite);
    const xp = item.consume === "potion" && item.material === "gold"
      ? 1 : (favourite?.xp ?? 0) + Number(!!requested);
    if (xp && (!self || state.owner !== undefined))
      dropPetXp(world, pet, state.owner ?? world.getEntityId(giver), xp);
  }
  showStatGain(world, pet, stat, Math.ceil(stats[stat] - before));
  showPetHeart(world, pet);
  return true;
}

export const petHeart = (state: Tameable) => recolorSprite(heart, state.heartColor ?? colors.red);

export function showPetHeart(world: World, pet: TypedEntity) {
  const state = requireComponent(pet, TAMEABLE);
  setPetDialog(world, pet);
  const tooltip = requireComponent(pet, TOOLTIP);
  writing(tooltip);
  tooltip.idle = petHeart(state);
  tooltip.override = "idle";
  tooltip.changed = true;
  writing(state);
  state.expressionUntil = world.metadata.gameEntity[RENDERABLE].generation + 6;
  rerenderEntity(world, pet);
}
