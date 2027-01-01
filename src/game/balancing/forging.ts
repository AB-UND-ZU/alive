import { writing } from "../../engine/changes";
import { requireComponent, TypedEntity } from "../../engine/entities";
import { getPopupPlayer } from "../../engine/players";
import { World } from "../../engine";
import { Inventory, INVENTORY } from "../../engine/components/inventory";
import {
  Element,
  elements,
  ITEM,
  Item,
  Material,
  materials,
} from "../../engine/components/item";
import { matchesItem } from "../../engine/systems/popup";
import { choice, normalize, random, repeat } from "../math/std";
import {
  FORGABLE,
  ForgeStep,
} from "../../engine/components/forgable";
import { getSequence } from "../../engine/systems/sequence";
import {
  calculateDamage,
  createAmountMarker,
} from "../../engine/systems/damage";
import { STATS } from "../../engine/components/stats";
import { PLAYER } from "../../engine/components/player";
import { play } from "../sound";
import { rerenderEntity } from "../../engine/systems/renderer";

const forgableMaterials = materials.slice(0, -1);
const harvestMaterials: Material[] = ["wood", "iron"];
const accessoryMaterials: Material[] = ["wood", "iron"];
const forgableElements = [...elements];
const forgableConfigs: {
  item: Omit<Item, "carrier" | "bound" | "amount">;
  materials: Material[];
  materialCost: number;
  elements: Element[];
}[] = [
  {
    item: { weapon: "sword" },
    materials: forgableMaterials,
    materialCost: 5,
    elements: forgableElements,
  },
  {
    item: { weapon: "spear", skill: "spear" },
    materials: forgableMaterials,
    materialCost: 6,
    elements: forgableElements,
  },
  {
    item: { weapon: "wand", skill: "wand" },
    materials: forgableMaterials,
    materialCost: 6,
    elements: forgableElements,
  },
  {
    item: { offhand: "shield" },
    materials: forgableMaterials,
    materialCost: 6,
    elements: forgableElements,
  },
  {
    item: { spell: "wave" },
    materials: forgableMaterials,
    materialCost: 4,
    elements: forgableElements,
  },
  {
    item: { spell: "beam" },
    materials: forgableMaterials,
    materialCost: 4,
    elements: forgableElements,
  },
  {
    item: { spell: "trap" },
    materials: forgableMaterials,
    materialCost: 4,
    elements: forgableElements,
  },
  {
    item: { spell: "dash" },
    materials: forgableMaterials,
    materialCost: 4,
    elements: forgableElements,
  },
  {
    item: { accessory: "ring" },
    materials: forgableMaterials,
    materialCost: 3,
    elements: forgableElements,
  },
  {
    item: { accessory: "amulet" },
    materials: forgableMaterials,
    materialCost: 3,
    elements: forgableElements,
  },
  {
    item: { accessory: "torch" },
    materials: accessoryMaterials,
    materialCost: 4,
    elements: [],
  },
  {
    item: { accessory: "boots" },
    materials: accessoryMaterials,
    materialCost: 6,
    elements: [],
  },
  {
    item: { skill: "bow" },
    materials: forgableMaterials,
    materialCost: 3,
    elements: [],
  },
  {
    item: { skill: "slash" },
    materials: forgableMaterials,
    materialCost: 3,
    elements: [],
  },
  {
    item: { skill: "block" },
    materials: forgableMaterials,
    materialCost: 3,
    elements: [],
  },
  {
    item: { skill: "zap" },
    materials: forgableMaterials,
    materialCost: 3,
    elements: [],
  },
  {
    item: { skill: "totem" },
    materials: forgableMaterials,
    materialCost: 3,
    elements: [],
  },
  {
    item: { tool: "hammer" },
    materials: ["wood"],
    materialCost: 5,
    elements: [],
  },
  {
    item: { tool: "axe" },
    materials: harvestMaterials,
    materialCost: 5,
    elements: [],
  },
  {
    item: { tool: "shovel" },
    materials: harvestMaterials,
    materialCost: 5,
    elements: [],
  },
  {
    item: { tool: "pickaxe" },
    materials: harvestMaterials,
    materialCost: 5,
    elements: [],
  },
  {
    item: { tool: "hook" },
    materials: harvestMaterials,
    materialCost: 5,
    elements: [],
  },
];

