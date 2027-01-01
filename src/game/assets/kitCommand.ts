import { writing } from "../../engine/changes";
import { World } from "../../engine";
import { elements, ITEM, materials } from "../../engine/components/item";
import { slots } from "../../engine/components/equippable";
import { STATS, UnitStat, unitStats } from "../../engine/components/stats";
import { TypedEntity } from "../../engine/entities";
import { getStackable } from "../../engine/systems/collect";
import { rerenderEntity } from "../../engine/systems/renderer";
import { populateItems } from "../../bindings/creation";
import { builtInKits } from "../balancing/kits";
import { checkUnlocks } from "../unlocks";
import { sorted } from "../math/std";
import { commandItems, itemArgumentCount } from "./commandItems";
import { createText } from "./ui";
import { disposeEntity } from "../../engine/systems/map";
import { removeFromInventory } from "../../engine/systems/trigger";
import {
  kitItemNames,
  kitSlots,
  kitVariants,
  rollKit,
  setKitStat,
} from "./kitItems";
import { queueMessage } from "./utils";

const operations = ["list", "create", "copy", "delete", "edit", "give", "wipe"];
export const kitUsage = `/kit <${operations.join("|")}>`;
const storageKey = "alive.kits";

function kitLibrary() {
  const kits = new Map<string, string[]>(Object.entries(builtInKits));
  const custom = new Map<string, string[]>();
  const stored: unknown = JSON.parse(localStorage.getItem(storageKey) || "{}");
  if (stored && typeof stored === "object") {
    for (const [name, entries] of Object.entries(stored)) {
      if (
        Object.hasOwn(builtInKits, name) ||
        !Array.isArray(entries) ||
        !entries.every((entry) => typeof entry === "string")
      )
        continue;
      custom.set(name, entries);
      kits.set(name, entries);
    }
  }
  return { kits, custom };
}

export function executeKit(
  world: World,
  entity: TypedEntity,
  args: string[],
  defaultStat: (stat: UnitStat) => number
) {
  const [verb, name, action, ...itemArgs] = args;
  const list = (lines: string[]) =>
    lines.forEach((line, index) =>
      queueMessage(world, entity, {
        line: createText(line),
        orientation: "up",
        delay: (index + 1) * 350,
        fast: false,
      })
    );
  if (!args.length) return list(sorted(operations).map((op) => `/kit ${op}`));
  if (verb === "wipe" && args.length === 1) {
    const hero = world.assertComponents(entity, ["INVENTORY"]);
    for (const id of [...hero.INVENTORY.items]) {
      const item = world.assertByIdAndComponents(id, [ITEM]);
      removeFromInventory(world, hero, item);
      disposeEntity(world, item);
    }
    return;
  }
  let library: ReturnType<typeof kitLibrary>;
  try {
    library = kitLibrary();
  } catch {
    return "Cannot read kits!";
  }
  const { kits, custom } = library;
  const known = kits.get(name);
  const absent = (key: string) => `No kit "${key}"!`;
  if (verb === "list" && args.length <= 2) {
    const lines = name ? known : sorted([...kits.keys()]);
    if (!lines) return absent(name);
    if (!lines.length) return name ? "Kit is empty!" : "No kits!";
    return list(lines);
  }
  if (verb === "give" && args.length === 2) {
    if (!known) return absent(name);
    if (!known.length) return "Kit is empty!";
    const items = rollKit(known);
    if (typeof items === "string") return items;
    const hero = world.assertComponents(entity, [
      "INVENTORY",
      "POSITION",
      STATS,
    ]);
    items.forEach((item, i) => {
      if (item.stat && !item.consume) {
        setKitStat(
          hero[STATS],
          item.stat,
          known[i].includes(" ") ? item.amount : defaultStat(item.stat)
        );
      } else if (item.amount > 0) {
        const equipment = slots.some((slot) => item[slot]);
        const stack = !equipment && getStackable(world, hero, item);
        if (stack) writing(stack[ITEM]).amount += item.amount;
        else populateItems(world, hero, [item], equipment);
        if (item.stackable === "gem") checkUnlocks(world);
      }
    });
    rerenderEntity(world, hero);
    return;
  }
  if (
    (verb === "delete" || verb === "edit") &&
    Object.hasOwn(builtInKits, name)
  )
    return "Built-in kit! Use /kit copy.";
  if (
    (verb === "create" && args.length === 2) ||
    (verb === "copy" && args.length === 3)
  ) {
    if (verb === "copy" && !known) return absent(name);
    const target = verb === "copy" ? action : name;
    if (kits.has(target)) return "Kit already exists!";
    if (!/^[\w-]+$/.test(target) || operations.includes(target))
      return "Invalid kit name!";
    custom.set(target, verb === "copy" && known ? [...known] : []);
  } else if (verb === "delete" && args.length === 2) {
    if (!known) return absent(name);
    custom.delete(name);
  } else if (
    verb === "edit" &&
    ["add", "remove"].includes(action) &&
    itemArgs.length >= 1 &&
    itemArgs.length <= itemArgumentCount
  ) {
    if (!known) return absent(name);
    const entry = itemArgs.join(" ");
    if (action === "add") {
      const variants = kitVariants(itemArgs);
      if (typeof variants === "string") return variants;
      custom.set(name, [...known, entry]);
    } else {
      const index = known.indexOf(entry);
      if (index === -1) return "No such kit entry!";
      custom.set(
        name,
        known.filter((_, i) => i !== index)
      );
    }
  } else {
    return kitUsage;
  }
  try {
    localStorage.setItem(
      storageKey,
      JSON.stringify(Object.fromEntries(custom))
    );
  } catch {
    return "Cannot save kits!";
  }
}

