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
import { createPlayerInput, isPlayerInput } from "./input";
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

describe("authoritative player input", () => {
  it.each([
    null,
    {},
    { sequence: 0 },
    { sequence: -1, move: [] },
    { sequence: 1, position: { x: 5, y: 1 } },
    { sequence: 1, playerId: 42, action: { kind: "spell" } },
    { sequence: 1, action: { kind: "give" } },
    { sequence: 1, action: { kind: "type", index: Infinity } },
    { sequence: 1, move: ["right", "right"] },
    { sequence: 1, move: ["teleport"] },
  ])("rejects state changes and malformed input: %j", (message) => {
    expect(isPlayerInput(message)).toBe(false);
  });

  it("does not advance the simulation or cast spells when flooded with messages", () => {
    const { world, hero, input } = setup();
    giveItems(world, hero, [{ spell: "wave", material: "wood", amount: 1 }]);
    hero[STATS].mp = 1;
    hero[STATS].maxMp = 1;
    const time = world.metadata.elapsed;
    for (let sequence = 0; sequence < 500; sequence += 1) {
      expect(input.receive({ sequence, action: { kind: "spell" } })).toBe(
        sequence < 16
      );
    }
    expect(world.metadata.elapsed).toBe(time);
    expect(hero[STATS].mp).toBe(1);
    advance(world, 900);
    expect(hero[STATS].mp).toBe(0);
    expect(input.received).toBe(15);
  });

  it("rejects duplicate and out-of-order messages", () => {
    const { input } = setup();
    expect(input.receive({ sequence: 2, move: ["left"] })).toBe(true);
    expect(input.receive({ sequence: 2, move: ["right"] })).toBe(false);
    expect(input.receive({ sequence: 1, move: ["right"] })).toBe(false);
    expect(input.received).toBe(2);
  });

  it("uses the latest movement and stops after a connection stalls", () => {
    const { world, hero, input } = setup();
    const x = hero[POSITION].x;
    input.receive({ sequence: 0, move: ["right"] });
    input.receive({ sequence: 1, move: ["left"] });
    advance(world, 400);
    expect(hero[POSITION].x).toBeLessThan(x);
    advance(world, 1400);
    const stopped = { ...hero[POSITION] };
    advance(world, 1500);
    expect(hero[POSITION]).toEqual(stopped);
  });

  it("disconnect drops pending actions and movement", () => {
    const { world, hero, input } = setup();
    input.receive({ sequence: 0, move: ["right"], action: { kind: "spell" } });
    input.release();
    input.onUpdate();
    expect(hero[ACTIONABLE].spellTriggered).toBe(false);
    const before = { ...hero[POSITION] };
    advance(world, 1500);
    expect(hero[POSITION]).toEqual(before);
  });

  it("binds inputs to the authenticated actor, never the first player", () => {
    const world = createAreaWorld("| ♀       |");
    advance(world, 2500);
    createHero(world, assertHero(world));
    const players = world.getEntities([PLAYER, POSITION, ACTIONABLE]);
    expect(players).toHaveLength(2);
    const input = createPlayerInput(world, world.getEntityId(players[1]));
    input.receive({ sequence: 0, action: { kind: "skill" } });
    input.onUpdate();
    expect(players[0][ACTIONABLE].skillTriggered).toBe(false);
    expect(players[1][ACTIONABLE].skillTriggered).toBe(true);
  });
});

it("bounds queued chat edits and applies them only during server updates", () => {
  const { world, hero, input } = setup();
  const use = assertIdentifierAndComponents(world, "use", [POPUP]);
  use[POPUP].horizontalIndex = use[POPUP].tabs.indexOf("chat");
  openPopup(world, hero, use, true);
  world.metadata.warpPlayer = () => {};
  for (let sequence = 0; sequence < 100; sequence++)
    input.receive({ sequence, action: { kind: "text", index: 0 } });
  expect(getTabSelections(world, use)).toEqual([]);
  input.onUpdate();
  expect(getTabSelections(world, use)).toHaveLength(4);
  for (let step = 0; step < 20; step++) input.onUpdate();
  expect(getTabSelections(world, use)).toHaveLength(16);
  expect(
    isPlayerInput({ sequence: 101, action: { kind: "text", index: 120 } })
  ).toBe(false);
  input.receive({ sequence: 102, action: { kind: "text", index: 0 } });
  input.release();
  input.onUpdate();
  expect(getTabSelections(world, use)).toHaveLength(16);
});

it("keeps one short movement tap until the native player tick without repeating it", () => {
  const { world, hero, input } = setup();
  const before = { ...hero[POSITION] };
  input.receive({ sequence: 0, move: ["right"] });
  input.receive({ sequence: 1, move: [] });
  advance(world, 900);
  expect(hero[POSITION]).toEqual({ x: before.x + 1, y: before.y });
  advance(world, 900);
  expect(hero[POSITION]).toEqual({ x: before.x + 1, y: before.y });
});

