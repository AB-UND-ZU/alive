import { resolveSprite } from "../../game/assets/spriteIds";
import { Element } from "../../engine/components/item";
import { orientations, ORIENTABLE } from "../../engine/components/orientable";
import { SPRITE } from "../../engine/components/sprite";
import { getItemSprite } from "../../game/assets/utils";
import { getFacingLayers } from "../../game/assets/ui";
import { characterWidth, composeCharacterPixels } from "../../components/Row/characters";
import { colors } from "../../game/assets/colors";
import { moveEntity } from "../../engine/systems/map";
import { STATS } from "../../engine/components/stats";
import { playedSounds } from "../../testing/env";
import {
  act,
  advance,
  advanceUntil,
  face,
  getItems,
  holdMove,
} from "../../testing/harness";
import { getUnit, setupHero } from "./helpers";

const area = `
|  Z♀ABCD      |
`;
const legend = { A: "dummy", B: "dummy", C: "dummy", D: "dummy", Z: "dummy" };

const setup = (
  material: "wood" | "iron" | "gold" | "diamond" | "ruby",
  element?: Element
) => {
  const { world, hero } = setupHero(
    area,
    [{ weapon: "spear", skill: "spear", material, element, amount: 1 }],
    { legend }
  );
  const units = ["A", "B", "C", "D", "Z"].map((char) =>
    getUnit(world, area, char)
  );
  return { world, hero, units };
};

const getDamage = (units: ReturnType<typeof setup>["units"]) =>
  units.map((unit) => unit[STATS].maxHp - unit[STATS].hp);

describe("spear", () => {
  it("is held as weapon and skill at once", () => {
    const { hero } = setup("wood");

    expect(hero.EQUIPPABLE.weapon).toBeDefined();
    expect(hero.EQUIPPABLE.skill).toBe(hero.EQUIPPABLE.weapon);
  });

  it.each([
    ["wood", 1],
    ["iron", 2],
    ["gold", 3],
    ["diamond", 4],
    ["ruby", 5],
  ] as const)(
    "stabs the three cells in front with a %s spear",
    (material, damage) => {
      const { world, units } = setup(material);
      face(world, "right");

      act(world, "skill");
      advance(world, 1000);

      expect(playedSounds).toContain("spear");
      expect(getDamage(units)).toEqual([damage, damage, damage, 0, 0]);
    }
  );

  it.each(orientations)(
    "draws the material bar inside the Air segment of a gold spear thrust facing %s",
    (orientation) => {
      const { world, hero } = setup("gold", "air");
      face(world, orientation);
      act(world, "skill");
      const trail = () =>
        world
          .getEntities([SPRITE])
          .find(
            (entity) =>
              resolveSprite(entity[SPRITE]).name === "spear_line_element"
          );
      advanceUntil(world, () => !!trail(), 1000);
      const weapon = world.assertByIdAndComponents(hero.EQUIPPABLE.weapon!, [
        SPRITE,
        ORIENTABLE,
      ]);
      expect(weapon[ORIENTABLE].facing).toBe(orientation);
      expect(
        composeCharacterPixels(
          getFacingLayers(
            resolveSprite(weapon[SPRITE]),
            weapon[ORIENTABLE].facing
          )
        )
      ).toEqual(
        composeCharacterPixels(
          getItemSprite(
            { weapon: "spear", material: "gold" },
            undefined,
            orientation
          ).layers
        )
      );
      const elementalSegment = composeCharacterPixels(
        getFacingLayers(resolveSprite(trail()![SPRITE]), orientation)
      );
      expect(elementalSegment).toContain(colors.silver);
      expect(elementalSegment[7 * characterWidth + 4]).toBe(colors.olive);
      const shaft = world
        .getEntities([SPRITE])
        .find((entity) => resolveSprite(entity[SPRITE]).name === "spear_line")!;
      const tip = world
        .getEntities([SPRITE])
        .find((entity) => resolveSprite(entity[SPRITE]).name === "spear_tip")!;
      expect(
        composeCharacterPixels(
          getFacingLayers(resolveSprite(shaft[SPRITE]), orientation)
        )
      ).not.toContain(colors.silver);
      expect(
        composeCharacterPixels(
          getFacingLayers(resolveSprite(tip[SPRITE]), orientation)
        )
      ).not.toContain(colors.silver);
      advance(world, 1000);
      expect(trail()).toBeUndefined();
      expect(weapon[ORIENTABLE].facing).toBeUndefined();
      expect(resolveSprite(weapon[SPRITE]).layers).toContainEqual({
        char: "·",
        color: colors.olive,
      });
    }
  );

  it("uses Fire primary on the elemental spear shaft and secondary at its tip", () => {
    const { world } = setupHero(
      area,
      [{
        weapon: "spear", skill: "spear", material: "gold", amount: 1,
        element: "fire", element2: "fire", element3: "fire",
      }],
      { legend }
    );
    face(world, "right");
    act(world, "skill");
    const shaft = () => world.getEntities([SPRITE]).filter(
      (entity) => resolveSprite(entity[SPRITE]).id === "spear_line_fire"
    );
    advanceUntil(world, () => shaft().length > 0, 1000);
    expect(shaft()).toHaveLength(2);
    expect(getFacingLayers(resolveSprite(shaft()[0][SPRITE]), "right")).toEqual([
      { char: "─", color: colors.red },
    ]);
    const tip = world.getEntities([SPRITE]).find(
      (entity) => resolveSprite(entity[SPRITE]).id === "spear_tip_fire"
    );
    expect(tip).toBeDefined();
    expect(getFacingLayers(resolveSprite(tip![SPRITE]), "right")).toEqual([
      { char: "─", color: colors.maroon },
    ]);

    const icon = getItemSprite({
      weapon: "spear", material: "gold",
      element: "fire", element2: "fire", element3: "fire",
    });
    const pixels = composeCharacterPixels(icon.layers);
    expect(pixels[7 * 9 + 1]).toBe(colors.red);
    expect(pixels[7 * 9 + 8]).toBe(colors.maroon);
  });

  it("hits a moving target only once during one thrust", () => {
    const { world, units } = setup("iron");
    const target = units[0];
    face(world, "right");
    act(world, "skill");
    advanceUntil(world, () => getDamage(units)[0] > 0, 500);
    moveEntity(world, target, { x: target.POSITION.x + 1, y: target.POSITION.y });
    advance(world, 500);
    expect(getDamage(units)[0]).toBe(2);
  });

  it("stabs only in the facing direction", () => {
    const { world, units } = setup("iron");
    face(world, "left");

    act(world, "skill");
    advance(world, 1000);

    expect(getDamage(units)).toEqual([0, 0, 0, 0, 2]);
  });

  it("needs no ammunition to be used again", () => {
    const { world, hero, units } = setup("iron");
    const items = getItems(world, hero).length;
    face(world, "right");

    act(world, "skill");
    advance(world, 1000);
    act(world, "skill");
    advance(world, 1000);

    expect(playedSounds).not.toContain("deny");
    expect(getItems(world, hero)).toHaveLength(items);
    expect(getDamage(units)).toEqual([4, 4, 4, 0, 0]);
  });

  it("stabs the whole line when bumping into a target", () => {
    const { world, units } = setup("iron");

    holdMove(world, ["right"]);
    advanceUntil(world, () => units[0][STATS].hp < units[0][STATS].maxHp);
    holdMove(world, []);
    advance(world, 500);

    expect(playedSounds).toContain("spear");
    expect(getDamage(units)).toEqual([2, 2, 2, 0, 0]);
  });
});
