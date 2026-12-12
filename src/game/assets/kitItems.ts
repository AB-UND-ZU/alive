import { accessories } from "../../engine/components/equippable";
import {
  elements,
  Item,
  materials,
  offhands,
  skills,
  spells,
  tools,
  weapons,
} from "../../engine/components/item";
import { UnitStat, unitStats, UnitStats } from "../../engine/components/stats";
import { commandItems, parseGiveItem } from "./commandItems";
import { clamp } from "../math/std";
import { missing } from "./sprites";
import { getMaxCounter } from "./ui";
import { getItemSprite } from "./utils";

export const kitSlots: Record<string, readonly string[]> = {
  weapon: weapons,
  skill: skills,
  spell: spells,
  offhand: offhands,
  tool: tools,
  accessory: accessories,
  jewelry: ["ring", "amulet"],
};

export const kitItemNames = (word: string) => [
  ...new Set(
    word
      .split("|")
      .flatMap((name) =>
        Object.hasOwn(kitSlots, name) ? kitSlots[name] : [name]
      )
  ),
];

function choices(word: string | undefined, random: readonly string[] = []) {
  if (word === undefined) return [undefined];
  return [
    ...new Set(
      word
        .split("|")
        .flatMap((value) =>
          value === "random" && random.length ? random : [value]
        )
    ),
  ];
}

export function kitVariants([name, number, material, element, element2, element3]: string[]):
  | Item[]
  | string {
  const names = kitItemNames(name);
  const amounts = choices(number);
  for (const amount of amounts) {
    if (
      amount !== undefined &&
      (!/^-?\d+$/.test(amount) || !Number.isSafeInteger(Number(amount)))
    )
      return `No number "${amount}"!`;
  }
  const mats = choices(material, materials);
  const second = choices(element2, elements);
  const third = choices(element3, elements);
  const variants: Item[] = [];
  for (const itemName of names) {
    if (!Object.hasOwn(commandItems, itemName)) return `No item "${itemName}"!`;
    const base = commandItems[itemName];
    const effects = choices(
      element,
      base.consume === "potion" ? unitStats : elements
    );
    const infusions = effects.flatMap(effect =>
      second.flatMap(next => third.map(last => [effect, next, last] as const))
    );
    const variable =
      names.length > 1 ||
      Object.hasOwn(kitSlots, name) ||
      mats.length > 1 ||
      infusions.length > 1 ||
      material === "random" ||
      element === "random";
    for (const mat of mats) {
      for (const [effect, next, last] of infusions) {
        if ([mat, effect, next, last].includes("")) return "Empty kit choice!";
        const item = parseGiveItem(
          itemName,
          undefined,
          mat,
          effect === "default" ? undefined : effect,
          next === "default" ? undefined : next,
          last === "default" ? undefined : last,
          base.stackable || base.consume ? 10 : 1
        );
        if (typeof item === "string") return item;
        if (effect === "default") delete item.element;
        if (variable && getItemSprite(item).id === missing.id) continue;
        for (const amount of amounts) {
          const qty = amount === undefined ? item.amount : Number(amount);
          if (qty < 0 && !base.stat) return "Item amount cannot be negative!";
          variants.push({ ...item, amount: qty });
        }
      }
    }
  }
  return variants.length ? variants : "No matching variant!";
}

export function rollKit(
  entries: string[],
  random = Math.random
): Item[] | string {
  const items: Item[] = [];
  for (const entry of entries) {
    const variants = kitVariants(entry.split(" "));
    if (typeof variants === "string") return variants;
    items.push(
      variants[
        variants.length === 1 ? 0 : Math.floor(random() * variants.length)
      ]
    );
  }
  return items;
}

export function setKitStat(stats: UnitStats, stat: UnitStat, amount: number) {
  const max = getMaxCounter(stat);
  stats[stat] = max ? clamp(amount, 0, stats[max]) : amount;
}
