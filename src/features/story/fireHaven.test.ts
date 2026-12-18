import { createNpc } from "../../bindings/creation";
import { startWorkshopQuest } from "../../game/levels/island/quests";
import { placeTownSpawn } from "../../game/levels/island";
import { saveAndLoad } from "../../testing/saves";
import { entities } from "../../engine";
import { POSITION } from "../../engine/components/position";
import { RENDERABLE } from "../../engine/components/renderable";
import { SEQUENCABLE } from "../../engine/components/sequencable";
import { SPAWNABLE } from "../../engine/components/spawnable";
import { getSequence } from "../../engine/systems/sequence";
import { assertIdentifier } from "../../engine/utils";
import { npcSequence } from "../../game/assets/utils";
import { assertHero, createAreaWorld, step, walk } from "../../testing/harness";
import { getMessages } from "../doors/helpers";

// ♀ hero, haven around x 12
const area = `
|                  |
|  ♀               |
|                  |
`;

const setupHaven = () => {
  const world = createAreaWorld(area);
  const hero = world.assertComponents(assertHero(world), [SPAWNABLE]);
  const center = { x: 12, y: 1 };
  const haven = entities.createProcessor(world, {
    [POSITION]: { ...center },
    [RENDERABLE]: { generation: 0 },
    [SEQUENCABLE]: { states: {} },
  });
  npcSequence(world, haven, "fireHavenNpc", {
    center,
    radius: 4,
    ratio: 1,
    spawn: { x: 12, y: 2 },
  });
  step(world, 5);
  return { world, hero, haven };
};

describe("fire haven", () => {
  it("keeps the spawn outside of the haven walls", () => {
    const { world, hero, haven } = setupHaven();
    const spawn = { ...hero[SPAWNABLE].position };

    walk(world, "right", 4);
    step(world, 10);

    expect(hero[SPAWNABLE].position).toEqual(spawn);
    expect(getSequence(world, haven, "npc")).toBeDefined();
  });

  it("moves the spawn into the haven once the hero arrives", () => {
    const { world, hero, haven } = setupHaven();

    walk(world, "right", 8);
    step(world, 10);

    expect(hero[SPAWNABLE].position).toEqual({ x: 12, y: 2 });
    expect(assertIdentifier(world, "spawn")[POSITION]).toEqual({
      x: 12,
      y: 2,
    });
    expect(getMessages(world, hero)).toContain("Spawn updated!");
    expect(getSequence(world, haven, "npc")).toBeUndefined();
  });
});

describe("Water Town", () => {
  it("removes old workstation focuses on upgrade while preserving the build area", () => {
    const island = createAreaWorld(area, { level: "LEVEL_ISLAND" });
    const station = { x: 6, y: 1 };
    const bounds = { topLeft: station, bottomRight: { x: 9, y: 2 } };
    const smith = createNpc(island, "waterSmith", { x: 9, y: 1 });
    startWorkshopQuest(island, smith, "waterSmith", station, bounds);
    smith.POPUP!.focuses = [{ position: station, highlight: "quest" }];
    const loaded = saveAndLoad(saveAndLoad(island, "1.1.0"));
    const popup = assertIdentifier(loaded, "waterSmith").POPUP!;
    expect(popup.focuses).toEqual([]);
    expect(popup.builds).toEqual({ component: "FORGABLE", ...bounds });
  });

  it.each(["new", "1.1.0", "1.1.0 without guards"])("sets the spawn once on first entry (%s)", scenario => {
    const island = createAreaWorld(area, { level: "LEVEL_ISLAND", size: 48 });
    const center = { x: 22, y: 1 };
    const plaza = { x: 24, y: 2 };
    island.metadata.gameEntity.LEVEL.cells[plaza.x][plaza.y] = "jetty_vertical";
    createNpc(island, "waterChief", { x: 27, y: 3 });
    if (scenario === "new") {
      placeTownSpawn(island, "water_town", center, plaza, 9);
    } else if (scenario === "1.1.0") {
      const guard = createNpc(island, "waterGuard", { x: 25, y: 4 }, "waterGuardNorth");
      guard.BEHAVIOUR.patterns.push({
        name: "watch",
        memory: { center, origin: guard.POSITION, radius: 9, ratio: 1 },
      });
    }

    const world = saveAndLoad(island, scenario === "new" ? undefined : "1.1.0");
    const hero = world.assertComponents(assertHero(world), [SPAWNABLE]);
    const original = hero[SPAWNABLE].position;
    step(world, 5);
    expect(hero[SPAWNABLE].position).toEqual(original);
    walk(world, "right", 10);
    step(world, 10);
    expect(hero[SPAWNABLE].position).toEqual(plaza);
    expect(assertIdentifier(world, "spawn")[POSITION]).toEqual(plaza);
    expect(getSequence(world, assertIdentifier(world, "water_town"), "npc")).toBeUndefined();
    hero[SPAWNABLE].position = original;
    const loaded = saveAndLoad(world);
    step(loaded, 10);
    expect(assertHero(loaded).SPAWNABLE?.position).toEqual(original);
  });
});
