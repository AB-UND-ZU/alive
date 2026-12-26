import type { World } from "./ecs";
import type { InputAction } from "./network/input";
import { getLocalPlayer, getPlayerInterface, selectViewable } from "./players";
import { presentations, presentationGenerations } from "./presentation";
import { frameHeight } from "../game/assets/utils";
import { getRenderedPosition, previewBump } from "./motion";
import { getItemConsumption, pendingUses } from "./systems/consume";
import { moveEntity } from "./systems/map";
import { popupArgs } from "./systems/popup";
import type { PopupSequence, SequenceState } from "./components/sequencable";

const personalPopup = (world: World, action: InputAction) => {
  const hero = getLocalPlayer(world, ["MOVABLE", "POSITION"]);
  if (!hero?.PLAYER.interface || hero.PLAYER.popup || action.index !== undefined ||
      !["stats", "gear", "equip", "inspect", "use", "chat"].includes(action.kind)) return;
  const view = getPlayerInterface(world, hero, "use", ["POPUP", "POSITION", "SEQUENCABLE"]);
  if (!view || view.POPUP.active) return;
  const id = world.getEntityId(view);
  const tab = view.POPUP.tabs.findIndex(name => name === action.kind);
  if (tab < 0) return;
  const popup = { ...view.POPUP, active: true, horizontalIndex: tab,
    verticalIndezes: [...view.POPUP.verticalIndezes],
    selections: view.POPUP.selections.map(list => [...list]) };
  const state: SequenceState<PopupSequence> = {
    name: "displayPopup", reference: hero.MOVABLE.reference, started: world.metadata.elapsed,
    elapsed: 0, args: popupArgs(popup.tabs[tab], true), particles: {},
  };
  let undo: (() => void) | undefined;
  return {
    id,
    show() {
      if (hero.PLAYER.popup || !view.POPUP) return;
      const previous = view.POPUP, position = { ...view.POSITION };
      const camera = selectViewable(world.getEntities(["VIEWABLE", "POSITION"]), world);
      const center = getRenderedPosition(camera || hero);
      moveEntity(world, view, { x: center.x, y: center.y + (frameHeight + 1) / 2 }, false);
      const previousStates = view.SEQUENCABLE.states;
      view.SEQUENCABLE.states = { ...previousStates, popup: state };
      view.POPUP = popup;
      hero.PLAYER.popup = id;
      undo = () => {
        delete hero.PLAYER.popup;
        view.POPUP = previous;
        view.SEQUENCABLE.states = previousStates;
        moveEntity(world, view, position, false);
      };
    },
    hide() { undo?.(); undo = undefined; },
    adopt() {
      const confirmed = view.SEQUENCABLE?.states.popup;
      if (!confirmed || hero.PLAYER.popup !== id || !view.POPUP.active) return;
      view.POPUP.horizontalIndex = popup.horizontalIndex;
      view.POPUP.verticalIndezes = popup.verticalIndezes;
      const chat = popup.tabs.indexOf("chat");
      if (chat >= 0) view.POPUP.selections[chat] = popup.selections[chat];
      const drawn = presentations.get(world)?.get(id)?.popup;
      if (drawn) {
        drawn.reference = confirmed.reference;
        drawn.started = confirmed.started;
      }
      return confirmed.reference;
    },
  };
};

// A preview is owned by a command until rejection or the frame containing
// its commit. Remove temporary view data before applying any server delta.
export const createActionPreviews = (world: World) => {
  const effects = new Map<number, { tick?: number; finish: (rejected?: boolean) => void }>();
  let opening: { seq: number; tick?: number; view: NonNullable<ReturnType<typeof personalPopup>>;
    confirm?: InputAction } | undefined;
  return {
    defer(action: InputAction) {
      if (!opening || action.target?.popup !== opening.view.id) return false;
      opening.confirm ??= action;
      return true;
    },
    start(action: InputAction, seq: number, animation?: (rejected?: boolean) => void) {
      if (animation) {
        effects.set(seq, { finish: animation });
        return true;
      }
      if (!opening) {
        const view = personalPopup(world, action);
        if (view) {
          opening = { seq, view };
          view.show();
          return true;
        }
      }
      const id = action.kind === "use" ? action.item :
        action.kind === "right" ? action.target?.items[0] : undefined;
      const item = world.getEntityByIdAndComponents(id, ["ITEM"]);
      const hero = getLocalPlayer(world, ["PLAYER"]);
      if (hero && item && (action.kind === "use" ? !hero.PLAYER.popup :
          world.getEntityById(hero.PLAYER.popup)?.POPUP?.tabs[action.target!.tab] === "inspect") &&
          getItemConsumption(item) && !pendingUses.has(item)) {
        const refresh = () => presentationGenerations.set(hero, (presentationGenerations.get(hero) || 0) + 1);
        pendingUses.add(item);
        refresh();
        const finish = previewBump(world, hero, hero.ORIENTABLE?.facing || "up");
        effects.set(seq, { finish: rejected => { finish(rejected); pendingUses.delete(item); refresh(); } });
        return true;
      }
      return false;
    },
    beforeFrame() { opening?.view.hide(); },
    outcome(seq: number, tick: number | null) {
      if (opening?.seq === seq) {
        if (tick === null) { opening.view.hide(); opening = undefined; }
        else opening.tick = tick;
      }
      const use = effects.get(seq);
      if (use && tick === null) { use.finish(true); effects.delete(seq); }
      else if (use && tick !== null) use.tick = tick;
    },
    applied(tick: number) {
      for (const [seq, use] of effects) if (use.tick !== undefined && tick >= use.tick) {
        use.finish();
        effects.delete(seq);
      }
      if (!opening) return;
      if (opening.tick === undefined || tick < opening.tick) return opening.view.show();
      const { view, confirm } = opening;
      opening = undefined;
      const reference = view.adopt();
      if (reference && confirm?.target)
        return { ...confirm, target: { ...confirm.target, reference } };
    },
    clear() {
      opening?.view.hide();
      opening = undefined;
      for (const use of effects.values()) use.finish(true);
      effects.clear();
    },
  };
};