export const forgableSlots = [
  "weapon",
  "offhand",
  "spell",
  "skill",
  "accessory",
  "tool",
] as const;

export type ForgeOption = {
  base: Omit<Item, "carrier" | "bound">;
  add: Omit<Item, "carrier" | "bound">;
  result: Omit<Item, "carrier" | "bound" | "amount">;
};
export type ForgeOptionResult = Omit<ForgeOption, "result"> & {
  result: Omit<Item, "carrier" | "bound">;
};

export const getForgeOptions = (item: Item): ForgeOptionResult[] => {
  const { weapon, spell, material, element, element2, element3 } = item;
  const slot = forgableSlots.find((slot) => item[slot]);
  const config = slot && forgableConfigs.find((config) => config.item[slot] === item[slot]);
  if (!config || !material) return [];

  const base = { ...config.item, material, element, element2, element3, amount: 1 };
  const options: ForgeOptionResult[] = [];
  const nextMaterial = materials[materials.indexOf(material) + 1];
  if (config.materials.includes(material) && nextMaterial)
    options.push({
      base: item,
      add: { stackable: "resource", material: nextMaterial, amount: config.materialCost },
      result: { ...base, material: nextMaterial },
    });

  if (element3 || (!config.materials.includes(material) && material !== "ruby"))
    return options;

  for (const essence of config.elements) {
    if (
      (weapon || spell) &&
      ((element === "fire" && essence === "water") ||
        (element === "water" && essence === "fire"))
    ) continue;
    if (element2 && (!weapon || element !== element2 || essence !== element))
      continue;
    const infusion = element2 ? "element3" : element ? "element2" : "element";
    options.push({
      base: item,
      add: { stackable: "resource", material: "wood", element: essence, amount: 1 },
      result: { ...base, [infusion]: essence },
    });
  }
  return options;
};

export type ForgeStatus = {
  forgeable: boolean;
  duplicate: boolean;
  insufficient?: Omit<Item, "carrier" | "bound">;
  baseItem?: Omit<Item, "carrier" | "bound">;
  addItem?: Omit<Item, "carrier" | "bound">;
  resultItem?: Omit<Item, "carrier" | "bound">;
};

const notForgable = {
  forgeable: false,
  duplicate: false,
};

export const getForgeStatus = (
  world: World,
  entity?: TypedEntity,
  firstIndex?: number,
  secondIndex?: number,
  selectedIndex?: number
): ForgeStatus => {
  const baseIndex = firstIndex ?? selectedIndex;
  const addIndex =
    firstIndex === undefined ? undefined : secondIndex ?? selectedIndex;

  if (!entity || !entity[INVENTORY] || baseIndex === undefined)
    return notForgable;

  const inventoryItems = (entity[INVENTORY] as Inventory).items.map((itemId) =>
    world.assertByIdAndComponents(itemId, [ITEM])
  );
  const baseItem = inventoryItems[baseIndex];

  if (!baseItem) return notForgable;

  const options = getForgeOptions(baseItem[ITEM]);

  if (options.length === 0) {
    return { ...notForgable, baseItem: baseItem[ITEM] };
  } else if (addIndex === undefined) {
    // indicated valid base item
    return {
      forgeable: true,
      duplicate: false,
      baseItem: baseItem[ITEM],
    };
  }

  const addItem = inventoryItems[addIndex];

  if (!addItem) return { ...notForgable, baseItem: baseItem[ITEM] };

  if (baseIndex === addIndex)
    return {
      forgeable: false,
      duplicate: true,
      baseItem: baseItem[ITEM],
      addItem: addItem[ITEM],
    };

  const targetOption = options.find((option) =>
    matchesItem(world, addItem[ITEM], option.add)
  );

  if (!targetOption)
    return { ...notForgable, baseItem: baseItem[ITEM], addItem: addItem[ITEM] };

  const insufficientMaterials = addItem[ITEM].amount < targetOption.add.amount;

  return {
    forgeable: !insufficientMaterials,
    duplicate: false,
    insufficient: insufficientMaterials ? addItem[ITEM] : undefined,
    baseItem: baseItem[ITEM],
    addItem: targetOption.add,
    resultItem: secondIndex === undefined ? undefined : targetOption.result,
  };
};

