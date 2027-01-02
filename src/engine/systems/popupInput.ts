import { writing } from "../changes";
import { signedDistance } from "../../game/math/std";
import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import type { InputAction, PopupTarget } from "../network/input";
import { POPUP } from "../components/popup";
import { getInteraction, getLocalPlayer, getPlayerInterface } from "../players";
import { slots } from "../components/equippable";
import { playerPopup } from "./cooperation";
import { updateActions } from "./action";
import { isPlantable } from "./harvest";
import { updateMovementInterval, getHasteInterval, popupHaste } from "./movement";
import { rerenderEntity } from "./renderer";
import {
  canForge, isQuestCompleted, pushTabSelection, popTabSelection, setVerticalIndex,
  canOpenMap, clearChat, gearSlots, getPopupLength, getQuickOptions, getQuickSlot, quickMenuAction,
  getTab, isChatInput, getTabSelections, getVerticalIndex, navigatePopup, navigateQuickMenu, pickAppearance, updatePopupSelection,
} from "./popup";
import { getMotion } from "../motion";
import { getSequence } from "./sequence";
import { presentationTabs } from "../presentation";
import { displayedClasses, hairColors } from "../../game/assets/pixels";
import { hasUnlock } from "../../game/unlocks";

type View = TypedEntity<"POPUP">;

const quickItem = (world: World, hero: TypedEntity, index: number) => {
  const owned = getQuickSlot(world, hero, index).available;
  return owned ? world.getEntityId(owned) : 0;
};

// Rows that refer to possessions must still identify the same entities at
// commit. A recipe's earlier choices are part of the target as well.
const selection = (world: World, hero: TypedEntity, view: View, tab: number, row: number, draft?: number[]) => {
  const popup = view.POPUP;
  const name = popup.tabs[tab];
  if (name === "warp" && popup.tabs.includes("class"))
    return { path: (["class", "style"] as const).map(key =>
      popup.selections[popup.tabs.indexOf(key)][0] ?? 0), items: [] };
  const path = name === "chat" || name === "server" ? [] : draft ?? popup.selections[tab] ?? [];
  const inventory = hero.INVENTORY?.items || [];
  const items: number[] = [];
  if (name === "forge") {
    for (const index of path.slice(0, 2)) items.push(inventory[index] || 0);
    if (path.length < 2) items.push(inventory[row] || 0);
  } else if (name === "sell") items.push(inventory[row] || 0);
  else if (name === "gear") items.push(hero.EQUIPPABLE?.[gearSlots[row]] || 0);
  else if (name === "use" && path.length === 2) {
    const option = getQuickOptions(world, hero)[row];
    if (option) items.push(world.getEntityId(option.item), Number(option.drop));
  } else if (name === "inspect" || name === "equip" || name === "plant") {
    items.push(inventory.filter(id => {
      const item = world.assertByIdAndComponents(id, ["ITEM"]).ITEM;
      return name === "plant" ? isPlantable(world, item) :
        slots.some(slot => item[slot]) === (name === "equip");
    })[row] || 0);
  }
  return { path: [...path], items };
};

export const popupTarget = (world: World, hero: TypedEntity, view: View): PopupTarget => {
  const tab = view.POPUP.horizontalIndex;
  const row = getTab(world, view) === "chat" ? 0 : getVerticalIndex(world, view);
  const hammer = world.metadata.localPlayerId !== undefined && view.FORGABLE?.lastAction === "swing" &&
    world.getEntityById(getSequence(world, view, "popup")?.particles.hammer);
  const motion = hammer && getMotion(hammer);
  // A return stroke starts one duration after the right edge.
  const swing = motion && motion.pingPong && motion.config.duration ? {
    start: motion.startedAt - (motion.fromX < motion.x ? motion.config.duration : 0),
    hit: world.metadata.renderTime,
  } : undefined;
  return {
    ...(swing && { swing }),
    popup: world.getEntityId(view),
    reference: view.SEQUENCABLE?.states.popup?.reference ?? 0,
    revision: view.POPUP.sourceRevision ?? view.POPUP.revision ?? 0,
    tab, row, ...selection(world, hero, view, tab, row),
  };
};

// These paths are private until the player submits a recipe, starts the
// anvil or claims a reward. Later stages belong to the host.
const browsing = (name: string, depth: number) =>
  name === "brew" || (name === "forge" && depth <= 2) || (name === "quest" && depth <= 1);

const same = (a: number[], b: number[]) =>
  a.length === b.length && a.every((value, i) => value === b[i]);

