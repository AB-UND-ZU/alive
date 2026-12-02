import type { Tameable } from "../../engine/components/tameable";
import type { Attributes } from "../../engine/components/stats";

export const petLevels = [
  { hp: 25, power: 0, armor: 1, resist: 2, haste: 1, maxXp: 3 },
  { hp: 30, power: 0, armor: 1, resist: 2, haste: 2, maxXp: 10 },
  { hp: 37, power: 1, armor: 1, resist: 2, haste: 2, maxXp: 25 },
  { hp: 45, power: 2, armor: 1, resist: 2, haste: 2, maxXp: 50 },
  { hp: 55, power: 2, armor: 2, resist: 2, haste: 2, maxXp: 99 },
  { hp: 70, power: 2, armor: 2, resist: 2, haste: 3, maxXp: Infinity },
];

export function getPetLevelStats(state: Tameable, level: number, bonus?: Attributes) {
  const base = petLevels[level];
  const hpBonus =
    (state.stat === "hp" ? 15 : 0) +
    (state.attributes.survival === false ? 10 : 0);
  return {
    maxHp: Math.round(base.hp * (100 + hpBonus) / 100),
    maxXp: base.maxXp,
    power: base.power + Number(state.stat === "melee") + Number(state.attributes.moody === true) + (bonus?.power ?? 0),
    armor: base.armor + Number(state.stat === "armor") + Number(state.attributes.movement === false) + (bonus?.armor ?? 0),
    resist: base.resist + (bonus?.resist ?? 0),
    haste: base.haste + Number(state.stat === "haste") + Number(state.attributes.distance === false) + (bonus?.haste ?? 0),
    wisdom: bonus?.wisdom ?? 0,
    vision: bonus?.vision ?? 0,
    damp: bonus?.damp ?? 0,
    thaw: bonus?.thaw ?? 0,
    spike: bonus?.spike ?? 0,
  };
}

export const startingFavourites: Tameable["favourites"] = [
  { item: { stackable: "salmon" }, xp: 1 },
  { item: { stackable: "pike" }, xp: 1 },
];

export const fishFavourites: Tameable["favourites"] = [
  { item: { stackable: "tuna" }, xp: 2 },
  { item: { stackable: "cod" }, xp: 2 },
];

export const craftedFavourites: Tameable["favourites"] = [
  { item: { stackable: "soup" }, xp: 2 },
  { item: { stackable: "toast" }, xp: 2 },
  { item: { stackable: "curry" }, xp: 3 },
  { item: { stackable: "juice" }, xp: 3 },
  { item: { stackable: "tea" }, xp: 4 },
  { item: { stackable: "granola" }, xp: 4 },
  { item: { consume: "potion", material: "gold", stat: "hp" }, xp: 1 },
  { item: { consume: "potion", material: "gold", stat: "mp" }, xp: 1 },
];
