import { customSprite, resolveSprite } from "../../game/assets/spriteIds";
import { World } from "../../engine";
import { TypedEntity } from "../../engine/entities";
import { FOCUSABLE } from "../../engine/components/focusable";
import { ORIENTABLE } from "../../engine/components/orientable";
import { invertOrientation } from "../../game/math/path";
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
import { Sprite, SPRITE } from "../../engine/components/sprite";
import { STATS } from "../../engine/components/stats";
import { getItemSprite, getQuickItemSprite } from "../../game/assets/utils";
import { harvestConditions } from "../../game/balancing/harvesting";
import {
  focusPointers,
  getOrientedSprite,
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

const focusLabels = { quest: "Quest", enemy: "Enemy", tombstone: "Grave" };

export const getEquipmentRows = (
  world: World | null,
  hero: TypedEntity | null,
  focus: TypedEntity | undefined,
  flipped = false
) => {
  const rows: Sprite[][] = [];
  const add = (sprite: Sprite, name: string) => {
    const text = createText(name, colors.grey);
    const padding = repeat(none, 7 - text.length);
    rows.push(flipped ? [...padding, ...text, sprite] : [sprite, ...text, ...padding]);
  };
  const compass = world?.getEntityByIdAndComponents(hero?.[EQUIPPABLE]?.compass, [ITEM]);
  if (compass) {
    const sprite = getItemSprite(compass[ITEM], "display", compass[ORIENTABLE]?.facing);
    add(sprite, sprite.name ?? "Compass");
  }
  const highlight = focus?.[FOCUSABLE]?.highlight;
  const facing = focus?.[ORIENTABLE]?.facing;
  if (highlight && focus?.[FOCUSABLE]?.target && facing) {
    add(getOrientedSprite(focusPointers[highlight], invertOrientation(facing)), focusLabels[highlight]);
  }
  return [...rows, ...repeat(repeat(none, 8), 2 - rows.length)];
};

export const quickBarWidth = 21;
const separator = createText("│", colors.silver)[0];
const markerColors = [colors.purple, colors.green, colors.teal, colors.yellow, colors.grey];
const emptySlot = [
  { char: "█", color: colors.grey },
  { char: "\u0107", color: colors.black },
  { char: "\u0106", color: colors.black },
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

const numberColors: Record<string, string> = {
  empty: colors.grey,
  edit: colors.white,
  selected: colors.lime,
  blink: colors.black,
};

const quickSeparator = (left?: string, right?: string) => {
  if (!left && !right) return none;
  const number = (left && numberColors[left]) || (right && numberColors[right]);
  const leftMarker = left && markerColors.includes(left);
  const rightMarker = right && markerColors.includes(right);
  const notch = leftMarker ? rightMarker ? "┼" : "┤" : rightMarker ? "├" : undefined;
  const empty = !notch && (left === "empty" || right === "empty");
  const disabled = left === "disabled" || right === "disabled";
  const layers = empty && !disabled ? [...emptySlot] : [];
  if (empty && disabled) {
    // The holes in ▓ miss the dots of ░, so both halves keep their own color.
    layers.push(
      { char: "\u0107", color: colors.red },
      { char: "\u0106", color: colors.red },
      { char: "▓", color: colors.black },
      { char: left === "empty" ? "▌" : "▐", color: colors.grey },
      { char: "░", color: colors.black }
    );
  } else if (disabled) layers.push({ char: "░", color: colors.red });
  for (const [char, side] of [["▐", right], ["▌", left]] as const) {
    if (side === "empty" || side === "disabled" || (notch && side && numberColors[side])) continue;
    const color = (side && numberColors[side]) || side || colors.black;
    if (!empty && !disabled && color === colors.black) continue;
    if (char === "▐" && rightMarker && !empty && !disabled) {
      // Leave the ninth pixel column clear so both sides of │ are three pixels wide.
      layers.push(
        { char: "\u0107", color },
        { char: "\u0106", color },
        { char: "▌", color: colors.black }
      );
    } else {
      layers.push({ char, color });
    }
  }
  if (notch && number) {
    // Mask the marker before painting the full-height number and divider.
    layers.push(
      { char: "▀", color: colors.black },
      { char: leftMarker ? "▐" : "▌", color: number }
    );
  }
  if (notch) layers.push({ char: notch, color: colors.black });
  layers.push(...separator.layers);
  if (!number) layers.push({ char: "▀", color: colors.black });
  return customSprite({
    name: "quick_separator",
    layers,
    terminal: notch ? createText(notch, leftMarker ? left! : right!)[0]
      : disabled ? createText("│", colors.red)[0] : separator,
  });
};

export const getQuickBar = (world: World, hero: TypedEntity<"PLAYER">, paused = false) => {
  const popup = getActivePopup(world, hero);
  const selections = popup && getTab(world, popup) === "use"
    ? getTabSelections(world, popup)
    : undefined;
  const editing = selections?.length === 1;
  const cells = repeat(none, quickBarWidth);
  if (!hero[INVENTORY] && !paused) return cells;

  let previous: string | undefined;
  for (let index = 1; index <= 10; index++) {
    const key = index % 10;
    const column = index * 2 - 1;
    const item = hero[PLAYER].quickItems[key];
    let background;
    const selected = selections?.[1] === key;
    if (paused || selected || (!item && (editing || selections?.length === 0))) {
      if (selected && !paused) {
        background = world.metadata.gameEntity.RENDERABLE.generation % 2 ? "blink" : "selected";
      } else {
        background = editing && !paused ? "edit" : "empty";
      }
      const ink = background === "blink" ? colors.lime : colors.black;
      const number = underline(createText(String(key), ink), ink);
      cells[column] = background === "empty"
        ? customSprite({
            name: "text_generic",
            layers: [...emptySlot, ...number[0].layers],
            terminal: { layers: createText(String(key), colors.black, colors.grey)[0].layers },
          })
        : addBackground(number, numberColors[background])[0];
    } else if (item) {
      const slot = getQuickSlot(world, hero, key);
      cells[column] = getQuickItemSprite(slot, editing ? "dialog" : "bar");
      background = editing ? colors.yellow : slot.equipped
        ? item.tool ? colors.green
        : item.spell ? colors.teal
        : item.weapon ? colors.purple
        : item.skill ? colors.grey : colors.black
        : slot.available ? colors.black : "disabled";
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
