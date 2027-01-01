import { writing } from "../changes";
import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import type { Popup, QuestId } from "../components/popup";
import type { UnitKey } from "../../game/balancing/units";
import { checkUnlocks } from "../../game/unlocks";
import { rerenderEntity } from "./renderer";

// A story runs once to build its offers and change the world. Earlier offers
// stay on the giver so a player can arrive after the story has finished.
export const hasPendingPopup = (entity?: TypedEntity) => {
  const popup = entity?.POPUP;
  return !!popup && (!popup.questId || popup.previousQuests?.at(-1)?.questId !== popup.questId);
};

const prerequisites: Partial<Record<QuestId, QuestId>> = {
  earthDruid: "compass",
  earthSmith: "plants",
  fireGateGuard: "oak",
};

export const playerPopup = (popup: Popup, player: TypedEntity): Popup | undefined => {
  if (!popup.previousQuests && !popup.questId) return popup;
  const completed = player.PLAYER?.completedQuests;
  const previous = popup.previousQuests?.find(offer => !completed?.[offer.questId]);
  const id = previous?.questId ?? popup.questId;
  if (!id) return popup;
  const required = prerequisites[id];
  if (completed?.[id] || (required && !completed?.[required]) ||
      (id === "haven" && completed?.fireGateGuard)) return;
  if (!previous) return popup;
  return {
    ...popup, ...previous, tabs: ["quest"],
    horizontalIndex: 0, selections: [[]], verticalIndezes: [0],
  };
};

export const claimQuest = (world: World, player: TypedEntity, view: Popup) => {
  if (!world.metadata.warpPlayer || !view.questId) return true;
  const source = world.getEntityById(view.source);
  const popup = source?.POPUP;
  if (!player.PLAYER || !popup || !view.active || view.owner !== world.getEntityId(player) ||
      playerPopup(popup, player)?.questId !== view.questId) return false;

  writing((writing(player.PLAYER).completedQuests ||= {}))[view.questId] = true;
  if (popup.questId === view.questId && hasPendingPopup(source)) {
    const { questId, lines, builds, deals, targets, focuses, choices, revision } = popup;
    writing(popup);
    writing((popup.previousQuests ||= [])).push({
      questId, lines, builds, deals, targets, focuses, choices, revision,
    });
  }
  return true;
};

export const recordDefeat = (world: World, unit: UnitKey, attacker?: number) => {
  const hosted = world.metadata.warpPlayer;
  if (hosted && (unit === "ilexElite" || unit === "oakBoss" || unit === "wormBoss" ||
      unit === "giantBoss" || unit === "tutorialBoss" || unit === "chestBoss" ||
      unit === "fireNomad")) {
    writing((writing(world.metadata.gameEntity.LEVEL).defeatedBosses ||= {}))[unit] = true;
  }
  const player = hosted
    ? world.getEntityByIdAndComponents(attacker, ["PLAYER"])
    : world.getEntity(["PLAYER"]);
  if (!player) return;
  const defeats = player.PLAYER.defeatedUnits;
  writing(defeats)[unit] = (defeats[unit] || 0) + 1;
  writing(player.PLAYER).kills++;
  if (hosted && (unit === "tutorialBoss" || unit === "chestBoss" || unit === "fireNomad"))
    checkUnlocks(world, undefined, player);
  rerenderEntity(world, player);
};