// Validate at the native turn, after waiting for cooldown and before resolving
// conflicts. Forge timing selects a cell, never the outcome or turn order.
export const applyPopupTarget = (world: World, hero: TypedEntity<"PLAYER">, action: InputAction) => {
  const { target, indices } = action;
  if (action.kind === "interact" && action.focus !== undefined)
    return action.focus === getInteraction(world, hero).active;
  if (action.kind === "use" && action.index !== undefined) {
    if (action.item !== quickItem(world, hero, action.index)) return false;
    if (!target) return !hero.PLAYER.popup;
  }
  if (!target) return !["left", "right", "close"].includes(action.kind);
  const view = world.getEntityByIdAndComponents(hero.PLAYER.popup, [POPUP]);
  if (!view || !view.POPUP.active || view.POPUP.owner !== world.getEntityId(hero) ||
      target.popup !== hero.PLAYER.popup ||
      target.reference !== (view.SEQUENCABLE?.states.popup?.reference ?? 0) ||
      target.revision !== (view.POPUP.sourceRevision ?? view.POPUP.revision ?? 0)) return false;
  if (action.kind === "close") return true;
  const { tab, row } = target;
  const popup = view.POPUP;
  const name = popup.tabs[tab];
  if (!name || (hero.PLAYER.naming && name !== "chat")) return false;
  if (target.swing && action.kind === "right" && (name !== "forge" || view.FORGABLE?.lastAction !== "swing"))
    return false;
  if (popup.source !== undefined) {
    const source = world.getEntityByIdAndComponents(popup.source, ["POPUP", "POSITION"]);
    if (!source) return false;
    const offer = popup.questId ? playerPopup(source.POPUP, hero) : source.POPUP;
    if (!offer || offer.revision !== target.revision || offer.questId !== popup.questId) return false;
    if (["buy", "sell", "quest", "craft", "forge", "brew", "warp"].includes(name)) {
      const size = world.metadata.gameEntity.LEVEL.size;
      if (!hero.POSITION || Math.abs(signedDistance(hero.POSITION.x, source.POSITION.x, size)) > 1 ||
          Math.abs(signedDistance(hero.POSITION.y, source.POSITION.y, size)) > 1) return false;
    }
  }
  if (indices && ((name !== "chat" && !(name === "server" && popup.server?.adding && !world.metadata.warpPlayer)) || indices.length > (hero.PLAYER.naming ? 16 : 128))) return false;
  const submit = action.kind === "right" && browsing(name, popup.selections[tab].length);
  const draft = name === "use" || submit ? target.path : undefined;
  if (submit) {
    const path = target.path;
    if (name === "brew") {
      if (path.length !== 2 || path[0] !== 0 || !popup.recipes[path[1]]?.options[row]) return false;
    } else if (name === "forge") {
      if (path.length !== 2 || row !== 0 || path.some(index => !hero.INVENTORY?.items[index])) return false;
    } else if (path.length && (path.length !== 1 || !popup.choices.length ||
        !isQuestCompleted(world, hero, view) || !popup.choices[row])) return false;
  } else if (draft) {
    if (draft.length && draft[0] !== 0) return false;
    if (action.kind === "use") {
      if (action.index === undefined || draft.length > 1 ||
          (draft.length === 1 && !hero.PLAYER.quickItems[action.index])) return false;
    } else if (action.kind !== "right" || draft.length !== 2 || !Number.isInteger(draft[1]) || draft[1] < 0 || draft[1] > 9 ||
        hero.PLAYER.quickItems[draft[1]] || target.items.length !== 2) return false;
  }
  const current = selection(world, hero, view, tab, row, draft);
  const appearance = name === "warp" && popup.tabs.includes("class");
  if (appearance) {
    const [job, style] = target.path;
    if (target.path.length !== 2 || !displayedClasses[job] || !hairColors[style] ||
        !hasUnlock(displayedClasses[job], hero)) return false;
  } else if (!same(target.path, current.path)) return false;
  if (!same(target.items, current.items)) return false;
  const previous = popup.horizontalIndex;
  const previousPath = popup.selections[tab];
  if (draft) writing(popup.selections)[tab] = [...draft];
  writing(popup);
  popup.horizontalIndex = tab;
  if (row >= Math.max(1, getPopupLength(world, hero, view)) ||
      (submit && name === "forge" && !canForge(world, hero, view))) {
    writing(popup);
    popup.horizontalIndex = previous;
    writing(popup.selections)[tab] = previousPath;
    return false;
  }
  if (appearance) {
    writing(popup.selections)[popup.tabs.indexOf("class")] = [target.path[0]];
    writing(popup.selections)[popup.tabs.indexOf("style")] = [target.path[1]];
  }
  if (action.kind === "right" && target.swing) writing(hero.PLAYER).offsetTriggered = target.swing.hit - target.swing.start;
  if (indices) writing(popup.selections)[tab] = [...indices];
  writing(popup.verticalIndezes)[tab] = row;
  if (previous !== tab) updateMovementInterval(world, hero);
  updateActions(world, [world.assertComponents(hero, ["POSITION", "ACTIONABLE", "MOVABLE", "RENDERABLE"])]);
  rerenderEntity(world, view);
  return true;
};