export function completeKit(
  words: string[],
  statAmount: (stat: UnitStat) => number | undefined
): readonly string[] {
  let library: ReturnType<typeof kitLibrary>;
  try {
    library = kitLibrary();
  } catch {
    return [];
  }
  const { kits, custom } = library;
  const [verb, name, action, itemName] = words;
  if (words.length === 1) return operations;
  if (words.length === 2 && ["list", "copy", "give"].includes(verb))
    return [...kits.keys()];
  if (words.length === 2 && ["edit", "delete"].includes(verb))
    return [...custom.keys()];
  if (verb !== "edit" || !custom.has(name)) return [];
  if (words.length === 3) return ["add", "remove"];
  const prefix = words.slice(3, -1).join(" ");
  if (action === "remove")
    return kits
      .get(name)!
      .flatMap((entry) =>
        (prefix ? entry.startsWith(prefix + " ") : true)
          ? entry.split(" ").slice(words.length - 4, words.length - 3)
          : []
      );
  if (action !== "add") return [];
  const last = words[words.length - 1];
  const alternatives = last.slice(0, last.lastIndexOf("|") + 1);
  const withPrefix = (values: readonly string[]) =>
    values.map((value) => alternatives + value);
  if (words.length === 4)
    return withPrefix([...Object.keys(commandItems), ...Object.keys(kitSlots)]);
  const names = kitItemNames(itemName);
  if (!names.every((name) => Object.hasOwn(commandItems, name))) return [];
  const bases = names.map((name) => commandItems[name]);
  if (words.length === 5)
    return withPrefix(
      bases.map((base) =>
        base.stat
          ? String(statAmount(base.stat) ?? 1)
          : base.stackable || base.consume
          ? "10"
          : "1"
      )
    );
  const choices =
    words.length === 6
      ? [...materials, "default", "random"]
      : words.length === 7
      ? [
          ...(bases.some((base) => base.consume === "potion")
            ? unitStats
            : elements),
          "default",
          "random",
        ]
      : words.length <= 3 + itemArgumentCount
      ? [...elements, "default", "random"]
      : [];
  return withPrefix(
    choices.filter((value) => {
      const args = [...words.slice(3, -1), value];
      return (
        typeof kitVariants(args) !== "string" ||
        (words.length === 6 &&
          typeof kitVariants([...args, "random"]) !== "string")
      );
    })
  );
}
