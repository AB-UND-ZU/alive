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

export function parseGiveItem(
  itemName: string,
  amountText?: string,
  material?: string,
  element?: string,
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

  return { ...item, amount };
}