const localTab = (name: string) =>
  presentationTabs.some(tab => tab === name);

export const popupInput = (world: World, hero: TypedEntity, action: InputAction): InputAction | undefined => {
  if (action.kind === "interact")
    return { kind: "interact", focus: getInteraction(world, hero).active };
  const view = world.getEntityByIdAndComponents(hero.PLAYER?.popup, [POPUP]);
  if (action.kind === "content" && view?.POPUP.active && getTab(world, view) === "use" &&
      getTabSelections(world, view).length !== 2) {
    const quick = quickMenuAction(world, hero, action.index, action.offset);
    if (!quick) return;
    action = quick;
  }
  if (action.kind === "map" && !canOpenMap(world, hero)) return;
  if (action.kind === "use" && action.index !== undefined) {
    if (view?.POPUP.active && getTab(world, view) === "use" &&
        (getTabSelections(world, view).length === 2 ||
         navigateQuickMenu(world, hero, view, action))) return;
    return { ...action, item: quickItem(world, hero, action.index),
      target: view && popupTarget(world, hero, view) };
  }
  if (action.kind === "close") {
    if (view?.POPUP.active) return { kind: "close", target: popupTarget(world, hero, view) };
    return;
  }
  if (!view || !view.POPUP.active || view.POPUP.sprite) return action;
  const tab = getTab(world, view);
  const tabs = view.POPUP.tabs;
  // Personal shortcuts and tab clicks share a cursor. The host may still be
  // on the originally opened tab until the first transaction.
  if (getPlayerInterface(world, hero, "use", [POPUP]) === view && localTab(tab)) {
    if (tab === "use" && action.kind === "left" && !getTabSelections(world, view).length)
      action = { kind: "chat" };
    const next = tabs.findIndex(name => name === action.kind);
    if (next >= 0 && localTab(tabs[next])) {
      if (next === view.POPUP.horizontalIndex || action.kind === "use")
        return { kind: "close", target: popupTarget(world, hero, view) };
      action = { kind: "tab", tab: next };
    }
  }
  if (isChatInput(world, view) && action.kind === "left" && (tab === "chat" || getTabSelections(world, view).length)) {
    clearChat(world, view);
    return;
  }
  if (localTab(tab)) {
    const result = navigatePopup(world, world.assertComponents(hero, ["PLAYER"]), view, action);
    if (result === "handled") return;
    if (result === "confirm") action = { kind: "right" };
  }
  const path = getTabSelections(world, view);
  // The giver can already be offering the next quest on the reward screen.
  if (action.kind === "left" && tab === "quest" && path.length === 2)
    return { kind: "close", target: popupTarget(world, hero, view) };
  if (browsing(tab, path.length)) {
    if (action.kind === "left" && path.length) {
      setVerticalIndex(world, view, popTabSelection(world, view) ?? 0);
      return;
    }
    if (action.kind === "right" && (
      (tab === "brew" && path.length < 2) ||
      (tab === "forge" && path.length < 2 && canForge(world, hero, view)) ||
      (tab === "quest" && !path.length && view.POPUP.choices.length && isQuestCompleted(world, hero, view))
    )) {
      pushTabSelection(world, view);
      if (tab !== "forge" || path.length === 2) setVerticalIndex(world, view, 0);
      return;
    }
  }
  if (tab === "dialog") {
    const row = getVerticalIndex(world, view);
    if (action.kind === "right" && !path.length && view.POPUP.dialogs?.[row]) {
      path.push(row);
      writing(view.POPUP.verticalIndezes)[view.POPUP.horizontalIndex] = 0;
      rerenderEntity(world, view);
      return;
    }
    if (action.kind === "left" && path.length) {
      writing(view.POPUP.verticalIndezes)[view.POPUP.horizontalIndex] = path.pop()!;
      rerenderEntity(world, view);
      return;
    }
  }
  // Picking a class or color changes only this reader. The warp commits both.
  if (action.kind === "right" && (tab === "style" ||
      (tab === "class" && hasUnlock(displayedClasses[getVerticalIndex(world, view)], hero)))) {
    pickAppearance(world, view);
    return;
  }
  if (["up", "down", "tab", "backtab", "type", "content", "scroll"].includes(action.kind)) return;
  if (action.kind === "left" || action.kind === "right") {
    return { kind: action.kind, target: popupTarget(world, hero, view),
      indices: isChatInput(world, view) && action.kind === "right" ? [...getTabSelections(world, view)] : undefined };
  }
  return action;
};

