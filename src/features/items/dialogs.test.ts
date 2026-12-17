import { playedSounds } from "../../testing/env";
import { resolveSprite } from "../../game/assets/spriteIds";
import {
  act,
  advance,
  advanceUntil,
  assertHero,
  createAreaWorld,
  giveItems,
  GivenItem,
  step,
} from "../../testing/harness";
import { World } from "../../engine/ecs";
import { EQUIPPABLE } from "../../engine/components/equippable";
import { Element, ITEM } from "../../engine/components/item";
import { characterWidth, composeCharacterPixels } from "../../components/Row/characters";
import { projectSprite } from "../../renderers/terminal/sprites";
import {
  waveSpellWoodAir2,
  woodAmuletAir2,
  woodRingAir2,
  woodShieldAir2,
} from "../../game/assets/sprites/equipments";
import { getFacingLayers, mergeSprites } from "../../game/assets/ui";
import { getClassSprite, getItemSprite } from "../../game/assets/utils";
import { previewBounds } from "../../game/assets/halfBlocks";
import { equipItem } from "../../engine/systems/collect";
import { INVENTORY } from "../../engine/components/inventory";
import { POPUP, Popup } from "../../engine/components/popup";
import { PLAYER } from "../../engine/components/player";
import { SPRITE } from "../../engine/components/sprite";
import { RENDERABLE } from "../../engine/components/renderable";
import { STATS } from "../../engine/components/stats";
import { getSequence } from "../../engine/systems/sequence";
import {
  getVerticalIndex,
  getTabSelections,
  visibleStats,
  gearSlots,
  mapScroll,
  openPopup,
  setVerticalIndex,
} from "../../engine/systems/popup";
import { rerenderEntity } from "../../engine/systems/renderer";
import { spendItem } from "../../engine/systems/trigger";
import { colors } from "../../game/assets/colors";
import { createText } from "../../game/assets/ui";
import { displayPopup } from "../../game/assets/sequences";
import { detailsHeight, frameHeight, frameWidth, renderPopup } from "../../game/assets/utils";
import { displayedClasses, hairColors } from "../../game/assets/pixels";
import { credits } from "../../game/assets/credits";
import { brewingRecipes } from "../../game/balancing/brewing";
import { buildConstructions } from "../../game/balancing/building";
import { setSaveSummaries, saveVersion, SaveSummary } from "../../game/saves";
import { craftingIngredients } from "../../game/balancing/crafting";
import {
  createShop,
  getShopper,
  getTraderDeal,
  openStation,
  selectRow,
} from "../workstations/helpers";

const setup = (items: GivenItem[] = []) => {
  const world = createAreaWorld("\n|       |\n|  ♀    |\n|       |\n");
  const hero = getShopper(world);
  giveItems(world, hero, items);
  return { world, hero };
};

const open = (world: World, config: Pick<Popup, "tabs"> & Partial<Popup>) => {
  const hero = assertHero(world);
  const popup = createShop(
    world,
    { x: hero.POSITION.x + 1, y: hero.POSITION.y },
    config
  );
  openPopup(world, hero, popup, true);
  advance(world, 700);
  return popup;
};

const menu = (world: World) =>
  world.assertByIdAndComponents(assertHero(world)[PLAYER].popup, [
    POPUP,
    "POSITION",
    "SEQUENCABLE",
  ]);

const text = (world: World, popup = menu(world), row?: number) => {
  const sequence = getSequence(world, popup, "popup")!;
  return Array.from({ length: frameHeight - 2 }, (_, rowIndex) =>
    Array.from({ length: frameWidth - 2 }, (_, column) => {
      const id = sequence.particles[`popup-content-${rowIndex}-${column}`];
      const sprite = resolveSprite(
        world.getEntityByIdAndComponents(id, [SPRITE])?.[SPRITE]
      );
      return (
        sprite?.layers.find((layer) => /^[a-zA-Z0-9?!/.,]$/.test(layer.char))
          ?.char || " "
      );
    }).join("")
  )
    .filter((_, index) => row === undefined || index === row)
    .join("\n");
};

const button = (world: World, popup = menu(world)) => {
  const sequence = getSequence(world, popup, "popup")!;
  return Object.entries(sequence.particles)
    .filter(([name]) => name.startsWith("popup-next-"))
    .flatMap(
      ([, id]) =>
        resolveSprite(world.assertByIdAndComponents(id, [SPRITE])[SPRITE])
          .layers
    );
};

