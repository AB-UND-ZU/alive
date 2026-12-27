import { resolveSprite } from "../../game/assets/spriteIds";
import { colorPalettes } from "../../game/assets/templates";
import { createWorldTurns } from "../../engine/network/worldTurns";
import { presentationSprites } from "../../engine/presentation";
import { getSequence } from "../../engine/systems/sequence";
import { BEHAVIOUR, Pattern } from "../../engine/components/behaviour";
import { EQUIPPABLE } from "../../engine/components/equippable";
import { MELEE } from "../../engine/components/melee";
import { POSITION } from "../../engine/components/position";
import { FRAGMENT } from "../../engine/components/fragment";
import { PLAYER } from "../../engine/components/player";
import { STATS } from "../../engine/components/stats";
import { isDead } from "../../engine/systems/damage";
import { createCell } from "../../bindings/creation";
import {
  advanceUntil,
  findInArea,
  giveItems,
  face,
  act,
  advance,
  holdMove,
  step,
} from "../../testing/harness";
import {
  advanceTicks,
  countDrops,
  createCreatureWorld,
  distanceBetween,
  getCreature,
  getCreatures,
  getSpells,
  giveSword,
  toughen,
} from "./helpers";
import { castAs } from "../spells/helpers";
import { CASTABLE } from "../../engine/components/castable";
import { moveEntity, registerEntity } from "../../engine/systems/map";
import { applySnow } from "../../engine/systems/freeze";
import { getFragment } from "../../engine/systems/enter";
import { add } from "../../game/math/std";
import { MOVABLE } from "../../engine/components/movable";
import { invertOrientation } from "../../game/math/path";
import { orientationPoints } from "../../engine/components/orientable";

const area = `
|           |
|     G     |
|           |
|           |
|     ♀     |
`;

const setup = (terrainFirst?: boolean, type: "golem" | "goldGolem" = "golem") => {
  const { world, hero } = createCreatureWorld(area, {
    G: terrainFirst === undefined ? type : "air",
  });
  if (terrainFirst !== undefined) {
    const origin = findInArea(area, "G");
    const create = (position: typeof origin, cell: string) => {
      for (const entity of createCell(world, position, cell, "visible").all) {
        registerEntity(world, entity);
      }
    };
    const createFloor = () => {
      for (const side of ["left", "right"] as const) {
        create(add(origin, orientationPoints[side]), "sand");
      }
    };
    if (terrainFirst) createFloor();
    create(origin, type);
    if (!terrainFirst) createFloor();
    step(world);
  }
  toughen(hero);
  giveSword(world, hero);
  const golem = getCreature(world, type);
  const phases = () =>
    golem[BEHAVIOUR].patterns
      .filter((pattern: Pattern) => pattern.name === "golem")
      .map((pattern: Pattern) => pattern.memory.phase);
  return { world, hero, golem, phases };
};

const provoke = (
  world: ReturnType<typeof setup>["world"],
  golem: ReturnType<typeof setup>["golem"]
) => {
  holdMove(world, ["up"]);
  advanceUntil(world, () => golem[STATS].hp < golem[STATS].maxHp, 5000);
  holdMove(world, []);
};

