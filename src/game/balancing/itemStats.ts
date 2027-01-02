import { writing } from "../../engine/changes";
import { Element, ItemStats } from "../../engine/components/item";

export function addItemStats(stats: ItemStats, modifiers?: Partial<ItemStats>) {
  if (!modifiers) return;
  for (const stat of Object.keys(modifiers) as (keyof ItemStats)[]) {
    const amount = modifiers[stat];
    if (typeof amount === "number" && typeof stats[stat] === "number")
      (writing(stats)[stat] as number) += amount;
  }
}

export function keepsWeaponEnchantment(
  enchantment: Element | undefined,
  elemental: Element | undefined
): enchantment is Element {
  return !!enchantment && (
    !elemental || enchantment === "water" ||
    (elemental === "air" && enchantment === "air")
  );
}

export function elementalWeaponStats(stats: ItemStats, element: Element, rank: number): ItemStats {
  switch (element) {
    case "fire": return { ...stats, burn: 2 * rank, range: 1 };
    case "water": return { ...stats, flux: 1 };
    case "earth": return { ...stats, heal: rank };
    case "air": return { ...stats, true: stats.true + stats.melee + stats.magic, melee: 0, magic: 0 };
  }
}