describe("dialog rows after inventory changes", () => {
  it("drops one selected bag item at a time, including a crawling worm", () => {
    const { world, hero } = setup([
      { stackable: "apple", amount: 1 },
      { stackable: "worm", amount: 2 },
    ]);
    const popup = open(world, { tabs: ["inspect"] });
    act(world, "down");
    world.assertByIdAndComponents(hero[INVENTORY].items[1], [ITEM]).ITEM.bound = true;
    const wormId = hero[INVENTORY].items[1];
    for (const remaining of [1, 0]) {
      act(world, "left");
      const worms = world.getEntities(["LOOTABLE", "INVENTORY", "BEHAVIOUR"]).filter(
        (drop) => drop.BEHAVIOUR.patterns[0]?.name === "worm"
      );
      expect(worms).toHaveLength(2 - remaining);
      const moving = worms.find(drop => getSequence(world, drop, "collect"))!;
      expect(getSequence(world, moving, "collect")?.args).toMatchObject({
        origin: hero.POSITION,
        drop: true,
      });
      expect(moving.POSITION).not.toEqual(hero.POSITION);
      advanceUntil(world, () => !getSequence(world, moving, "collect"));
      for (const drop of worms) {
        const worm = world.assertByIdAndComponents(drop.INVENTORY.items[0], [ITEM]);
        expect(worm.ITEM).toMatchObject({ stackable: "worm", amount: 1, bound: false, carrier: world.getEntityId(drop) });
      }
      expect(hero[INVENTORY].items.includes(wormId)).toBe(remaining > 0);
    }
    expect(getVerticalIndex(world, popup)).toBe(0);
    act(world, "left");
    act(world, "left");
    expect(hero[INVENTORY].items).toHaveLength(0);
    expect(playedSounds.filter((sound) => sound === "back")).toHaveLength(3);
  });

  it("clamps the last sell row in the same update that removes its item", () => {
    const { world, hero } = setup([
      { stackable: "coin", amount: 1 },
      { stackable: "ore", amount: 1 },
    ]);
    const popup = open(world, { tabs: ["sell"] });
    act(world, "down");
    act(world, "right");
    expect(hero[INVENTORY].items).toHaveLength(1);
    expect(getVerticalIndex(world, popup)).toBe(0);
    expect(text(world, popup)).toContain("Not able to sell");
    expect(text(world, popup)).toContain("coin");
  });

  it.each(["inspect", "equip", "plant"] as const)(
    "bounds %s before rendering after an item disappears without navigation",
    (tab) => {
      const { world, hero } = setup([
        { stackable: "apple", amount: 1 },
        { stackable: "berry", amount: 1 },
        { stackable: "flower", amount: 1 },
        { weapon: "sword", material: "wood", amount: 1 },
        { weapon: "sword", material: "iron", amount: 1 },
      ]);
      const popup = open(world, { tabs: [tab] });
      setVerticalIndex(world, popup, 1);
      step(world);
      const removed =
        tab === "equip"
          ? ({ weapon: "sword", material: "iron", amount: 1 } as const)
          : tab === "plant"
          ? ({ stackable: "flower", amount: 1 } as const)
          : ({ stackable: "flower", amount: 1 } as const);
      spendItem(world, hero, removed);
      spendItem(
        world,
        hero,
        tab === "inspect"
          ? { stackable: "berry", amount: 1 }
          : { stackable: "apple", amount: 1 }
      );
      step(world);
      expect(getVerticalIndex(world, popup)).toBe(0);
      expect(text(world, popup)).not.toContain("flower");
    }
  );

  it("keeps the selected stack while eating and bounds the row after its last item", () => {
    const { world, hero } = setup([
      { stackable: "ore", amount: 1 },
      { stackable: "apple", amount: 2 },
    ]);
    hero[STATS].maxHp = 10;
    hero[STATS].hp = 6;
    act(world, "inspect");
    advance(world, 700);
    act(world, "down");
    act(world, "right");
    expect(getVerticalIndex(world, menu(world))).toBe(1);
    expect(text(world)).toContain("Apple");
    act(world, "right");
    expect(getVerticalIndex(world, menu(world))).toBe(0);
    expect(text(world)).not.toContain("Apple");
    expect(hero[INVENTORY].items).toHaveLength(1);
  });

  it("bounds a saved tab index before rendering the destination tab", () => {
    const { world } = setup([{ stackable: "coin", amount: 5 }]);
    const popup = open(world, {
      tabs: ["sell", "buy"],
      deals: [getTraderDeal({ stackable: "apple" })],
    });
    popup[POPUP].verticalIndezes[1] = 8;
    expect(() => act(world, "tab")).not.toThrow();
    expect(getVerticalIndex(world, popup)).toBe(0);
    expect(text(world, popup)).toContain("Apple");
  });
});