it("discards spell attempts made while frozen instead of casting them after thawing", () => {
  const { world, hero, input } = setup();
  giveItems(world, hero, [{ spell: "wave", material: "wood", amount: 1 }]);
  hero[STATS].mp = 5;
  hero[STATS].maxMp = 5;
  const affected = world.assertComponents(hero, [AFFECTABLE]);
  affected[AFFECTABLE].freeze = 20;
  input.receive({ sequence: 0, action: { kind: "spell" } });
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
  expect(
    isPlayerInput({ sequence: 0, action: { kind: "scroll", index: 0.75 } })
  ).toBe(true);
  expect(
    isPlayerInput({ sequence: 0, action: { kind: "scroll", index: 2 } })
  ).toBe(false);
  input.receive({ sequence: 0, action: { kind: "tab", tab: 4096 } });
  advance(world, 500);
  expect(use[POPUP].horizontalIndex).toBe(tab);
  input.receive({
    sequence: 1,
    action: { kind: "content", index: 4096, offset: 4096 },
  });
  expect(() => advance(world, 500)).not.toThrow();
  expect(hero[PLAYER]!.popup).toBe(world.getEntityId(use));
  expect(use[POPUP].horizontalIndex).toBe(tab);
  input.receive({ sequence: 2, action: { kind: "scroll", index: 0.75 } });
  advance(world, 500);
  expect(getVerticalIndex(world, use)).toBeGreaterThan(0);
});

it("wakes an idle actor clock before accepting its next dialog action", () => {
  const { world, hero, input } = setup();
  input.receive({ sequence: 0, action: { kind: "history", index: 0 } });
  input.onUpdate();
  const frame = world.assertByIdAndComponents(hero.MOVABLE!.reference, [
    "REFERENCE",
  ]);
  frame.REFERENCE.suspensionCounter = 0;
  frame.REFERENCE.suspended = true;
  frame.REFERENCE.delta = frame.REFERENCE.tick;
  input.receive({ sequence: 1, action: { kind: "gear" } });
  advance(world, 800);
  expect(hero[PLAYER]!.popup).toBeDefined();
});

it("submits only after preceding queued chat edits have been applied", () => {
  const { world, hero, input } = setup();
  const use = assertIdentifierAndComponents(world, "use", [POPUP]);
  use[POPUP].horizontalIndex = use[POPUP].tabs.indexOf("chat");
  openPopup(world, hero, use, true);
  world.metadata.warpPlayer = () => {};
  for (let sequence = 0; sequence < 12; sequence++)
    input.receive({ sequence, action: { kind: "text", index: 0 } });
  input.receive({ sequence: 12, action: { kind: "right" } });
  advance(world, 900);
  expect(hero.TOOLTIP!.dialogs[0].slice(1, -1)).toHaveLength(12);
});

it("accepts pasted text as one bounded action and rejects malformed batches", () => {
  const { world, hero, input } = setup();
  world.metadata.warpPlayer = () => {};
  const popup = world
    .getEntities(["POPUP"])
    .find((entity) => entity.POPUP.tabs.includes("use"))!;
  popup.POPUP.horizontalIndex = popup.POPUP.tabs.indexOf("chat");
  openPopup(world, hero, popup, true);
  const view = world.assertByIdAndComponents(hero[PLAYER].popup, [POPUP]);
  view.POPUP.horizontalIndex = view.POPUP.tabs.indexOf("chat");
  const indices = [..."hello world"].map((key) => {
    const value = getIndexFromKey(key)!;
    return (
      value.tab * keyboardSize + value.offset * keyboardColumns + value.content
    );
  });
  expect(
    input.receive({ sequence: 0, action: { kind: "text", indices } })
  ).toBe(true);
  advance(world, 100);
  expect(getTabSelections(world, view).map(getKeyFromIndex).join("")).toBe(
    "hello world"
  );
  expect(
    isPlayerInput({
      sequence: 1,
      action: { kind: "text", indices: Array(129).fill(0) },
    })
  ).toBe(false);
  expect(
    isPlayerInput({ sequence: 1, action: { kind: "spell", indices } })
  ).toBe(false);
  expect(
    isPlayerInput({ sequence: 1, action: { kind: "text", indices: [-1] } })
  ).toBe(false);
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
  input.receive({ sequence: 0, action: { kind: "scroll", index: 0 } });
  input.receive({ sequence: 1, action: { kind: "scroll", index: 0.4 } });
  input.receive({ sequence: 2, action: { kind: "scroll", index: 1 } });
  const observed = [getVerticalIndex(world, popup)];
  for (let frame = 0; frame < 20; frame++) {
    step(world);
    const index = getVerticalIndex(world, popup);
    if (observed[observed.length - 1] !== index) observed.push(index);
  }
  expect(observed).toEqual([0, 12, 31]);
});

it("commits one movement step through direction floods and acknowledges execution rather than receipt", () => {
  const { world, hero, input } = setup();
  const start = { ...hero.POSITION };
  input.receive({ sequence: 0, step: ["right"] });
  for (let sequence = 1; sequence < 100; sequence++)
    input.receive({ sequence, step: [sequence % 2 ? "left" : "down"] });
  expect(input.movementSequence).toBe(-1);
  advance(world, 350);
  expect(hero.POSITION).toEqual({ x: start.x + 1, y: start.y });
  expect(input.movementSequence).toBe(0);
  advance(world, 1000);
  expect(hero.POSITION).toEqual({ x: start.x + 1, y: start.y });
  expect(input.receive({ sequence: 99, step: ["down"] })).toBe(false);
  input.receive({ sequence: 100, step: ["down"] });
  advance(world, 350);
  expect(hero.POSITION).toEqual({ x: start.x + 1, y: start.y + 1 });
  expect(input.movementSequence).toBe(100);
});
