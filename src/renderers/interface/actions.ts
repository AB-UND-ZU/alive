import { customSprite, resolveSprite } from "../../game/assets/spriteIds";
import { World } from "../../engine";
import { TypedEntity } from "../../engine/entities";
import { PLAYER } from "../../engine/components/player";
import { isActionable } from "../../engine/systems/freeze";
import {
  getQuickSlot,
  getActivePopup,
  getTab,
  getTabSelections,
  isInTab,
} from "../../engine/systems/popup";
import { ITEM, Item, rechargables } from "../../engine/components/item";
import { CONDITIONABLE } from "../../engine/components/conditionable";
import { INVENTORY } from "../../engine/components/inventory";
import { EQUIPPABLE } from "../../engine/components/equippable";
import { SPRITE } from "../../engine/components/sprite";
import { STATS } from "../../engine/components/stats";
import { getItemSprite, getQuickItemSprite } from "../../game/assets/utils";
import { harvestConditions } from "../../game/balancing/harvesting";
import {
  addBackground,
  createText,
  underline,
} from "../../game/assets/ui";
import { colors } from "../../game/assets/colors";
import { repeat } from "../../game/math/std";
import { centerSprites } from "../../game/assets/pixels";
import {
  mana,
  ninePlusAmmo,
  ninePlusMana,
  none,
} from "../../game/assets/sprites";

export const quickBarWidth = 21;
const separator = createText("│", colors.silver)[0];
const emptySlot = [
  { char: "█", color: colors.grey },
  { char: "\u0107", color: colors.black },
  { char: "∙", color: colors.black },
  { char: "▓", color: colors.grey },
];

export const getQuickKey = (world: World, x: number, left: number, width: number) => {
  // Match the browser's rounded cell edges. DOS │ fills columns 3 and 4 of 9.
  let index = Math.floor((x - left) / (2 * width));
  const edge = left + index * 2 * width;
  const start = Math.round(edge);
  const pixel = (Math.round(edge + width) - start) / 9;
  if (x < start + Math.round(3 * pixel)) index--;
  else if (x < start + Math.round(5 * pixel)) return;
  if (index < 0 || index >= 10) return;

  const hero = world.getEntities([PLAYER])[0];
  if (!hero || !isActionable(world, hero) || isInTab(world, hero, "chat"))
    return;
  const key = (index + 1) % 10;
  if (hero[PLAYER].quickItems[key] || isInTab(world, hero, "use")) return key;
};

const quickSeparator = (left?: string, right?: string) => {
  if (!left && !right) return none;
  const empty = left === colors.grey || right === colors.grey;
  const disabled = left === "disabled" || right === "disabled";
  const layers = empty ? [...emptySlot] : [];
  if (empty && disabled)
    layers.push({ char: left === "disabled" ? "▌" : "▐", color: colors.black });
  if (disabled) layers.push({ char: "░", color: colors.grey });
  for (const [char, side] of [["▐", right], ["▌", left]] as const) {
    if (side === colors.grey || side === "disabled") continue;
    const color = side || colors.black;
    if (empty || disabled || color !== colors.black) layers.push({ char, color });
  }
  return layers.length
    ? customSprite({ name: "quick_separator", layers: [...layers, ...separator.layers] })
    : separator;
};

export const getQuickBar = (world: World, hero: TypedEntity<"PLAYER">, paused = false) => {
  const popup = getActivePopup(world, hero);
  const selections = popup && getTab(world, popup) === "use"
    ? getTabSelections(world, popup)
    : undefined;
  const cells = repeat(none, quickBarWidth);
  if (!hero[INVENTORY] && !paused) return cells;

  let previous: string | undefined;
  for (let index = 1; index <= 10; index++) {
    const key = index % 10;
    const column = index * 2 - 1;
    const item = hero[PLAYER].quickItems[key];
    let background;
    if (paused || (selections && (!item || selections.length === 1))) {
      background = paused ? colors.grey
        : selections?.[1] === key ? colors.lime
        : selections?.length === 1 ? item ? colors.yellow : colors.white
        : colors.grey;
      const number = underline(createText(String(key), colors.black), colors.black);
      cells[column] = background === colors.grey
        ? customSprite({
            name: "text_generic",
            layers: [...emptySlot, ...number[0].layers],
            terminal: { layers: createText(String(key), colors.black, colors.grey)[0].layers },
          })
        : addBackground(number, background)[0];
    } else if (item) {
      const slot = getQuickSlot(world, hero, key);
      cells[column] = getQuickItemSprite(slot, "bar");
      background = slot.available ? colors.black : "disabled";
    }
    cells[column - 1] = quickSeparator(previous, background);
    previous = background;
  }
  cells[quickBarWidth - 1] = quickSeparator(previous);
  return cells;
};

