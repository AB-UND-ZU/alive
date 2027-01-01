import { readSlots } from "../../game/saves/testing";
/* eslint-disable testing-library/no-node-access, testing-library/no-container -- pause screen is drawn as glyph spans without accessible roles */
import { act, fireEvent, render } from "@testing-library/react";
import { useEffect } from "react";
import World from ".";
import { World as WorldType } from "../../engine";
import { createSnapshot } from "../../engine/snapshot";
import { useWorld, WorldContext } from "../../renderers/interface/hooks";
import { LEVEL } from "../../engine/components/level";
import { MOVABLE } from "../../engine/components/movable";
import { POSITION } from "../../engine/components/position";
import { createCell } from "../../bindings/creation";
import { registerEntity } from "../../engine/systems/map";
import { enterPortal } from "../../engine/systems/trigger";
import { worldLoading } from "../../game/assets/loading";
import * as music from "../../game/music/player";
import { getSaveSummaries, SaveGame, setSaveSummaries } from "../../game/saves";
import * as generation from "../../game/levels/generation";
import { hasUnlock, setUnlocks } from "../../game/unlocks";
import { storeGame as writeGame } from "../../game/saves/storage";
import { installFakeIndexedDB } from "../../game/saves/testing";
import {
  assertHero,
  createAreaWorld,
  holdMove,
  step,
} from "../../testing/harness";
import Controls from "../Controls";
import Paused from "../Paused";
import { readRows } from "../Controls/testing";

// The menu and level-transition integration tests run real generation.
jest.setTimeout(30000);

// ♀ hero
const area = `
|     |
|  ♀  |
|     |
`;

const fake = installFakeIndexedDB();
const readSaves = () => readSlots(fake);
const storeGame = async (world: Parameters<typeof writeGame>[0]): Promise<SaveGame> => {
  const save = await writeGame(world);
  return readSaves().find(item => item.id === save.id)!;
};

let context: WorldContext;
let mounts = 0;

function Probe() {
  context = useWorld();
  useEffect(() => {
    mounts += 1;
  }, []);
  return null;
}

const ecs = () => context.ecs as WorldType;
const levelName = () => ecs().metadata.gameEntity[LEVEL].name;

// storage settles in promises, which fake timers don't run
const flush = () =>
  act(async () => {
    jest.advanceTimersByTime(200);
    for (let index = 0; index < 20; index += 1) await Promise.resolve();
  });

// the menu is generated in a timeout after showing the loading screen
const generateMenu = () =>
  act(async () => {
    jest.advanceTimersByTime(32);
    await Promise.resolve();
    jest.runOnlyPendingTimers();
  });

// Storage tests keep the menu's worker, loading, and install flow without
// generating the full map. Each request gets a fresh menu snapshot.
const stubMenuGeneration = () => {
  const { runGeneration } = generation;
  jest.spyOn(generation, "runGeneration").mockImplementation((request, send) => {
    if (request.level !== "LEVEL_MENU") return runGeneration(request, send);
    send({
      snapshot: createSnapshot(createAreaWorld(area, { level: "LEVEL_MENU" })),
    });
  });
};

type TestView = { controls?: boolean; pauseScreen?: boolean };

const renderWorld = (
  props: React.ComponentProps<typeof World> = {},
  { controls, pauseScreen }: TestView = {}
) => {
  const view = render(
    <World {...props}>
      <Probe />
      {pauseScreen && <Paused />}
      {controls && <Controls />}
    </World>
  );
  const saveText = () => {
    const rows = readRows(view.container, ".Overlay .Row");
    return rows[rows.length - 1].trim();
  };

  return { ...view, saveText };
};

const renderTinyMenu = (props?: React.ComponentProps<typeof World>) => {
  stubMenuGeneration();
  return renderWorld(props);
};

const renderGame = (view?: TestView) =>
  renderWorld(
    { createInitialWorld: () => createAreaWorld(area), persistent: true },
    view
  );

