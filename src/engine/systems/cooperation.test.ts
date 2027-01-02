import { addNpc, claimQuest as interactAndClaim } from "../../features/story/helpers";
import { setupTown, spot } from "../../features/story/town";
import { createCombatWorld, getUnit, attackUntil } from "../../features/combat/helpers";
import { createChest } from "../../bindings/creation";
import { addCell } from "../../features/world/helpers";
import { collectItem, getLootable } from "./collect";
import { dropEntity } from "./drop";
import { startWorkshopQuest, waterWorkshops } from "../../game/levels/island/quests";
import { advance, advanceUntil, countItems, giveItems, step } from "../../testing/harness";
import type { QuestId } from "../components/popup";
import type { TypedEntity } from "../entities";
import { createSnapshot, restoreSnapshot } from "../snapshot";
import { playerPopup, recordDefeat } from "./cooperation";
import { createHero } from "./fate";
import { registerEntity } from "./map";
import { closePopup, isQuestCompleted, openPopup } from "./popup";
import { applyPopupTarget, popupInput } from "./popupInput";
import { requestAction } from "../playerInput";
import { completeQuest } from "./trigger";

const setup = () => {
  const town = setupTown();
  const { world, hero } = town;
  world.metadata.warpPlayer = () => {};
  const join = () => {
    const player = createHero(world, hero);
    registerEntity(world, player);
    return player;
  };
  const second = join();
  const read = (actor: typeof hero, npc: TypedEntity, id: QuestId) => {
    expect(openPopup(world, actor, npc, true)).not.toBe(false);
    const view = world.assertByIdAndComponents(actor.PLAYER.popup, ["POPUP", "POSITION"]);
    expect(view.POPUP.questId).toBe(id);
    return view;
  };
  const claim = (actor: typeof hero, npc: TypedEntity, id: QuestId, choice = 0) => {
    const view = read(actor, npc, id);
    giveItems(world, actor, view.POPUP.deals.flatMap(deal => deal.prices));
    expect(isQuestCompleted(world, actor, view)).toBe(true);
    view.POPUP.selections[0] = [0, choice];
    completeQuest(world, actor, view);
    expect(actor.PLAYER.completedQuests?.[id]).toBe(true);
    closePopup(world, actor, view);
    step(world, 6);
  };
  return { ...town, second, read, claim, join };
};

it("keeps a simultaneous reader on their offer through another player's turn-in", () => {
  const { world, hero, second, chief, read, claim } = setup();
  const other = read(second, chief, "compass");
  claim(hero, chief, "compass");
  expect(other.POPUP.questId).toBe("compass");
  expect(other.POPUP.deals[0].stock).toBe(1);
  expect(second.STATS.xp).toBe(0);
  expect(countItems(world, second, { accessory: "compass" })).toBe(0);
  expect(playerPopup(chief.POPUP, hero)?.questId).toBe("wood");
  expect(playerPopup(chief.POPUP, second)?.questId).toBe("compass");
  const projected = (actor: typeof hero) => {
    const id = world.getEntityId(chief);
    return createSnapshot(world, { viewer: world.getEntityId(actor), entities: new Set([id]) })
      .entities.find(([key]) => key === id)?.[1].POPUP;
  };
  expect(projected(hero)).toMatchObject({ questId: "wood" });
  expect(projected(second)).toMatchObject({ questId: "compass" });
  expect(projected(second)).not.toHaveProperty("previousQuests");
  other.POPUP.selections[0] = [0, 0];
  completeQuest(world, second, other);
  completeQuest(world, second, other);
  expect(second.STATS.xp).toBe(3);
  expect(countItems(world, second, { accessory: "compass" })).toBe(1);
  closePopup(world, second, other);
  const empty = read(second, chief, "wood");
  empty.POPUP.selections[0] = [0, 1];
  completeQuest(world, second, empty);
  expect(second.PLAYER.completedQuests?.wood).toBeUndefined();
  closePopup(world, second, empty);
  const choices = chief.POPUP.choices;
  claim(hero, chief, "wood", 0);
  claim(second, chief, "wood", 1);
  for (const [index, actor] of [hero, second].entries()) {
    expect(countItems(world, actor, { tool: choices[index].tool })).toBe(1);
    expect(countItems(world, actor, { stackable: "resource", material: "wood" })).toBe(0);
  }
});

