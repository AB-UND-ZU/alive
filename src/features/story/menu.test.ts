import { sceneMusic } from "../../game/music/mix";
import { colors as palette } from "../../game/assets/colors";
import { resolveSprite } from "../../game/assets/spriteIds";
import { getBumpMotion, sampleMotion } from "../../engine/motion";
import { clickEntity } from "../../engine/systems/click";
import { CLICKABLE } from "../../engine/components/clickable";
import { COVERABLE } from "../../engine/components/coverable";
import { POPUP } from "../../engine/components/popup";
import { PLAYER } from "../../engine/components/player";
import {
  getTabSelections,
  getVerticalIndex,
  isInPopup,
} from "../../engine/systems/popup";
import { getUpdates } from "../../game/assets/updates";
import { buildVersion } from "../../game/assets/version";
import packageJson from "../../../package.json";
import { POSITION } from "../../engine/components/position";
import { SEQUENCABLE } from "../../engine/components/sequencable";
import { SPRITE } from "../../engine/components/sprite";
import { TOOLTIP } from "../../engine/components/tooltip";
import { WARPABLE } from "../../engine/components/warpable";
import { TypedEntity } from "../../engine/entities";
import { getSequence } from "../../engine/systems/sequence";
import { getCellEntities } from "../../engine/systems/map";
import { assertIdentifierAndComponents } from "../../engine/utils";
import {
  leverOff,
  leverOn,
  none,
  popupBlocked,
  popupSelection,
} from "../../game/assets/sprites";
import {
  advance,
  advanceUntil,
  assertHero,
  createTestWorld,
  step,
  trigger,
  walk,
} from "../../testing/harness";
import { playedSounds } from "../../testing/env";
import { interact } from "../doors/helpers";
import { getDialogs, getFocus, getStep } from "./helpers";

const setupMenu = () => {
  const world = createTestWorld({ level: "LEVEL_MENU" });
  const hero = assertHero(world);
  const menu = world
    .getEntities([SEQUENCABLE])
    .find((entity) => getSequence(world, entity, "npc")?.name === "menuNpc")!;
  step(world, 5);
  return { world, hero, menu };
};

const getArrow = (world: ReturnType<typeof setupMenu>["world"], menu: any) =>
  world.assertByIdAndComponents(
    getSequence(world, menu, "npc")!.args.memory.arrow,
    [POSITION, SPRITE]
  );

const click = (entity: TypedEntity<"CLICKABLE">) => {
  entity[CLICKABLE].clicked = true;
};