const pause = () => {
  act(() => context.setPaused(false));
  act(() => context.setPaused(true));
};

beforeEach(() => {
  jest.useFakeTimers();
  fake.clear();
  setSaveSummaries([]);
  mounts = 0;
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("World", () => {
  it("lists stored saves on start", async () => {
    const save = await storeGame(createAreaWorld(area));
    setSaveSummaries([]);

    renderTinyMenu();
    await generateMenu();
    await flush();

    expect(getSaveSummaries().map(({ id }) => id)).toEqual([save.id]);
  });

  it("starts without saves when listing them fails", async () => {
    const error = jest.spyOn(console, "error").mockImplementation(() => {});
    await storeGame(createAreaWorld(area));
    setSaveSummaries([]);
    fake.abortNext(new Error("UnknownError"));

    renderTinyMenu();
    await flush();
    await generateMenu();

    expect(error).toHaveBeenCalledWith(
      "Loading saves failed:",
      expect.any(Error)
    );
    expect(getSaveSummaries()).toEqual([]);
    expect(levelName()).toBe("LEVEL_MENU");
    expect(context.suspended).toBe(false);
  });

  it("saves when pausing and shows progress, then the save name", async () => {
    const { saveText } = renderGame({ pauseScreen: true });

    pause();

    expect(context.saveStatus).toEqual({ saving: true });
    expect(readSaves()).toEqual([]);
    act(() => jest.advanceTimersByTime(100));
    expect(ecs().metadata.saveId).toBeUndefined();

    await flush();

    const [save] = readSaves();
    expect(ecs().metadata.saveId).toBe(save.id);
    expect(saveText()).toBe(save.name);
  });

  it("flushes a pending pause save when the page hides before its next paint", async () => {
    renderGame({ controls: true });
    pause();
    fireEvent(window, new Event("pagehide"));
    expect(ecs().metadata.saveId).toBeDefined();
    await flush();
    expect(readSaves()).toHaveLength(1);
  });

  it("doesn't save when pausing an already paused game", async () => {
    renderGame();

    act(() => context.setPaused(true));
    await flush();

    expect(readSaves()).toEqual([]);
    expect(context.saveStatus).toBeUndefined();
  });

  it("replaces the same save when pausing again", async () => {
    renderGame();
    pause();
    await flush();
    const [first] = readSaves();
    act(() => step(ecs(), 30));

    pause();
    await flush();

    const [second, ...others] = readSaves();
    expect(others).toEqual([]);
    expect(second.id).toBe(first.id);
    expect(second.playtime).toBeGreaterThan(first.playtime);
  });

  it("pauses and saves with Escape, and resumes with Escape", async () => {
    renderGame({ controls: true });
    act(() => context.setPaused(false));

    fireEvent.keyDown(window, { key: "Escape" });
    await flush();

    expect(context.paused).toBe(true);
    expect(readSaves()).toHaveLength(1);

    fireEvent.keyDown(window, { key: "Escape" });
    await flush();

    expect(context.paused).toBe(false);
    expect(readSaves()).toHaveLength(1);
  });

  it.each(["visibilitychange", "blur", "pagehide"])(
    "%s pauses and saves without resuming on focus",
    async (type) => {
      renderGame({ controls: true });
      act(() => context.setPaused(false));
      const hidden = jest
        .spyOn(document, "hidden", "get")
        .mockReturnValue(type === "visibilitychange");

      fireEvent(
        type === "visibilitychange" ? document : window,
        new Event(type)
      );
      hidden.mockRestore();
      await flush();

      expect(context.paused).toBe(true);
      expect(readSaves()).toHaveLength(1);
      fireEvent.focus(window);
      expect(context.paused).toBe(true);
    }
  );

  it("saves with the SAVE button of the pause screen", async () => {
    const { container, saveText } = renderGame({ pauseScreen: true });

    fireEvent.click(container.querySelector("#pause-save")!);
    await flush();

    expect(readSaves()).toHaveLength(1);
    expect(saveText()).toBe(readSaves()[0].name);
  });

  it("saves successfully after Safari closes a background tab's database connection", async () => {
    const { saveText } = renderGame({ pauseScreen: true });
    pause();
    await flush();
    const [first] = readSaves();
    act(() => step(ecs(), 30));
    fake.closeConnections("alive", false);

    pause();
    await flush();

    const [saved] = readSaves();
    expect(saved.id).toBe(first.id);
    expect(saved.playtime).toBeGreaterThan(first.playtime);
    expect(saveText()).toBe(saved.name);
    expect(context.saveStatus).toEqual({ saving: false, name: saved.name });
  });

  it("shows when saving failed", async () => {
    const error = jest.spyOn(console, "error").mockImplementation(() => {});
    const { saveText } = renderGame({ pauseScreen: true });
    await flush();
    fake.abortNext(new Error("QuotaExceededError"));

    pause();
    await flush();

    expect(saveText()).toBe("Failed!");
    expect(context.saveStatus).toEqual({ saving: false, failed: true });
    expect(error).toHaveBeenCalledWith("Saving failed:", expect.any(Error));
    expect(readSaves()).toEqual([]);
  });

  it("fades the backing at portal entry and doesn't save during the warp", async () => {
    const fade = jest.spyOn(music, "fadeBackingForWarp");
    renderGame();
    const world = ecs();
    const portal = world.assertComponents(
      createCell(world, { x: 3, y: 1 }, "portal", "visible").cell, [POSITION]
    );
    registerEntity(world, portal);
    act(() => {
      enterPortal(world, portal, assertHero(world), { level: "LEVEL_ISLAND" }, worldLoading("Island"));
    });

    expect(fade).toHaveBeenCalledTimes(1);
    expect(fade).toHaveBeenCalledWith(3);
    expect(ecs()).toBe(world);
    expect(context.suspended).toBe(false);
    act(() => step(world));
    pause();
    await flush();

    expect(readSaves()).toEqual([]);
    expect(context.saveStatus).toBeUndefined();
  });

  it("clears the portal label if the offline generation chunk cannot load", async () => {
    const error = jest.spyOn(console, "error").mockImplementation(() => {});
    renderGame();
    const world = ecs();
    const portal = world.assertComponents(
      createCell(world, { x: 3, y: 1 }, "portal", "visible").cell, [POSITION, "TOOLTIP", "SEQUENCABLE"]
    );
    registerEntity(world, portal);
    const missing = new Error("Missing level chunk");
    jest.spyOn(generation, "runGeneration").mockImplementationOnce(() => { throw missing; });
    act(() => {
      enterPortal(world, portal, assertHero(world), { level: "LEVEL_ISLAND" }, worldLoading("Island"));
      step(world, 60);
    });
    expect(portal.TOOLTIP.override).toBe("visible");
    act(() => step(world, 31));
    await flush();
    expect(error).toHaveBeenCalledWith("Loading failed:", missing);
    expect(ecs()).toBe(world);
    expect(context.suspended).toBe(false);
    expect(portal.TOOLTIP.dialogs).toEqual([]);
    expect(portal.TOOLTIP.override).toBeUndefined();
    act(() => step(world, 40));
    expect(portal.SEQUENCABLE.states.dialog?.args.overridden).not.toBe(true);
    expect(assertHero(world).MOVABLE).toBeDefined();
  });

  it("doesn't save in the main menu", async () => {
    renderTinyMenu();
    await generateMenu();

    pause();
    await flush();

    expect(levelName()).toBe("LEVEL_MENU");
    expect(readSaves()).toEqual([]);
    expect(context.saveStatus).toBeUndefined();
  });

  it("autosaves the generated destination in the active slot and restores a movable hero", async () => {
    renderWorld();
    await generateMenu();
    const menu = ecs();
    menu.metadata.saveId = "journey";
    act(() => menu.metadata.generateLevel({ level: "LEVEL_TUTORIAL" }));
    expect(context.suspended).toBe(true);
    await flush();
    expect(context.suspended).toBe(false);
    expect(levelName()).toBe("LEVEL_TUTORIAL");
    expect(readSaves().map((save) => [save.id, save.level])).toEqual([
      ["journey", "LEVEL_TUTORIAL"],
    ]);
    const arrival = ecs();
    expect(arrival.metadata.network).toBeUndefined();
    expect(arrival.metadata.headless).toBe(false);
    const position = { ...assertHero(arrival)[POSITION] };
    await act(async () => {
      await arrival.metadata.loadGame("journey");
    });
    expect(ecs()).not.toBe(arrival);
    expect(assertHero(ecs())[POSITION]).toEqual(position);
    expect(assertHero(ecs())[MOVABLE].orientations).toEqual([]);
  });

  it("doesn't read or write saves in wiki scenes", async () => {
    await storeGame(createAreaWorld(area));
    setSaveSummaries([]);
    renderWorld({ createInitialWorld: () => createAreaWorld(area) });

    pause();
    await flush();

    expect(getSaveSummaries()).toEqual([]);
    expect(readSaves()).toHaveLength(1);
    expect(context.saveStatus).toBeUndefined();
  });

  it("loads a save from a preview menu without writing to its slot", async () => {
    const original = await storeGame(createAreaWorld(area));
    setSaveSummaries([]);
    renderTinyMenu({ persistent: false });
    await generateMenu();
    await flush();
    expect(getSaveSummaries().map(save => save.id)).toEqual([original.id]);

    await act(async () => { await ecs().metadata.loadGame(original.id); });
    expect(ecs().metadata.saveId).toBe(original.id);
    act(() => step(ecs(), 10));
    pause();
    act(() => context.saveGame());
    act(() => ecs().metadata.eraseGame(original.id));
    await flush();
    expect(context.saveStatus).toBeUndefined();
    act(() => ecs().metadata.generateLevel({ level: "LEVEL_TUTORIAL" }));
    await flush();
    expect(ecs().metadata.readOnlySaves).toBe(true);
    act(() => context.openMenu());
    await generateMenu();
    await flush();
    expect(levelName()).toBe("LEVEL_MENU");
    expect(readSaves()).toEqual([original]);
  });

  it("saves before returning to the main menu", async () => {
    stubMenuGeneration();
    renderGame();
    const game = ecs();

    act(() => context.openMenu());

    expect(context.suspended).toBe(true);
    expect(context.paused).toBe(false);
    expect(ecs()).not.toBe(game);
    expect(levelName()).toBe("LEVEL_MENU");
    expect(mounts).toBe(2);

    await flush();
    await generateMenu();

    expect(readSaves().map(({ id }) => id)).toEqual([game.metadata.saveId]);
    expect(context.suspended).toBe(false);
    expect(ecs().metadata.initial).toBe(false);
  });

  it("recognizes an earned class when loading a saved game", async () => {
    const world = createAreaWorld(area);
    assertHero(world).PLAYER!.defeatedUnits.chestBoss = 1;
    const save = await storeGame(world);
    setUnlocks(false);
    try {
      renderGame();
      await act(async () => { await ecs().metadata.loadGame(save.id); });
      expect(hasUnlock("???")).toBe(true);
      expect(hasUnlock("knight")).toBe(false);
    } finally {
      setUnlocks(false);
    }
  });

  it("loads a save from the continue portal into a running world", async () => {
    const saved = createAreaWorld(area);
    const save = await storeGame(saved);
    const { x, y } = assertHero(saved)[POSITION];
    renderWorld({}, { pauseScreen: true });
    await generateMenu();
    const menu = ecs();
    const menuMounts = mounts;

    act(() => {
      menu.metadata.loadGame(save.id);
    });
    expect(context.suspended).toBe(true);
    await flush();

    const loaded = ecs();
    expect(loaded).not.toBe(menu);
    expect(loaded.metadata.saveId).toBe(save.id);
    expect(loaded.metadata.initial).toBe(false);
    expect(levelName()).toBe("LEVEL_TUTORIAL");
    expect(context.suspended).toBe(false);
    expect(mounts).toBe(menuMounts + 1);

    const hero = assertHero(loaded);
    expect(hero[POSITION]).toEqual({ x, y });
    holdMove(loaded, ["right"]);
    act(() => step(loaded, 10));
    expect(hero[POSITION]).toEqual({ x: x + 1, y });
  });

  it("replaces the loaded save when saving again", async () => {
    const save = await storeGame(createAreaWorld(area));
    renderTinyMenu();
    await generateMenu();
    act(() => {
      ecs().metadata.loadGame(save.id);
    });
    await flush();

    pause();
    await flush();

    expect(readSaves().map(({ id }) => id)).toEqual([save.id]);
  });

  it("starts the menu after a loaded game without its save", async () => {
    const save = await storeGame(createAreaWorld(area));
    renderTinyMenu();
    await generateMenu();
    act(() => {
      ecs().metadata.loadGame(save.id);
    });
    await flush();

    act(() => context.openMenu());
    await flush();
    await generateMenu();

    expect(levelName()).toBe("LEVEL_MENU");
    expect(ecs().metadata.saveId).toBeUndefined();
  });

  it("returns to the main menu when loading fails", async () => {
    const error = jest.spyOn(console, "error").mockImplementation(() => {});
    renderTinyMenu();
    await generateMenu();
    const menu = ecs();

    act(() => {
      menu.metadata.loadGame("missing");
    });
    await flush();

    expect(error).toHaveBeenCalledWith("Loading failed:", expect.any(Error));
    expect(ecs()).not.toBe(menu);
    expect(context.suspended).toBe(true);

    await generateMenu();

    expect(levelName()).toBe("LEVEL_MENU");
    expect(context.suspended).toBe(false);
  });

  it("erases saves from the menu", async () => {
    const save = await storeGame(createAreaWorld(area));
    renderTinyMenu();
    await generateMenu();

    act(() => {
      ecs().metadata.eraseGame(save.id);
    });
    await flush();

    expect(readSaves()).toEqual([]);
  });

  it("reports failures when erasing", async () => {
    const error = jest.spyOn(console, "error").mockImplementation(() => {});
    renderTinyMenu();
    await generateMenu();
    await flush();
    fake.abortNext(new Error("UnknownError"));

    act(() => {
      ecs().metadata.eraseGame("any");
    });
    await flush();

    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith("Erasing failed:", expect.any(Error));
  });
});

it("flushes active solo play every ten seconds without opening the pause UI", async () => {
  renderGame();
  act(() => context.setPaused(false));
  act(() => jest.advanceTimersByTime(9700));
  await flush();
  expect(readSaves()).toHaveLength(0);
  await flush();
  expect(readSaves()).toHaveLength(1);
  expect(context.saveStatus).toBeUndefined();
  step(ecs(), 10);
  act(() => jest.advanceTimersByTime(10000));
  await flush();
  expect(readSaves()[0].snapshot).toEqual(createSnapshot(ecs()));
  expect(fake.read("alive", "saves")).toHaveLength(3);
  act(() => context.setPaused(true));
  await flush();
  const count = fake.read("alive", "saves").length;
  act(() => jest.advanceTimersByTime(30000));
  await flush();
  expect(fake.read("alive", "saves")).toHaveLength(count);
});

it("upgrades a delayed pause request to a clean Save and confirms only after commit", async () => {
  renderGame();
  pause();
  await flush();
  ecs().assertComponents(assertHero(ecs()), ["STATS"]).STATS.xp = 37;
  pause();
  act(() => context.saveGame());
  expect(context.saveStatus).toEqual({ saving: true });
  await flush();
  expect(fake.read("alive", "saves")).toHaveLength(2);
  expect(readSaves()[0].snapshot).toEqual(createSnapshot(ecs()));
  expect(context.saveStatus?.saving).toBe(false);
});