describe("live dialog content", () => {
  it("updates bag amounts when a stack changes without a popup action", () => {
    const { world, hero } = setup([{ stackable: "apple", amount: 9 }]);
    act(world, "inspect");
    advance(world, 700);
    expect(text(world, menu(world), 0)).toContain("9");
    spendItem(world, hero, { stackable: "apple", amount: 1 });
    step(world);
    expect(text(world, menu(world), 0)).toContain("8");
    expect(text(world, menu(world), 0)).not.toContain("9");
  });

  it("refreshes stats without a navigation action", () => {
    const { world, hero } = setup();
    act(world, "stats");
    advance(world, 700);
    const before = text(world);
    hero[STATS].power += 3;
    step(world);
    expect(text(world)).not.toBe(before);
  });

  it("leaves settled rows and details untouched until their inputs change", () => {
    const { world, hero } = setup([{ stackable: "apple", amount: 20 }]);
    const popup = open(world, { tabs: ["inspect"] });
    advance(world, 3000);
    const state = getSequence(world, popup, "popup")!;
    const particles = () =>
      Object.entries(state.particles)
        .filter(([name]) => name.startsWith("popup-content-"))
        .map(
          ([, id]) =>
            world.assertByIdAndComponents(id, [RENDERABLE])[RENDERABLE]
              .generation
        );
    const before = particles();
    for (let frame = 0; frame < 30; frame += 1)
      displayPopup(world, popup, state);
    expect(particles()).toEqual(before);
    const item = world.assertByIdAndComponents(hero[INVENTORY].items[0], [
      ITEM,
    ]);
    item[ITEM].amount = 19;
    displayPopup(world, popup, state);
    expect(text(world, popup)).toContain("19");
    expect(particles()).not.toEqual(before);
  });

  it("refreshes edited dialog text without a render generation change", () => {
    const { world } = setup();
    const popup = open(world, {
      tabs: ["info"],
      lines: [[createText("Before")]],
    });
    const generation = popup.RENDERABLE!.generation;
    popup[POPUP].lines[0][0] = createText("After");
    displayPopup(world, popup, getSequence(world, popup, "popup")!);
    expect(popup.RENDERABLE!.generation).toBe(generation);
    expect(text(world, popup)).toContain("After");
    expect(text(world, popup)).not.toContain("Before");
  });

  it("updates buy affordability when funds change in the background", () => {
    const { world, hero } = setup([{ stackable: "coin", amount: 99 }]);
    const popup = open(world, {
      tabs: ["buy"],
      deals: [getTraderDeal({ stackable: "apple" })],
    });
    expect(button(world, popup)).toContainEqual(
      expect.objectContaining({ color: colors.lime })
    );
    spendItem(world, hero, { stackable: "coin", amount: 98 });
    step(world);
    expect(button(world, popup)).not.toContainEqual(
      expect.objectContaining({ color: colors.lime })
    );
  });

  it("updates craft ingredient counts and button when parts change", () => {
    const { world, hero } = setup([{ stackable: "leaf", amount: 9 }]);
    const popup = open(world, {
      tabs: ["craft"],
      ingredients: craftingIngredients,
    });
    expect(text(world, popup)).toContain("9/3");
    spendItem(world, hero, { stackable: "leaf", amount: 8 });
    step(world);
    expect(text(world, popup)).toContain("1/3");
    expect(button(world, popup)).not.toContainEqual(
      expect.objectContaining({ color: colors.lime })
    );
  });

  it("marks Drop in red, dims its caret when depleted and uses yellow for removal", () => {
    const { world, hero } = setup([{ stackable: "apple", amount: 2 }]);
    const apple = { stackable: "apple" } as const;
    hero[PLAYER].quickItems[1] = apple;
    hero[PLAYER].quickItems[2] = { ...apple, type: "drop" };
    act(world, "use");
    advance(world, 700);
    const { particles } = getSequence(world, menu(world), "popup")!;
    const layers = (column: number) => resolveSprite(
      world.assertByIdAndComponents(particles[`popup-content-0-${column}`], [SPRITE])[SPRITE]
    ).layers;
    const sprite = [{ char: "█", color: colors.black }, ...getItemSprite(apple).layers];
    expect(layers(1)).toContainEqual({ char: "█", color: colors.lime });
    expect(layers(6)).toContainEqual({ char: "█", color: colors.red });
    expect(layers(4)).toEqual(sprite);
    expect(layers(9)).toEqual([...sprite, { char: "^", color: colors.red }]);

    spendItem(world, hero, { ...apple, amount: 2 });
    step(world);
    expect(layers(4)).toEqual(sprite);
    expect(layers(9)).toEqual([...sprite, { char: "^", color: colors.maroon }]);

    act(world, "right");
    advance(world, 700);
    for (const column of [1, 6]) {
      expect(layers(column)).toContainEqual({ char: "█", color: colors.yellow });
    }
  });

  it("refreshes quick slot counts when their items are spent elsewhere", () => {
    const { world, hero } = setup([{ stackable: "apple", amount: 9 }]);
    hero[PLAYER].quickItems[1] = { stackable: "apple" };
    act(world, "use");
    advance(world, 700);
    expect(text(world, menu(world), 0)).toContain("9");
    spendItem(world, hero, { stackable: "apple", amount: 8 });
    step(world);
    expect(text(world, menu(world), 0)).not.toContain("9");
  });

  it("uses spare item detail space for prose and keeps stat labels that fit", () => {
    const { world } = setup([
      { weapon: "sword", material: "diamond", element: "earth", amount: 1 },
      { spell: "wave", material: "ruby", element: "fire", element2: "water", amount: 1 },
    ]);
    const popup = open(world, { tabs: ["equip"] });
    const details = () => text(world, popup).split("\n").slice(-3).join("\n");

    expect(details()).toMatch(/sword *\nmade of {2}Diamond\./);
    expect(details()).toContain("8 Melee");

    act(world, "down");
    expect(details().split("\n")[0]).toMatch(/^Burst\. +1 MP$/);
    expect(details()).toContain("15 Magic");
    expect(details()).toContain("2 Burn");
    expect(details()).toContain("4 Freeze");
    expect(details()).toContain("7.Range");
  });

  it("clears a longer previous description and its extra lines", () => {
    const { world } = setup();
    const popup = open(world, { tabs: ["inspect"] });
    const sequence = getSequence(world, popup, "popup")!;
    renderPopup(world, popup, sequence, "view-0", () => ({
      content: [createText("Item")],
      selection: "selected",
      details: [createText("Long description"), createText("Old second line")],
    }));
    renderPopup(world, popup, sequence, "view-1", () => ({
      content: [createText("Item")],
      selection: "selected",
      details: [createText("Short")],
    }));
    expect(text(world, popup)).toContain("Short");
    expect(text(world, popup)).not.toContain("description");
    expect(text(world, popup)).not.toContain("Old second line");
  });

  it("clears details and restores content space when the final item disappears", () => {
    const { world, hero } = setup([{ stackable: "apple", amount: 1 }]);
    act(world, "inspect");
    advance(world, 700);
    expect(
      getSequence(world, menu(world), "popup")!.args.detailsPadding
    ).toBeGreaterThan(0);
    spendItem(world, hero, { stackable: "apple", amount: 1 });
    step(world);
    expect(text(world)).toContain("No items yet.");
    expect(getSequence(world, menu(world), "popup")!.args.detailsPadding).toBe(
      0
    );
    expect(text(world)).not.toContain("Restore");
  });
});

