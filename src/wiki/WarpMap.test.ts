import { portalMap } from "./WarpMap";
import { getWarpMap, warpBlink } from "../game/assets/warp";
import { levelConfig } from "../game/levels";
import { frameWidth } from "../game/assets/utils";
import { colors } from "../game/assets/colors";
import {
  bandit,
  diamondChest,
  gravel1,
  gravel2,
  ice,
  glacierGranite,
  portal as portalSprite,
  portalVortex,
  sand,
  waterDeep,
} from "../game/assets/sprites";
import { mergeSprites } from "../game/assets/ui";

describe("portal world map", () => {
  it.each([
    ["LEVEL_MENU", colors.white, true, false],
    ["LEVEL_TUTORIAL", colors.lime, false, false],
    ["LEVEL_ISLAND", colors.red, false, true],
  ] as const)(
    "uses the native state for %s selected from Menu",
    (selected, color, current, locked) => {
      const { world, portal } = portalMap(selected);
      const original = JSON.stringify(portal.POPUP.lines);
      const map = getWarpMap(world, portal);
      expect(map.currentLevel).toBe(current);
      expect(map.lockedLevel).toBe(locked);
      const level = levelConfig[selected];
      const frame = map.content[level.mapOffsetY];
      expect(
        frame.some((cell) => cell.layers.some((layer) => layer.color === color))
      ).toBe(true);
      expect(JSON.stringify(portal.POPUP.lines)).toBe(original);
    }
  );

  it("keeps the destination marker at its configured map offset and blinks it", () => {
    const { world, portal } = portalMap();
    const destination = levelConfig.LEVEL_TUTORIAL;
    const x = Math.floor((frameWidth - 2) / 2) + destination.mapOffsetX;
    const y = destination.mapOffsetY + 2;
    world.metadata.gameEntity.RENDERABLE.generation = 0;
    expect(getWarpMap(world, portal).content[y][x].layers).toContainEqual({
      char: "\u010b",
      color: colors.lime,
    });
    world.metadata.gameEntity.RENDERABLE.generation = warpBlink;
    expect(getWarpMap(world, portal).content[y][x].layers).not.toContainEqual({
      char: "\u010b",
      color: colors.lime,
    });
  });

  it("keeps a sand shore between the Island interior and the water", () => {
    const { world, portal } = portalMap("LEVEL_ISLAND");
    const { background } = getWarpMap(world, portal);
    const island = background.slice(
      levelConfig.LEVEL_ISLAND.mapOffsetY,
      levelConfig.LEVEL_GLACIER.mapOffsetY
    );

    expect(island.at(-1)?.slice(-4, -1)).toEqual([sand, sand, sand]);
    island.forEach((row, y) =>
      row.forEach((cell, x) => {
        if ([sand, waterDeep, ice].includes(cell)) return;
        const neighbors = island
          .slice(Math.max(0, y - 1), y + 2)
          .flatMap((line) => line.slice(Math.max(0, x - 1), x + 2));
        expect(neighbors).not.toContain(waterDeep);
      })
    );
  });

  it("draws the Glacier room around the portal and keeps its art beside the marker", () => {
    const { world, portal } = portalMap("LEVEL_GLACIER", "LEVEL_GLACIER");
    const { mapOffsetX, mapOffsetY } = levelConfig.LEVEL_GLACIER;
    const x = Math.floor((frameWidth - 2) / 2) + mapOffsetX;
    const y = mapOffsetY + 2;
    const { background, content } = getWarpMap(world, portal);

    expect(background[mapOffsetY].slice(x - 5, x + 6)).toEqual(
      Array(11).fill(glacierGranite)
    );
    const room = background.slice(mapOffsetY + 1, mapOffsetY + 4);
    expect(room.map(row => [row[x - 5], row[x + 5]])).toEqual(
      Array.from({ length: 3 }, () => [glacierGranite, glacierGranite])
    );
    expect(
      room.flat().filter((cell) => cell.name === "Fossilized Tree")
    ).toHaveLength(3);
    expect(background[y][x]).toBe(gravel1);
    expect(content[y][x - 1].layers).toEqual(
      mergeSprites(gravel2, portalVortex, portalSprite).layers
    );
    expect(content[y][x + 2].layers).toEqual(mergeSprites(gravel1, bandit).layers);
    expect(content[y][x + 3].layers).toEqual(
      mergeSprites(gravel2, diamondChest).layers
    );
    expect(background.slice(mapOffsetY + 5).flat()).toEqual(
      Array(4 * (frameWidth - 2)).fill(ice)
    );
  });

  it("shows Island as reachable from Dungeon using the level connections", () => {
    const { world, portal } = portalMap("LEVEL_ISLAND", "LEVEL_TUTORIAL");
    const map = getWarpMap(world, portal);
    expect(map.lockedLevel).toBe(false);
    expect(map.level).toBe(levelConfig.LEVEL_ISLAND);
    expect(levelConfig.LEVEL_ISLAND.warps).toContain("LEVEL_GLACIER");
    const glacier = portalMap("LEVEL_TUTORIAL", "LEVEL_GLACIER");
    expect(getWarpMap(glacier.world, glacier.portal).lockedLevel).toBe(false);
  });
});

test("the complete map shows every native level frame at once", () => {
  const { completePortalMap } = require("./WarpMap");
  const rows = completePortalMap();
  for (const [key, color] of [
    ["LEVEL_MENU", colors.lime],
    ["LEVEL_TUTORIAL", colors.lime],
    ["LEVEL_ISLAND", colors.lime],
    ["LEVEL_GLACIER", colors.lime],
  ] as const) {
    expect(
      rows[levelConfig[key].mapOffsetY].some(
        (cell: { layers: { color: string }[] }) =>
          cell.layers.some((layer) => layer.color === color)
      )
    ).toBe(true);
  }
});