it("handles the native quest confirmation and a restart without gifting the other player XP", () => {
  const { world, hero, second, chief } = setup();
  second.PLAYER.connected = false;
  interactAndClaim(world);
  expect(hero.PLAYER.completedQuests?.compass).toBe(true);
  const restored = restoreSnapshot(createSnapshot(world));
  const source = restored.assertByIdAndComponents(world.getEntityId(chief), ["POPUP"]);
  for (const actor of [hero, second]) {
    const player = restored.assertByIdAndComponents(world.getEntityId(actor), ["PLAYER", "STATS"]);
    expect(playerPopup(source.POPUP, player)?.questId).toBe(actor === hero ? "wood" : "compass");
    expect(player.STATS.xp).toBe(actor === hero ? 3 : 0);
  }
});

it("keeps the full Earth story, side quests and guard available after the first delivery", () => {
  const { world, hero, second, chief, druid, smith, claim, read, join } = setup();
  const guard = addNpc(world, "fireGateGuard", spot("T"), "fireGateGuardNpc");
  for (const boss of ["ilexElite", "oakBoss"] as const)
    recordDefeat(world, boss, world.getEntityId(hero));
  const finishStory = (actor: typeof hero) => {
    claim(actor, chief, "compass");
    claim(actor, druid, "earthDruid");
    claim(actor, chief, "wood");
    claim(actor, chief, "plants");
    claim(actor, smith, "earthSmith");
    claim(actor, chief, "ilex");
    claim(actor, chief, "oak");
    expect(playerPopup(chief.POPUP, actor)?.questId).toBe("haven");
    expect(countItems(world, actor, { stackable: "letter" })).toBe(1);
    const view = read(actor, guard, "fireGateGuard");
    view.POPUP.selections[0] = [0, 0];
    completeQuest(world, actor, view);
    closePopup(world, actor, view);
    step(world, 6);
    expect(countItems(world, actor, { stackable: "letter" })).toBe(0);
    expect(playerPopup(chief.POPUP, actor)).toBeUndefined();
    expect(openPopup(world, actor, guard)).toBe(false);
  };
  finishStory(hero);
  for (const npc of [druid, smith, guard])
    expect(openPopup(world, second, npc)).toBe(false);
  finishStory(second);
  expect(second.PLAYER.kills).toBe(0);
  expect(playerPopup(chief.POPUP, join())?.questId).toBe("compass");
});

it("keeps ordinary kills personal and lets each player turn in the Fire requests", () => {
  const { world, hero, second, claim } = setup();
  const chief = addNpc(world, "fireChief", spot("T"), "fireChiefNpc");
  const smith = addNpc(world, "fireSmith", spot("D"), "fireSmithNpc");
  const druid = addNpc(world, "fireDruid", spot("S"), "fireDruidNpc");
  step(world, 6);
  const target = smith.POPUP.targets[0];
  recordDefeat(world, "wormBoss", world.getEntityId(hero));
  for (const actor of [hero, second]) {
    expect(isQuestCompleted(world, actor, smith)).toBe(false);
    for (let i = 0; i < target.amount; i++)
      recordDefeat(world, target.unit, world.getEntityId(actor));
    claim(actor, smith, "fireSmith");
    claim(actor, druid, "fireDruid");
    claim(actor, chief, "golem");
    claim(actor, chief, "nomad");
    claim(actor, chief, "worm");
    claim(actor, chief, "boat");
    expect(openPopup(world, actor, chief)).toBe(false);
  }
});

it("keeps Water Town payments and rewards separate after the giant dies", () => {
  const { world, hero, second, claim } = setup();
  const chief = addNpc(world, "waterChief", spot("T"), "waterChiefNpc");
  step(world, 6);
  for (const actor of [hero, second]) {
    claim(actor, chief, "welcome");
    expect(isQuestCompleted(world, actor, chief)).toBe(false);
    claim(actor, chief, "books");
    expect(countItems(world, actor, { stackable: "book" })).toBe(0);
    claim(actor, chief, "walls");
    if (actor === hero) recordDefeat(world, "giantBoss", world.getEntityId(hero));
    claim(actor, chief, "giant");
    expect(openPopup(world, actor, chief)).toBe(false);
  }
});