describe("golem", () => {
  it("lies still as a pile of rocks while unhurt", () => {
    const { world, golem, phases } = setup();
    const start = { ...golem[POSITION] };

    advanceTicks(world, 10);

    expect(golem[POSITION]).toEqual(start);
    expect(phases()).toEqual([0]);
  });

  it("shows the next unfolding pose without moving a limb on the host", () => {
    const { world, golem, phases } = setup();
    golem.STATS.hp--;
    advanceUntil(world, () => phases().includes(1), 5000);
    const turns = createWorldTurns(world);
    const original = golem.SPRITE;
    turns.render(world.metadata.elapsed, world.metadata.gameEntity.RENDERABLE.generation + 1, false);
    const preview = presentationSprites.get(golem);
    expect(preview?.id).toBe("golem_awake");
    expect(golem.SPRITE).toBe(original);
    advanceUntil(world, () => phases().includes(2), 5000);
    turns.receive(world.metadata.elapsed, false);
    expect(presentationSprites.has(golem)).toBe(false);
    expect(golem.SPRITE).toEqual(preview);
  });

  it("unfolds after being hit and starts walking", () => {
    const { world, golem, phases } = setup();
    const start = { ...golem[POSITION] };

    provoke(world, golem);
    advanceUntil(world, () => phases().some((phase) => phase >= 10), 10000);
    advanceUntil(
      world,
      () => golem[POSITION].x !== start.x || golem[POSITION].y !== start.y,
      10000
    );
  });

  it("chases the hero into melee range and strikes", () => {
    const { world, hero, golem } = setup();
    provoke(world, golem);
    const hp = hero[STATS].hp;
    const distance = distanceBetween(world, golem[POSITION], hero[POSITION]);

    advanceUntil(world, () => hero[STATS].hp < hp, 20000);
    expect(world.assertComponents(golem, [MELEE])[MELEE].hits).toBeGreaterThan(
      0
    );
    expect(
      distanceBetween(world, golem[POSITION], hero[POSITION])
    ).toBeLessThanOrEqual(distance);
  });

  it.each(["up", "down", "left", "right"] as const)(
    "melee attacks the hero beside its %s limb while chasing",
    (orientation) => {
      const { world, hero, golem, phases } = setup();
      provoke(world, golem);
      advanceUntil(world, () => phases().includes(11), 10000);
      const delta = orientationPoints[orientation];
      moveEntity(
        world,
        hero,
        add(golem[POSITION], { x: delta.x * 2, y: delta.y * 2 })
      );
      golem[BEHAVIOUR].patterns = [
        { name: "golem", memory: { phase: 11 } },
        { name: "chase_slow", memory: {} },
      ];
      const melee = world.assertComponents(golem, [MELEE])[MELEE];
      const hits = melee.hits;
      const received = world.assertComponents(hero, [PLAYER])[PLAYER]
        .receivedStats;
      const damage = received.melee;

      advanceTicks(world, 2);

      expect(melee.hits).toBeGreaterThan(hits);
      expect(received.melee - damage).toBeGreaterThanOrEqual(4);
      expect(getSpells(world, golem)).toHaveLength(0);
    }
  );

  it("breaks snow across the leading limbs before moving its whole body forward", () => {
    const { world, hero, golem, phases } = setup();
    provoke(world, golem);
    advanceUntil(world, () => phases().includes(11));
    const start = { ...golem.POSITION };
    moveEntity(world, hero, add(start, { x: 0, y: 4 }));
    const snow = [{ x: -1, y: 1 }, { x: 0, y: 2 }, { x: 1, y: 1 }].map(offset => {
      const tile = applySnow(world, add(start, offset));
      registerEntity(world, tile);
      return world.getEntityId(tile);
    });
    advanceUntil(world, () => snow.every(id => !world.getEntityById(id)));
    expect(golem.POSITION).toEqual(start);
    advanceUntil(world, () => golem.POSITION.y > start.y);
    expect(getFragment(world, add(golem.POSITION, { x: -1, y: 0 }))?.ORIENTABLE?.facing).toBe("left");
    expect(getFragment(world, add(golem.POSITION, { x: 1, y: 0 }))?.ORIENTABLE?.facing).toBe("right");
  });

  it("cannot melee attack through a limb without its root weapon", () => {
    const { world, hero, golem, phases } = setup();
    provoke(world, golem);
    advanceUntil(world, () => phases().includes(11), 10000);
    delete world.assertComponents(golem, [EQUIPPABLE])[EQUIPPABLE].weapon;
    moveEntity(world, hero, add(golem[POSITION], { x: 0, y: 2 }));
    golem[BEHAVIOUR].patterns = [
      { name: "golem", memory: { phase: 11 } },
      { name: "chase_slow", memory: {} },
    ];
    const melee = world.assertComponents(golem, [MELEE])[MELEE];
    const hits = melee.hits;
    const hp = hero[STATS].hp;

    advanceTicks(world, 2);

    expect(melee.hits).toBe(hits);
    expect(hero[STATS].hp).toBe(hp);
  });

  it("deals melee damage when its extended fist reaches the hero", () => {
    const { world, hero, golem, phases } = setup();
    provoke(world, golem);
    advanceUntil(world, () => phases().includes(11), 10000);
    const arm = getFragment(world, add(golem[POSITION], { x: 1, y: 0 }))!;
    moveEntity(world, hero, add(arm[POSITION], { x: 0, y: 3 }));
    golem[BEHAVIOUR].patterns = [
      {
        name: "golem",
        memory: {
          phase: 30,
          limbId: world.getEntityId(arm),
          orientation: "down",
        },
      },
    ];
    const received = world.assertComponents(hero, [PLAYER])[PLAYER]
      .receivedStats;
    const melee = received.melee;
    const position = { ...hero[POSITION] };

    advanceUntil(world, () => phases().includes(33), 10000);
    advanceUntil(world, () => phases().includes(10), 10000);

    expect(received.melee).toBeGreaterThan(melee);
    expect(hero[POSITION]).not.toEqual(position);
    expect(getSpells(world, golem)).toHaveLength(0);
  });

  it.each([
    { side: "left", terrainFirst: false },
    { side: "right", terrainFirst: false },
    { side: "left", terrainFirst: true },
    { side: "right", terrainFirst: true },
  ] as const)(
    "detaches the $side arm before root death (terrain first: $terrainFirst)",
    ({ side, terrainFirst }) => {
      const { world, hero, golem, phases } = setup(terrainFirst);
      provoke(world, golem);
      advanceUntil(world, () => phases().includes(11), 10000);
      world.removeComponentFromEntity(golem, BEHAVIOUR, false);
      golem[MOVABLE].orientations = [];
      const delta = orientationPoints[side];
      const arm = world.assertComponents(
        getFragment(world, add(golem[POSITION], delta))!,
        [STATS, POSITION]
      );
      moveEntity(world, hero, add(arm[POSITION], delta));
      const rootHp = golem[STATS].hp;
      const armHp = arm[STATS].hp;
      holdMove(world, [invertOrientation(side)]);
      advanceUntil(world, () => golem[STATS].hp < rootHp, 3000);
      holdMove(world, []);

      expect(arm[STATS].hp).toBeLessThan(armHp);
      expect(rootHp - golem[STATS].hp).toBe(armHp - arm[STATS].hp);

      holdMove(world, [invertOrientation(side)]);
      advanceUntil(
        world,
        () => isDead(world, arm) || isDead(world, golem),
        20000
      );
      holdMove(world, []);
      expect(isDead(world, arm)).toBe(true);
      expect(isDead(world, golem)).toBeFalsy();
      const armId = world.getEntityId(arm);
      advanceUntil(world, () => !world.getEntityById(armId), 10000);
      expect(world.getEntityId(golem)).toBeDefined();
    }
  );

  it("damages both arms and the body when a spear crosses the unfolded golem", () => {
    const { world, hero, golem, phases } = setup();
    provoke(world, golem);
    advanceUntil(world, () => phases().includes(11), 10000);
    world.removeComponentFromEntity(golem, BEHAVIOUR, false);
    golem[MOVABLE].orientations = [];
    const arms = (["left", "right"] as const).map((side) =>
      world.assertComponents(getFragment(world, add(golem[POSITION], orientationPoints[side]))!, [STATS])
    );
    const hp = golem[STATS].hp;
    const armHp = arms.map(arm => arm[STATS].hp);
    moveEntity(world, hero, add(golem[POSITION], { x: -2, y: 0 }));
    delete world.assertComponents(hero, [EQUIPPABLE])[EQUIPPABLE].weapon;
    giveItems(world, hero, [{ weapon: "spear", skill: "spear", material: "gold", amount: 1 }]);
    step(world, 20);
    face(world, "right");
    act(world, "skill");
    advance(world, 500);
    const damage = arms.map((arm, i) => armHp[i] - arm[STATS].hp);
    expect(damage).toEqual([1, 1]);
    expect(hp - golem[STATS].hp).toBe(3);
  });

  it("damages the arm hit by a beam over older terrain", () => {
    const { world, hero, golem, phases } = setup(true);
    provoke(world, golem);
    advanceUntil(world, () => phases().includes(11), 10000);
    world.removeComponentFromEntity(golem, BEHAVIOUR, false);
    golem[MOVABLE].orientations = [];
    const arm = world.assertComponents(
      getFragment(world, add(golem[POSITION], { x: 1, y: 0 }))!,
      [STATS, POSITION]
    );
    moveEntity(world, hero, add(arm[POSITION], { x: 1, y: 0 }));
    const rootHp = golem[STATS].hp;
    const armHp = arm[STATS].hp;

    castAs(world, hero, { spell: "beam", material: "wood" }, "left");
    advanceUntil(world, () => golem[STATS].hp < rootHp, 3000);

    expect(arm[STATS].hp).toBeLessThan(armHp);
    expect(rootHp - golem[STATS].hp).toBe(armHp - arm[STATS].hp);
  });

  it.each([
    ["golem", "gold", 4], ["goldGolem", "diamond", 8],
  ] as const)("aims its %s head in its bolt colors and fires after losing both arms", (type, material, damage) => {
    const { world, golem, phases } = setup(undefined, type);
    golem.STATS.hp--;
    advanceUntil(world, () => phases().includes(11), 10000);

    for (const side of ["left", "right"] as const) {
      const arm = getFragment(world, add(golem.POSITION, orientationPoints[side]));
      if (arm?.STATS) arm.STATS.hp = 0;
    }

    advanceUntil(world, () => phases().includes(41) && !!golem.ORIENTABLE.facing, 20000);
    const facing = golem.ORIENTABLE.facing!;
    const head = resolveSprite(golem.SPRITE)!.facing![facing]!;
    expect(head.slice(-2).map(layer => layer.color)).toEqual([
      colorPalettes[material].primary, colorPalettes[material].secondary,
    ]);
    const bolt = () => world.getEntities([CASTABLE]).find(spell =>
      spell !== golem && spell.CASTABLE.caster === world.getEntityId(golem) && getSequence(world, spell, "aura")
    );
    advanceUntil(world, () => !!bolt(), 10000);
    const spell = bolt()!;
    expect(getSequence(world, spell, "aura")?.args.material).toBe(material);
    expect(spell.CASTABLE.magic).toBe(damage);
    expect(spell.ORIENTABLE?.facing).toBe(facing);
  });

  it("leaves a golem trophy when defeated", () => {
    const { world, golem, phases } = setup();
    provoke(world, golem);
    advanceUntil(world, () => phases().some((phase) => phase >= 10), 10000);

    golem[STATS].hp = 1;
    holdMove(world, ["up"]);
    advanceUntil(world, () => isDead(world, golem), 20000);
    holdMove(world, []);
    advanceUntil(world, () => countDrops(world, { stackable: "golem" }) > 0);
  });
  it("vanishes entirely after its defeat and counts as defeated", () => {
    const { world, hero, golem, phases } = setup();
    provoke(world, golem);
    advanceUntil(world, () => phases().some((phase) => phase >= 10), 10000);

    golem[STATS].hp = 1;
    holdMove(world, ["up"]);
    advanceUntil(world, () => isDead(world, golem), 20000);
    holdMove(world, []);
    advanceUntil(world, () => getCreatures(world, "golem").length === 0, 20000);

    expect(world.getEntities([FRAGMENT])).toHaveLength(0);
    expect(
      world.assertComponents(hero, [PLAYER])[PLAYER].defeatedUnits.golem
    ).toBe(1);
  });
  it.each([
    ["golem", "gold", 2], ["goldGolem", "diamond", 4],
  ] as const)("stomps with its %s arm and casts its wave when the hero is close", (type, material, damage) => {
    const { world, hero, golem, phases } = setup(undefined, type);
    golem.STATS.hp--;
    advanceUntil(
      world,
      () => {
        hero.STATS.hp = hero.STATS.maxHp;
        return phases().includes(21);
      },
      60000
    );
    advanceUntil(world, () => getSpells(world, golem).length > 0, 3000);
    const [wave] = getSpells(world, golem);
    expect(wave.CASTABLE.magic).toBe(damage);
    expect(getSequence(world, wave, "spell")?.args.material).toBe(material);
  });

  it("strikes with a fist that extends towards the hero and retracts", () => {
    const { world, hero, golem, phases } = setup();
    provoke(world, golem);
    advanceUntil(world, () => phases().includes(12), 30000);
    // Align with the right arm beyond its three-cell stomp range.
    moveEntity(world, hero, add(golem[POSITION], { x: 5, y: 0 }));
    const limbs = () => world.getEntities([FRAGMENT]).length;
    const resting = limbs();

    advanceUntil(world, () => phases().includes(33) && limbs() > resting, 10000);
    advanceUntil(world, () => phases().includes(10), 10000);

    expect(limbs()).toBe(resting);
  });
});
