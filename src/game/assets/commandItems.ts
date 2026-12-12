import {
  Element,
  elements,
  Item,
  mainWeapons,
  Material,
  materials,
  offhands,
  skills,
  skillWeapons,
  spells,
  stackables,
  stackableKey,
  tools,
} from "../../engine/components/item";
import { accessories } from "../../engine/components/equippable";
import { UnitStat, unitStats } from "../../engine/components/stats";

export const commandItems: Record<
  string,
  Omit<Item, "carrier" | "amount" | "bound">
> = {};
mainWeapons.forEach((weapon) => {
  commandItems[weapon] = { weapon, material: "wood" };
});
skillWeapons.forEach((weapon) => {
  commandItems[weapon] = { weapon, skill: weapon, material: "wood" };
});
offhands.forEach((offhand) => {
  commandItems[offhand] = { offhand, material: "wood" };
});
spells.forEach((spell) => {
  commandItems[spell] = { spell, material: "wood" };
});
skills.forEach((skill) => {
  // don't override skill weapons
  if (skill in commandItems) return;

  commandItems[skill] = { skill, material: "wood" };
});
tools.forEach((tool) => {
  commandItems[tool] = { tool, material: "wood" };
});
stackables.forEach((stackable) => {
  commandItems[stackableKey(stackable)] = { stackable };
});
materials.forEach((material) => {
  commandItems[material] = { stackable: "resource", material };
});
elements.forEach((element) => {
  commandItems[element] = { stackable: "resource", material: "wood", element };
});
accessories.forEach((accessory) => {
  commandItems[accessory] = {
    accessory,
    material:
      accessory === "map" ? "gold" : accessory === "compass" ? "iron" : "wood",
  };
});
unitStats.forEach((stat) => {
  commandItems[stat] = { stat };
});
commandItems.key = { consume: "key", material: "iron" };
commandItems.potion = { consume: "potion", material: "wood" };
commandItems.bucket = { consume: "bucket", material: "iron" };

export const itemArgumentCount = 6;

export function extraElementOptions(
  item: Partial<Item>,
  slot: "element2" | "element3"
): readonly Element[] {
  if (!item.material || !item.element) return [];
  if (slot === "element3") return item.weapon && item.element2 ? elements : [];
  return item.weapon || item.spell || item.offhand ||
    item.accessory === "ring" || item.accessory === "amulet"
    ? elements
    : [];
}

export function parseGiveItem(
  itemName: string,
  amountText?: string,
  material?: string,
  element?: string,
  element2?: string,
  element3?: string,
  defaultAmount = 1
): Item | string {
  if (!Object.hasOwn(commandItems, itemName)) {
    return `No item "${itemName}"!`;
  }

  const item = { ...commandItems[itemName] };
  const amount =
    amountText !== undefined ? parseInt(amountText) : defaultAmount;

  if (isNaN(amount)) {
    return `No number "${amountText}"!`;
  }

  if (item.consume === "potion") {
    const stat = element;
    if (!stat) {
      return `No "${itemName}" stat!`;
    } else if (!unitStats.includes(stat as UnitStat)) {
      return `No stat "${stat}"!`;
    } else {
      item.stat = stat as UnitStat;
      element = undefined;
    }
  }

  if (material === "default") {
    item.material = undefined;
  } else if (material && !materials.includes(material as Material)) {
    return `No material "${material}"!`;
  } else if (material) {
    item.material = material as Material;
  }

  if (element && !elements.includes(element as Element)) {
    return `No element "${element}"!`;
  } else if (element) {
    item.element = element as Element;
  }

  for (const [slot, value] of [["element2", element2], ["element3", element3]] as const) {
    if (!value) continue;
    if (!elements.includes(value as Element)) return `No element "${value}"!`;
    if (!extraElementOptions(item, slot).length)
      return `No ${slot === "element2" ? "second" : "third"} element for "${itemName}"!`;
    item[slot] = value as Element;
  }

  return { ...item, amount };
}