describe("main menu", () => {
  it("explains how to move when the hero stands still", () => {
    const { world, hero } = setupMenu();

    advance(world, 5500);

    expect(getStep(world, hero, "quest")).toBe("move");
    expect(getDialogs(hero)[0]).toMatch(/to move$/);

    walk(world, "up");
    step(world, 5);

    expect(getDialogs(hero)).toEqual([]);
    expect(getStep(world, hero, "quest")).toBe("sign");
  });

  it("points to the menu sign after the first step", () => {
    const { world, hero } = setupMenu();
    const sign = assertIdentifierAndComponents(world, "menu_sign", [POSITION]);

    walk(world, "up");
    step(world, 5);

    expect(getStep(world, hero, "quest")).toBe("sign");
    expect(getDialogs(hero)).toEqual([]);
    expect(getFocus(world)).toEqual({
      target: world.getEntityId(sign),
      highlight: "quest",
    });
  });

  it("points to the portal once the sign has been read", () => {
    const { world, hero } = setupMenu();
    const sign = assertIdentifierAndComponents(world, "menu_sign", [POSITION]);
    const portal = world.getEntities([WARPABLE])[0];

    walk(world, "down");
    walk(world, "right", 8);
    step(world, 10);
    interact(world, 30);
    trigger(world, "close");
    advanceUntil(world, () => !getSequence(world, hero, "quest"), 3000);

    expect(sign[POSITION]).toEqual({ x: 8, y: 2 });
    expect(getFocus(world)).toEqual({
      target: world.getEntityId(portal),
      highlight: "quest",
    });
  });

  it("highlights menu entries and plays the dialog sound when selection changes", () => {
    const { world, menu } = setupMenu();
    const arrow = getArrow(world, menu);
    const selectionSounds = () => playedSounds.filter((sound) => sound === "select");

    expect(arrow[SPRITE].id).toBe(none.id);
    expect(selectionSounds()).toHaveLength(0);

    walk(world, "down");
    step(world, 5);

    expect(getStep(world, menu)).toBe("tutorial");
    expect(arrow[SPRITE].id).toBe(popupSelection.id);
    expect(arrow[POSITION]).toEqual({ x: world.metadata.gameEntity.LEVEL.size - 9, y: 2 });
    expect(selectionSounds()).toHaveLength(1);

    walk(world, "down", 3);
    step(world, 5);
    expect(getStep(world, menu)).toBe("new-game");
    expect(selectionSounds()).toHaveLength(2);

    walk(world, "up", 3);
    step(world, 5);
    expect(getStep(world, menu)).toBe("tutorial");
    expect(selectionSounds()).toHaveLength(3);

    walk(world, "up");
    step(world, 5);

    expect(getStep(world, menu)).toBe("wait");
    expect(arrow[SPRITE].id).toBe(none.id);
    expect(selectionSounds()).toHaveLength(3);
  });

  it("shows and opens Servers between New Game and Continue", () => {
    const { world, hero, menu } = setupMenu();
    const size = world.metadata.gameEntity.LEVEL.size;
    const label = (y: number) => Array.from({ length: 8 }, (_, column) =>
      getCellEntities(world, { x: size - 8 + column, y })
        .flatMap((entity) => entity[SPRITE] ? resolveSprite(entity[SPRITE]).layers : [])
        .find(({ char }) => /[a-z]/i.test(char))?.char ?? " "
    ).join("").trim();
    expect([5, 8, 11].map(label)).toEqual(["New Game", "Servers", "Continue"]);

    walk(world, "down", 7);
    step(world, 5);
    expect(getStep(world, menu)).toBe("servers");
    walk(world, "right", 8);
    interact(world, 30);
    expect(world.assertByIdAndComponents(hero[PLAYER].popup, [POPUP])[POPUP].tabs)
      .toEqual(["server"]);
  });

  it("marks an unavailable menu entry as blocked", () => {
    const { world, menu } = setupMenu();
    const arrow = getArrow(world, menu);

    walk(world, "down", 10);
    step(world, 5);

    expect(getStep(world, menu)).toBe("continue");
    expect(arrow[SPRITE].id).toBe(popupBlocked.id);
    expect(arrow[POSITION]).toEqual({ x: world.metadata.gameEntity.LEVEL.size - 9, y: 11 });
  });

  it("opens the Updates list above Credits and reads each release", () => {
    const { world, hero, menu } = setupMenu();
    const sign = assertIdentifierAndComponents(world, "updates_sign", [
      POSITION,
      POPUP,
    ]);
    expect(sign[POSITION]).toEqual({ x: 8, y: 23 });
    expect(
      world
        .getEntities([POPUP, POSITION])
        .some(
          (entity) =>
            entity[POPUP].tabs.includes("credits") && entity[POSITION].y === 26
        )
    ).toBe(true);

    walk(world, "down", 22);
    walk(world, "right", 8);
    step(world, 10);
    expect(getStep(world, menu)).toBe("updates");
    interact(world, 30);
    expect(hero[PLAYER].popup).toBe(world.getEntityId(sign));

    const updates = getUpdates();
    const footer = [buildVersion, packageJson.releaseDate, "ThreeJS"];
    for (let index = 0; index < updates.length; index += 1) {
      expect(getVerticalIndex(world, sign)).toBe(index);
      step(world, 10);
      const list = getSequence(world, sign, "popup")!;
      expect(list.args.detailsPadding).toBe(3);
      const row = index - (list.args.scrollIndex || 0);
      const cell = (column: number, rowIndex = row) =>
        resolveSprite(
          world.assertByIdAndComponents(
            list.particles[`popup-content-${rowIndex}-${column}`],
            [SPRITE]
          )[SPRITE]
        );
      for (const [offset, label] of ["Current:", "Release:", "Client:"].entries()) {
        const cells = Array.from({ length: 17 }, (_, column) =>
          cell(column, 6 + offset).layers.at(-1)!
        );
        const value = footer[offset];
        expect(cells.slice(0, label.length)).toEqual(
          [...label].map((char) => ({ char, color: palette.grey }))
        );
        expect(cells.slice(-value.length)).toEqual(
          [...value].map((char) => ({ char, color: palette.white }))
        );
      }
      expect(cell(1).layers.some((layer) => layer.char === "V")).toBe(true);
      const clockColumn = 17 - updates[index].description!.length;
      expect(cell(clockColumn).layers.some((layer) => layer.char === "└")).toBe(
        true
      );
      expect(
        [1, 2, 3, 4]
          .map((column) => cell(clockColumn + column).layers.at(-1)?.char)
          .join("")
      ).toBe(
        updates[index]
          .description!.slice(1, 5)
          .map((sprite) => sprite.layers[0].char)
          .join("")
      );
      expect(
        cell(9, row + (index === 0 ? 1 : -1)).layers.some(
          (layer) => layer.char === "2"
        )
      ).toBe(false);
      trigger(world, "right");
      advanceUntil(world, () => getTabSelections(world, sign).length === 1);
      expect(getTabSelections(world, sign)).toEqual([index]);
      expect(getVerticalIndex(world, sign)).toBe(0);
      step(world, 30);
      const detail = getSequence(world, sign, "popup")!;
      expect(detail.args.contentHeight).toBe(updates[index].content.length);
      expect(detail.args.detailsPadding).toBe(0);
      trigger(world, "left");
      advanceUntil(world, () => getTabSelections(world, sign).length === 0);
      expect(getVerticalIndex(world, sign)).toBe(index);
      if (index < updates.length - 1) {
        trigger(world, "down");
        advanceUntil(world, () => getVerticalIndex(world, sign) === index + 1);
      }
    }
    trigger(world, "close");
    advanceUntil(world, () => !isInPopup(world, hero));
    walk(world, "left");
    walk(world, "down", 3);
    walk(world, "right");
    interact(world, 30);
    expect(
      world.assertByIdAndComponents(hero[PLAYER].popup, [POPUP])[POPUP].tabs
    ).toEqual(["credits"]);
  });

  it("puts an independent music lever one menu row above Sound FX", () => {
    const { world } = setupMenu();
    const music = assertIdentifierAndComponents(world, "settings_music", [CLICKABLE, POSITION, SPRITE, TOOLTIP]);
    const fx = assertIdentifierAndComponents(world, "settings_sound", [POSITION, SPRITE]);
    expect(music[POSITION]).toEqual({ x: fx[POSITION].x, y: fx[POSITION].y - 3 });
    click(music);
    step(world, 5);
    expect(getDialogs(music)).toEqual(["Music off"]);
    expect(fx[SPRITE].id).toBe(leverOn.id);
    const next = setupMenu();
    expect(getDialogs(assertIdentifierAndComponents(next.world, "settings_music", [TOOLTIP]))).toEqual(["Music off"]);
    click(music);
    step(world, 5);
    expect(getDialogs(music)).toEqual(["Music on"]);
  });

  it("toggles the sound with a lever", () => {
    const { world } = setupMenu();
    const lever = assertIdentifierAndComponents(world, "settings_sound", [
      CLICKABLE,
      SPRITE,
      TOOLTIP,
    ]);

    expect(lever[SPRITE].id).toBe(leverOn.id);

    click(lever);
    step(world, 5);

    expect(lever[SPRITE].id).toBe(leverOff.id);
    expect(getDialogs(lever)).toEqual(["Sound off"]);

    click(lever);
    step(world, 5);

    expect(lever[SPRITE].id).toBe(leverOn.id);
    expect(getDialogs(lever)).toEqual(["Sound on"]);
    expect(playedSounds).toContain("lever");
  });

  it("flips the touch controls with a lever", () => {
    const { world } = setupMenu();
    const flips: boolean[] = [];
    world.metadata.setFlipped = (flipped: boolean) => flips.push(flipped);
    const lever = assertIdentifierAndComponents(world, "settings_controls", [
      CLICKABLE,
      SPRITE,
      TOOLTIP,
    ]);

    click(lever);
    step(world, 5);

    expect(getDialogs(lever)).toEqual(["Right side"]);

    click(lever);
    step(world, 5);

    expect(getDialogs(lever)).toEqual(["Left side"]);
    expect(flips).toEqual([true, false]);
  });

  it("sends a colored ripple from a clicked title block", () => {
    const { world, hero } = setupMenu();
    const blocks = world
      .getEntities([CLICKABLE, POSITION, SPRITE])
      .filter((entity) => !entity[SEQUENCABLE] && !entity[COVERABLE]);
    const block = blocks[0];
    const colors = () =>
      blocks
        .map((entity) => resolveSprite(entity[SPRITE]).layers[0].color)
        .join();
    const before = colors();

    clickEntity(world, hero, block, "up");
    const bump = getBumpMotion(hero)!;
    expect(bump).toBeDefined();
    expect(sampleMotion(bump, bump.startedAt).y).toBeCloseTo(-0.225);
    advance(world, 2500);

    expect(block[CLICKABLE].clicked).toBe(false);
    expect(colors()).not.toBe(before);
    expect(resolveSprite(block[SPRITE]).layers[0].color).toBe(palette.grey);
    expect(sceneMusic(world).stone).toBe(0.65);

    const titleColors = [
      [palette.blue, { water: 0.65 }],
      [palette.yellow, { sand: 0.65 }],
      [palette.purple, { ice: 0.65 }],
      [palette.green, { plants: 0.65 }],
      [palette.black, {}],
      [palette.maroon, { rubble: 0.65 }],
    ] as const;
    for (const [color, terrain] of titleColors) {
      clickEntity(world, hero, block, "up");
      advance(world, 500);
      expect(resolveSprite(block[SPRITE]).layers[0].color).toBe(color);
      expect(sceneMusic(world)).toEqual({
        rightPad: 1,
        innerVoice: 1,
        quietPad: 1,
        kick: 1,
        bass: 1,
        ...terrain,
      });
    }
  });
});
