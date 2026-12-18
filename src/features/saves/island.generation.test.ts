import { getIdentifierAndComponents, setIdentifier } from "../../engine/utils";
import { disposeEntity, getCellEntities } from "../../engine/systems/map";
import { waterWorkshops } from "../../game/levels/island/quests";
import { createText } from "../../game/assets/ui";
import * as town from "../../engine/wfc/town";
import * as igloos from "../../game/levels/island/igloos";
import * as haven from "../../engine/wfc/haven";
import { createPresetWorld } from "../../wiki/presets";
import { receiveGeneratedWorld, saveAndLoad } from "../../testing/saves";
import {
  assertHero,
  step,
  createTestWorld,
  advance,
} from "../../testing/harness";
import { POPUP } from "../../engine/components/popup";
import { WARPABLE } from "../../engine/components/warpable";
import { initiateWarp, placePlot } from "../../engine/systems/trigger";
import { canPlot } from "../../engine/systems/build";
import { isQuestCompleted } from "../../engine/systems/popup";
import { buildConstructions, getConstruction } from "../../game/balancing/building";
import { combine, signedDistance } from "../../game/math/std";
import { levelConfig } from "../../game/levels";
import { LEVEL } from "../../engine/components/level";
import { getSequence } from "../../engine/systems/sequence";
import { POSITION } from "../../engine/components/position";

test("restores a generated island and continues playing at the saved position", () => {
  const world = createPresetWorld("island");
  step(world, 60);
  const position = { ...assertHero(world)[POSITION] };
  const loaded = saveAndLoad(world);
  expect(loaded.metadata.gameEntity[LEVEL].name).toBe("LEVEL_ISLAND");
  expect(assertHero(loaded)[POSITION]).toEqual(position);
  expect(getIdentifierAndComponents(loaded, "waterChief", [POPUP])?.POPUP.deals[0].prices)
    .toEqual([{stackable: "letter", amount: 1}]);
  const hero = assertHero(loaded);
  const use = getIdentifierAndComponents(loaded, "use", [POPUP])!.POPUP;
  for (const npc of ["waterTrader", "waterSmith", "waterDruid"] as const) {
    const owner = getIdentifierAndComponents(loaded, npc, [POPUP, POSITION])!;
    const { cell, component } = waterWorkshops[npc];
    expect(owner.POPUP.focuses).toEqual([]);
    const station = owner.POPUP.builds!.topLeft;
    const plan = getConstruction(cell);
    use.verticalIndezes[use.tabs.indexOf("build")] = buildConstructions.indexOf(plan) + 1;
    const size = loaded.metadata.gameEntity[LEVEL].size;
    const dx = signedDistance(owner.POSITION.x, station.x, size);
    expect(Math.abs(dx)).toBe(3);
    for (let i = 0; i < 4; i++) {
      const p = combine(size, owner.POSITION, { x: Math.sign(dx) * i, y: 0 });
      expect(canPlot(loaded, hero, p)).toBe(i === 3 && npc !== "waterTrader");
    }
    expect(owner.POPUP.builds).toEqual({ component, topLeft: station, bottomRight: station });
    const existing = getCellEntities(loaded, station).find(e => e.BUILDABLE);
    expect(existing?.BUILDABLE?.cell).toBe(npc === "waterTrader" ? "bench" : undefined);
    const plot = existing ?? placePlot(loaded, plan, station);
    expect(isQuestCompleted(loaded, hero, owner)).toBe(false);
    plot.STATS!.hp = plot.STATS!.maxHp;
    step(loaded, 30);
    expect(isQuestCompleted(loaded, hero, owner)).toBe(true);
  }
  step(loaded, 60);
  expect(loaded.metadata.gameEntity[LEVEL].name).toBe("LEVEL_ISLAND");
}, 120000);