const summary = (name: string): SaveSummary => ({
  id: name,
  name,
  version: saveVersion,
  level: "LEVEL_TUTORIAL",
  classKey: "rogue",
  hairColor: colors.grey,
  heroLevel: 1,
  items: [],
  playtime: 0,
  kills: 0,
  deaths: 0,
});

afterEach(() => setSaveSummaries([]));

describe("restored dialog indexes", () => {
  it.each([
    ["inspect", 2],
    ["equip", 3],
    ["plant", 1],
    ["sell", 6],
    ["buy", 1],
    ["craft", craftingIngredients.length - 1],
    ["stats", visibleStats.length],
    ["gear", gearSlots.length - 1],
    ["map", mapScroll - 1],
    ["build", buildConstructions.length],
    ["class", displayedClasses.length - 1],
    ["style", hairColors.length - 1],
    ["credits", credits.length - 1],
    ["info", 3],
    ["talk", 3],
    ["warp", 3],
    ["quest", 4],
    ["load", 1],
    ["chat", 0],
    ["use", 0],
  ] as const)(
    "bounds the %s row before reading its item, description or preview",
    (tab, lastIndex) => {
      const { world } = setup([
        { stackable: "apple", amount: 1 },
        { stackable: "berry", amount: 1 },
        { stackable: "flower", amount: 1 },
        { weapon: "sword", material: "wood", amount: 1 },
        { weapon: "sword", material: "iron", amount: 1 },
        { accessory: "map", material: "gold", amount: 1 },
        { tool: "hammer", material: "iron", amount: 1 },
      ]);
      setSaveSummaries([summary("a"), summary("b")]);
      const popup = open(world, {
        tabs: [tab],
        lines: [
          Array.from({ length: 12 }, (_, index) => createText(`Line ${index}`)),
        ],
        deals:
          tab === "buy"
            ? [
                getTraderDeal({ stackable: "apple" }),
                getTraderDeal({ stackable: "ore" }),
              ]
            : [],
        ingredients: craftingIngredients,
      });
      setVerticalIndex(world, popup, 999);
      expect(() => step(world)).not.toThrow();
      expect(getVerticalIndex(world, popup)).toBe(lastIndex);
      expect(
        getSequence(world, popup, "popup")!.args.scrollIndex
      ).toBeGreaterThanOrEqual(0);
    }
  );

  it.each([{ selections: [[0]] }, { selections: [[0, 0]] }])(
    "bounds brewing recipe and option indexes at %j",
    ({ selections }) => {
      const { world } = setup();
      const popup = open(world, {
        tabs: ["brew"],
        recipes: brewingRecipes,
        selections: selections.map((path) => [...path]),
      });
      setVerticalIndex(world, popup, 999);
      step(world);
      expect(getVerticalIndex(world, popup)).toBe(
        selections[0].length === 1
          ? brewingRecipes.length - 1
          : brewingRecipes[0].options.length - 1
      );
    }
  );
});

