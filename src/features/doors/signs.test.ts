import {
  advanceUntil,
  findEntityAt,
  findInArea,
  step,
  trigger,
} from "../../testing/harness";
import { ACTIONABLE } from "../../engine/components/actionable";
import { PLAYER } from "../../engine/components/player";
import { POPUP } from "../../engine/components/popup";
import { POSITION } from "../../engine/components/position";
import { getSequence } from "../../engine/systems/sequence";
import { STATS } from "../../engine/components/stats";
import { knockEntity } from "../../engine/systems/damage";
import { getTab, getTabSelections, getVerticalIndex, isInPopup } from "../../engine/systems/popup";
import { createText } from "../../game/assets/ui";
import { getPrompt, interact, setup } from "./helpers";

// ♀ hero, S sign
const area = `
|        |
|   ♀S   |
|        |
`;

const signs = [
  "menu_sign",
  "spawn_sign",
  "fruit_sign",
  "potion_sign",
  "guide_sign",
  "worm_sign",
];

const setupSign = (cell: string) => {
  const { world, hero } = setup(area, { legend: { S: cell } });
  const sign = findEntityAt(world, findInArea(area, "S"), [
    POPUP,
    POSITION,
    STATS,
  ])!;
  return { world, hero, sign };
};

describe("signs", () => {
  it.each(signs)("reads the %s as a tip", (cell) => {
    const { world, hero, sign } = setupSign(cell);

    expect(hero[ACTIONABLE].popup).toBe(world.getEntityId(sign));
    expect(getPrompt(world, sign)).toBe("READ");

    interact(world, 30);

    expect(hero[PLAYER].popup).toBe(world.getEntityId(sign));
    expect(getTab(world, sign)).toBe("info");
    expect(sign[POPUP].lines[0].length).toBeGreaterThan(0);

    step(world, 30);
    trigger(world, "close");
    advanceUntil(world, () => !isInPopup(world, hero), 1000);
  });

  it("opens each help topic and returns to the selected row", () => {
    const { world, sign } = setupSign("help_sign");
    const [first, ...rest] = sign[POPUP].dialogs!;
    expect(sign[POPUP].dialogs!.every(topic => !topic.description)).toBe(true);
    // Saved help signs may still contain a summary wider than the list row.
    sign[POPUP].dialogs = [
      { ...first, description: createText("Help the locals.") },
      ...rest,
    ];
    interact(world, 30);
    expect(getTab(world, sign)).toBe("dialog");
    expect(getSequence(world, sign, "popup")!.args.detailsPadding).toBe(0);
    const topics = sign[POPUP].dialogs!;
    expect(topics.map(topic => topic.title)).toEqual([
      "Quests", "Trading", "Crafting", "Brewing", "Forging", "Logging", "Mining",
      "Digging", "Farming", "Fishing", "Building", "Pet", "Chicken",
    ]);
    for (const [index, topic] of topics.entries()) {
      expect(topic.icon).toBeDefined();
      expect(Math.max(...topic.content.map(row => row.length))).toBeLessThanOrEqual(17);
      expect(getVerticalIndex(world, sign)).toBe(index);
      trigger(world, "right");
      advanceUntil(world, () => getTabSelections(world, sign).length === 1);
      expect(getTabSelections(world, sign)).toEqual([index]);
      step(world, 120);
      trigger(world, "left");
      advanceUntil(world, () => getTabSelections(world, sign).length === 0);
      expect(getVerticalIndex(world, sign)).toBe(index);
      if (index < topics.length - 1) {
        trigger(world, "down");
        advanceUntil(world, () => getVerticalIndex(world, sign) === index + 1);
      }
    }
  });

  it("can't read a destroyed sign", () => {
    const { world, hero, sign } = setupSign("guide_sign");

    sign[STATS].hp = 0;
    step(world, 5);

    expect(hero[ACTIONABLE].popup).toBeUndefined();
    interact(world, 30);
    expect(hero[PLAYER].popup).toBeUndefined();
  });
  it("closes when the reading hero is knocked away", () => {
    const { world, hero } = setupSign("guide_sign");
    interact(world, 30);
    expect(isInPopup(world, hero)).toBeTruthy();
    knockEntity(world, hero, "left", 1);
    expect(isInPopup(world, hero)).toBeFalsy();
  });

  it("closes when the reading hero gets hit", () => {
    const corridor = `
|███████|
|█S♀  ◀█|
|███████|
`;
    const { world, hero } = setup(corridor, { legend: { S: "spawn_sign" } });
    const sign = findEntityAt(world, findInArea(corridor, "S"), [POPUP])!;
    hero[STATS].maxHp = 20;
    hero[STATS].hp = 20;

    interact(world, 30);
    expect(hero[PLAYER].popup).toBe(world.getEntityId(sign));

    advanceUntil(world, () => hero[STATS].hp < hero[STATS].maxHp, 10000);
    step(world);

    expect(isInPopup(world, hero)).toBeFalsy();
  });
});
