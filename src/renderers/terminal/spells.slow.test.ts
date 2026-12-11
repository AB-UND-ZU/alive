import {
  createArea,
  createSpellWorld,
  cast,
} from "../../features/spells/helpers";
import { advanceUntil, step } from "../../testing/harness";
import { orientations } from "../../engine/components/orientable";
import { materials, elements } from "../../engine/components/item";
import { colors } from "../../game/assets/colors";
import { getSceneFrame } from "../interface/frame";
import { CASTABLE } from "../../engine/components/castable";
import { POSITION } from "../../engine/components/position";
import { SEQUENCABLE } from "../../engine/components/sequencable";
import { moveEntity } from "../../engine/systems/map";
import {
  collectTerminalSprites,
  createTerminalFrame,
  frameToText,
} from "./frame";

const beamArea = createArea(64, 64, { "♀": { x: 7, y: 7 } });

it("shows beam bolts moving through terminal cells before reaching their endpoint", () => {
  const { world } = createSpellWorld(
    createArea(15, 9, { "♀": { x: 3, y: 4 } }),
    { spell: "beam", material: "iron", element: "fire" },
    { size: 40 }
  );
  cast(world, "right");
  const columns = new Set<number>();
  for (let tick = 0; tick < 30; tick++) {
    step(world);
    const scene = getSceneFrame(world, 33, 21, undefined, { instant: true });
    const bolts = collectTerminalSprites(scene).filter((entry) =>
      entry.sprite.name?.startsWith("bolt")
    );
    const frame = createTerminalFrame(bolts, 33, 21);
    for (const row of frame)
      row.forEach((cell, x) => {
        if (cell.char === "•" && cell.foreground === colors.red) columns.add(x);
      });
  }
  expect(columns.size).toBeGreaterThan(2);
});

it("draws a complete terminal frame when a trap activates before it implodes", () => {
  const { world, hero } = createSpellWorld(
    createArea(11, 11, { "♀": { x: 5, y: 5 }, D: { x: 1, y: 1 } }),
    { spell: "trap", material: "iron", element: "fire" },
    { size: 40 }
  );
  cast(world, "down");
  const spell = world
    .getEntities([CASTABLE, POSITION, SEQUENCABLE])
    .find((entity) => entity[SEQUENCABLE].states.aura?.name === "trapAura")!;
  const center = spell[POSITION];
  moveEntity(world, hero, { x: center.x, y: center.y + 3 });
  step(world);
  const dummy = world
    .getEntities([POSITION])
    .find((entity) => entity.NPC?.type === "dummy");
  if (!dummy) throw new Error("Missing trap target");
  moveEntity(world, dummy, center);
  advanceUntil(
    world,
    () => !!spell[SEQUENCABLE].states.aura?.particles["border-0"]
  );
  const burstStart = world.metadata.elapsed;
  for (const elapsed of [0, 50, 150, 300, 450]) {
    world.update(burstStart + elapsed - world.metadata.elapsed);
    const scene = getSceneFrame(world, 33, 21, undefined, { instant: true });
    const border = collectTerminalSprites(scene).filter(
      (entry) => entry.sprite.name === "trap_border"
    );
    const frame = createTerminalFrame(border, 33, 21);
    expect(
      frameToText(frame)
        .split("\n")
        .map((row) => row.trim())
        .filter(Boolean)
    ).toEqual(["┌─┐", "│ │", "└─┘"]);
  }
});

it.each(orientations)(
  "keeps expanding waves centered while casting %s",
  (direction) => {
    const { world } = createSpellWorld(
      createArea(15, 15, { "♀": { x: 7, y: 7 } }),
      { spell: "wave", material: "iron", element: "fire" },
      { size: 64 }
    );
    cast(world, direction);
    let frames = 0;
    for (let tick = 0; tick < 100; tick++) {
      step(world);
      const scene = getSceneFrame(world, 33, 21, undefined, { instant: true });
      const center = scene.find(
        (entry) => entry.entity.CASTABLE && /body0$/.test(entry.key)
      );
      const ring = collectTerminalSprites(scene).filter((entry) =>
        /^wave_(side|corner)/.test(entry.sprite.name || "")
      );
      if (!center || !ring.length) continue;
      const state = center.entity.SEQUENCABLE?.states.spell;
      if (!state) throw new Error("Wave center has no spell sequence");
      if (state.args.progress >= state.args.range - 1) continue;
      frames++;
      const xs = ring.map((entry) => entry.x),
        ys = ring.map((entry) => entry.y);
      expect(Math.min(...xs) + Math.max(...xs)).toBe(2 * Math.ceil(center.x));
      expect(Math.min(...ys) + Math.max(...ys)).toBe(2 * Math.ceil(center.y));
      expect(
        ring.every(
          (entry) => Number.isInteger(entry.x) && Number.isInteger(entry.y)
        )
      ).toBe(true);
      const frame = createTerminalFrame(ring, 33, 21);
      const cells = new Set<string>();
      frame.forEach((row, y) =>
        row.forEach((cell, x) => {
          if (cell.char !== " ") cells.add(`${x},${y}`);
        })
      );
      const connections = [...cells].map((cell) => {
        const [x, y] = cell.split(",").map(Number);
        return [
          [x - 1, y],
          [x + 1, y],
          [x, y - 1],
          [x, y + 1],
        ].filter(([nx, ny]) => cells.has(`${nx},${ny}`)).length;
      });
      expect(Math.min(...connections)).toBeGreaterThanOrEqual(
        cells.size === 1 ? 0 : 2
      );
    }
    expect(frames).toBeGreaterThan(20);
  }
);

it.each(orientations)(
  "keeps beam endpoints above interior bolts when casting %s",
  (direction) => {
    let overlaps = 0;
    for (const material of materials)
      for (const element of elements) {
        // Empty cells need no terrain or fog sprites in this spell-only frame.
        const { world } = createSpellWorld(
          beamArea,
          { spell: "beam", material, element },
          { legend: { " ": "" }, mp: 99 }
        );
        cast(world, direction);
        let capFrames = 0;
        for (let tick = 0; tick < 35; tick++) {
          step(world);
          const scene = getSceneFrame(world, 33, 21, undefined, {
            instant: true,
          });
          const beam = collectTerminalSprites(scene).filter((entry) =>
            /^(edge|bolt)/.test(entry.sprite.name || "")
          );
          const caps = beam.filter((entry) =>
            /^edge/.test(entry.sprite.name || "")
          );
          if (!caps.length) continue;
          capFrames++;
          const frame = createTerminalFrame(beam, 33, 21);
          const positions = new Map(
            caps.map((entry) => [`${entry.x},${entry.y}`, entry])
          );
          for (const cap of positions.values()) {
            if (cap.x < 0 || cap.x >= 33 || cap.y < 0 || cap.y >= 21) continue;
            if (
              beam.some(
                (entry) =>
                  /^bolt/.test(entry.sprite.name || "") &&
                  entry.x === cap.x &&
                  entry.y === cap.y
              )
            )
              overlaps++;
            // Only the cap's composited cell is needed for the reference.
            const [[capOnly]] = createTerminalFrame(
              [{ ...cap, x: 0, y: 0 }],
              1,
              1
            );
            expect(frame[cap.y][cap.x]).toEqual(capOnly);
            expect(capOnly.char).not.toBe(":");
          }
        }
        expect(capFrames).toBeGreaterThan(3);
      }
    expect(overlaps).toBeGreaterThan(0);
  }
);