const forgeSlots = 10;
export const forgeTicks = 3;
export const hittingOffset = 2;
export const hittingWidth = 15;
export const hittingArea = 6;

export const forgeHitIndex = (elapsed: number, tick: number) => {
  const phase = elapsed / (tick * forgeTicks);
  return Math.round(Math.abs((phase % 2) - 1) * (hittingWidth - 1));
};

const stepWidths: Record<Element | Material, number> = {
  wood: 5,
  iron: 4,
  gold: 3,
  diamond: 2,
  ruby: 1,
  air: 1,
  fire: 1,
  water: 1,
  earth: 1,
};

export const forgingCompleted = (entity: TypedEntity) =>
  entity[FORGABLE] &&
  entity[FORGABLE].steps.length === entity[FORGABLE].progress;

export const forgingFailed = (entity: TypedEntity) => {
  const forge = requireComponent(entity, FORGABLE);
  return forge?.steps[forge.progress]?.result === "failed" && !forge.lastAction;
};

export const getForgingSteps = (forgeStatus: ForgeStatus) => {
  const { forgeable, addItem, resultItem } = forgeStatus;
  if (!forgeable || !addItem || !resultItem) return [];

  const items = [...repeat(addItem, addItem.amount), resultItem];

  // ensure no offset is repeated
  const steps: ForgeStep[] = [];
  let offset = -1;
  for (const item of items) {
    const width = stepWidths[item.element || item.material || "wood"];
    const gap = hittingArea - width;
    let newOffset = random(0, gap);
    if (newOffset === offset) {
      newOffset = normalize(newOffset + choice(-1, 1), gap + 1);
    }
    offset = newOffset;
    steps.push({
      width,
      offset,
      item,
    });
  }
  return steps;
};

export const chooseForgeTarget = (step: ForgeStep, previous?: number) => {
  const cells = Array.from({ length: step.width }, (_, i) => step.offset + i);
  return step.width === 1
    ? step.offset
    : choice(...cells.filter((cell) => cell !== previous));
};

export const performForgeHit = (world: World, entity: TypedEntity<"FORGABLE">) => {
  const popupSequence = getSequence(world, entity, "popup");
  const forge = entity[FORGABLE];
  const step = forge.steps[forge.progress];
  const heroEntity = getPopupPlayer(world, entity, [PLAYER, STATS]);
  const hitIndex = forge.hitIndex;

  if (
    !popupSequence ||
    !step ||
    !heroEntity ||
    hitIndex === undefined ||
    forge.lastAction !== "trigger"
  )
    return;

  if (hitIndex < hittingOffset || hitIndex >= hittingArea + hittingOffset) {
    // outside of anvil, hit self
    writing(forge);
    forge.lastAction = "ouch";

    const { damage, hp } = calculateDamage(world, { true: 1 }, {}, heroEntity);
    writing(heroEntity[STATS]).hp = hp;

    play(world, undefined, "magic", { intensity: damage });

    // add hit marker
    createAmountMarker(world, heroEntity, -damage, "up", "true");
  } else if (
    hitIndex < hittingOffset + step.offset ||
    hitIndex >= hittingOffset + step.offset + step.width
  ) {
    // miss
    writing(forge);
    forge.lastAction = "miss";
    play(world, undefined, "anvil");
    play(world, undefined, "cling");
  } else {
    writing(forge);
    forge.lastAction = "hit";
    play(world, undefined, "anvil");
  }

  const perfect = hitIndex === hittingOffset + (forge.target ?? step.offset);
  if (forge.lastAction === "hit") {
    writing(step);
    step.result = perfect ? "ace" : "hit";
    if (perfect) play(world, undefined, "ace", { delay: 90 });
  } else {
    const occupied = forge.steps.reduce(
      (slots, step) => slots + 1 + (step.misses?.length ?? 0),
      0
    );
    writing(step);
    if (occupied >= forgeSlots) step.result = "failed";
    else writing((step.misses ??= [])).push(forge.lastAction);
  }
  writing(forge);
  if (!perfect) forge.imperfect = true;
  forge.xp = Math.max(
    0,
    (forge.xp ?? 0) + (perfect ? 1 : forge.lastAction === "hit" ? 0 : -1)
  );
  if (!forge.imperfect && forge.xp === forge.steps.length) forge.xp += 1;
  rerenderEntity(world, entity);
};