describe("background dialog updates", () => {
  it("refreshes a bag after automatic potion consumption removes its last row", () => {
    const { world, hero } = setup([
      { stackable: "ore", amount: 1 },
      { consume: "potion", material: "wood", stat: "hp", amount: 1 },
    ]);
    hero[STATS].maxHp = 30;
    hero[STATS].hp = 1;
    act(world, "inspect");
    advance(world, 700);
    act(world, "down");
    advanceUntil(world, () => hero[INVENTORY].items.length === 1, 15000);
    step(world);
    expect(getVerticalIndex(world, menu(world))).toBe(0);
    expect(text(world)).toContain("Ore");
    expect(text(world)).not.toContain("Potion");
  });

  it("updates the equipment portrait and slot when the weapon changes", () => {
    const { world, hero } = setup([
      { weapon: "sword", material: "wood", amount: 1 },
    ]);
    const [spear] = giveItems(world, hero, [
      {
        weapon: "spear",
        skill: "spear",
        material: "gold",
        element: "air",
        amount: 1,
      },
    ]);
    act(world, "gear");
    advance(world, 700);
    const before = text(world);
    equipItem(world, hero, spear);
    rerenderEntity(world, hero);
    step(world);
    expect(hero[EQUIPPABLE].weapon).toBe(world.getEntityId(spear));
    expect(text(world)).not.toBe(before);
    expect(text(world)).toContain("Spear");
    const sequence = getSequence(world, menu(world), "popup")!;
    const icon = resolveSprite(
      world.assertByIdAndComponents(sequence.particles["popup-content-0-1"], [
        SPRITE,
      ])[SPRITE]
    );
    expect(composeCharacterPixels(getFacingLayers(icon))).toEqual(
      composeCharacterPixels(
        getItemSprite(spear[ITEM], "display", undefined, 1).layers
      ).map((color) => color || colors.black)
    );
  });

  it.each([
    { weapon: "sword" },
    { weapon: "spear", skill: "spear" },
    { weapon: "wand", skill: "wand" },
    { offhand: "shield" },
  ] as const)("enlarges the exact pixels of %j with zero, one, and two infusions", (gear) => {
    const variants: Partial<Record<"element" | "element2", Element>>[] = [
      {}, { element: "water" }, { element: "water", element2: "earth" },
    ];
    for (const infusion of variants) {
      const item = { ...gear, ...infusion, material: "iron", amount: 1 } as const;
      const { world, hero } = setup([item]);
      const offhand = "offhand" in gear;
      if (offhand) hero.SPAWNABLE!.classKey = "rogue";
      act(world, "gear");
      advance(world, 700);
      if (offhand) for (let row = 0; row < 3; row++) act(world, "down");
      advance(world, 700);
      expect(getVerticalIndex(world, menu(world))).toBe(offhand ? 3 : 0);

      const sequence = getSequence(world, menu(world), "popup")!;
      const pixels = (row: number, column: number) => composeCharacterPixels(
        getFacingLayers(resolveSprite(world.assertByIdAndComponents(
          sequence.particles[`popup-content-${row}-${column}`], [SPRITE]
        )[SPRITE]))
      );
      const icon = getItemSprite(item, "display");
      expect(pixels(offhand ? 2 : 0, 1)).toEqual(
        composeCharacterPixels(icon.layers).map(color => color || colors.black)
      );

      const body = getClassSprite(hero.SPAWNABLE!.classKey, hero.SPAWNABLE!.hairColor);
      const portrait = offhand ? body : mergeSprites(body, icon);
      const source = composeCharacterPixels(portrait.layers);
      if (offhand) {
        composeCharacterPixels(icon.layers).forEach((color, position) => {
          if (!source[position] || source[position] === colors.black) source[position] = color;
        });
      }
      const { left, right, top, bottom } = previewBounds([portrait, icon])!;
      const column = frameWidth - 2 - Math.max(7, right - left + 1);
      const visibleBottom = Math.min(bottom, top + 2 * (frameHeight - detailsHeight - 3));
      for (let y = top; y <= visibleBottom; y += 2) {
        for (let x = left; x <= right; x++) {
          const cell = pixels((y - top) / 2, column + x - left);
          expect({
            x, y, colors: [cell[4 * characterWidth + 4], cell[12 * characterWidth + 4]],
          }).toEqual({
            x, y, colors: [
              source[y * characterWidth + x] || colors.black,
              (y < visibleBottom ? source[(y + 1) * characterWidth + x] : undefined) || colors.black,
            ],
          });
        }
      }
    }
  });

  it("uses the plain iron wand's white rim and grey handle with either number of spirits", () => {
    const wand = { weapon: "wand", material: "iron" } as const;
    const plain = composeCharacterPixels(getItemSprite(wand).layers);
    for (const element2 of [undefined, "earth"] as const) {
      const infused = composeCharacterPixels(getItemSprite({ ...wand, element: "water", element2 }).layers);
      const expected = [...plain];
      for (const x of [3, 4]) {
        expected[7 * characterWidth + x] = colors.blue;
        if (element2) expected[8 * characterWidth + x] = colors.lime;
      }
      expect(infused).toEqual(expected);
    }
  });

  it("keeps the shield's two infusions in the native Air2 template", () => {
    const shield = {
      offhand: "shield", material: "diamond",
      element: "water", element2: "earth", amount: 1,
    } as const;
    const icon = getItemSprite(shield);
    expect(projectSprite(icon).char).toBe("¬");
    const reference = composeCharacterPixels(woodShieldAir2.layers);
    const matchingShield = getItemSprite({
      offhand: "shield", material: "wood", element: "air", element2: "air",
    });
    expect(composeCharacterPixels(matchingShield.layers).map(pixel => pixel || colors.black))
      .toEqual(reference.map(pixel => pixel || colors.black));
    const single = getItemSprite({ ...shield, element2: undefined });
    const singlePixels = composeCharacterPixels(single.layers);
    const addedPixels = composeCharacterPixels(icon.layers).flatMap((color, index) =>
      (color ?? colors.black) === (singlePixels[index] ?? colors.black)
        ? []
        : [{ index, color }]
    );
    expect(addedPixels).toEqual([
      { index: 8 * characterWidth, color: colors.lime },
      { index: 8 * characterWidth + 1, color: colors.lime },
    ]);
  });

  it.each([
    [waveSpellWoodAir2, { spell: "wave" }, [[1, 7], [2, 7], [5, 7], [6, 7]]],
    [woodRingAir2, { accessory: "ring" }, [[2, 3], [5, 3], [1, 4], [2, 4], [5, 4], [6, 4]]],
    [woodAmuletAir2, { accessory: "amulet" }, [[0, 9], [1, 9], [5, 9], [6, 9]]],
  ] as const)("uses the $name Air2 outline and keeps the first element pixels", (reference, kind, added) => {
    const item = { ...kind, material: "diamond", element: "fire" } as const;
    const single = composeCharacterPixels(getItemSprite(item).layers);
    const dual = composeCharacterPixels(getItemSprite({ ...item, element2: "earth" }).layers);
    const changed = dual.flatMap((color, index) =>
      (color ?? colors.black) === (single[index] ?? colors.black)
        ? []
        : [{ index, color }]
    );
    expect(changed).toEqual(added.map(([x, y]) => ({
      index: y * characterWidth + x,
      color: colors.lime,
    })));
    const outline = (pixels: ReturnType<typeof composeCharacterPixels>) =>
      pixels.map(pixel => !!pixel && pixel !== colors.black);
    expect(outline(dual)).toEqual(outline(composeCharacterPixels(reference.layers)));
  });

  it("renders the two-element Dash, Beam and Trap marks in their own colors", () => {
    const infusion = { material: "diamond", element: "fire" } as const;
    const singleDash = composeCharacterPixels(getItemSprite({ spell: "dash", ...infusion }).layers);
    const dualDash = composeCharacterPixels(getItemSprite({
      spell: "dash", ...infusion, element2: "earth",
    }).layers);
    const dashLine = 7 * characterWidth;
    expect(singleDash.slice(dashLine, dashLine + 7)).toEqual(Array(7).fill(colors.aqua));
    expect(dualDash.slice(dashLine, dashLine + 7)).toEqual(Array(7).fill(colors.aqua));
    expect(dualDash[5 * characterWidth]).toBe(colors.red);
    expect(dualDash[3 * characterWidth + 1]).toBe(colors.lime);

    const singleBeam = composeCharacterPixels(getItemSprite({ spell: "beam", ...infusion }).layers);
    const dualBeam = composeCharacterPixels(getItemSprite({
      spell: "beam", ...infusion, element2: "earth",
    }).layers);
    const beamRing = [[3, 6], [4, 6], [2, 7], [5, 7], [2, 8], [5, 8], [3, 9], [4, 9]];
    const changes = dualBeam.flatMap((color, index) => color === singleBeam[index] ? [] : [{ index, color }]);
    expect(changes).toEqual(beamRing.map(([x, y]) => ({
      index: y * characterWidth + x,
      color: colors.lime,
    })));
    expect(singleBeam[7 * characterWidth + 3]).toBe(colors.red);

    const singleTrap = composeCharacterPixels(getItemSprite({ spell: "trap", ...infusion }).layers);
    const dualTrap = composeCharacterPixels(getItemSprite({
      spell: "trap", ...infusion, element2: "earth",
    }).layers);
    expect(dualTrap.map(pixel => pixel ?? colors.black)).toEqual(
      singleTrap.map((pixel, index) =>
        index === 3 * characterWidth + 3 || index === 11 * characterWidth + 3
          ? colors.lime
          : pixel ?? colors.black
      )
    );
  });

  it("does not unequip the current weapon when a different weapon is removed", () => {
    const { world, hero } = setup([
      { weapon: "sword", material: "wood", amount: 1 },
    ]);
    const current = hero[EQUIPPABLE].weapon;
    giveItems(world, hero, [{ weapon: "sword", material: "iron", amount: 1 }]);
    act(world, "gear");
    advance(world, 700);
    spendItem(world, hero, { weapon: "sword", material: "iron", amount: 1 });
    step(world);
    expect(hero[EQUIPPABLE].weapon).toBe(current);
    expect(text(world)).toContain("Sword");
  });

  it("refreshes the save title and preview when the save summaries change", () => {
    const { world } = setup();
    setSaveSummaries([summary("Old")]);
    const popup = open(world, { tabs: ["load"] });
    expect(text(world, popup)).toContain("Old");
    setSaveSummaries([{ ...summary("New"), classKey: "knight", heroLevel: 9 }]);
    step(world);
    expect(text(world, popup)).toContain("New");
    expect(text(world, popup)).not.toContain("Old");
    expect(text(world, popup)).toContain("Knight");
  });

  it("updates quest readiness when gathered items are spent", () => {
    const { world, hero } = setup([{ stackable: "apple", amount: 2 }]);
    const popup = open(world, {
      tabs: ["quest"],
      lines: [[]],
      deals: [
        {
          item: { stackable: "coin", amount: 1 },
          stock: 1,
          prices: [{ stackable: "apple", amount: 2 }],
        },
      ],
    });
    expect(button(world, popup)).toContainEqual(
      expect.objectContaining({ color: colors.lime })
    );
    spendItem(world, hero, { stackable: "apple", amount: 1 });
    step(world);
    expect(button(world, popup)).not.toContainEqual(
      expect.objectContaining({ color: colors.lime })
    );
    act(world, "right");
    expect(hero[INVENTORY].items).toHaveLength(1);
  });

  it("reuses button particles across refreshes and removes them on close", () => {
    const { world, hero } = setup([{ stackable: "coin", amount: 99 }]);
    const popup = open(world, {
      tabs: ["buy"],
      deals: [getTraderDeal({ stackable: "apple" })],
    });
    const sequence = getSequence(world, popup, "popup")!;
    const buttons = Object.entries(sequence.particles)
      .filter(([name]) => name.startsWith("popup-next-"))
      .map(([, id]) => id);
    for (let refresh = 0; refresh < 3; refresh += 1) {
      rerenderEntity(world, hero);
      step(world);
    }
    expect(
      Object.entries(sequence.particles)
        .filter(([name]) => name.startsWith("popup-next-"))
        .map(([, id]) => id)
    ).toEqual(buttons);
    act(world, "close");
    advance(world, 1000);
    expect(buttons.map((id) => world.getEntityById(id))).toEqual(
      buttons.map(() => undefined)
    );
  });
});