test("upgrades the released trader sign in place and adds the other two on reload", () => {
  const world = createPresetWorld("island");
  const level = world.metadata.gameEntity[LEVEL];
  const [earth, ...others] = level.cellPositions.help_sign;
  const signAt = (w: typeof world, p: typeof earth) =>
    getCellEntities(w, p).find(e => e.POPUP)!;
  for (const p of others) {
    disposeEntity(world, signAt(world, p));
    const rubble = getCellEntities(world, p).find(
      (entity) => entity.HARVESTABLE?.resource === "rubble"
    );
    if (rubble?.FOG) rubble.FOG.type = "object";
    level.objects[p.x][p.y] = level.objects[p.x][p.y]?.filter(cell => cell !== "help_sign");
  }
  const sign = signAt(world, earth);
  const id = world.getEntityId(sign);
  const viewpoint = sign.POPUP!.viewpoint;
  setIdentifier(world, sign, "trader_sign");
  sign.POPUP!.tabs = ["info"];
  sign.POPUP!.lines = [[createText("Welcome")]];
  delete sign.POPUP!.dialogs;
  level.cellPositions.trader_sign = [earth];
  delete level.cellPositions.help_sign;
  const releasedCells: string[][] = level.cells;
  releasedCells[earth.x][earth.y] = "trader_sign";

  const loaded = saveAndLoad(world, "0.10.0");
  const restored = loaded.assertByIdAndComponents(id, [POPUP]);
  expect(restored.POPUP.viewpoint).toBe(viewpoint);
  expect(restored.POPUP.tabs).toEqual(["dialog"]);
  const restoredLevel = loaded.metadata.gameEntity[LEVEL];
  const sites = restoredLevel.cellPositions.help_sign;
  expect(sites).toHaveLength(3);
  for (const p of sites) expect(signAt(loaded, p).POPUP?.dialogs).toHaveLength(13);
  const waterSignSite = sites.find(({ x, y }) => restoredLevel.cells[x][y] === "rubble")!;
  expect(signAt(loaded, waterSignSite).FOG?.type).toBe("object");
  expect(
    getCellEntities(loaded, waterSignSite).find(
      (entity) => entity.HARVESTABLE?.resource === "rubble"
    )?.FOG?.type
  ).toBe("terrain");
}, 120000);

test("restores an island reached through the menu portal", () => {
  jest.useFakeTimers();
  const warnings = jest.spyOn(console, "warn").mockImplementation(() => {});
  try {
    let world = createTestWorld();
    const rows: string[] = [];
    const townLabels = new Set<string>();
    const havenLabels = new Set<string>();
    const glacierLabels = new Set<string>();
    const generateVillage = igloos.generateIglooVillage;
    jest.spyOn(igloos, "generateIglooVillage").mockImplementation((...args) => {
      glacierLabels.add(rows[rows.length - 1]);
      return generateVillage(...args);
    });
    const generateTown = town.default;
    const generateHaven = haven.default;
    jest.spyOn(town, "default").mockImplementation((...args) => {
      townLabels.add(rows[rows.length - 1]);
      return generateTown(...args);
    });
    jest.spyOn(haven, "default").mockImplementation((...args) => {
      havenLabels.add(rows[rows.length - 1]);
      return generateHaven(...args);
    });
    const arrival = receiveGeneratedWorld(world, (line) => {
      rows.push(
        line
          .slice(1, -1)
          .map((cell) => cell.layers.slice(-1)[0].char)
          .join("")
      );
    });
    advance(world, 3000);
    const hero = assertHero(world);
    const portal = world
      .getEntities([WARPABLE, POPUP])
      .find((e) => e[POPUP].tabs.includes("warp"))!;
    portal[POPUP].horizontalIndex = portal[POPUP].tabs.indexOf("warp");
    portal[POPUP].verticalIndezes[portal[POPUP].horizontalIndex] =
      levelConfig.LEVEL_ISLAND.mapOffsetY;
    initiateWarp(world, portal, hero);
    advance(world, 3000);
    advance(world, 100);
    world = arrival();
    const start = rows.lastIndexOf("Loading terrain 0%...");
    expect(start).toBeGreaterThanOrEqual(0);
    const passes = rows.slice(start);
    for (const pass of ["terrain", "biomes", "water", "units"]) {
      expect(passes).toContain(`Loading ${pass} 0%...`);
      expect(passes).toContain(`Loading ${pass} 100%...`);
    }
    expect([...townLabels]).toEqual(["Loading jungle..."]);
    expect([...havenLabels]).toEqual(["Loading desert..."]);
    expect([...glacierLabels]).toEqual(["Loading glacier..."]);
    expect(passes.slice(-5)).toEqual([
      "Loading units 100%...",
      "Loading jungle...",
      "Loading desert...",
      "Loading glacier...",
      "Loading map...",
    ]);
    advance(world, 1000);
    jest.advanceTimersByTime(2000);
    advance(world, 3000);
    expect(getSequence(world, assertHero(world), "quest")?.name).toBe(
      "spawnQuest"
    );
    expect(warnings.mock.calls).toEqual([]);
    const position = { ...assertHero(world)[POSITION] };
    const loaded = saveAndLoad(world);
    expect(loaded.metadata.gameEntity[LEVEL].name).toBe("LEVEL_ISLAND");
    expect(assertHero(loaded)[POSITION]).toEqual(position);
    step(loaded, 60);
    expect(warnings.mock.calls).toEqual([]);
  } finally {
    jest.restoreAllMocks();
    jest.useRealTimers();
  }
}, 120000);