export const getActionName = (
  world: World,
  hero: TypedEntity,
  actionEntity: TypedEntity<"ITEM" | "SPRITE">
) => {
  if (!actionEntity[ITEM].tool)
    return (resolveSprite(actionEntity[SPRITE]).name || "").toUpperCase();
  const weaponEntity = world.getEntityByIdAndComponents(
    hero[EQUIPPABLE]?.weapon,
    [SPRITE]
  );
  const hookCondition = hero[CONDITIONABLE]?.hook;
  if (hookCondition && hookCondition.amount === hookCondition.modifier) {
    return "CATCH";
  }
  if (
    hero[CONDITIONABLE]?.axe ||
    hero[CONDITIONABLE]?.pickaxe ||
    hero[CONDITIONABLE]?.hammer ||
    hookCondition
  ) {
    return (
      resolveSprite(weaponEntity?.[SPRITE])?.name || "Stow"
    ).toUpperCase();
  }
  if (actionEntity[ITEM].tool === "pickaxe") {
    return "MINE";
  } else if (actionEntity[ITEM].tool === "shovel") {
    return "DIG";
  } else if (actionEntity[ITEM].tool === "hammer") {
    return "BUILD";
  }

  return (resolveSprite(actionEntity[SPRITE]).name || "").toUpperCase();
};

export const getActionActivations = (
  world: World,
  hero: TypedEntity,
  item: Item,
  alignRight: boolean
) => {
  const itemSprite = getItemSprite(item, "display");
  const hookCondition = hero[CONDITIONABLE]?.hook;

  if (
    item.skill === "bow" ||
    rechargables.includes(item.skill as (typeof rechargables)[number]) ||
    (item.tool === "hook" && !hookCondition)
  ) {
    const ammo =
      item.skill === "bow" ? "arrow" : item.tool === "hook" ? "worm" : "charge";
    const stackableItem = hero[INVENTORY]?.items
      .map((itemId) => world.assertByIdAndComponents(itemId, [ITEM]))
      .find((item) => item[ITEM].stackable === ammo);
    const stackableSprite = getItemSprite({ stackable: ammo });
    const supply = stackableItem ? stackableItem[ITEM].amount : 0;
    const supplySegment =
      supply > 99
        ? [...createText("9", colors.silver), ninePlusAmmo]
        : createText(supply.toString(), colors.silver);

    return [
      ...repeat(none, alignRight ? 2 : 0),
      itemSprite,
      ...createText("1", colors.silver),
      ...createText("/", colors.grey),
      ...supplySegment,
      stackableSprite,
      ...repeat(none, alignRight ? 0 : 2),
    ].slice(alignRight ? -6 : 0, alignRight ? undefined : 6);
  } else if (
    item.tool === "axe" ||
    item.tool === "pickaxe" ||
    item.tool === "shovel"
  ) {
    if (!hero[CONDITIONABLE]?.[harvestConditions[item.tool]]) {
      return centerSprites([itemSprite], 6);
    }
    const weaponEntity = world.getEntityByIdAndComponents(
      hero[EQUIPPABLE]?.weapon,
      [SPRITE]
    );
    return centerSprites([resolveSprite(weaponEntity?.[SPRITE]) || none], 6);
  } else if (
    item.tool === "hook" &&
    hookCondition &&
    !hookCondition.orientation
  ) {
    const weaponEntity = world.getEntityByIdAndComponents(
      hero[EQUIPPABLE]?.weapon,
      [SPRITE]
    );
    return centerSprites([resolveSprite(weaponEntity?.[SPRITE]) || none], 6);
  } else if (item.spell) {
    const mp = hero[STATS]?.mp || 0;
    const mpSegment =
      mp > 99
        ? [...createText("9", colors.blue), ninePlusMana]
        : createText(mp.toString(), colors.blue);
    return [
      ...repeat(none, alignRight ? 2 : 0),
      itemSprite,
      ...createText("1", colors.blue),
      ...createText("/", colors.navy),
      ...mpSegment,
      mana,
      ...repeat(none, alignRight ? 0 : 2),
    ].slice(alignRight ? -6 : 0, alignRight ? undefined : 6);
  } else if (item.weapon) {
    const weaponEntity = world.getEntityByIdAndComponents(
      hero[EQUIPPABLE]?.weapon,
      [SPRITE]
    );
    return centerSprites([resolveSprite(weaponEntity?.[SPRITE]) || none], 6);
  }

  return repeat(none, 6);
};
