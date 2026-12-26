import { applyPopupTarget, popupInput, popupTarget } from "../systems/popupInput";
import {
  getIndexFromKey,
  keyboardSize,
  keyboardColumns,
  getKeyFromIndex,
} from "../../components/Keyboard";
import { createText } from "../../game/assets/ui";
import { AFFECTABLE } from "../components/affectable";
import { assertIdentifierAndComponents } from "../utils";
import { POPUP } from "../components/popup";
import {
  openPopup,
  getTabSelections,
  createPopup,
  getVerticalIndex,
} from "../systems/popup";
import { createHero } from "../systems/fate";
import { createPlayerInput } from "../actorInput";
import {
  advance,
  assertHero,
  createAreaWorld,
  giveItems,
  step,
} from "../../testing/harness";
import { INVENTORY } from "../components/inventory";
import { ACTIONABLE } from "../components/actionable";
import { PLAYER } from "../components/player";
import { POSITION } from "../components/position";
import { STATS } from "../components/stats";

const setup = () => {
  const world = createAreaWorld("|          |\n|    ♀     |\n|          |");
  advance(world, 2500);
  const hero = world.assertComponents(assertHero(world), [
    STATS,
    INVENTORY,
    ACTIONABLE,
    PLAYER,
    POSITION,
  ]);
  const input = createPlayerInput(world, world.getEntityId(hero));
  world.addSystem(() => input);
  return { world, hero, input };
};

it("binds inputs to the authenticated actor, never the first player", () => {
    const world = createAreaWorld("| ♀       |");
    advance(world, 2500);
    createHero(world, assertHero(world));
    const players = world.getEntities([PLAYER, POSITION, ACTIONABLE]);
    expect(players).toHaveLength(2);
    const input = createPlayerInput(world, world.getEntityId(players[1]));
    input.enqueueCommand({ kind: "skill" }, 0, Infinity, () => {});
    input.onUpdate();
    expect(players[0][ACTIONABLE].skillTriggered).toBe(false);
    expect(players[1][ACTIONABLE].skillTriggered).toBe(true);
});

it("refuses an older dialog after the same entity has been reopened", () => {
  const { world, hero } = setup();
  const view = assertIdentifierAndComponents(world, "use", [POPUP]);
  openPopup(world, hero, view, true);
  const target = popupTarget(world, hero, view);
  openPopup(world, hero, view, true);
  expect(applyPopupTarget(world, hero, { kind: "right", target })).toBe(false);
});

it("discards spell attempts made while frozen instead of casting them after thawing", () => {
  const { world, hero, input } = setup();
  giveItems(world, hero, [{ spell: "wave", material: "wood", amount: 1 }]);
  hero[STATS].mp = 5;
  hero[STATS].maxMp = 5;
  const affected = world.assertComponents(hero, [AFFECTABLE]);
  affected[AFFECTABLE].freeze = 20;
  input.enqueueCommand({ kind: "spell" }, 0, Infinity, () => {});
  advance(world, 500);
  affected[AFFECTABLE].freeze = 0;
  advance(world, 900);
  expect(hero[STATS].mp).toBe(5);
  expect(hero[ACTIONABLE].spellTriggered).toBe(false);
});

it("accepts normalized scrollbar positions and ignores coordinates outside the owned dialog", () => {
  const { world, hero, input } = setup();
  const use = assertIdentifierAndComponents(world, "use", [POPUP]);
  createPopup(world, use, {
    tabs: ["info"],
    lines: [
      Array.from({ length: 40 }, (_, index) => createText(`Line ${index}`)),
    ],
  });
  openPopup(world, hero, use, true);
  const tab = use[POPUP].horizontalIndex;
  input.enqueueCommand({ kind: "tab", tab: 4096 }, 0, Infinity, () => {});
  advance(world, 500);
  expect(use[POPUP].horizontalIndex).toBe(tab);
  input.enqueueCommand({ kind: "content", index: 4096, offset: 4096 }, 1, Infinity, () => {});
  expect(() => advance(world, 500)).not.toThrow();
  expect(hero[PLAYER]!.popup).toBe(world.getEntityId(use));
  expect(use[POPUP].horizontalIndex).toBe(tab);
  input.enqueueCommand({ kind: "scroll", index: 0.75 }, 2, Infinity, () => {});
  advance(world, 500);
  expect(getVerticalIndex(world, use)).toBeGreaterThan(0);
});

