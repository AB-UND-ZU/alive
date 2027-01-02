import { customSprite } from "../../game/assets/spriteIds";
/* eslint-disable testing-library/no-node-access, testing-library/no-container -- controls are drawn as glyph spans and invisible touch areas without accessible roles */
import { act, fireEvent } from "@testing-library/react";
import Controls from ".";
import { openSpriteBuilder } from "../../game/assets/spriteBuilder";
import { World } from "../../engine";
import { ACTIONABLE } from "../../engine/components/actionable";
import { EQUIPPABLE } from "../../engine/components/equippable";
import { LOCKABLE } from "../../engine/components/lockable";
import { INVENTORY } from "../../engine/components/inventory";
import { MOVABLE } from "../../engine/components/movable";
import { PLAYER } from "../../engine/components/player";
import { POSITION } from "../../engine/components/position";
import { PROJECTILE } from "../../engine/components/projectile";
import { STATS } from "../../engine/components/stats";
import { TypedEntity } from "../../engine/entities";
import {
  assignQuickItem,
  closePopup,
  getTab,
  getTabSelections,
  getVerticalIndex,
  isInPopup,
  pushTabSelection,
  setVerticalIndex,
} from "../../engine/systems/popup";
import { stackableConsumptions } from "../../engine/systems/consume";
import { assertIdentifierAndComponents } from "../../engine/utils";
import { getSequence } from "../../engine/systems/sequence";
import { POPUP } from "../../engine/components/popup";
import { getLock, getPrompt } from "../../features/doors/helpers";
import { createLocalHost } from "../../engine/localHost";
import { playedSounds } from "../../testing/env";
import {
  act as perform,
  advanceUntil,
  assertHero,
  countItems,
  createAreaWorld,
  face,
  findInArea,
  getHero,
  GivenItem,
  giveItems,
  step,
  walk,
} from "../../testing/harness";
import {
  isDisabledCell,
  readCells,
  readRow,
  readRows,
  renderHud,
  showsLayers,
} from "./testing";
import {
  buttonPalettes,
  createProgress,
  getFacingLayers,
  Palette,
} from "../../game/assets/ui";
import { CONDITIONABLE } from "../../engine/components/conditionable";
import { frameHeight, frameWidth, getItemSprite } from "../../game/assets/utils";
import { getIndexFromKey, getKeyFromIndex } from "../Keyboard";
import { REVIVABLE } from "../../engine/components/revivable";
import { purchasableItems } from "../../game/balancing/trading";
import { createShop, getTraderDeal } from "../../features/workstations/helpers";
import Stats from "../Stats";
import { colors } from "../../game/assets/colors";

const palettes = Object.keys(buttonPalettes) as Palette[];

const area = `
|         |
|         |
|    ♀    |
|         |
|         |
`;

const setup = (
  items: GivenItem[] = [],
  overrides: Parameters<typeof renderHud>[2] = {},
  map = area,
  legend?: Record<string, string>
) => {
  const world = createAreaWorld(map, { legend });
  const hero = assertHero(world) as TypedEntity<
    | "ACTIONABLE"
    | "CONDITIONABLE"
    | "EQUIPPABLE"
    | "INVENTORY"
    | "MOVABLE"
    | "PLAYER"
    | "POSITION"
    | "STATS"
  >;
  hero[STATS].maxHp = 20;
  hero[STATS].hp = 10;
  giveItems(world, hero, items);
  hero[STATS].maxMp = 5;
  hero[STATS].mp = 5;
  const view = renderHud(world, <Controls />, overrides);
  view.tick(5);
  return { world, hero, ...view };
};