// A delta can replace the whole popup component just to change stock. Restore
// the reader's cursor only for the same open view and the same transaction step.
export const preservePopup = (world: World) => {
  const hero = getLocalPlayer(world, ["PLAYER"]);
  const view = world.getEntityByIdAndComponents(hero?.PLAYER.popup, [POPUP]);
  if (!hero || !view || !localTab(getTab(world, view)) || view.POPUP.sprite) return;
  const popup = view.POPUP;
  const source = popup.source ?? world.getEntityId(view);
  const reference = view.SEQUENCABLE?.states.popup?.reference;
  const tab = popup.horizontalIndex;
  const chat = popup.tabs.indexOf("chat");
  return () => {
    // The host assigns real IDs to a predicted reader and its opening sequence.
    const reader = world.getEntityByIdAndComponents(hero.PLAYER.popup, [POPUP]) ?? view;
    const next = reader.POPUP;
    if (!next || (next.source ?? world.getEntityId(reader)) !== source || next.sourceRevision !== popup.sourceRevision ||
        next.revision !== popup.revision || next.tabs[tab] !== popup.tabs[tab]) return;
    if (!next.active) {
      // A shared reader remembers its last tab and scroll positions on reopen.
      if (popup.tabs.includes("class")) {
        writing(next).horizontalIndex = tab;
        writing(next).verticalIndezes = [...popup.verticalIndezes];
      }
      return;
    }
    if (!hero.PLAYER.popup || ((reference ?? 0) >= 0 &&
        reference !== reader.SEQUENCABLE?.states.popup?.reference)) return;
    const quick = popup.tabs.indexOf("use");
    if (quick >= 0) {
      const path = popup.selections[quick];
      if (path.length === 2 && hero.PLAYER.quickItems[path[1]]) {
        writing(popup.selections)[quick] = [];
        writing(popup.verticalIndezes)[quick] = 0;
      }
      writing(next.selections)[quick] = popup.selections[quick];
    }
    if (next === popup) return;
    if (popup.tabs.includes("class")) writing(next).selections = popup.selections;
    if (popup.tabs[tab] === "server" && popup.server?.adding && next.server?.adding && popup.server.address === next.server.address) writing(next.selections)[tab] = [...popup.selections[tab]];
    for (const [index, name] of popup.tabs.entries()) {
      if (browsing(name, popup.selections[index].length) && browsing(name, next.selections[index].length))
        writing(next.selections)[index] = [...popup.selections[index]];
    }
    if (!same(popup.selections[tab], next.selections[tab]) && tab !== chat && popup.tabs[tab] !== "dialog") return;
    if (popup.tabs[tab] === "dialog") writing(next.selections)[tab] = [...popup.selections[tab]];
    writing(next).horizontalIndex = tab;
    writing(next).verticalIndezes = [...popup.verticalIndezes];
    if (chat >= 0) {
      writing(next.selections)[chat] = [...popup.selections[chat]];
      writing(next).chatSuggestion = popup.chatSuggestion;
    }
    updatePopupSelection(world, hero, reader);
  };
};

// Held navigation repeats on the same popup interval as a solo actor. A
// released key or a replaced view cannot start movement in the world.
export const createPopupControl = (world: World) => {
  let held: { source: number; direction: "up" | "down"; remaining?: number } | undefined;
  const current = () => {
    const hero = getLocalPlayer(world, ["PLAYER"]);
    const view = world.getEntityByIdAndComponents(hero?.PLAYER.popup, [POPUP]);
    if (hero && view?.POPUP.active && !view.POPUP.sprite && localTab(getTab(world, view)))
      return { hero, view, source: view.POPUP.source ?? world.getEntityId(view) };
  };
  return {
    stop() { held = undefined; },
    move(direction: string | undefined) {
      const reader = direction && current();
      if (!reader || (direction !== "up" && direction !== "down")) {
        held = undefined;
        return !!reader;
      }
      if (held?.source !== reader.source || held.direction !== direction) {
        navigatePopup(world, reader.hero, reader.view, { kind: direction });
        held = { source: reader.source, direction };
      }
      return true;
    },
    render(delta: number) {
      if (!held) return;
      // The first frame also includes time before keydown.
      if (held.remaining === undefined) {
        writing(held);
        held.remaining = getHasteInterval(world, popupHaste);
        return;
      }
      writing(held);
      if ((held.remaining -= delta) > 0) return;
      const reader = current();
      if (reader?.source !== held.source) { held = undefined; return; }
      navigatePopup(world, reader.hero, reader.view, { kind: held.direction });
      held.remaining = getHasteInterval(world, popupHaste);
    },
  };
};