describe("dialog transaction results", () => {
  it("shows sold-out stock and denies a second purchase", () => {
    const { world, hero } = setup([{ stackable: "coin", amount: 99 }]);
    const popup = open(world, {
      tabs: ["buy"],
      deals: [getTraderDeal({ stackable: "apple" }, 1)],
    });
    act(world, "right");
    expect(text(world, popup)).toContain("Out of stock");
    expect(button(world, popup)).not.toContainEqual(
      expect.objectContaining({ color: colors.lime })
    );
    const funds = hero[INVENTORY].items.map((id) => ({
      ...world.assertByIdAndComponents(id, [ITEM])[ITEM],
    }));
    act(world, "right");
    expect(
      hero[INVENTORY].items.map(
        (id) => world.assertByIdAndComponents(id, [ITEM])[ITEM]
      )
    ).toEqual(funds);
  });

  it("refreshes the crafting inputs after making an item", () => {
    const { world } = setup([{ stackable: "leaf", amount: 9 }]);
    const popup = open(world, {
      tabs: ["craft"],
      ingredients: craftingIngredients,
    });
    act(world, "right");
    expect(text(world, popup)).toContain("6/3");
  });

  it("refreshes a viewed brewing option when an ingredient runs out", () => {
    const world = createAreaWorld("\n|       |\n|  ♀K   |\n|       |\n", {
      legend: { K: "kettle" },
    });
    const hero = getShopper(world);
    const recipe = brewingRecipes[0];
    giveItems(world, hero, recipe.options[0]);
    const popup = openStation(world);
    act(world, "right");
    act(world, "right");
    expect(button(world, popup)).toContainEqual(
      expect.objectContaining({ color: colors.lime })
    );
    spendItem(world, hero, recipe.options[0][0]);
    step(world);
    expect(button(world, popup)).not.toContainEqual(
      expect.objectContaining({ color: colors.lime })
    );
    expect(() => act(world, "right")).not.toThrow();
  });

  it("refreshes construction costs when materials are spent", () => {
    const { world, hero } = setup([
      { weapon: "sword", material: "wood", amount: 1 },
      { tool: "hammer", material: "iron", amount: 1 },
      { stackable: "stick", amount: 9 },
    ]);
    act(world, "skill");
    advance(world, 700);
    selectRow(world, menu(world), 1);
    expect(text(world)).toContain("9/3");
    spendItem(world, hero, { stackable: "stick", amount: 8 });
    step(world);
    expect(text(world)).toContain("1/3");
    expect(button(world)).not.toContainEqual(
      expect.objectContaining({ color: colors.lime })
    );
  });

  it("bounds the quick-item picker when an item loses both Use and Drop rows", () => {
    const { world, hero } = setup([
      { stackable: "apple", amount: 1 },
      { stackable: "shroom", amount: 1 },
    ]);
    const popup = open(world, { tabs: ["use"], selections: [[0, 1]] });
    setVerticalIndex(world, popup, 3);
    step(world);
    expect(text(world, popup, 3)).toMatch(/Shroom.*DROP/);
    spendItem(world, hero, { stackable: "shroom", amount: 1 });
    step(world);
    expect(getVerticalIndex(world, popup)).toBe(1);
    expect(text(world, popup, 1)).toMatch(/Apple.*DROP/);
    expect(text(world, popup)).not.toContain("Shroom");
  });
});