const press = (key: string, init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(document.body, { key, ...init });

const release = (key: string) => fireEvent.keyUp(document.body, { key });

const runUntil = (world: World, predicate: () => boolean, timeout = 1000) =>
  act(() => {
    advanceUntil(world, predicate, timeout);
  });

const getMenu = (world: World) =>
  assertIdentifierAndComponents(world, "use", [POPUP]);

const getProjectiles = (world: World) => world.getEntities([PROJECTILE]);

/** Left and right action button with their label and disabled state. */
const getButtons = (container: HTMLElement, flipped = false) => {
  const rows = Array.from(container.querySelectorAll("footer > .Row"));
  const frameIndex = rows.findIndex((row) => readRow(row).startsWith("─"));
  const cells = readCells(rows[frameIndex + 1]);
  const offset = flipped ? 8 : 0;
  const readButton = (button: typeof cells) => ({
    label: button
      .map(({ char }) => char)
      .join("")
      .replace(/[^A-Z]/g, ""),
    disabled: button.some(({ element, index }) =>
      palettes.some((palette) => isDisabledCell(element, palette, index))
    ),
  });
  const left = readButton(cells.slice(offset, offset + 6));
  const right = readButton(cells.slice(offset + 7, offset + 13));
  return { left, right, activations: readRow(rows[frameIndex + 2]) };
};

const tick = (world: World, frames: number) =>
  act(() => {
    step(world, frames);
  });

const shopArea = `
|         |
|   ♀T    |
|         |
`;

const setupShop = () => {
  const view = setup([], {}, shopArea, { T: "air" });
  const trader = createShop(view.world, findInArea(shopArea, "T"), {
    deals: purchasableItems.map((item) => getTraderDeal(item)),
    tabs: ["buy", "sell"],
  });
  view.tick(5);
  return { ...view, trader };
};

const queryTouchArea = (container: HTMLElement, id: string) =>
  container.querySelector(`#${id}`);

const getTouchArea = (container: HTMLElement, id: string) => {
  const element = queryTouchArea(container, id);
  if (!element) throw new Error(`No touch area #${id}`);
  return element;
};

afterEach(() => {
  document.body.classList.remove("no-cursor");
});

describe("keyboard movement", () => {
  it.each([
    ["ArrowUp", "up", 0, -1],
    ["ArrowRight", "right", 1, 0],
    ["ArrowDown", "down", 0, 1],
    ["ArrowLeft", "left", -1, 0],
    ["w", "up", 0, -1],
    ["d", "right", 1, 0],
    ["s", "down", 0, 1],
    ["a", "left", -1, 0],
    ["W", "up", 0, -1],
    ["D", "right", 1, 0],
    ["S", "down", 0, 1],
    ["A", "left", -1, 0],
  ])("holding %s walks %s", (key, orientation, deltaX, deltaY) => {
    const { world, hero } = setup();
    const { x, y } = hero[POSITION];

    press(key);
    expect(hero[MOVABLE].orientations).toEqual([orientation]);

    runUntil(world, () => hero[POSITION].x !== x || hero[POSITION].y !== y);
    release(key);

    expect(hero[POSITION]).toEqual({ x: x + deltaX, y: y + deltaY });
  });

  it("continues in the direction first held during a dash", () => {
    const { world, hero } = setup([
      { spell: "dash", material: "wood", amount: 1 },
    ]);
    press(" ");
    runUntil(world, () => !hero[MOVABLE]);
    press("ArrowRight");
    runUntil(world, () => !!hero[MOVABLE], 2000);
    const landing = { ...hero[POSITION] };
    runUntil(world, () => hero[POSITION].x === landing.x + 1);
    runUntil(world, () => hero[POSITION].x === landing.x + 2);
    release("ArrowRight");
  });

  it("stops walking when releasing the key", () => {
    const { world, hero, tick } = setup();
    const { x } = hero[POSITION];

    press("ArrowRight");
    runUntil(world, () => hero[POSITION].x === x + 1);
    release("ArrowRight");
    const stopped = { ...hero[POSITION] };
    tick(60);

    expect(hero[MOVABLE].orientations).toEqual([]);
    expect(hero[POSITION]).toEqual(stopped);
  });

  it("opens the adjacent interaction after moving, pressing Enter and releasing movement", () => {
    const { world, hero, tick } = setup(
      [],
      {},
      `
|     |
| ♀   |
|     |
| ¾   |
|     |
`
    );
    press("ArrowDown");
    runUntil(world, () => hero[POSITION].y === 2);
    press("Enter");
    release("Enter");
    release("ArrowDown");
    tick(60);

    expect(hero[POSITION]).toEqual({ x: 1, y: 2 });
    expect(isInPopup(world, hero)).toBe(true);
    expect(hero[ACTIONABLE].interactTriggered).toBe(false);
    const popup = world.assertByIdAndComponents(hero[PLAYER].popup, [POPUP]);
    expect(getTab(world, popup)).toBe("credits");
  });

  it("opens chat without an interaction and allows another action after closing it", () => {
    const { world, hero, tick } = setup();
    const x = hero[POSITION].x;
    press("ArrowRight");
    runUntil(world, () => hero[POSITION].x === x + 1);
    press("Enter");
    release("Enter");
    release("ArrowRight");
    tick(60);

    expect(getTab(world, getMenu(world))).toBe("chat");
    expect(hero[ACTIONABLE].interactTriggered).toBe(false);
    press("Escape");
    release("Escape");
    tick(10);
    expect(isInPopup(world, hero)).toBeFalsy();
    press("g");
    runUntil(world, () => !!isInPopup(world, hero));
    expect(getTab(world, getMenu(world))).toBe("gear");
  });

  it("follows the latest held direction and resumes the earlier one", () => {
    const { hero } = setup();

    press("ArrowRight");
    press("s");
    expect(hero[MOVABLE].orientations).toEqual(["down", "right"]);

    release("s");
    expect(hero[MOVABLE].orientations).toEqual(["right"]);

    release("ArrowRight");
    expect(hero[MOVABLE].orientations).toEqual([]);
  });

  it("doesn't walk into a mountain", () => {
    const { hero, tick } = setup([], {}, `|  ♀█  |`);
    const position = { ...hero[POSITION] };

    press("ArrowRight");
    tick(60);
    release("ArrowRight");

    expect(hero[POSITION]).toEqual(position);
  });

  it("ignores repeated key events and keys held with a modifier", () => {
    const { hero } = setup();

    press("ArrowRight", { repeat: true });
    press("ArrowLeft", { metaKey: true });
    press("ArrowUp", { altKey: true });

    expect(hero[MOVABLE].orientations).toEqual([]);
  });

  it("ignores keys without a mapped action", () => {
    const { hero } = setup();

    press("x");
    press("Control");

    expect(hero[MOVABLE].orientations).toEqual([]);
    expect(hero[PLAYER].actionTriggered).toBeUndefined();
  });

  it("hides the mouse cursor on key press and shows it on mouse move", () => {
    setup();

    press("x");
    expect(document.body).toHaveClass("no-cursor");

    fireEvent.mouseMove(window);
    expect(document.body).not.toHaveClass("no-cursor");
  });
});

describe("action keys", () => {
  const doorArea = `
|         |
|   ♀D    |
|         |
`;
  const doorLegend = { D: "wood_door" };

  it("Enter opens the door shown with an OPEN prompt", () => {
    const { world, container, tick } = setup([], {}, doorArea, doorLegend);
    const lock = getLock(world, doorArea, "D");

    expect(getPrompt(world, lock)).toBe("OPEN");
    expect(queryTouchArea(container, "interact")).toBeInTheDocument();

    press("Enter");
    tick(10);

    expect(lock[LOCKABLE].locked).toBe(false);
  });

  it("Space casts the equipped spell", () => {
    const { world, hero } = setup([
      { spell: "wave", material: "wood", amount: 1 },
    ]);

    press(" ");
    runUntil(world, () => hero[STATS].mp === 4);

    expect(playedSounds).not.toContain("deny");
  });

  it("Space refuses to cast without MP", () => {
    const { hero, tick } = setup([
      { spell: "wave", material: "wood", amount: 1 },
    ]);
    hero[STATS].mp = 0;

    press(" ");
    tick(15);

    expect(hero[ACTIONABLE].spellTriggered).toBe(false);
    expect(playedSounds).toContain("deny");
  });

  it("Shift shoots the equipped bow", () => {
    const { world, hero } = setup([
      { skill: "bow", material: "wood", amount: 1 },
      { stackable: "arrow", amount: 3 },
    ]);

    press("Shift");
    runUntil(world, () => getProjectiles(world).length === 1);

    expect(countItems(world, hero, { stackable: "arrow" })).toBe(2);
  });

  it("Shift doesn't shoot without arrows", () => {
    const { world, tick } = setup([
      { skill: "bow", material: "wood", amount: 1 },
    ]);

    press("Shift");
    tick(15);

    expect(getProjectiles(world)).toHaveLength(0);
    expect(playedSounds).toContain("deny");
  });

  it.each([
    ["b", "inspect"],
    ["B", "inspect"],
    ["e", "use"],
    ["E", "use"],
    ["Tab", "use"],
    ["q", "equip"],
    ["Q", "equip"],
    ["g", "gear"],
    ["G", "gear"],
    ["t", "stats"],
    ["T", "stats"],
  ])("%s opens the %s tab of the menu", (key, tab) => {
    const { world, hero } = setup();

    press(key);
    runUntil(world, () => !!isInPopup(world, hero));

    expect(getTab(world, getMenu(world))).toBe(tab);
  });

  it("M opens the map when carrying one", () => {
    const { world, hero } = setup([
      { accessory: "map", material: "gold", amount: 1 },
    ]);

    press("m");
    runUntil(world, () => !!isInPopup(world, hero));

    expect(getTab(world, getMenu(world))).toBe("map");
  });

  it("forwards a release even while the local actor is absent during a repair", () => {
    const { world, update } = setup();
    const move = jest.fn();
    world.metadata.network = { action: jest.fn(), move, pause: jest.fn(), render: jest.fn() };
    press("ArrowRight");
    world.metadata.localPlayerId = 99999;
    update({});
    release("ArrowRight");
    expect(move.mock.calls).toEqual([[["right"]], [[]]]);
  });

  it("zooms the local Map once per keypress", () => {
    const { world, hero } = setup([{ accessory: "map", material: "gold", amount: 1 }]);
    press("m");
    runUntil(world, () => !!isInPopup(world, hero));
    const popup = getMenu(world);
    expect(getTab(world, popup)).toBe("map");
    const action = jest.fn(), move = jest.fn();
    world.metadata.network = { action, move, pause: jest.fn(), render: jest.fn() };
    const zoom = getVerticalIndex(world, popup);
    press("ArrowDown");
    press("ArrowDown", { repeat: true });
    release("ArrowDown");
    expect(getVerticalIndex(world, popup)).toBe(zoom + 1);
    press("ArrowUp");
    release("ArrowUp");
    expect(action).not.toHaveBeenCalled();
    expect(move).not.toHaveBeenCalled();
    expect(getVerticalIndex(world, popup)).toBe(zoom);
  });

  it("zooms the local Map even while Right is held", () => {
    const { world, hero } = setup([{ accessory: "map", material: "gold", amount: 1 }]);
    press("m");
    runUntil(world, () => !!isInPopup(world, hero));
    const action = jest.fn(), move = jest.fn();
    world.metadata.network = { action, move, pause: jest.fn(), render: jest.fn() };
    press("ArrowRight");
    press("ArrowDown");
    release("ArrowDown");
    expect(getVerticalIndex(world, getMenu(world))).toBe(1);
    expect(action).not.toHaveBeenCalled();
    release("ArrowRight");
    expect(move.mock.calls).toEqual([[["right"]], [[]]]);
  });

  it("M doesn't open a map without one", () => {
    const { world, hero, tick } = setup();

    press("M");
    tick(30);

    expect(isInPopup(world, hero)).toBeFalsy();
  });

  it("number keys use the item in their quick slot", () => {
    const { world, hero } = setup([{ stackable: "apple", amount: 2 }]);
    assignQuickItem(world, hero, { stackable: "apple" }, 3);

    press("3");
    runUntil(world, () => hero[STATS].hp > 10);

    expect(hero[STATS].hp).toBe(10 + stackableConsumptions.apple!.amount);
    expect(countItems(world, hero, { stackable: "apple" })).toBe(1);
  });

  it("number keys of an empty quick slot don't use anything", () => {
    const { world, hero, tick } = setup([{ stackable: "apple", amount: 2 }]);
    assignQuickItem(world, hero, { stackable: "apple" }, 3);

    press("4");
    tick(30);

    expect(hero[STATS].hp).toBe(10);
    expect(countItems(world, hero, { stackable: "apple" })).toBe(2);
  });

  it("Tab and Shift+Tab change the shop tab", () => {
    const { world, hero, trader } = setupShop();

    expect(getPrompt(world, trader)).toBe("SHOP");

    press("Enter");
    runUntil(world, () => !!isInPopup(world, hero));
    runUntil(world, () => !hero[ACTIONABLE].interactTriggered);
    tick(world, 30);

    press("Tab");
    runUntil(world, () => getTab(world, trader) === "sell");
    runUntil(world, () => !hero[PLAYER].actionTriggered);

    press("Tab", { shiftKey: true });
    runUntil(world, () => getTab(world, trader) === "buy");
  });

  it("Tab closes the hero menu from any tab", () => {
    const { world, hero } = setup();
    press("g");
    runUntil(world, () => !!isInPopup(world, hero));
    runUntil(world, () => !hero[PLAYER].actionTriggered);

    press("Tab");
    runUntil(world, () => !isInPopup(world, hero));
  });

  it("Enter respawns at the tombstone with a SPAWN prompt", () => {
    const { world, hero } = setup();
    act(() => {
      walk(world, "right", 2);
    });
    hero[STATS].hp = 0;
    runUntil(world, () => !getHero(world));
    const tombstone = () => world.getEntity([REVIVABLE]);
    runUntil(world, () => !!tombstone()?.[REVIVABLE].available, 10000);
    runUntil(world, () => !!world.metadata.interact.active);

    expect(getPrompt(world, tombstone()!)).toBe("SPAWN");

    press("Enter");
    runUntil(world, () => !!getHero(world), 10000);
  });

  it("Backspace erases sprites and layers while Escape follows the BACK action", () => {
    const { world, hero } = setup();
    act(() => {
      openSpriteBuilder(world, hero);
      step(world, 30);
    });
    const popup = world.assertByIdAndComponents(hero[PLAYER].popup!, [POPUP]);
    const editor = popup[POPUP].sprite!;
    press("Backspace");
    runUntil(world, () => editor.sprites.length === 1);
    press("Enter");
    runUntil(world, () => getTab(world, popup) === "sprite");
    const original = [...editor.sprites[0].layers];
    press("Enter");
    runUntil(world, () => editor.moving === true);
    press("Enter");
    runUntil(world, () => getTab(world, popup) === "layer");
    tick(world, 30);
    press("Escape");
    runUntil(world, () => getTab(world, popup) === "sprite");
    expect(editor.sprites[0].layers).toEqual(original);
    expect(editor.moving).toBe(false);
    press("Backspace");
    runUntil(
      world,
      () => editor.sprites[0].layers.length === original.length - 1
    );
    press("Escape");
    runUntil(world, () => !isInPopup(world, hero));
  });

  it("Escape closes an open menu without pausing", () => {
    const setPaused = jest.fn();
    const { world, hero } = setup([], { setPaused });
    press("g");
    runUntil(world, () => !!isInPopup(world, hero));
    runUntil(world, () => !hero[PLAYER].actionTriggered);

    press("Escape");
    runUntil(world, () => !isInPopup(world, hero));

    expect(setPaused).not.toHaveBeenCalled();
  });

  it("selects and confirms a menu row with arrow keys and Enter", () => {
    const { world, hero } = setup([
      { skill: "bow", material: "wood", amount: 1 },
      { tool: "axe", material: "wood", amount: 1 },
    ]);
    expect(hero[ACTIONABLE].toolEquipped).toBe(false);

    press("q");
    runUntil(world, () => !!isInPopup(world, hero));
    runUntil(world, () => !hero[PLAYER].actionTriggered);
    press("ArrowDown");
    release("ArrowDown");
    press("Enter");
    runUntil(world, () => !isInPopup(world, hero));

    expect(hero[ACTIONABLE].toolEquipped).toBe(true);
  });
});

describe("pausing", () => {
  it("Escape toggles pause during play", () => {
    const setPaused = jest.fn();
    setup([], { setPaused });

    press("Escape");

    expect(setPaused).toHaveBeenCalledTimes(1);
    const toggle = setPaused.mock.calls[0][0] as (paused: boolean) => boolean;
    expect(toggle(false)).toBe(true);
    expect(toggle(true)).toBe(false);
  });

  it("Escape doesn't pause on the title screen", () => {
    const setPaused = jest.fn();
    setup([], { setPaused, initial: true });

    press("Escape");

    expect(setPaused).not.toHaveBeenCalled();
  });

  it("pauses when the browser tab is hidden", () => {
    const setPaused = jest.fn();
    setup([], { setPaused });
    const hidden = jest.spyOn(document, "hidden", "get").mockReturnValue(true);

    fireEvent(document, new Event("visibilitychange"));
    hidden.mockRestore();

    expect(setPaused).toHaveBeenCalledWith(true, true);
  });

  it.each(["blur", "pagehide"])(
    "%s pauses and releases held movement without a visibility event",
    (type) => {
      const setPaused = jest.fn();
      const { hero } = setup([], { setPaused });
      press("ArrowRight");
      expect(hero[MOVABLE].orientations).toEqual(["right"]);

      fireEvent(window, new Event(type));

      expect(setPaused).toHaveBeenCalledWith(true, true);
      expect(hero[MOVABLE].orientations).toEqual([]);
    }
  );

  it("can keep a network preview live on blur while releasing held input and still pausing when hidden", () => {
    const world = createAreaWorld(area);
    const setPaused = jest.fn();
    const hero = assertHero(world);
    const view = renderHud(world, <Controls pauseOnBlur={false} />, {
      setPaused,
    });
    view.tick(5);
    press("ArrowRight");
    expect(hero.MOVABLE!.orientations).toEqual(["right"]);
    fireEvent(window, new Event("blur"));
    expect(hero.MOVABLE!.orientations).toEqual([]);
    expect(setPaused).not.toHaveBeenCalled();
    fireEvent(window, new Event("pagehide"));
    expect(setPaused).toHaveBeenCalledWith(true, true);
  });

  it("moving focus between page controls doesn't pause or release movement", () => {
    const setPaused = jest.fn();
    const { hero, container } = setup([], { setPaused });
    press("ArrowRight");

    fireEvent.blur(getTouchArea(container, "spell"));

    expect(setPaused).not.toHaveBeenCalled();
    expect(hero[MOVABLE].orientations).toEqual(["right"]);
  });

  it("ignores action keys while paused", () => {
    const { world, hero, tick } = setup(
      [
        { spell: "wave", material: "wood", amount: 1 },
        { skill: "bow", material: "wood", amount: 1 },
        { stackable: "arrow", amount: 3 },
      ],
      { paused: true }
    );

    ["Enter", " ", "Shift", "b", "e", "g", "t", "q", "1"].forEach((key) =>
      press(key)
    );
    tick(30);

    expect(hero[ACTIONABLE].spellTriggered).toBe(false);
    expect(hero[ACTIONABLE].skillTriggered).toBe(false);
    expect(hero[ACTIONABLE].interactTriggered).toBe(false);
    expect(hero[PLAYER].actionTriggered).toBeUndefined();
    expect(hero[STATS].mp).toBe(5);
    expect(getProjectiles(world)).toHaveLength(0);
    expect(isInPopup(world, hero)).toBeFalsy();
  });
});

describe("action buttons", () => {
  it("shows key names as disabled buttons without spell or skill", () => {
    const { container } = setup();

    expect(getButtons(container)).toMatchObject({
      left: { label: "SHIFT", disabled: true },
      right: { label: "SPACE", disabled: true },
    });
  });

  it("shows the equipped spell and skill with their supplies", () => {
    const { container } = setup([
      { spell: "wave", material: "wood", amount: 1 },
      { skill: "bow", material: "wood", amount: 1 },
      { stackable: "arrow", amount: 3 },
    ]);
    const buttons = getButtons(container);

    expect(buttons.left).toEqual({ label: "BOW", disabled: false });
    expect(buttons.right).toEqual({ label: "WAVE", disabled: false });
    expect(buttons.activations).toContain("1/3");
    expect(buttons.activations).toContain("1/5");
  });

  it("disables the skill without ammunition", () => {
    const { container } = setup([
      { skill: "bow", material: "wood", amount: 1 },
    ]);

    expect(getButtons(container).left).toEqual({
      label: "BOW",
      disabled: true,
    });
  });

  it("disables the spell once the last MP is spent", () => {
    const { world, hero, container } = setup([
      { spell: "wave", material: "wood", amount: 1 },
    ]);
    hero[STATS].mp = 1;
    expect(getButtons(container).right.disabled).toBe(false);

    press(" ");
    runUntil(world, () => hero[STATS].mp === 0);
    act(() => {
      advanceUntil(world, () => getButtons(container).right.disabled, 3000);
    });

    expect(getButtons(container).right).toEqual({
      label: "WAVE",
      disabled: true,
    });
  });

  it.each([
    ["pickaxe", "MINE"],
    ["shovel", "DIG"],
    ["hammer", "BUILD"],
    ["axe", "AXE"],
  ] as const)("names the %s tool action %s", (tool, label) => {
    const { container } = setup([{ tool, material: "wood", amount: 1 }]);

    expect(getButtons(container).left.label).toBe(label);
  });

  it("shows the tool instead of the skill after switching with Q", () => {
    const { world, hero, container } = setup([
      { skill: "bow", material: "wood", amount: 1 },
      { stackable: "arrow", amount: 3 },
      { tool: "pickaxe", material: "wood", amount: 1 },
    ]);
    expect(getButtons(container).left.label).toBe("BOW");

    press("Q");
    runUntil(world, () => !!isInPopup(world, hero));
    runUntil(world, () => !hero[PLAYER].actionTriggered);
    press("ArrowDown");
    release("ArrowDown");
    press("Enter");
    runUntil(world, () => !isInPopup(world, hero));

    expect(hero[EQUIPPABLE].tool).toBeDefined();
    expect(getButtons(container).left.label).toBe("MINE");
  });

  it("keeps the action button and quick bar in sync when a weapon also has a skill", () => {
    const gear = [
      { weapon: "sword", material: "iron" },
      { tool: "axe", material: "wood" },
      { weapon: "spear", skill: "spear", material: "iron" },
    ] as const;
    const { world, hero, container, tick } = setup(gear.map(item => ({ ...item, amount: 1 })));
    gear.forEach((item, i) => assignQuickItem(world, hero, item, 2 * i + 1));

    const select = (key: string, label: string, active: number[]) => {
      press(key);
      release(key);
      tick(20);
      expect(getButtons(container).left.label).toBe(label);
      const cells = readCells(container.querySelector(".QuickBar")!);
      const marked = [1, 3, 5].filter(slot => showsLayers(cells[slot * 2].element, [
        { char: "▌", color: slot === 3 ? colors.green : colors.purple },
        { char: "┤", color: colors.black },
        { char: "│", color: colors.silver },
        { char: "▀", color: colors.black },
      ]));
      expect(marked).toEqual(active);
    };

    select("5", "SPEAR", [5]);
    select("3", "AXE", [3, 5]);
    select("5", "SPEAR", [5]);
    select("1", "AXE", [1, 3]);
  });

  it("disables Dash only when there is no landing cell ahead", () => {
    const { world, container, tick } = setup(
      [{ spell: "dash", material: "wood", amount: 1 }], {}, "|  ♀█  |"
    );
    face(world, "right");
    tick(10);
    expect(getButtons(container).right.disabled).toBe(true);
    face(world, "left");
    tick(10);
    expect(getButtons(container).right.disabled).toBe(false);
  });

  it("shows empty buttons while paused", () => {
    const { container } = setup(
      [{ spell: "wave", material: "wood", amount: 1 }],
      {
        paused: true,
      }
    );

    expect(getButtons(container).right).toEqual({
      label: "SPACE",
      disabled: true,
    });
    expect(readRow(container.querySelector(".QuickBar")!)).toBe("│1│2│3│4│5│6│7│8│9│0│");
  });

  it("swaps the buttons in the flipped layout", () => {
    const { container } = setup(
      [
        { spell: "wave", material: "wood", amount: 1 },
        { skill: "bow", material: "wood", amount: 1 },
      ],
      { flipped: true }
    );
    const buttons = getButtons(container, true);

    expect(container.querySelector(".ControlsFlipped")).toBeInTheDocument();
    expect(buttons.left.label).toBe("WAVE");
    expect(buttons.right.label).toBe("BOW");
  });

  it("hides the buttons on the title screen", () => {
    const { container } = setup(
      [{ spell: "wave", material: "wood", amount: 1 }],
      {
        initial: true,
      }
    );

    expect(container.textContent).not.toContain("WAVE");
    expect(container.textContent).not.toContain("SPACE");
  });
});

describe("chat", () => {
  const openChat = (world: World) =>
    act(() => {
      perform(world, "chat");
      step(world, 15);
    });

  it("shows the on-screen keyboard in the chat", () => {
    const { world, container } = setup();
    expect(queryTouchArea(container, "keyboard")).not.toBeInTheDocument();

    openChat(world);

    expect(getTab(world, getMenu(world))).toBe("chat");
    expect(queryTouchArea(container, "keyboard")).toBeInTheDocument();
  });

  it("Backspace erases one typed chat character", () => {
    const { world } = setup();
    openChat(world);
    const menu = getMenu(world);
    ["h", "i"].forEach((key) => {
      const index = getIndexFromKey(key)!;
      pushTabSelection(world, menu, index.offset * 10 + index.content);
    });

    press("Backspace");
    runUntil(world, () => getTabSelections(world, menu).length === 1);
  });

  it("pastes plain text into chat without typing the clipboard shortcut", () => {
    const { world } = setup();
    openChat(world);
    press("v", { ctrlKey: true });
    fireEvent.paste(document.body, {
      clipboardData: { getData: () => "hello world" },
    });
    expect(
      getTabSelections(world, getMenu(world)).map(getKeyFromIndex).join("")
    ).toBe("hello world");
  });

  it("Backspace does nothing outside the chat", () => {
    const { world, hero, tick } = setup();

    press("Backspace");
    tick(15);

    expect(hero[PLAYER].actionTriggered).toBeUndefined();
    expect(isInPopup(world, hero)).toBeFalsy();
  });
});

describe("equipment display", () => {
  it("lists a carried compass next to the buttons", () => {
    const compassArea = `
|         |
|   ♀φ    |
|         |
`;
    const { world, hero, container } = setup([], {}, compassArea);
    expect(readRows(container).join("\n")).not.toContain("Compass");

    press("ArrowRight");
    runUntil(world, () => !!hero[EQUIPPABLE].compass, 3000);
    release("ArrowRight");
    act(() => {
      step(world, 30);
    });

    expect(readRows(container).join("\n")).toContain("Compass");
  });

  it.each([
    [[], "STOW"],
    [[{ weapon: "sword", material: "wood", amount: 1 }], "SWORD"],
  ] as [GivenItem[], string][])(
    "names a swinging axe after the weapon to stow it",
    (weapon, label) => {
      const { world, hero, container } = setup([
        { tool: "axe", material: "wood", amount: 1 },
        ...weapon,
      ]);

      press("Shift");
      runUntil(world, () => !!hero[CONDITIONABLE].axe);

      expect(getButtons(container).left.label).toBe(label);
    }
  );
});

describe.each([false, true])("quick bar with flipped=%s", (flipped) => {
  afterEach(() => jest.useRealTimers());

  it("numbers only empty quick slots in Use and keeps assigned sprites in place", () => {
    const { container, world, hero, tick } = setup([], { flipped });
    const apple = { stackable: "apple" } as const;
    giveItems(world, hero, [{ ...apple, amount: 1 }]);
    assignQuickItem(world, hero, apple, 2);
    tick(1);
    const row = container.querySelector("footer .QuickBar")!;
    const slots = () => readCells(row);
    const sprite = getItemSprite(apple);
    expect(slots()).toHaveLength(21);
    expect(slots()[1].char).toBe(" ");
    expect(showsLayers(slots()[3].element, sprite.layers)).toBe(true);

    press("e");
    tick(20);
    expect(slots()).toHaveLength(21);
    expect(showsLayers(slots()[3].element, sprite.layers)).toBe(true);
    expect(readRow(row)).toMatch(/^│1│.│3│4│5│6│7│8│9│0│$/);
    const texture = [
      { char: "\u0107", color: colors.black },
      { char: "\u0106", color: colors.black },
      { char: "▓", color: colors.grey },
    ];
    const line = { char: "│", color: colors.silver };
    const number = (column: number, key: string, color: string) =>
      expect(showsLayers(slots()[column].element, [
        { char: "█", color },
        ...(color === colors.grey ? texture : []),
        { char: "_", color: colors.black },
        { char: key, color: colors.black },
      ])).toBe(true);
    number(1, "1", colors.grey);
    expect(showsLayers(slots()[2].element, [
      { char: "█", color: colors.grey }, ...texture, { char: "▐", color: colors.black }, line,
    ])).toBe(true);
    expect(showsLayers(slots()[6].element, [
      { char: "█", color: colors.grey }, ...texture, line,
    ])).toBe(true);

    press("Enter");
    tick(20);
    expect(readRow(row).match(/[0-9]/g)).toEqual(["1", "3", "4", "5", "6", "7", "8", "9", "0"]);
    number(1, "1", colors.white);
    expect(showsLayers(slots()[3].element, sprite.layers)).toBe(true);
    number(19, "0", colors.white);
    expect(showsLayers(slots()[2].element, [
      { char: "\u0107", color: colors.yellow }, { char: "\u0106", color: colors.yellow },
      { char: "▌", color: colors.black }, { char: "▀", color: colors.black },
      { char: "▌", color: colors.white },
      { char: "├", color: colors.black }, line,
    ])).toBe(true);
    expect(showsLayers(slots()[4].element, [
      { char: "▌", color: colors.yellow }, { char: "▀", color: colors.black },
      { char: "▐", color: colors.white },
      { char: "┤", color: colors.black }, line,
    ])).toBe(true);
    expect(showsLayers(slots()[6].element, [
      { char: "▐", color: colors.white }, { char: "▌", color: colors.white }, line,
    ])).toBe(true);
  });

  it.each(["bar", "number", "dialog"])("uses, clears and reassigns slot 0 via %s", (input) => {
    jest.useFakeTimers();
    const apple = { stackable: "apple" } as const;
    const { container, world, hero, tick } = setup(
      [{ ...apple, amount: 2 }],
      { flipped }
    );
    assignQuickItem(world, hero, apple, 0);
    press("e");
    tick(20);
    const row = container.querySelector(".QuickBar")!;
    const cells = () => readCells(row);
    jest.spyOn(cells()[0].element, "getBoundingClientRect").mockReturnValue({
      left: 100, width: 18,
    } as DOMRect);
    const content = getTouchArea(container, "content");
    jest.spyOn(content, "getBoundingClientRect").mockReturnValue({
      left: 0, top: 0, width: 170, height: 90,
    } as DOMRect);
    const select = () => {
      if (input === "bar") fireEvent.click(row, { clientX: 451 });
      else if (input === "number") press("0");
      else fireEvent.click(content, { clientX: 65, clientY: 85 });
      tick(20);
    };

    select();
    expect(countItems(world, hero, apple)).toBe(1);
    press("Enter");
    tick(20);
    select();
    expect(hero[PLAYER].quickItems[0]).toBeUndefined();
    expect(showsLayers(cells()[19].element, [
      { char: "█", color: colors.white },
      { char: "_", color: colors.black },
      { char: "0", color: colors.black },
    ])).toBe(true);
    select();
    expect(getTabSelections(world, getMenu(world))).toEqual([0, 0]);
    expect(readRow(row).match(/[0-9]/g)).toEqual(["0"]);
    for (const on of [true, false, true]) {
      const ink = on ? colors.black : colors.lime;
      expect(showsLayers(cells()[19].element, [
        { char: "█", color: on ? colors.lime : colors.black },
        { char: "_", color: ink },
        { char: "0", color: ink },
      ])).toBe(true);
      for (const side of [18, 20]) {
        expect(showsLayers(cells()[side].element, [
          ...(on ? [{ char: side === 18 ? "▐" : "▌", color: colors.lime }] : []),
          { char: "│", color: colors.silver },
        ])).toBe(true);
      }
      act(() => { jest.advanceTimersByTime(350); });
    }
    press("Enter");
    tick(20);
    expect(hero[PLAYER].quickItems[0]).toEqual(apple);
    expect(countItems(world, hero, apple)).toBe(1);
    expect(showsLayers(cells()[19].element, getItemSprite(apple).layers)).toBe(true);
  });

  it("marks drops, shades depleted slots and flanks equipped weapons in purple", () => {
    const apple = { stackable: "apple" } as const;
    const sword = { weapon: "sword", material: "iron" } as const;
    const { container, world, hero, tick } = setup(
      [{ ...apple, amount: 1 }, { ...sword, amount: 1 }],
      { flipped }
    );
    assignQuickItem(world, hero, { ...apple, type: "drop" }, 1);
    assignQuickItem(world, hero, sword, 2);
    tick(1);
    const row = container.querySelector(".QuickBar")!;
    const cells = () => readCells(row);
    const dots = { char: "░", color: colors.red };
    const caret = { char: "^", color: colors.red };
    expect(showsLayers(cells()[1].element, [...getItemSprite(apple).layers, caret])).toBe(true);
    expect(showsLayers(cells()[3].element, getItemSprite(sword).layers)).toBe(true);
    const line = [{ char: "│", color: colors.silver }, { char: "▀", color: colors.black }];
    const right = [
      { char: "\u0107", color: colors.purple },
      { char: "\u0106", color: colors.purple },
      { char: "▌", color: colors.black },
      { char: "├", color: colors.black },
      ...line,
    ];
    const left = [
      { char: "▌", color: colors.purple },
      { char: "┤", color: colors.black },
      ...line,
    ];
    expect(showsLayers(cells()[2].element, right)).toBe(true);
    expect(showsLayers(cells()[4].element, left)).toBe(true);
    press("1");
    tick(20);
    expect(showsLayers(cells()[2].element, [
      dots, { char: "▐", color: colors.purple }, { char: "├", color: colors.black }, ...line,
    ])).toBe(true);
    expect(showsLayers(cells()[1].element, [
      ...getItemSprite(apple).layers, { char: "^", color: colors.maroon },
    ])).toBe(true);
  });

  it("keeps both sides of equipped gear short next to full-height numbers", () => {
    const sword = { weapon: "sword", material: "iron" } as const;
    const { container, world, hero, tick } = setup([{ ...sword, amount: 1 }], { flipped });
    assignQuickItem(world, hero, sword, 2);
    press("e");
    tick(20);
    const cells = readCells(container.querySelector(".QuickBar")!);
    const mask = { char: "▀", color: colors.black };
    const line = { char: "│", color: colors.silver };
    expect(showsLayers(cells[2].element, [
      { char: "\u0107", color: colors.purple },
      { char: "\u0106", color: colors.purple },
      { char: "▌", color: colors.black },
      mask,
      { char: "▌", color: colors.grey },
      { char: "├", color: colors.black }, line,
    ])).toBe(true);
    expect(showsLayers(cells[4].element, [
      { char: "▌", color: colors.purple },
      mask,
      { char: "▐", color: colors.grey },
      { char: "┤", color: colors.black }, line,
    ])).toBe(true);
  });

  it("keeps the divider short between assigned slots in Use and Edit", () => {
    const { container, world, hero, tick } = setup([], { flipped });
    const apple = { stackable: "apple" } as const;
    assignQuickItem(world, hero, apple, 1);
    assignQuickItem(world, hero, { stackable: "berry" }, 2);
    const cells = () => readCells(container.querySelector(".QuickBar")!);
    const line = { char: "│", color: colors.silver };
    const mask = { char: "▀", color: colors.black };

    press("e");
    tick(20);
    expect(showsLayers(cells()[1].element, getItemSprite(apple).layers)).toBe(true);
    expect(showsLayers(cells()[2].element, [{ char: "░", color: colors.red }, line, mask])).toBe(true);
    expect(showsLayers(cells()[4].element, [
      { char: "\u0107", color: colors.red },
      { char: "\u0106", color: colors.red },
      { char: "▓", color: colors.black },
      { char: "▐", color: colors.grey },
      { char: "░", color: colors.black },
      line,
    ])).toBe(true);

    press("Enter");
    tick(20);
    expect(showsLayers(cells()[2].element, [
      { char: "\u0107", color: colors.yellow },
      { char: "\u0106", color: colors.yellow },
      { char: "▌", color: colors.yellow },
      { char: "┼", color: colors.black },
      line, mask,
    ])).toBe(true);
    expect(showsLayers(cells()[4].element, [
      { char: "▌", color: colors.yellow },
      mask,
      { char: "▐", color: colors.white },
      { char: "┤", color: colors.black },
      line,
    ])).toBe(true);
  });

  it("keeps adjacent tool and spell markers on their own sides of the divider", () => {
    const axe = { tool: "axe", material: "wood" } as const;
    const wave = { spell: "wave", material: "wood" } as const;
    const { container, world, hero, tick } = setup(
      [{ ...axe, amount: 1 }, { ...wave, amount: 1 }],
      { flipped }
    );
    assignQuickItem(world, hero, axe, 1);
    assignQuickItem(world, hero, wave, 2);
    tick(1);
    const cells = readCells(container.querySelector(".QuickBar")!);
    expect(showsLayers(cells[2].element, [
      { char: "\u0107", color: colors.teal },
      { char: "\u0106", color: colors.teal },
      { char: "▌", color: colors.green },
      { char: "┼", color: colors.black },
      { char: "│", color: colors.silver },
      { char: "▀", color: colors.black },
    ])).toBe(true);
  });

  it("stops each hit area at the first pixel of its silver separators", () => {
    const { container, world, hero, tick } = setup([], { flipped });
    const apple = { stackable: "apple" } as const;
    giveItems(world, hero, [{ ...apple, amount: 1 }]);
    assignQuickItem(world, hero, apple, 1);
    assignQuickItem(world, hero, { stackable: "berry" }, 2);
    assignQuickItem(world, hero, { stackable: "egg" }, 0);
    tick();
    const row = container.querySelector("footer .QuickBar")!;
    const cells = readCells(row);
    const first = cells[1].element;
    const line = [{ char: "│", color: colors.silver }, { char: "▀", color: colors.black }];
    expect(showsLayers(cells[0].element, line)).toBe(true);
    for (const index of [2, 4, 18, 20]) {
      expect(showsLayers(cells[index].element, [
        { char: "░", color: colors.red },
        { char: index === 2 || index === 18 ? "▌" : "▐", color: colors.black },
        ...line,
      ])).toBe(true);
    }
    jest.spyOn(cells[0].element, "getBoundingClientRect").mockReturnValue({
      left: 100, width: 18,
    } as DOMRect);
    for (const clientX of [105, 106, 109, 142, 143, 144, 145, 466, 469, 470]) {
      fireEvent.click(row, { clientX });
      expect(hero[PLAYER].actionTriggered).toBeUndefined();
    }
    for (const [clientX, key] of [[146, 2], [465, 0], [141, 1]]) {
      fireEvent.click(row, { clientX });
      expect(hero[PLAYER].contentTriggered).toBe(key);
      tick(20);
    }
    expect(countItems(world, hero, apple)).toBe(0);
    expect(showsLayers(first, getItemSprite(apple).layers)).toBe(true);
    expect(showsLayers(cells[2].element, [{ char: "░", color: colors.red }, ...line])).toBe(true);
    giveItems(world, hero, [{ ...apple, amount: 1 }]);
    act(() => walk(world, "right"));
    expect(showsLayers(first, getItemSprite(apple).layers)).toBe(true);
  });
});

describe.each([false, true])("stats HUD with flipped=%s", (flipped) => {
  const setupStats = (paused = false) => {
    const world = createAreaWorld(area);
    const hero = world.assertComponents(assertHero(world), [STATS, PLAYER]);
    Object.assign(hero[STATS], {
      hp: 8,
      maxHp: 20,
      mp: 4,
      maxMp: 7,
      xp: 3,
      maxXp: 10,
    });
    const setPaused = jest.fn();
    const view = renderHud(world, <Stats />, { flipped, paused, setPaused });
    return { ...view, world, hero, setPaused };
  };

  it("shows the hero's HP, MP and XP values in the HUD", () => {
    const { container, hero } = setupStats();

    for (const stat of ["hp", "mp", "xp"] as const) {
      const selector =
        stat === "xp" ? ".StatProgress" : `.Stat${stat.toUpperCase()}`;
      const cells = readCells(container.querySelector(selector)!);
      const offset = stat === "xp" ? 0 : flipped ? 5 : 3;
      const progress = createProgress(hero[STATS], stat, 13, stat !== "hp");
      expect(progress).toHaveLength(13);
      for (const [index, sprite] of progress.entries()) {
        const cell = cells[index + offset];
        expect(
          showsLayers(cell.element, getFacingLayers(sprite), cell.index)
        ).toBe(true);
      }
    }
  });

  it("keeps pause and quick actions working", () => {
    const { container, world, hero, setPaused } = setupStats();
    const header = container.querySelector("header")!;
    expect(header).toHaveClass(flipped ? "StatsFlipped" : "Stats");

    fireEvent.click(getTouchArea(container, "menu"));
    const toggle = setPaused.mock.calls[0][0] as (value: boolean) => boolean;
    expect(toggle(false)).toBe(true);
    expect(toggle(true)).toBe(false);

    fireEvent.click(getTouchArea(container, "quick"));
    tick(world, 20);
    expect(getTab(world, getMenu(world))).toBe("use");
    expect(isInPopup(world, hero)).toBeTruthy();
  });

  it("doesn't open quick actions while paused", () => {
    const { container, world, hero, tick } = setupStats(true);

    fireEvent.click(getTouchArea(container, "quick"));
    tick(20);

    expect(hero[PLAYER].actionTriggered).toBeUndefined();
    expect(isInPopup(world, hero)).toBeFalsy();
  });
});

describe("touch controls", () => {
  let lastTouch: [number, number] = [0, 0];
  const touch = (
    type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel",
    points: [number, number][],
    target: Element = document.body,
    identifier = 1
  ) => {
    if (points[0]) lastTouch = points[0];
    return fireEvent[type](window, {
      touches: points.map(([clientX, clientY], index) => ({
        target,
        identifier: identifier + index,
        clientX,
        clientY,
      })),
      changedTouches: [
        { target, identifier, clientX: lastTouch[0], clientY: lastTouch[1] },
      ],
    });
  };

  it.each(["touch", "keyboard"])("spends one hosted strike on rapid %s reversals", input => {
    const host = createAreaWorld("|      |\n|  ♀A  |\n|      |", { size: 32, legend: { A: "dummy" } });
    const hero = assertHero(host);
    giveItems(host, hero, [{ weapon: "sword", material: "wood", amount: 1 }]);
    step(host, 75);
    const client = createLocalHost(host);
    try {
      client.advance(0);
      renderHud(client.view, <Controls />);
      playedSounds.length = 0;
      const advanceClient = () => { client.advance(1000 / 60); };
      const frame = () => act(advanceClient);
      if (input === "touch") {
        touch("touchStart", [[100, 100]]);
        touch("touchMove", [[150, 100]]);
        frame();
        touch("touchMove", [[50, 100]]);
        touch("touchMove", [[150, 100]]);
        touch("touchEnd", []);
      } else {
        press("ArrowRight");
        frame();
        release("ArrowRight");
        press("ArrowLeft");
        release("ArrowLeft");
        press("ArrowRight");
        release("ArrowRight");
      }
      for (let n = 0; n < 12; n++) frame();
      expect(hero.MELEE?.hits).toBe(1);
      expect(playedSounds.filter(name => name === "hit")).toHaveLength(1);
    } finally { client.reset(); }
  });

  it("walks in the latest swipe direction after dash without another touchmove", () => {
    const { world, hero } = setup([
      { spell: "dash", material: "wood", amount: 1 },
    ]);
    press(" ");
    runUntil(world, () => !hero[MOVABLE]);
    touch("touchStart", [[100, 100]]);
    touch("touchMove", [[150, 100]]);
    touch("touchMove", [[100, 150]]);
    runUntil(world, () => !!hero[MOVABLE], 2000);
    const landing = { ...hero[POSITION] };
    runUntil(world, () => hero[POSITION].y === landing.y + 1);
    expect(hero[POSITION].x).toBe(landing.x);
    touch("touchEnd", []);
  });

  const releasePointer = (
    target: Element,
    clientX: number,
    clientY: number
  ) => {
    const event = new MouseEvent("pointerup", {
      bubbles: true,
      clientX,
      clientY,
    });
    Object.defineProperties(event, {
      pointerType: { value: "touch" },
      pointerId: { value: 1 },
    });
    fireEvent(target, event);
  };

  it.each([
    ["menu", 1],
    ["quick", "use"],
    ["spell", true],
  ] as const)(
    "a tap can activate %s after a swipe without a touchstart event",
    (id, expected) => {
      const world = createAreaWorld(area);
      const hero = world.assertComponents(assertHero(world), [
        ACTIONABLE,
        PLAYER,
        INVENTORY,
        POSITION,
      ]);
      giveItems(world, hero, [{ spell: "wave", material: "wood", amount: 1 }]);
      const setPaused = jest.fn();
      const { container, tick } = renderHud(
        world,
        <>
          <Stats />
          <Controls />
        </>,
        { setPaused }
      );
      tick(5);
      touch("touchStart", [[100, 100]]);
      touch("touchMove", [[160, 100]]);
      touch("touchEnd", []);
      tick(20);

      const button = getTouchArea(container, id);
      for (const type of ["pointerdown", "pointerup"]) {
        const event = new Event(type, { bubbles: true });
        Object.defineProperty(event, "pointerType", { value: "touch" });
        fireEvent(button, event);
      }
      fireEvent.click(button, { detail: 1 });

      const outcomes = {
        menu: setPaused.mock.calls.length,
        quick: hero[PLAYER].actionTriggered,
        spell: hero[ACTIONABLE].spellTriggered,
      };
      expect(outcomes[id]).toBe(expected);
    }
  );

  const pointerEvent = (
    type:
      | "pointerdown"
      | "pointermove"
      | "pointerup"
      | "pointercancel"
      | "click",
    target: Element,
    id: number,
    clientX = 175,
    clientY = 45,
    pointerType: "touch" | "mouse" = "touch"
  ) => {
    const event = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      detail: 1,
      clientX,
      clientY,
    });
    Object.defineProperties(event, {
      clientX: { value: clientX },
      clientY: { value: clientY },
      pointerId: { value: id },
      pointerType: { value: pointerType },
      isPrimary: { value: true },
    });
    fireEvent(target, event);
  };

  const scrollbar = (container: HTMLElement) => {
    const bar = getTouchArea(container, "scroll") as HTMLElement;
    jest.spyOn(bar, "getBoundingClientRect").mockReturnValue({
      left: 170,
      top: 0,
      width: 10,
      height: Number(bar.dataset.rows) * 10,
    } as DOMRect);
    bar.setPointerCapture = jest.fn();
    return bar;
  };

  it("a Close tap works even while a direction key is held", () => {
    const { world, hero, container } = setup();
    press("t");
    runUntil(world, () => !!isInPopup(world, hero));
    runUntil(world, () => !hero[PLAYER].actionTriggered);
    const close = getTouchArea(container, "close");
    fireEvent.keyDown(document.body, { key: "ArrowDown" });
    expect(hero[MOVABLE].orientations).toEqual(["down"]);
    pointerEvent("pointerdown", close, 1);
    touch("touchStart", [[175, 45]], close);
    pointerEvent("pointerup", close, 1);
    touch("touchEnd", [], close);
    pointerEvent("click", close, 1);
    expect(hero[PLAYER].actionTriggered).toBe("close");
    fireEvent.keyUp(document.body, { key: "ArrowDown" });
    runUntil(world, () => !isInPopup(world, hero));
  });

  it("a handled drag consumes only one click from its native pointer", () => {
    const { hero, container } = setup([
      { spell: "wave", material: "wood", amount: 1 },
    ]);
    const spell = getTouchArea(container, "spell");
    pointerEvent("pointerdown", spell, 11);
    touch("touchStart", [[100, 100]], spell);
    touch("touchMove", [[160, 100]], spell);
    touch("touchEnd", [], spell);
    pointerEvent("click", spell, 11);
    expect(hero[ACTIONABLE].spellTriggered).toBe(false);
    pointerEvent("click", spell, 11);
    expect(hero[ACTIONABLE].spellTriggered).toBe(true);
  });

  it.each(["another pointer", "keyboard"])(
    "a handled drag cannot block a click from %s without new start events",
    (source) => {
      const { hero, container } = setup([
        { spell: "wave", material: "wood", amount: 1 },
      ]);
      const spell = getTouchArea(container, "spell");
      pointerEvent("pointerdown", spell, 11);
      touch("touchStart", [[100, 100]], spell);
      touch("touchMove", [[160, 100]], spell);
      touch("touchEnd", [], spell);
      if (source === "another pointer") pointerEvent("click", spell, 12);
      else fireEvent.click(spell, { detail: 0 });
      expect(hero[ACTIONABLE].spellTriggered).toBe(true);
    }
  );

  it("a drag establishes a new origin when touchstart is absent", () => {
    const { world, hero } = setup();
    const x = hero[POSITION].x;
    touch("touchMove", [[100, 100]]);
    touch("touchMove", [[160, 100]]);
    expect(hero[MOVABLE].orientations).toEqual(["right"]);
    runUntil(world, () => hero[POSITION].x === x + 1);
    releasePointer(document.body, 160, 100);
    expect(hero[MOVABLE].orientations).toEqual([]);
    expect(touch("touchEnd", [])).toBe(true);
  });

  it("a completed swipe cannot leave future pause taps globally blocked", () => {
    const world = createAreaWorld(area);
    const setPaused = jest.fn();
    const { container, tick } = renderHud(
      world,
      <>
        <Stats />
        <Controls />
      </>,
      { setPaused }
    );
    tick(5);
    touch("touchStart", [[100, 100]]);
    touch("touchMove", [[160, 100]]);
    expect(touch("touchEnd", [])).toBe(true);
    // A click can arrive without another touchstart or pointerdown.
    fireEvent.click(getTouchArea(container, "menu"), {
      detail: 1,
      clientX: 20,
      clientY: 20,
    });
    expect(setPaused).toHaveBeenCalledTimes(1);
  });

  it("releasing another touch cannot block the next action tap", () => {
    const { hero, container } = setup([
      { spell: "wave", material: "wood", amount: 1 },
    ]);
    const spell = getTouchArea(container, "spell");
    touch("touchStart", [[100, 100]]);
    touch("touchMove", [[160, 100]]);
    touch("touchEnd", [], spell, 2);
    expect(hero[MOVABLE].orientations).toEqual([]);
    touch("touchEnd", [], document.body, 1);
    fireEvent.click(spell);
    expect(hero[ACTIONABLE].spellTriggered).toBe(true);
  });

  it("normal taps and small finger drift retain native clicks", () => {
    const { hero, container } = setup([
      { spell: "wave", material: "wood", amount: 1 },
    ]);
    const quick = getTouchArea(container, "spell");
    expect(touch("touchStart", [[100, 100]], quick)).toBe(true);
    expect(touch("touchMove", [[104, 103]], quick)).toBe(true);
    expect(touch("touchEnd", [], quick)).toBe(true);
    fireEvent.click(quick);
    expect(hero[ACTIONABLE].spellTriggered).toBe(true);
  });

  it("missing the next start events cannot make its releases retain an old swipe veto", () => {
    const world = createAreaWorld(area);
    const setPaused = jest.fn();
    const { container, tick } = renderHud(
      world,
      <>
        <Stats />
        <Controls />
      </>,
      { setPaused }
    );
    tick(5);
    touch("touchStart", [[100, 100]]);
    touch("touchMove", [[160, 100]]);
    touch("touchEnd", []);
    const target = getTouchArea(container, "menu");
    for (let index = 0; index < 3; index += 1) {
      const release = new MouseEvent("pointerup", {
        bubbles: true,
        clientX: 20,
        clientY: 20,
      });
      Object.defineProperties(release, {
        pointerType: { value: "touch" },
        pointerId: { value: index + 2 },
      });
      fireEvent(target, release);
      fireEvent.touchEnd(target, {
        touches: [],
        changedTouches: [
          { target, identifier: index + 2, clientX: 20, clientY: 20 },
        ],
      });
      fireEvent.click(target, { detail: 1, clientX: 20, clientY: 20 });
    }
    expect(setPaused).toHaveBeenCalledTimes(3);
  });

  it("a released scrollbar cannot keep owning later movement after a dialog closes", () => {
    const { world, hero, container, trader } = setupShop();
    press("Enter");
    runUntil(world, () => !!isInPopup(world, hero));
    runUntil(world, () => !hero[PLAYER].actionTriggered);
    const bar = scrollbar(container);
    pointerEvent("pointerdown", bar, 1);
    touch("touchStart", [[175, 45]], bar);
    tick(world, 15);
    releasePointer(bar, 175, 45);
    touch("touchEnd", [], bar);
    press("Escape");
    runUntil(world, () => !isInPopup(world, hero));
    tick(world, 30);
    expect(trader[POPUP].active).toBe(false);
    const x = hero[POSITION].x;
    // Replay moves after the next start event was lost, without any world/UI change.
    touch("touchMove", [[100, 100]]);
    touch("touchMove", [[40, 100]]);
    runUntil(world, () => hero[POSITION].x === x - 1);
    touch("touchEnd", []);
  });

  it("losing the popup during a scrollbar hold cannot trap movement without a release event", () => {
    const { world, hero, container, trader } = setupShop();
    press("Enter");
    runUntil(world, () => !!isInPopup(world, hero));
    runUntil(world, () => !hero[PLAYER].actionTriggered);
    const bar = scrollbar(container);
    pointerEvent("pointerdown", bar, 1);
    touch("touchStart", [[175, 45]], bar);
    tick(world, 15);
    // The melee damage system uses this same close path when the hero is hit.
    act(() => closePopup(world, hero, trader));
    tick(world, 10);
    expect(bar).not.toBeInTheDocument();
    expect(hero[MOVABLE].orientations).toEqual([]);
    const x = hero[POSITION].x;
    // A different touch still works if the old target lost its release.
    touch("touchMove", [[100, 100]], document.body, 2);
    touch("touchMove", [[40, 100]], document.body, 2);
    runUntil(world, () => hero[POSITION].x === x - 1);
    touch("touchEnd", [], document.body, 2);
  });

  it("tapping the spell button casts the spell", () => {
    const { world, hero, container } = setup([
      { spell: "wave", material: "wood", amount: 1 },
    ]);

    fireEvent.click(getTouchArea(container, "spell"));
    runUntil(world, () => hero[STATS].mp === 4);
  });

  it("tapping the skill button uses the skill", () => {
    const { world, container } = setup([
      { skill: "bow", material: "wood", amount: 1 },
      { stackable: "arrow", amount: 3 },
    ]);

    fireEvent.click(getTouchArea(container, "skill"));
    runUntil(world, () => getProjectiles(world).length === 1);
  });

  it("tapping the prompt interacts", () => {
    const doorArea = `|  ♀D  |`;
    const { world, container, tick } = setup([], {}, doorArea, {
      D: "wood_door",
    });

    fireEvent.click(getTouchArea(container, "interact"));
    tick(10);

    expect(getLock(world, doorArea, "D")[LOCKABLE].locked).toBe(false);
  });

  it("doesn't show a prompt without anything to interact with", () => {
    const { container } = setup();

    expect(queryTouchArea(container, "interact")).not.toBeVisible();
  });

  it("tapping tab areas changes the shop tab", () => {
    const { world, hero, trader, container } = setupShop();
    press("Enter");
    runUntil(world, () => !!isInPopup(world, hero));
    tick(world, 30);

    fireEvent.click(getTouchArea(container, "tab-1"));
    runUntil(world, () => getTab(world, trader) === "sell");
    runUntil(world, () => !hero[PLAYER].actionTriggered);

    fireEvent.click(getTouchArea(container, "tab-0"));
    runUntil(world, () => getTab(world, trader) === "buy");
  });

  it("tapping the close area closes the menu", () => {
    const { world, hero, container } = setup();
    press("g");
    runUntil(world, () => !!isInPopup(world, hero));
    runUntil(world, () => !hero[PLAYER].actionTriggered);
    expect(queryTouchArea(container, "tab-0")).not.toBeInTheDocument();

    fireEvent.click(getTouchArea(container, "close"));
    runUntil(world, () => !isInPopup(world, hero));
  });

  it("tapping a menu row selects it and tapping it again confirms", () => {
    const { world, hero, container } = setup([
      { skill: "bow", material: "wood", amount: 1 },
      { tool: "axe", material: "wood", amount: 1 },
    ]);
    press("q");
    runUntil(world, () => !!isInPopup(world, hero));
    runUntil(world, () => !hero[PLAYER].actionTriggered);
    const content = getTouchArea(container, "content") as HTMLElement;
    jest.spyOn(content, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      width: (frameWidth - 2) * 10.25,
      height: (frameHeight - 2) * 10.25,
    } as DOMRect);
    const tapRow = (row: number) => {
      fireEvent.click(content, { clientX: 45, clientY: row * 10.25 + 5.125 });
      runUntil(world, () => !hero[PLAYER].actionTriggered);
    };
    const menu = getMenu(world);

    tapRow(1);
    expect(getVerticalIndex(world, menu)).toBe(1);
    expect(hero[ACTIONABLE].toolEquipped).toBe(false);

    tapRow(1);
    runUntil(world, () => !isInPopup(world, hero));
    expect(hero[ACTIONABLE].toolEquipped).toBe(true);
  });

  it("a short dialog has no scrollbar touch areas", () => {
    const { world, hero, container } = setup([
      { skill: "bow", material: "wood", amount: 1 },
      { tool: "axe", material: "wood", amount: 1 },
    ]);
    press("q");
    runUntil(world, () => !!isInPopup(world, hero));
    runUntil(world, () => !hero[PLAYER].actionTriggered);
    expect(queryTouchArea(container, "scroll")).not.toBeInTheDocument();

    press("ArrowDown");
    release("ArrowDown");
    fireEvent.click(getTouchArea(container, "right"));
    runUntil(world, () => !isInPopup(world, hero));
    expect(hero[ACTIONABLE].toolEquipped).toBe(true);
  });

  it("scrollbar touch areas follow the visible bar when switching dialog tabs", () => {
    const { world, hero, trader, container } = setupShop();
    press("Enter");
    runUntil(world, () => !!isInPopup(world, hero));
    runUntil(world, () => !hero[PLAYER].actionTriggered);
    const down = scrollbar(container);
    expect(getTouchArea(container, "scroll")).toBeInTheDocument();
    pointerEvent("pointerdown", down, 1);
    touch("touchStart", [[175, 45]], down);
    runUntil(world, () => getVerticalIndex(world, trader) > 0);

    fireEvent.click(getTouchArea(container, "tab-1"));
    runUntil(world, () => getTab(world, trader) === "sell");
    tick(world, 10);
    expect(queryTouchArea(container, "scroll")).not.toBeInTheDocument();
    expect(hero[MOVABLE].orientations).toEqual([]);
    touch("touchEnd", [], down);

    fireEvent.click(getTouchArea(container, "tab-0"));
    runUntil(world, () => getTab(world, trader) === "buy");
    tick(world, 10);
    expect(getTouchArea(container, "scroll")).toBeInTheDocument();
  });

  it.each([8, 0])(
    "releasing a scrollbar from row %s cannot click a content row",
    (start) => {
      const { world, hero, container, trader } = setupShop();
      press("Enter");
      runUntil(world, () => hero[PLAYER].popup === world.getEntityId(trader));
      runUntil(world, () => !hero[PLAYER].actionTriggered);
      act(() => setVerticalIndex(world, trader, start));
      const content = getTouchArea(container, "content");
      jest.spyOn(content, "getBoundingClientRect").mockReturnValue({
        left: 0,
        top: 0,
        width: 170,
        height: 90,
      } as DOMRect);
      const bar = scrollbar(container);
      pointerEvent("pointerdown", bar, 1);
      touch("touchStart", [[175, 45]], bar);
      tick(world, 15);
      touch("touchMove", [[168, 45]], bar);
      releasePointer(bar, 168, 45);
      expect(touch("touchEnd", [], bar)).toBe(true);
      pointerEvent("click", content, 1, 168, 45);
      tick(world, 5);
      const selected = getVerticalIndex(world, trader);
      expect(selected).not.toBe(start);

      tick(world, 5);
      expect(getVerticalIndex(world, trader)).toBe(selected);
      expect(getTabSelections(world, trader)).toEqual([]);

      const firstRow =
        getSequence(world, trader, "popup")?.args.scrollIndex || 0;
      touch("touchStart", [[45, 5]], content);
      touch("touchEnd", [], content);
      fireEvent.click(content, { clientX: 45, clientY: 5, detail: 1 });
      runUntil(world, () => getVerticalIndex(world, trader) === firstRow);
    }
  );

  it.each([
    ["mouse", "up", -1],
    ["mouse", "down", 1],
    ["touch", "up", -1],
    ["touch", "down", 1],
  ] as const)(
    "a quick %s click on the %s triangle moves exactly one row",
    (input, direction, delta) => {
      const { world, hero, container, trader } = setupShop();
      press("Enter");
      runUntil(world, () => !!isInPopup(world, hero));
      runUntil(world, () => !hero[PLAYER].actionTriggered);
      act(() => setVerticalIndex(world, trader, 4));
      tick(world, 2);
      const bar = scrollbar(container);
      const y = direction === "up" ? 5 : bar.getBoundingClientRect().height - 5;
      pointerEvent("pointerdown", bar, 1, 175, y, input);
      if (input === "touch") touch("touchStart", [[175, y]], bar);
      expect(hero[MOVABLE].orientations).toEqual([direction]);
      pointerEvent("pointerup", bar, 1, 175, y, input);
      if (input === "touch") touch("touchEnd", [], bar);
      pointerEvent(
        "click",
        getTouchArea(container, "content"),
        1,
        160,
        y,
        input
      );
      runUntil(world, () => getVerticalIndex(world, trader) === 4 + delta);
      tick(world, 15);
      expect(getVerticalIndex(world, trader)).toBe(4 + delta);
      expect(getTabSelections(world, trader)).toEqual([]);
      expect(hero[MOVABLE].orientations).toEqual([]);
    }
  );

  it.each([
    ["mouse", "up", -1],
    ["mouse", "down", 1],
    ["touch", "up", -1],
    ["touch", "down", 1],
  ] as const)(
    "holding the %s %s triangle uses dialog movement repeats until release",
    (input, direction, delta) => {
      const { world, hero, container, trader } = setupShop();
      press("Enter");
      runUntil(world, () => !!isInPopup(world, hero));
      runUntil(world, () => !hero[PLAYER].actionTriggered);
      act(() => setVerticalIndex(world, trader, 4));
      tick(world, 2);
      const bar = scrollbar(container);
      const y = direction === "up" ? 5 : bar.getBoundingClientRect().height - 5;
      pointerEvent("pointerdown", bar, 1, 175, y, input);
      if (input === "touch") {
        fireEvent.keyUp(window, { key: "ArrowDown" });
        touch("touchStart", [[175, y]], bar);
      }
      runUntil(world, () => getVerticalIndex(world, trader) === 4 + delta);
      tick(world, 3);
      expect(getVerticalIndex(world, trader)).toBe(4 + delta);
      runUntil(world, () => getVerticalIndex(world, trader) === 4 + delta * 2);
      pointerEvent(
        "pointermove",
        document.body,
        1,
        50,
        direction === "up" ? 200 : -100,
        input
      );
      expect(hero[MOVABLE].orientations).toEqual([direction]);
      expect(hero[PLAYER].actionTriggered).not.toBe("scroll");
      pointerEvent("pointerup", document.body, 1, 50, y, input);
      if (input === "touch") touch("touchEnd", [], bar);
      tick(world, 10);
      const stopped = getVerticalIndex(world, trader);
      tick(world, 10);
      expect(getVerticalIndex(world, trader)).toBe(stopped);
      expect(hero[MOVABLE].orientations).toEqual([]);
    }
  );

  it.each(["pointercancel", "close"] as const)(
    "%s stops a held scrollbar triangle",
    (ending) => {
      const { world, hero, container, trader } = setupShop();
      press("Enter");
      runUntil(world, () => !!isInPopup(world, hero));
      runUntil(world, () => !hero[PLAYER].actionTriggered);
      const bar = scrollbar(container);
      pointerEvent(
        "pointerdown",
        bar,
        1,
        175,
        bar.getBoundingClientRect().height - 5,
        "mouse"
      );
      runUntil(world, () => getVerticalIndex(world, trader) === 1);
      if (ending === "close") {
        act(() => closePopup(world, hero, trader));
      } else {
        pointerEvent("pointercancel", bar, 1, 175, 85, "mouse");
      }
      tick(world, 10);
      expect(hero[MOVABLE].orientations).toEqual([]);
      const stopped = getVerticalIndex(world, trader);
      tick(world, 10);
      expect(getVerticalIndex(world, trader)).toBe(stopped);
    }
  );

  it("releasing a closed triangle hold cannot cancel later keyboard movement", () => {
    const { world, hero, container, trader } = setupShop();
    press("Enter");
    runUntil(world, () => !!isInPopup(world, hero));
    runUntil(world, () => !hero[PLAYER].actionTriggered);
    const bar = scrollbar(container);
    pointerEvent(
      "pointerdown",
      bar,
      1,
      175,
      bar.getBoundingClientRect().height - 5,
      "mouse"
    );
    runUntil(world, () => getVerticalIndex(world, trader) === 1);
    act(() => closePopup(world, hero, trader));
    tick(world, 10);
    const x = hero[POSITION].x;
    press("ArrowLeft");
    pointerEvent("pointerup", document.body, 1, 175, 85, "mouse");
    runUntil(world, () => hero[POSITION].x === x - 1);
    release("ArrowLeft");
  });

  it.each([0, 0.25, 0.5, 1])(
    "scrolls to %s of the content on the next popup tick",
    (percentage) => {
      const { world, hero, container, trader } = setupShop();
      press("Enter");
      runUntil(world, () => !!isInPopup(world, hero));
      runUntil(world, () => !hero[PLAYER].actionTriggered);
      const bar = scrollbar(container);
      const height = bar.getBoundingClientRect().height;
      pointerEvent("pointerdown", bar, 1, 175, 20 + percentage * (height - 40));
      expect(getVerticalIndex(world, trader)).toBe(0);
      runUntil(world, () => !hero[PLAYER].actionTriggered);
      const maximum = getSequence(world, trader, "popup")!.args.scrollMax!;
      expect(getVerticalIndex(world, trader)).toBe(
        Math.round(percentage * maximum)
      );
      releasePointer(bar, 175, 45);
    }
  );

  it("uses the latest drag position, clamps to both ends, and keeps a released tap queued", () => {
    const { world, hero, container, trader } = setupShop();
    press("Enter");
    runUntil(world, () => !!isInPopup(world, hero));
    runUntil(world, () => !hero[PLAYER].actionTriggered);
    const bar = scrollbar(container);
    pointerEvent("pointerdown", bar, 1, 175, 20);
    for (let index = 0; index < 100; index += 1)
      pointerEvent("pointermove", document.body, 1, 120, index * 10);
    releasePointer(bar, 120, 1000);
    expect(getVerticalIndex(world, trader)).toBe(0);
    runUntil(world, () => !hero[PLAYER].actionTriggered);
    expect(getVerticalIndex(world, trader)).toBe(
      trader[POPUP].deals.length - 1
    );
    pointerEvent("pointerdown", bar, 2, 175, 45);
    pointerEvent("pointermove", document.body, 2, 300, -100);
    runUntil(world, () => !hero[PLAYER].actionTriggered);
    expect(getVerticalIndex(world, trader)).toBe(0);
  });

  it("can close the dialog before its queued scroll is processed", () => {
    const { world, hero, container } = setupShop();
    press("Enter");
    runUntil(world, () => !!isInPopup(world, hero));
    runUntil(world, () => !hero[PLAYER].actionTriggered);
    pointerEvent("pointerdown", scrollbar(container), 1);
    press("Escape");
    runUntil(world, () => !isInPopup(world, hero));
  });

  it("a scrollbar press owns horizontal finger movement", () => {
    const { world, hero, container, trader } = setupShop();
    press("Enter");
    runUntil(world, () => hero[PLAYER].popup === world.getEntityId(trader));
    const down = scrollbar(container);
    pointerEvent("pointerdown", down, 1);
    touch("touchStart", [[175, 45]], down);
    touch("touchMove", [[220, 45]], down);
    expect(hero[MOVABLE].orientations).toEqual([]);
    expect(hero[PLAYER].actionTriggered).toBe("scroll");
    fireEvent.pointerUp(down);
    touch("touchEnd", [], down);
    expect(hero[MOVABLE].orientations).toEqual([]);
  });

  it("releasing the scrollbar cannot confirm a sprite row and change tabs", () => {
    localStorage.setItem(
      "alive.sprites",
      JSON.stringify(
        Array.from({ length: 24 }, (_, i) =>
          customSprite({
            name: `Sprite ${i}`,
            layers: [],
          })
        )
      )
    );
    const { world, hero, container } = setup();
    act(() => {
      openSpriteBuilder(world, hero);
      step(world, 30);
    });
    runUntil(world, () => !!isInPopup(world, hero));
    const popup = world.assertByIdAndComponents(hero[PLAYER].popup, [POPUP]);
    const content = getTouchArea(container, "content");
    jest.spyOn(content, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      width: 170,
      height: 90,
    } as DOMRect);
    const down = scrollbar(container);
    pointerEvent("pointerdown", down, 1);
    touch("touchStart", [[175, 45]], down);
    tick(world, 10);
    releasePointer(down, 168, 45);
    expect(touch("touchEnd", [], down)).toBe(true);
    pointerEvent("click", content, 1, 168, 45);
    tick(world, 5);
    const row = getVerticalIndex(world, popup);
    expect(row).toBeGreaterThan(0);

    tick(world, 5);
    expect(getTab(world, popup)).toBe("pack");
    expect(getVerticalIndex(world, popup)).toBe(row);
  });

  it.each([
    [-1, 5],
    [171, 5],
    [45, -1],
    [45, 91],
  ])(
    "ignores content clicks outside its displayed bounds (%s, %s)",
    (clientX, clientY) => {
      const { world, hero, container, trader } = setupShop();
      press("Enter");
      runUntil(world, () => hero[PLAYER].popup === world.getEntityId(trader));
      runUntil(world, () => !hero[PLAYER].actionTriggered);
      act(() => setVerticalIndex(world, trader, 4));
      const content = getTouchArea(container, "content");
      jest.spyOn(content, "getBoundingClientRect").mockReturnValue({
        left: 0,
        top: 0,
        width: 170,
        height: 90,
      } as DOMRect);
      fireEvent.click(content, { clientX, clientY });
      tick(world, 5);
      expect(getVerticalIndex(world, trader)).toBe(4);
    }
  );

  it.each([false, true])(
    "a dialog swipe cannot tap its release row, including after pointer release: %s",
    (pointerRelease) => {
      const { world, hero, container, trader } = setupShop();
      press("Enter");
      runUntil(world, () => hero[PLAYER].popup === world.getEntityId(trader));
      runUntil(world, () => !hero[PLAYER].actionTriggered);
      const content = getTouchArea(container, "content");
      jest.spyOn(content, "getBoundingClientRect").mockReturnValue({
        left: 0,
        top: 0,
        width: 170,
        height: 90,
      } as DOMRect);
      touch("touchStart", [[50, 20]], content);
      touch("touchMove", [[50, 80]], content);
      runUntil(world, () => getVerticalIndex(world, trader) >= 2);
      const selected = getVerticalIndex(world, trader);
      touch("touchMove", [[50, 20]], content);
      if (pointerRelease) {
        releasePointer(content, 50, 20);
      }
      expect(touch("touchEnd", [], content)).toBe(true);
      tick(world, 5);
      expect(getVerticalIndex(world, trader)).toBe(selected);
      expect(getTabSelections(world, trader)).toEqual([]);
      touch("touchStart", [[45, 5]], content);
      touch("touchEnd", [], content);
      fireEvent.click(content, { clientX: 45, clientY: 5, detail: 1 });
      runUntil(world, () => getVerticalIndex(world, trader) === 0);
    }
  );

  it.each([
    ["keyboard", "down"],
    ["keyboard", "up"],
    ["swipe", "down"],
    ["swipe", "up"],
  ] as const)(
    "%s %s starts dialog navigation with one step, then repeats at dialog speed",
    (input, direction) => {
      const { world, hero, container, trader } = setupShop();
      press("Enter");
      runUntil(world, () => hero[PLAYER].popup === world.getEntityId(trader));
      runUntil(world, () => !hero[PLAYER].actionTriggered);
      const start = direction === "down" ? 0 : 5;
      const delta = direction === "down" ? 1 : -1;
      act(() => setVerticalIndex(world, trader, start));
      if (input === "keyboard")
        press(direction === "down" ? "ArrowDown" : "ArrowUp");
      else {
        const content = getTouchArea(container, "content");
        touch("touchStart", [[50, 100]], content);
        touch("touchMove", [[50, 100 + delta * 60]], content);
      }
      runUntil(world, () => getVerticalIndex(world, trader) === start + delta);
      tick(world, 3);
      expect(getVerticalIndex(world, trader)).toBe(start + delta);
      runUntil(
        world,
        () => getVerticalIndex(world, trader) === start + delta * 2
      );
      if (input === "keyboard")
        release(direction === "down" ? "ArrowDown" : "ArrowUp");
      else touch("touchEnd", []);
    }
  );

  it("confirms the visible selection after a swipe ends between steps", () => {
    localStorage.setItem(
      "alive.sprites",
      JSON.stringify(
        ["First", "Second", "Third"].map((name) =>
          customSprite({ name, layers: [] })
        )
      )
    );
    const { world, hero, container } = setup();
    act(() => {
      openSpriteBuilder(world, hero);
      step(world, 30);
    });
    runUntil(world, () => !!isInPopup(world, hero));
    const popup = world.assertByIdAndComponents(hero[PLAYER].popup, [POPUP]);
    const content = getTouchArea(container, "content");
    const right = getTouchArea(container, "right");

    touch("touchStart", [[50, 100]], content);
    touch("touchMove", [[50, 160]], content);
    runUntil(world, () => getVerticalIndex(world, popup) === 1);
    touch("touchMove", [[50, 40]], content);
    touch("touchEnd", [], content);
    touch("touchStart", [[50, 250]], right);
    touch("touchEnd", [], right);
    fireEvent.click(right);

    runUntil(world, () => getTab(world, popup) === "sprite");
    expect(popup[POPUP].sprite?.selected).toBe(1);
  });

  it("a short direction press immediately after confirming a dialog moves exactly one row", () => {
    const { world, hero, container } = setup();
    act(() => {
      openSpriteBuilder(world, hero);
      step(world, 30);
    });
    runUntil(world, () => !!isInPopup(world, hero));
    fireEvent.click(getTouchArea(container, "right"));
    const popup = world.assertByIdAndComponents(hero[PLAYER].popup, [POPUP]);
    runUntil(world, () => getTab(world, popup) === "sprite");
    press("ArrowDown");
    release("ArrowDown");
    runUntil(world, () => getVerticalIndex(world, popup) === 1);
    tick(world, 10);
    expect(getVerticalIndex(world, popup)).toBe(1);
  });

  it("dragging walks in the dragged direction and lifting stops", () => {
    const { world, hero, container } = setup();
    const { x, y } = hero[POSITION];

    touch("touchStart", [[100, 100]]);
    touch("touchMove", [[100, 160]]);

    expect(hero[MOVABLE].orientations[0]).toBe("down");
    expect(container.querySelector(".Joystick")).toBeInTheDocument();
    runUntil(world, () => hero[POSITION].y === y + 1);

    touch("touchEnd", []);

    expect(hero[MOVABLE].orientations).toEqual([]);
    expect(hero[POSITION].x).toBe(x);
  });

  it("steering against a wall still releases held movement", () => {
    const { hero, tick } = setup([], {}, "|  ♀D  |", { D: "wood_door" });
    const position = { ...hero[POSITION] };
    touch("touchStart", [[100, 100]]);
    touch("touchMove", [[160, 100]]);
    tick(20);
    expect(hero[POSITION]).toEqual(position);
    touch("touchEnd", []);
    expect(hero[MOVABLE].orientations).toEqual([]);
  });

  it("short taps don't walk", () => {
    const { hero } = setup();

    touch("touchStart", [[100, 100]]);
    touch("touchMove", [[104, 103]]);

    expect(hero[MOVABLE].orientations).toEqual([]);
  });

  it.each(["pointerup", "pointercancel"])(
    "%s releases a touch drag even without a touchend event",
    (type) => {
      const { hero, container, tick } = setup();
      touch("touchStart", [[100, 100]]);
      touch("touchMove", [[160, 100]]);
      expect(hero[MOVABLE].orientations[0]).toBe("right");

      const event = new Event(type, { bubbles: true });
      Object.defineProperty(event, "pointerType", { value: "touch" });
      fireEvent(window, event);

      expect(hero[MOVABLE].orientations).toEqual([]);
      expect(container.querySelector(".Joystick")).not.toBeInTheDocument();
      tick(20);
      const stopped = { ...hero[POSITION] };
      tick(20);
      expect(hero[POSITION]).toEqual(stopped);
    }
  );

  it("releases a drag after walking away from its interaction prompt", () => {
    const { world, hero, container } = setup([], {}, "|  ♀D  |", {
      D: "wood_door",
    });
    const prompt = getTouchArea(container, "interact");
    expect(prompt).toBeVisible();

    touch("touchStart", [[100, 100]], prompt);
    touch("touchMove", [[40, 100]], prompt);
    runUntil(world, () => !world.metadata.interact.active);

    expect(getTouchArea(container, "interact")).toBe(prompt);
    expect(prompt).not.toBeVisible();
    const event = new Event("pointerup", { bubbles: true });
    Object.defineProperty(event, "pointerType", { value: "touch" });
    fireEvent(prompt, event);

    expect(hero[MOVABLE].orientations).toEqual([]);
    expect(container.querySelector(".Joystick")).not.toBeInTheDocument();
  });

  it("a mouse pointer release doesn't cancel held keyboard movement", () => {
    const { hero } = setup();
    press("ArrowRight");
    const event = new Event("pointerup", { bubbles: true });
    Object.defineProperty(event, "pointerType", { value: "mouse" });

    fireEvent(window, event);

    expect(hero[MOVABLE].orientations).toEqual(["right"]);
    release("ArrowRight");
    expect(hero[MOVABLE].orientations).toEqual([]);
  });

  it("cancelling a touch clears the joystick and stops walking", () => {
    const { hero, container } = setup();
    touch("touchStart", [[100, 100]]);
    touch("touchMove", [[160, 100]]);

    touch("touchCancel", []);

    expect(hero[MOVABLE].orientations).toEqual([]);
    expect(container.querySelector(".Joystick")).not.toBeInTheDocument();
  });

  it("a second finger stops walking", () => {
    const { hero } = setup();

    touch("touchStart", [[100, 100]]);
    touch("touchMove", [[160, 100]]);
    expect(hero[MOVABLE].orientations[0]).toBe("right");

    touch("touchStart", [
      [160, 100],
      [200, 200],
    ]);

    expect(hero[MOVABLE].orientations).toEqual([]);
  });
});

it("sends hosted controls as intents without mutating confirmed player state", () => {
  const { world, hero } = setup();
  const action = jest.fn(),
    move = jest.fn();
  world.metadata.network = {
    action,
    move,
    pause: jest.fn(),
    render: jest.fn(),
  };
  const before = JSON.stringify({
    player: hero[PLAYER],
    movable: hero[MOVABLE],
    actionable: hero[ACTIONABLE],
  });
  press("ArrowRight");
  release("ArrowRight");
  press("e");
  release("e");
  expect(move).toHaveBeenCalledWith(["right"]);
  expect(move).toHaveBeenCalledWith([]);
  expect(action).toHaveBeenCalled();
  expect(
    JSON.stringify({
      player: hero[PLAYER],
      movable: hero[MOVABLE],
      actionable: hero[ACTIONABLE],
    })
  ).toBe(before);
});
