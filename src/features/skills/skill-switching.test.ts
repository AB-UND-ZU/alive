import { ACTIONABLE } from "../../engine/components/actionable";
import { CONDITIONABLE } from "../../engine/components/conditionable";
import { EQUIPPABLE } from "../../engine/components/equippable";
import { assignQuickItem, getQuickSlot, isInTab } from "../../engine/systems/popup";
import { equipItem, unequipItem } from "../../engine/systems/collect";
import { removeFromInventory } from "../../engine/systems/trigger";
import { getSegments } from "../../renderers/interface/segments";
import { pressQuickKey } from "../items/helpers";
import { playedSounds, resetPlayedSounds } from "../../testing/env";
import {
  act,
  countItems,
  face,
  getMessages,
  GivenItem,
  giveItems,
  holdMove,
  step,
  advanceUntil,
} from "../../testing/harness";
import { equipFromMenu, getProjectiles, getUnit, setupHero } from "./helpers";

const area = `
|♀       |
`;

const bowAndAxe: GivenItem[] = [
  { skill: "bow", material: "wood", amount: 1 },
  { stackable: "arrow", amount: 3 },
  { tool: "axe", material: "wood", amount: 1 },
];

describe("switching between skill and tool", () => {
  it("keeps the skill active and asks to swap when picking up a tool", () => {
    const { world, hero } = setupHero(area, bowAndAxe);

    expect(hero[EQUIPPABLE].skill).toBeDefined();
    expect(hero[EQUIPPABLE].tool).toBeUndefined();
    expect(hero[ACTIONABLE].toolEquipped).toBe(false);
    expect(getMessages(world, hero)).toContainEqual(
      expect.stringContaining("Swap with")
    );
  });

  it("uses the skill while the tool is stowed", () => {
    const { world, hero } = setupHero(area, bowAndAxe);
    face(world, "right");

    act(world, "skill");

    expect(getProjectiles(world)).toHaveLength(1);
    expect(countItems(world, hero, { stackable: "arrow" })).toBe(2);
    expect(hero[CONDITIONABLE].axe).toBeUndefined();
  });

  it("uses the tool after equipping it from the equip menu", () => {
    const { world, hero } = setupHero(area, bowAndAxe);

    equipFromMenu(world, 1);
    expect(hero[EQUIPPABLE].tool).toBeDefined();
    expect(hero[ACTIONABLE].toolEquipped).toBe(true);

    face(world, "right");
    act(world, "skill");

    expect(hero[CONDITIONABLE].axe).toBeDefined();
    expect(getProjectiles(world)).toHaveLength(0);
    expect(countItems(world, hero, { stackable: "arrow" })).toBe(3);
  });

  it("uses the skill again after switching back in the equip menu", () => {
    const { world, hero } = setupHero(area, bowAndAxe);
    equipFromMenu(world, 1);

    equipFromMenu(world, 0);
    expect(hero[ACTIONABLE].toolEquipped).toBe(false);

    face(world, "right");
    act(world, "skill");

    expect(getProjectiles(world)).toHaveLength(1);
    expect(hero[CONDITIONABLE].axe).toBeUndefined();
  });

  it("uses a tool when no skill is equipped", () => {
    const { world, hero } = setupHero(area, [
      { tool: "axe", material: "wood", amount: 1 },
    ]);
    hero[ACTIONABLE].toolEquipped = false;

    act(world, "skill");

    expect(hero[ACTIONABLE].toolEquipped).toBe(true);
    expect(hero[CONDITIONABLE].axe).toBeDefined();
    expect(playedSounds).not.toContain("deny");
  });

  it.each(["spear", "wand"] as const)("keeps the %s usable for melee with a tool selected", weapon => {
    const range = "|♀A      |";
    const { world, hero } = setupHero(range, [], { legend: { A: "dummy" } });
    const target = getUnit(world, range, "A");
    const ranged = { weapon, skill: weapon, material: "iron" } as const;
    const axe = { tool: "axe", material: "wood" } as const;
    giveItems(world, hero, [{ ...ranged, amount: 1 }, { ...axe, amount: 1 }]);
    assignQuickItem(world, hero, ranged, 1);
    assignQuickItem(world, hero, axe, 2);

    pressQuickKey(world, 2);
    expect(getQuickSlot(world, hero, 1).equipped).toBe(true);
    expect(getQuickSlot(world, hero, 1).available).toBeDefined();
    expect(getQuickSlot(world, hero, 2).equipped).toBe(true);
    holdMove(world, ["right"]);
    advanceUntil(world, () => target.STATS.hp < target.STATS.maxHp);
    holdMove(world, []);
    resetPlayedSounds();
    pressQuickKey(world, 1);
    expect(playedSounds).not.toContain("deny");
    expect(hero[ACTIONABLE].toolEquipped).toBe(false);
    expect(getQuickSlot(world, hero, 1).selected).toBe(true);
    expect(getQuickSlot(world, hero, 2).equipped).toBe(false);
  });

  it.each(["spear", "wand"] as const)("returns to the tool when a sword replaces the %s", weapon => {
    const { world, hero } = setupHero(area);
    const sword = { weapon: "sword", material: "wood" } as const;
    const axe = { tool: "axe", material: "wood" } as const;
    const ranged = { weapon, skill: weapon, material: "iron" } as const;
    giveItems(world, hero, [sword, axe, ranged].map(item => ({ ...item, amount: 1 })));
    assignQuickItem(world, hero, sword, 1);
    assignQuickItem(world, hero, axe, 2);
    assignQuickItem(world, hero, ranged, 3);
    pressQuickKey(world, 3);
    expect(getQuickSlot(world, hero, 2).equipped).toBe(false);
    pressQuickKey(world, 1);
    expect(getQuickSlot(world, hero, 1).equipped).toBe(true);
    expect(getQuickSlot(world, hero, 2).equipped).toBe(true);
    expect(getQuickSlot(world, hero, 2).selected).toBe(true);
    expect(getQuickSlot(world, hero, 3).equipped).toBe(false);
    act(world, "skill");
    expect(hero[CONDITIONABLE].axe).toBeDefined();
  });

  it("opens Build on the first press when a hammer regains the action button", () => {
    const { world, hero } = setupHero(area);
    const hammer = { tool: "hammer", material: "wood" } as const;
    const wand = { weapon: "wand", skill: "wand", material: "wood" } as const;
    const sword = { weapon: "sword", material: "iron" } as const;
    giveItems(world, hero, [hammer, wand, sword].map(item => ({ ...item, amount: 1 })));
    assignQuickItem(world, hero, wand, 1);
    assignQuickItem(world, hero, sword, 2);
    pressQuickKey(world, 1);
    pressQuickKey(world, 2);
    act(world, "skill");
    expect(isInTab(world, hero, "build")).toBe(true);
  });

  it.each([unequipItem, removeFromInventory])("falls back to the bow after removing the active tool (%#)", remove => {
    const { world, hero } = setupHero(area, bowAndAxe);
    equipFromMenu(world, 1);
    const axe = world.assertByIdAndComponents(hero[EQUIPPABLE].tool, ["ITEM"]);
    remove(world, hero, axe);
    assignQuickItem(world, hero, { skill: "bow", material: "wood" }, 1);
    expect(getQuickSlot(world, hero, 1).equipped).toBe(true);
    face(world, "right");
    act(world, "skill");
    expect(getProjectiles(world)).toHaveLength(1);
  });

  it.each(["axe", "pickaxe", "hook"] as const)("can reselect a spear while the %s is drawn", tool => {
    const { world, hero } = setupHero(area);
    const spear = { weapon: "spear", skill: "spear", material: "iron" } as const;
    const gear = { tool, material: "wood" } as const;
    giveItems(world, hero, [
      { ...spear, amount: 1 },
      { ...gear, amount: 1 },
      { offhand: "shield", material: "iron", amount: 1 },
      { stackable: "worm", amount: 1 },
    ]);
    assignQuickItem(world, hero, spear, 1);
    assignQuickItem(world, hero, gear, 2);
    const hands = [hero[EQUIPPABLE].weapon, hero[EQUIPPABLE].offhand];
    const visible = () => getSegments(world, hero, { isTransparent: false, receiveShadow: false })
      .map(segment => segment.id).filter(id => hands.includes(id));
    pressQuickKey(world, 2);
    act(world, "skill");
    step(world, 5);
    expect(hero[CONDITIONABLE][tool]).toBeDefined();
    expect(visible()).toEqual([]);
    expect(getQuickSlot(world, hero, 1).amount).toBe(1);
    resetPlayedSounds();
    pressQuickKey(world, 1);
    expect(playedSounds).not.toContain("deny");
    expect(hero[ACTIONABLE].toolEquipped).toBe(false);
    expect(hero[CONDITIONABLE][tool]).toBeUndefined();
    expect(visible()).toEqual(expect.arrayContaining(hands));
    expect(countItems(world, hero, { stackable: "worm" })).toBe(1);
  });

  it("recognizes the equipped copy of identical items", () => {
    const { world, hero } = setupHero(area);
    const sword = { weapon: "sword", material: "wood", amount: 1 } as const;
    const [, second] = giveItems(world, hero, [sword, sword]);
    assignQuickItem(world, hero, sword, 1);
    equipItem(world, hero, second);
    expect(getQuickSlot(world, hero, 1).equipped).toBe(true);
    pressQuickKey(world, 1);
    expect(hero[EQUIPPABLE].weapon).toBeUndefined();
  });

  it("ends a loaded zap when switching to a tool", () => {
    const { world, hero } = setupHero(area, [
      { skill: "zap", material: "wood", amount: 1 },
      { stackable: "charge", amount: 1 },
      { tool: "axe", material: "wood", amount: 1 },
    ]);
    act(world, "skill");
    expect(hero[CONDITIONABLE].zap).toBeDefined();

    equipFromMenu(world, 1);

    expect(hero[CONDITIONABLE].zap).toBeUndefined();
  });
});