it("restores the frame when details disappear without changing the number of rows", () => {
  const { world } = setup();
  const popup = open(world, { tabs: ["inspect"] });
  const sequence = getSequence(world, popup, "popup")!;
  const side = world.assertByIdAndComponents(
    sequence.particles["popup-right-1"],
    [SPRITE, "ORIENTABLE"]
  );
  const original = resolveSprite(side[SPRITE]);
  const content = Array.from({ length: frameHeight - 2 }, () =>
    createText("Item")
  );
  renderPopup(world, popup, sequence, "view-2", () => ({
    content: content,
    selection: "selected",
    details: [createText("Details")],
  }));
  expect(sequence.args.scrollMax).toBeGreaterThan(0);
  renderPopup(world, popup, sequence, "view-3", () => ({ content: content }));
  expect(sequence.args.scrollMax).toBeUndefined();
  expect(side[SPRITE].id).toBe(original.id);
  expect(side.ORIENTABLE.facing).toBe("right");
});

it("returns to quest requirements if delivered items disappear while choosing a reward", () => {
  const { world, hero } = setup([{ stackable: "apple", amount: 2 }]);
  const popup = open(world, {
    tabs: ["quest"],
    lines: [[]],
    deals: [
      {
        item: { stackable: "coin", amount: 1 },
        stock: 1,
        prices: [{ stackable: "apple", amount: 2 }],
      },
    ],
    choices: [
      { stackable: "arrow", amount: 1 },
      { stackable: "charge", amount: 1 },
    ],
  });
  act(world, "right");
  act(world, "down");
  expect(getTabSelections(world, popup)).toHaveLength(1);
  spendItem(world, hero, { stackable: "apple", amount: 1 });
  step(world);
  expect(getTabSelections(world, popup)).toEqual([]);
  expect(text(world, popup)).toContain("Gather");
  expect(button(world, popup)).not.toContainEqual(
    expect.objectContaining({ color: colors.lime })
  );
});
