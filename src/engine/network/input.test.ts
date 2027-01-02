import { getQuickKey } from "../../renderers/interface/actions";
import { getInteraction } from "../players";
import { isNativeVerb } from "./input";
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

it("rejects a late interaction when the player has moved to another prompt", () => {
  const { world, hero } = setup();
  const prompt = getInteraction(world, hero);
  prompt.active = 10;
  const action = popupInput(world, hero, { kind: "interact" })!;
  expect(isNativeVerb(action)).toBe(true);
  expect(isNativeVerb({ ...action, focus: -1 })).toBe(false);
  expect(applyPopupTarget(world, hero, action)).toBe(true);
  prompt.active = 11;
  expect(applyPopupTarget(world, hero, action)).toBe(false);
});

it("binds inputs to the authenticated actor, never the first player", () => {
    const world = createAreaWorld("| ♀       |");
    advance(world, 2500);
    createHero(world, assertHero(world));
    const players = world.getEntities([PLAYER, POSITION, ACTIONABLE]);
    expect(players).toHaveLength(2);
    world.metadata.localPlayerId = world.getEntityId(players[1]);
    players[0].PLAYER.quickItems = {};
    players[1].PLAYER.quickItems = { 1: { stackable: "apple" } };
    expect(getQuickKey(world, 10, 0, 9)).toBe(1);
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

it("drops steps sampled while frozen and accepts a new direction after thawing", () => {
  const { world, hero, input } = setup();
  const affected = world.assertComponents(hero, [AFFECTABLE]);
  const start = { ...hero[POSITION] };
  const settle = jest.fn();
  affected[AFFECTABLE].freeze = 20;
  input.enqueueStep(["down"], 0, 1, Infinity, settle);
  input.enqueueStep(["down"], 1, 2, Infinity, settle);
  advance(world, 300);
  expect(settle).toHaveBeenCalledTimes(2);
  expect(settle).toHaveBeenCalledWith(expect.objectContaining({ status: "expired" }));
  affected[AFFECTABLE].freeze = 0;
  advance(world, 400);
  expect(hero[POSITION]).toEqual(start);
  input.enqueueStep(["left"], 2, 3, Infinity, settle);
  advance(world, 100);
  expect(hero[POSITION]).toEqual({ x: start.x - 1, y: start.y });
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

it("ignores invalid tabs and clicks outside the owned dialog", () => {
  const { world, hero } = setup();
  const use = assertIdentifierAndComponents(world, "use", [POPUP]);
  createPopup(world, use, {
    tabs: ["info"],
    lines: [
      Array.from({ length: 40 }, (_, index) => createText(`Line ${index}`)),
    ],
  });
  openPopup(world, hero, use, true);
  const tab = use[POPUP].horizontalIndex;
  expect(popupInput(world, hero, { kind: "tab", tab: 4096 })).toBeUndefined();
  advance(world, 500);
  expect(use[POPUP].horizontalIndex).toBe(tab);
  expect(popupInput(world, hero, { kind: "content", index: 4096, offset: 4096 })).toBeUndefined();
  expect(() => advance(world, 500)).not.toThrow();
  expect(hero[PLAYER]!.popup).toBe(world.getEntityId(use));
  expect(use[POPUP].horizontalIndex).toBe(tab);
  expect(popupInput(world, hero, { kind: "scroll", index: 0.75 })).toBeUndefined();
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

it("updates the scrollbar immediately without a host action", () => {
  const { world, hero } = setup();
  const popup = assertIdentifierAndComponents(world, "use", [POPUP]);
  createPopup(world, popup, {
    tabs: ["info"],
    lines: [Array.from({ length: 40 }, (_, i) => createText(`Row ${i}`))],
  });
  openPopup(world, hero, popup, true);
  advance(world, 500);
  for (const [index, row] of [[0, 0], [0.4, 12], [1, 31]]) {
    expect(popupInput(world, hero, { kind: "scroll", index })).toBeUndefined();
    expect(getVerticalIndex(world, popup)).toBe(row);
  }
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

it("only accepts a quick assignment for the original item and an empty slot", () => {
  const { world, hero } = setup();
  giveItems(world, hero, [{ stackable: "apple", amount: 3 }]);
  const view = assertIdentifierAndComponents(world, "use", [POPUP]);
  view.POPUP.horizontalIndex = view.POPUP.tabs.indexOf("use");
  openPopup(world, hero, view, true);
  const path = getTabSelections(world, view);
  path.push(0, 4);
  const target = popupTarget(world, hero, view);
  path.length = 0;
  const assign = () => applyPopupTarget(world, hero, { kind: "right", target });
  hero.PLAYER.quickItems[4] = { stackable: "banana" };
  expect(assign()).toBe(false);
  delete hero.PLAYER.quickItems[4];
  target.items[1] = 1;
  expect(assign()).toBe(false);
  expect(path).toEqual([]);
  target.items[1] = 0;
  expect(assign()).toBe(true);
  expect(getTabSelections(world, view)).toEqual([0, 4]);
});

it("picks class and style locally on every visit and validates both when entering", () => {
  const world = createAreaWorld("|♀∩|", { level: "LEVEL_MENU", size: 32 });
  const hero = world.assertComponents(assertHero(world), [PLAYER]);
  const view = world.getEntities([POPUP]).find(e => e.POPUP.tabs.includes("class"))!;
  openPopup(world, hero, view);
  const pick = () => popupInput(world, hero, { kind: "right" });
  expect(pick()).toBeUndefined();
  expect(view.POPUP.horizontalIndex).toBe(1);
  popupInput(world, hero, { kind: "down" });
  expect(pick()).toBeUndefined();
  popupInput(world, hero, { kind: "tab" });
  expect(pick()).toBeUndefined();
  expect(view.POPUP.horizontalIndex).toBe(1);
  expect(pick()).toBeUndefined();
  expect(view.POPUP.horizontalIndex).toBe(2);
  const target = pick()!.target!;
  expect(target.path).toEqual([0, 1]);
  view.POPUP.selections = [[], [], []];
  view.POPUP.horizontalIndex = 0;
  hero.PLAYER.accountId = "reader";
  for (const path of [[1, 0], [0, 999], [0], []])
    expect(applyPopupTarget(world, hero, { kind: "right", target: { ...target, path } })).toBe(false);
  expect(view.POPUP.selections).toEqual([[], [], []]);
  expect(applyPopupTarget(world, hero, { kind: "right", target })).toBe(true);
  expect(view.POPUP.selections).toEqual([[0], [1], []]);
});

it("uses the same local dialog selection for a row click and the View button", () => {
  const { world, hero } = setup();
  const view = assertIdentifierAndComponents(world, "use", [POPUP]);
  createPopup(world, view, {
    tabs: ["dialog"],
    dialogs: ["One", "Two"].map(title => ({ title, content: [createText(title)] })),
  });
  openPopup(world, hero, view, true);
  advance(world, 500);
  const click = () => popupInput(world, hero, { kind: "content", index: 1 });
  expect(click()).toBeUndefined();
  expect(getVerticalIndex(world, view)).toBe(1);
  expect(click()).toBeUndefined();
  expect(getTabSelections(world, view)).toEqual([1]);
  expect(popupInput(world, hero, { kind: "left" })).toBeUndefined();
  expect(getTabSelections(world, view)).toEqual([]);
  expect(getVerticalIndex(world, view)).toBe(1);
});