it.each(["waterTrader", "waterDruid", "waterSmith"] as const)(
  "lets each player claim the existing %s building once", (type) => {
    const { world, hero, second, claim } = setup();
    const npc = addNpc(world, type, spot("T"));
    const station = { x: 6, y: 1 };
    startWorkshopQuest(world, npc, type, station);
    expect(isQuestCompleted(world, hero, npc)).toBe(false);
    addCell(world, station, waterWorkshops[type].cell);
    for (const actor of [hero, second]) {
      claim(actor, npc, type);
      expect(actor.STATS.xp).toBe(3);
      expect(playerPopup(npc.POPUP, actor)?.tabs).toEqual(
        type === "waterTrader" ? ["buy", "sell"] : undefined
      );
    }
  }
);

it("leaves a finite camp book collectible once per player, including a late arrival", () => {
  const { world, hero, second, join } = setup();
  const point = { x: 6, y: 1 };
  const chest = createChest(world, "goldChest", point, [{ stackable: "book", amount: 1 }]);
  registerEntity(world, chest);
  const [drop] = dropEntity(world, chest, point, true)!;
  advance(world, 1000);
  const id = world.getEntityId(drop);
  const visible = (player: typeof hero) =>
    createSnapshot(world, { viewer: world.getEntityId(player), entities: new Set([id]) })
      .entities.some(([key]) => key === id);
  expect(visible(hero)).toBe(true);
  expect(collectItem(world, hero, drop)).toBe(true);
  expect(countItems(world, hero, { stackable: "book" })).toBe(1);
  expect(visible(hero)).toBe(false);
  expect(visible(second)).toBe(true);
  expect(getLootable(world, drop.POSITION, hero)).toBeUndefined();
  expect(getLootable(world, drop.POSITION, second)).toBe(drop);
  const late = join();
  for (const actor of [second, late]) expect(collectItem(world, actor, drop)).toBe(true);
  advance(world, 1000);
  for (const actor of [hero, second, late]) {
    expect(collectItem(world, actor, drop)).toBe(false);
    expect(countItems(world, actor, { stackable: "book" })).toBe(1);
  }
});

it("credits a slain gold prism only to its attacker after decay", () => {
  const area = "|         |\n| ♀U      |\n|         |";
  const { world, hero } = createCombatWorld(area, { U: "goldPrism" });
  const target = getUnit(world, area, "U");
  world.metadata.warpPlayer = () => {};
  const second = createHero(world, hero);
  registerEntity(world, second);
  giveItems(world, hero, [{ weapon: "sword", material: "diamond", amount: 1 }]);
  attackUntil(world, "right", () => target.STATS.hp <= 0);
  advanceUntil(world, () => hero.PLAYER.defeatedUnits.goldPrism === 1);
  expect(second.PLAYER.defeatedUnits.goldPrism).toBeUndefined();
  expect(second.PLAYER.kills).toBe(0);
});

it.each([true, false])("accepts the second player's compass after Ilex (already reading %s)", (reading) => {
  const { world, hero, second, chief, claim, read } = setup();
  const open = () => {
    read(second, chief, "compass");
    step(world, 10);
    return popupInput(world, second, { kind: "right" })!;
  };
  const pending = reading && open();
  claim(hero, chief, "compass");
  claim(hero, chief, "wood");
  claim(hero, chief, "plants");
  recordDefeat(world, "ilexElite", world.getEntityId(hero));
  claim(hero, chief, "ilex");
  const action = pending || open();
  expect(action.target!.revision).not.toBe(chief.POPUP.revision);
  expect(applyPopupTarget(world, second, action)).toBe(true);
  requestAction(world, second, action);
  step(world, 12);
  expect(countItems(world, second, { accessory: "compass" })).toBe(1);
  expect(playerPopup(chief.POPUP, second)?.questId).toBe("wood");
  expect(playerPopup(chief.POPUP, hero)?.questId).toBe("oak");
  expect(applyPopupTarget(world, second, action)).toBe(false);
  const dismiss = popupInput(world, second, { kind: "left" })!;
  expect(applyPopupTarget(world, second, dismiss)).toBe(true);
  requestAction(world, second, dismiss);
  step(world, 12);
  expect(second.PLAYER.popup).toBeUndefined();
  read(second, chief, "wood");
});
