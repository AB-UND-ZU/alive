import {
  advanceUntil,
  createAreaWorld,
  face,
  findEntityAt,
  findInArea,
} from "../../testing/harness";
import { CASTABLE } from "../../engine/components/castable";
import { NPC } from "../../engine/components/npc";
import { SEQUENCABLE } from "../../engine/components/sequencable";
import { STATS } from "../../engine/components/stats";
import { getDialog, say, setupHero } from "./helpers";

jest.mock("../../engine/utils", () => ({
  ...jest.requireActual("../../engine/utils"),
  TEST_MODE: true,
}));

const area = `
|       |
| ♀ D   |
|       |
`;

const setup = () => {
  const world = createAreaWorld(area, { legend: { D: "dummy" }, size: 10 });
  const hero = setupHero(world);
  const dummy = findEntityAt(world, findInArea(area, "D"), [NPC, STATS])!;
  face(world, "right");
  return { world, hero, dummy };
};

describe("cast command", () => {
  it.each(["/cast beam", "/c beam iron fire", "/cast wand"])(
    "%s hits a unit in the facing direction without an item or mana",
    (command) => {
      const { world, hero, dummy } = setup();
      const hp = dummy[STATS].hp;
      hero[STATS].mp = 0;

      say(world, command);

      expect(getDialog(hero)).toEqual([]);
      advanceUntil(world, () => dummy[STATS].hp < hp, 3000);
    }
  );

  it("casts a spear with all three infusions without equipping one", () => {
    const { world, hero, dummy } = setup();
    const hp = dummy[STATS].hp;
    hero[STATS].maxMp = 10;
    hero[STATS].mp = 0;

    say(world, "/cast spear iron water water water");

    expect(getDialog(hero)).toEqual([]);
    advanceUntil(world, () => dummy[STATS].hp < hp, 3000);
    expect(dummy.AFFECTABLE?.freeze).toBeGreaterThan(0);
    expect(hero[STATS].mp).toBe(1);
  });

  it("casts a wave with two infusions", () => {
    const { world, hero } = setup();

    say(world, "/cast wave iron water water");

    expect(getDialog(hero)).toEqual([]);
    expect(world.getEntities([CASTABLE, SEQUENCABLE]).find(
      (effect) => effect[SEQUENCABLE].states.spell?.name === "castWave1"
    )?.[CASTABLE].freeze).toBe(10);
  });

  it("refuses to place a second trap on the same cell", () => {
    const { world, hero } = setup();
    say(world, "/cast trap");
    say(world, "/cast trap iron fire");

    expect(getDialog(hero)).toEqual(["Not ready!"]);
    expect(world.getEntities([CASTABLE, SEQUENCABLE]).filter(
      (effect) => effect[SEQUENCABLE].states.aura?.name === "trapAura"
    )).toHaveLength(1);
  });

  it.each([
    ["/cast nothing", 'No item "nothing"!'],
    ["/cast sword", 'Can\'t cast "sword"!'],
    ["/cast zap", 'Can\'t cast "zap"!'],
    ["/cast block", 'Can\'t cast "block"!'],
    ["/cast beam paper", 'No material "paper"!'],
    ["/cast beam iron ice", 'No element "ice"!'],
    ["/cast", "/cast <item> [mat] [ele] [ele2] [ele3]"],
  ])("rejects %s", (command, error) => {
    const { world, hero } = setup();

    say(world, command);

    expect(getDialog(hero)).toEqual([error]);
    expect(world.getEntities([CASTABLE]).length).toBe(
      world.getEntities([CASTABLE, NPC]).length
    );
  });
});