it("wakes an idle actor clock before accepting its next dialog action", () => {
  const { world, hero, input } = setup();
  input.enqueueCommand({ kind: "stats" }, 0, Infinity, () => {});
  input.onUpdate();
  const frame = world.assertByIdAndComponents(hero.MOVABLE!.reference, [
    "REFERENCE",
  ]);
  frame.REFERENCE.suspensionCounter = 0;
  frame.REFERENCE.suspended = true;
  frame.REFERENCE.delta = frame.REFERENCE.tick;
  input.enqueueCommand({ kind: "gear" }, 1, Infinity, () => {});
  advance(world, 800);
  expect(hero[PLAYER]!.popup).toBeDefined();
});

it("submits a complete draft once and rejects the same input on another tab", () => {
  const { world, hero } = setup();
  const view = assertIdentifierAndComponents(world, "use", [POPUP]);
  view.POPUP.horizontalIndex = view.POPUP.tabs.indexOf("chat");
  openPopup(world, hero, view, true);
  const indices = [..."hello world"].map((key) => {
    const value = getIndexFromKey(key)!;
    return (
      value.tab * keyboardSize + value.offset * keyboardColumns + value.content
    );
  });
  const target = popupTarget(world, hero, view);
  const other = { ...target, tab: view.POPUP.tabs.indexOf("equip") };
  expect(applyPopupTarget(world, hero, { kind: "right", target: other, indices })).toBe(false);
  expect(applyPopupTarget(world, hero, { kind: "right", target, indices })).toBe(true);
  expect(popupInput(world, hero, { kind: "right" })).toEqual({ kind: "right", target, indices });
  expect(getTabSelections(world, view).map(getKeyFromIndex).join("")).toBe(
    "hello world"
  );
});

it("applies queued scrollbar targets in order", () => {
  const { world, hero, input } = setup();
  const popup = assertIdentifierAndComponents(world, "use", [POPUP]);
  createPopup(world, popup, {
    tabs: ["info"],
    lines: [Array.from({ length: 40 }, (_, i) => createText(`Row ${i}`))],
  });
  openPopup(world, hero, popup, true);
  advance(world, 500);
  input.enqueueCommand({ kind: "scroll", index: 0 }, 0, Infinity, () => {});
  input.enqueueCommand({ kind: "scroll", index: 0.4 }, 1, Infinity, () => {});
  input.enqueueCommand({ kind: "scroll", index: 1 }, 2, Infinity, () => {});
  const observed = [getVerticalIndex(world, popup)];
  for (let frame = 0; frame < 20; frame++) {
    step(world);
    const index = getVerticalIndex(world, popup);
    if (observed[observed.length - 1] !== index) observed.push(index);
  }
  expect(observed).toEqual([0, 12, 31]);
});

it("rejects a stale item row and a quick slot that changed during cooldown", () => {
  const { world, hero } = setup();
  giveItems(world, hero, [
    { stackable: "coin", amount: 1 },
    { stackable: "stick", amount: 1 },
  ]);
  const view = assertIdentifierAndComponents(world, "use", [POPUP]);
  view.POPUP.horizontalIndex = view.POPUP.tabs.indexOf("inspect");
  openPopup(world, hero, view, true);
  const target = popupTarget(world, hero, view);
  expect(target.items[0]).toBeTruthy();
  hero.INVENTORY.items.splice(hero.INVENTORY.items.indexOf(target.items[0]), 1);
  expect(applyPopupTarget(world, hero, { kind: "left", target })).toBe(false);
  expect(applyPopupTarget(world, hero, { kind: "use", index: 1, item: target.items[0], target })).toBe(false);
});
