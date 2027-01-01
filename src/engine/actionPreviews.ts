import { slots } from "./components/equippable";
import { play } from "../game/sound";
import { previewSound, completionSounds } from "./network/sound";
import { getQuickSlot, playOpen } from "./systems/popup";
import { hasComponent } from "./entities";
import type { World } from "./ecs";
import type { InputAction } from "./network/input";
import { getLocalPlayer, getPlayerInterface, selectViewable } from "./players";
import { notifyPresentations, getPresentations, previewSequences, pendingStrikes, presentations, presentationGenerations, presentationTabs } from "./presentation";
import { frameHeight } from "../game/assets/utils";
import { forgeHitIndex, hittingWidth } from "../game/balancing/forging";
import { getRenderedPosition, updateCameraMotion } from "./motion";
import { getItemConsumption, isFull, pendingUses } from "./systems/consume";
import { disposeParticles, moveEntity } from "./systems/map";
import { getQuickItems, pendingQuickItems, popupArgs, setQuickItem } from "./systems/popup";
import { SEQUENCABLE_ACTIVE } from "./components/sequencable";
import type { PopupSequence, SequenceState } from "./components/sequencable";
import type { Orientation } from "./components/orientable";
import { forecastCast } from "./spellForecast";
import { forecastArrow, localTurn } from "./localTurn";
import { refresh as refreshPreview } from "./network/turnPreview";
import { canTrade, getDeal, pendingTrades } from "./systems/popup";
import { canBuild } from "./systems/build";
import { buildConstructions } from "../game/balancing/building";
import { opensBuildMenu } from "./network/harvest";
import { canSeed } from "./systems/trigger";
import { pendingMana, previewOwners, previewImpacts } from "./presentation";

// Run the real cast against detached components. Only its initial sequence
// and reversible resource display leave the fork. The outcome binds its ID.
export const previewCast = (world: World, kind: "spell" | "skill", direction?: Orientation, seq?: number) => {
  const hero = getLocalPlayer(world, ["ACTIONABLE", "INVENTORY", "MOVABLE", "ORIENTABLE", "POSITION"]);
  const tool = kind === "skill" && hero?.ACTIONABLE.toolEquipped;
  const item = world.getEntityByIdAndComponents(tool ? hero?.ACTIONABLE.tool : hero?.ACTIONABLE[kind], ["ITEM"]);
  if (!hero || !item) return;
  const caster = world.getEntityId(hero);
  const local = getPresentations(world);
  const states = local.get(caster) || {};
  const key = kind === "spell" ? "previewSpell" : "previewSkill";
  if (states[key]) return;
  const orientation = direction || hero.ORIENTABLE.facing || "up";
  const { material, element } = item.ITEM;
  const turn = localTurn(world, { kind, direction: orientation });
  if (!turn) return;
  if (seq !== undefined) turn.sounds.flush(world, seq);
  const { actor, effect } = turn;
  if (!effect) {
    const condition = actor.SEQUENCABLE?.states.condition;
    if (!condition || !actor.RENDERABLE || !actor.SEQUENCABLE ||
        condition.reference === hero.SEQUENCABLE?.states.condition?.reference) return;
    delete condition.started;
    condition.reference = caster;
    if (condition.name !== "shovelCondition" && condition.name !== "toolCondition")
      previewOwners.set(condition, world.assertComponents(actor, ["SEQUENCABLE", "RENDERABLE"]));
    if (seq !== undefined && condition.name === "shovelCondition")
      completionSounds.set(condition, () => previewSound(world, seq, () => play(world, hero, "dig")));
    previewSequences.add(condition);
    states.condition = condition;
    local.set(caster, states);
    return (rejected?: boolean) => {
      previewOwners.delete(condition);
      if (states.condition !== condition) return;
      const playing = hero.SEQUENCABLE?.states.condition;
      if (rejected || !playing || playing.name !== condition.name) {
        disposeParticles(world, condition);
        delete states.condition;
      } else {
        condition.reference = playing.reference;
        condition.started = playing.started;
      }
      refreshPreview(hero);
    };
  }
  if (turn.path.length && effect.SPRITE) {
    if (seq !== undefined) forecastArrow(world, turn, seq);
    const state: SequenceState<{}> = {
      name: "projectedLaunch", reference: caster, elapsed: 0, particles: {},
      args: { path: turn.path, interval: turn.interval, sprite: effect.SPRITE, facing: effect.ORIENTABLE?.facing },
    };
    states[key] = state;
    previewSequences.add(state);
    local.set(caster, states);
    return () => {
      if (states[key] !== state || presentations.get(world) !== local) return;
      disposeParticles(world, state);
      delete states[key];
      refreshPreview(hero);
    };
  }
  const initial = effect.SEQUENCABLE.states;
  const type = initial.aura ? "aura" : initial.slash ? "slash" : "spell";
  const state = initial[type];
  if (!state) return;
  if (effect.CASTABLE) {
    const impacts = forecastCast(world, turn, effect, state, seq);
    if (impacts) previewImpacts.set(state, impacts);
  }
  delete state.started;
  state.reference = caster;
  if ("castable" in state.args) state.args.castable = caster;
  const mp = actor.STATS?.mp;
  if (mp !== undefined && mp !== hero.STATS?.mp) pendingMana.set(hero, mp);
  previewOwners.set(state, effect);
  states[key] = state;
  local.set(caster, states);
  previewSequences.add(state);
  return (rejected?: boolean, effectId?: number) => {
    if (states[key] !== state || presentations.get(world) !== local)
      return previewImpacts.get(state)?.clear();
    delete states[key];
    previewOwners.delete(state);
    pendingMana.delete(hero);
    const effect = world.getEntityByIdAndComponents(effectId, ["CASTABLE", "SEQUENCABLE"]);
    const playing = effect?.SEQUENCABLE.states[type];
    if (rejected || !effect || !effectId || !playing || effect.CASTABLE.caster !== caster ||
        playing.name !== state.name || playing.args.material !== material ||
        (type !== "slash" && (effect.ORIENTABLE?.facing !== orientation || playing.args.element !== element)) ||
        local.get(effectId)?.[type]) {
      previewImpacts.get(state)?.clear();
      disposeParticles(world, state);
    } else {
      state.reference = playing.reference;
      state.started = playing.started;
      if ("castable" in state.args) state.args.castable = effectId;
      local.set(effectId, { ...local.get(effectId), [type]: state });
    }
    presentationGenerations.set(hero, (presentationGenerations.get(hero) || 0) + 1);
  };
};

const previewPopup = (world: World, action: InputAction) => {
  const hero = getLocalPlayer(world, ["MOVABLE", "POSITION"]);
  const soil = world.getEntityByIdAndComponents(hero?.ACTIONABLE?.plant, ["FARMABLE"]);
  const planting = action.kind === "interact" && hero && !hero.ACTIONABLE?.popup &&
    soil && canSeed(world, hero, soil);
  const building = action.kind === "skill" && hero && opensBuildMenu(world, hero);
  const shared = action.kind === "interact" && !planting;
  if (!hero || (!hero.PLAYER.interface && !world.metadata.network?.local) || hero.PLAYER.popup || action.index !== undefined ||
      (action.kind === "map" && !hero.EQUIPPABLE?.map) ||
      (!shared && !planting && !building && !["stats", "gear", "equip", "inspect", "use", "chat", "map"].includes(action.kind))) return;
  const view = shared
    ? world.getEntityByIdAndComponents(action.focus ?? hero.ACTIONABLE?.popup, ["POPUP", "POSITION", "SEQUENCABLE"])
    : getPlayerInterface(world, hero, "use", ["POPUP", "POSITION", "SEQUENCABLE"]);
  if (!view || view.SEQUENCABLE.states.popup || view.POPUP.sprite) return;
  const id = world.getEntityId(view);
  if (shared && action.focus !== undefined && action.focus !== id) return;
  const previousReader = shared && world.getEntities(["POPUP"]).find(entity =>
    entity.POPUP.source === id && entity.POPUP.owner === world.getEntityId(hero) &&
    entity.POPUP.sourceRevision === view.POPUP.revision);
  const cursor = previousReader ? previousReader.POPUP : view.POPUP;
  const tab = shared ? cursor.horizontalIndex : view.POPUP.tabs.findIndex(name => name === (planting ? "plant" : building ? "build" : action.kind));
  if (!presentationTabs.some(name => name === view.POPUP.tabs[tab])) return;
  const popup = { ...view.POPUP, active: true, owner: world.getEntityId(hero), horizontalIndex: tab,
    verticalIndezes: [...cursor.verticalIndezes],
    selections: view.POPUP.selections.map(list => [...list]) };
  const state: SequenceState<PopupSequence> = {
    name: "displayPopup", reference: hero.MOVABLE.reference,
    elapsed: 0, args: popupArgs(popup.tabs[tab], !shared), particles: {},
  };
  let undo: (() => void) | undefined;
  return {
    id,
    sound: () => playOpen(world, hero, !shared),
    show() {
      if (hero.PLAYER.popup || !view.SEQUENCABLE || view.POPUP?.revision !== popup.revision) return;
      const previous = view.POPUP, position = { ...view.POSITION };
      const camera = shared && world.getEntityByIdAndComponents(previous.viewpoint, ["VIEWABLE"]);
      const original = camera && camera.VIEWABLE;
      if (camera) {
        camera.VIEWABLE = { ...camera.VIEWABLE, active: true, owner: popup.owner };
        updateCameraMotion(world, true, world.metadata.renderTime);
      } else if (!shared) {
        const anchor = selectViewable(world.getEntities(["VIEWABLE", "POSITION"]), world);
        const center = getRenderedPosition(anchor || hero);
        moveEntity(world, view, { x: center.x, y: center.y + (frameHeight + 1) / 2 }, false);
      }
      const previousStates = view.SEQUENCABLE.states;
      const active = view[SEQUENCABLE_ACTIVE];
      view.SEQUENCABLE.states = { ...previousStates, popup: state };
      if (!active) world.addComponentToEntity(view, SEQUENCABLE_ACTIVE, true);
      // Preserve the local cursor while adopting changes to shared offers.
      popup.deals = previous.deals;
      view.POPUP = popup;
      hero.PLAYER.popup = id;
      undo = () => {
        delete hero.PLAYER.popup;
        view.POPUP = previous;
        view.SEQUENCABLE.states = previousStates;
        if (!active && hasComponent(view, SEQUENCABLE_ACTIVE))
          world.removeComponentFromEntity(view, SEQUENCABLE_ACTIVE, false);
        if (camera && original) camera.VIEWABLE = original;
        if (!shared) moveEntity(world, view, position, false);
      };
    },
    hide() { undo?.(); undo = undefined; },
    adopt() {
      const target = hero.PLAYER.popup;
      const reader = world.getEntityByIdAndComponents(target, ["POPUP", "SEQUENCABLE"]);
      const confirmed = reader?.SEQUENCABLE.states.popup;
      if (!target || !confirmed || !reader.POPUP.active ||
          (shared ? target !== id && (reader.POPUP.source !== id || reader.POPUP.sourceRevision !== popup.revision) : target !== id))
        return;
      reader.POPUP.horizontalIndex = popup.horizontalIndex;
      reader.POPUP.verticalIndezes = popup.verticalIndezes;
      if (popup.tabs.includes("class")) reader.POPUP.selections = popup.selections;
      if (["chat", "dialog", "use", "brew", "forge", "quest"].includes(popup.tabs[popup.horizontalIndex]))
        reader.POPUP.selections[popup.horizontalIndex] = popup.selections[popup.horizontalIndex];
      const local = presentations.get(world);
      const states = local?.get(id);
      if (states?.popup && local) {
        states.popup.reference = confirmed.reference;
        states.popup.started = confirmed.started;
        if (target !== id) {
          local.set(target, { ...local.get(target), popup: states.popup });
          delete states.popup;
        }
      }
      return { popup: target, reference: confirmed.reference };
    },
  };
};

const previewClose = (world: World, id: number, reference: number) => {
  const hero = getLocalPlayer(world, ["PLAYER"]);
  const view = world.getEntityByIdAndComponents(id, ["POPUP"]);
  if (!hero || !view || hero.PLAYER.popup !== id ||
      view.SEQUENCABLE?.states.popup?.reference !== reference) return;
  const camera = world.getEntityByIdAndComponents(view.POPUP.viewpoint, ["VIEWABLE"]);
  const active = camera?.VIEWABLE.active;
  hero.PLAYER.popup = undefined;
  view.POPUP.active = false;
  if (camera) camera.VIEWABLE.active = false;
  updateCameraMotion(world, true, world.metadata.renderTime);
  return () => {
    hero.PLAYER.popup = world.getEntityId(view);
    view.POPUP.active = true;
    if (camera) camera.VIEWABLE.active = !!active;
  };
};

// Restore these component references before every authoritative patch.
// Only equipment-derived fields are reversible. Inventory ownership and
// the messages produced by the native action stay on the authority.
function previewLoadout(world: World, action: InputAction, tab?: string) {
  const hero = getLocalPlayer(world, ["EQUIPPABLE", "ACTIONABLE", "INVENTORY"]);
  if (!hero) return;
  const { kind, target, index } = action;
  const fromMenu = target && ((kind === "right" && tab === "equip") || (kind === "left" && tab === "gear"));
  const quick = kind === "use" && index !== undefined && !target?.path.length &&
    getQuickSlot(world, hero, index).item?.type !== "drop";
  if (!fromMenu && !quick) return;
  const item = world.getEntityByIdAndComponents(fromMenu ? target.items[0] : action.item, ["ITEM"]);
  if (!item || !slots.some(slot => item.ITEM[slot])) return;
  const turn = localTurn(world, action as import("./network/input").NativeVerb);
  if (!turn?.actor.EQUIPPABLE) return;
  const { EQUIPPABLE, CONDITIONABLE, ACTIONABLE, LIGHT } = turn.actor;
  const id = world.getEntityId(item);
  let restore: (() => void) | undefined;
  return {
    sounds: turn.sounds,
    show() {
      if (restore || !hero.INVENTORY.items.includes(id) || world.getEntityById(id) !== item) return;
      const before = { EQUIPPABLE: hero.EQUIPPABLE, CONDITIONABLE: hero.CONDITIONABLE,
        ACTIONABLE: hero.ACTIONABLE, LIGHT: hero.LIGHT };
      hero.EQUIPPABLE = EQUIPPABLE;
      if (hero.CONDITIONABLE) hero.CONDITIONABLE = CONDITIONABLE;
      if (hero.LIGHT) hero.LIGHT = LIGHT;
      hero.ACTIONABLE = { ...hero.ACTIONABLE, skill: ACTIONABLE.skill, spell: ACTIONABLE.spell,
        tool: ACTIONABLE.tool, toolEquipped: ACTIONABLE.toolEquipped };
      refreshPreview(hero);
      restore = () => {
        Object.assign(hero, before);
        refreshPreview(hero);
        restore = undefined;
      };
    },
    hide: () => restore?.(),
  };
}

// A preview is owned by a command until rejection or the frame containing
// its commit. Remove temporary view data before applying any server delta.
export const createActionPreviews = (world: World) => {
  const effects = new Map<number, {
    tick?: number;
    effectId?: number;
    dependsOn?: number;
    finish: (rejected?: boolean, effectId?: number) => void;
  }>();
  const loadouts = new Map<number, {
    action: InputAction; tab?: string; view: ReturnType<typeof previewLoadout>;
  }>();
  function hideLoadouts() {
    if (loadouts.size)
      for (const entry of Array.from(loadouts.values()).reverse()) entry.view?.hide();
  }
  const redrawPopup = (id: number) => {
    const view = world.getEntityById(id);
    if (view) refreshPreview(view);
    notifyPresentations(world);
  };
  let closing: { seq: number; tick?: number; id: number; reference: number; undo?: () => void } | undefined;
  let opening: { seq: number; tick?: number; view: NonNullable<ReturnType<typeof previewPopup>>;
    pending: InputAction[] } | undefined;
  return {
    get pending() { return opening?.pending.length ?? 0; },
    defer(action: InputAction) {
      if (!opening || action.target?.popup !== opening.view.id) return false;
      opening.pending.push(action);
      if (action.kind === "close") {
        opening.view.hide();
        updateCameraMotion(world, true, world.metadata.renderTime);
        redrawPopup(opening.view.id);
      }
      return true;
    },
    start(action: InputAction, seq: number, animation?: (rejected?: boolean, effectId?: number) => void) {
      const popup = action.target && world.getEntityById(action.target.popup)?.POPUP;
      const tab = action.target && popup?.tabs[action.target.tab];
      if (action.kind === "right" && action.target && (tab === "buy" || tab === "sell")) {
        const shop = world.getEntityByIdAndComponents(action.target.popup, ["POPUP"]);
        const shopper = getLocalPlayer(world, ["INVENTORY", "SEQUENCABLE"]);
        if (!shop || !shopper || !canTrade(world, shopper, shop)) return false;
        const deal = getDeal(world, shopper, shop);
        if (!deal || (deal.item.stat && !deal.item.material)) return false;
        // Reserve the price and stock locally. The receipt comes from the host.
        const row = tab === "buy" ? action.target.row : undefined;
        if (!pendingTrades.has(shopper)) pendingTrades.set(shopper, new Map());
        pendingTrades.get(shopper)!.set(seq, { shop, row, deal });
        refreshPreview(shopper);
        effects.set(seq, {
          finish() {
            const pending = pendingTrades.get(shopper);
            pending?.delete(seq);
            if (!pending?.size) pendingTrades.delete(shopper);
            refreshPreview(shopper);
          },
        });
        return true;
      }
      const gear = previewLoadout(world, action, tab);
      if (gear) {
        loadouts.set(seq, { action, tab, view: gear });
        gear.sounds.flush(world, seq);
        gear.show();
        effects.set(seq, { finish: rejected => {
          hideLoadouts();
          loadouts.delete(seq);
          if (rejected) {
            // A later swap may affect a different slot. Re-evaluate it
            // against the surviving equipment before showing it again.
            for (const [later, entry] of loadouts) {
              if (later > seq) entry.view = previewLoadout(world, entry.action, entry.tab);
              entry.view?.show();
            }
            for (const [later, pending] of effects)
              if (later > seq && pending.tick === undefined && pending.dependsOn === seq) {
                pending.finish(true);
                effects.delete(later);
              }
          }
        } });
      }
      const builder = tab === "build" && getLocalPlayer(world, ["EQUIPPABLE"]);
      const plan = builder && action.target && buildConstructions[action.target.row - 1];
      const selected = action.kind === "right" && action.target && (
        ((tab === "equip" || tab === "plant") && action.target.items[0]) ||
        (builder && (action.target.row === 0 || (plan && canBuild(world, builder, plan))))
      );
      if ((action.kind === "close" || selected) && action.target && !closing) {
        const { popup: id, reference } = action.target;
        closing = { seq, id, reference, undo: previewClose(world, id, reference) };
        if (closing.undo && action.kind === "close")
          previewSound(world, seq, () => play(world, undefined, "close"));
        redrawPopup(id);
        return true;
      }
      if (gear) return true;
      if (animation) {
        effects.set(seq, { finish: animation, dependsOn: Array.from(loadouts.keys()).at(-1) });
        return true;
      }
      if (!opening && !closing) {
        const view = previewPopup(world, action);
        if (view) {
          opening = { seq, view, pending: [] };
          view.show();
          previewSound(world, seq, view.sound);
          return true;
        }
      }
      if (action.kind === "right" && action.target) {
        const { popup } = action.target;
        const anvil = world.getEntityByIdAndComponents(popup, ["FORGABLE"]);
        if (anvil?.FORGABLE.lastAction === "swing" && !pendingStrikes.has(anvil)) {
          const { swing } = action.target;
          if (swing) {
            const cell = forgeHitIndex(swing.hit - swing.start, world.metadata.gameEntity.REFERENCE.tick);
            pendingStrikes.set(anvil, cell - (hittingWidth + 1) / 2);
            effects.set(seq, { finish: () => pendingStrikes.delete(anvil) });
            return true;
          }
        }
      }
      const id = action.kind === "use" ? action.item :
        action.kind === "right" ? action.target?.items[0] : undefined;
      const item = world.getEntityByIdAndComponents(id, ["ITEM"]);
      const hero = getLocalPlayer(world, ["STATS"]);
      const consumption = item && getItemConsumption(item);
      if (!hero) return false;
      const refresh = () => presentationGenerations.set(hero, (presentationGenerations.get(hero) || 0) + 1);
      if (popup && tab === "use" && action.target?.path.length && !pendingQuickItems.has(hero)) {
        const { path, tab: index, row, items, reference } = action.target;
        const slots = { ...hero.PLAYER.quickItems };
        if (action.kind === "use" && action.index !== undefined && path.length === 1) {
          delete slots[action.index];
        } else if (action.kind === "right" && path.length === 2 && item) {
          setQuickItem(world, slots, items[1] ? { ...item.ITEM, type: "drop" } : item.ITEM, path[1]);
          popup.selections[index] = [];
          popup.verticalIndezes[index] = 0;
        } else return false;
        pendingQuickItems.set(hero, slots);
        refresh();
        effects.set(seq, { finish: rejected => {
          pendingQuickItems.delete(hero);
          const view = world.getEntityById(hero.PLAYER.popup);
          if (rejected && path.length === 2 && view?.SEQUENCABLE?.states.popup?.reference === reference &&
              view.POPUP?.horizontalIndex === index && !view.POPUP.selections[index].length) {
            view.POPUP.selections[index] = [...path];
            view.POPUP.verticalIndezes[index] = row;
          }
          refresh();
        } });
        return true;
      }
      const quick = action.kind === "use" && action.index !== undefined &&
        (!hero.PLAYER.popup || (tab === "use" && !action.target?.path.length)) &&
        getQuickItems(hero)?.[action.index]?.type !== "drop";
      if (consumption && (quick || (action.kind === "right" && tab === "inspect")) &&
          !isFull(hero.STATS, consumption) && !pendingUses.has(hero)) {
        pendingUses.set(hero, consumption);
        refresh();
        effects.set(seq, { finish: () => { pendingUses.delete(hero); refresh(); } });
        return true;
      }
      return false;
    },
    beforeFrame() {
      hideLoadouts();
      opening?.view.hide();
      closing?.undo?.();
    },
    outcome(seq: number, tick: number | null, effectId?: number) {
      if (closing?.seq === seq) {
        if (tick === null) {
          closing.undo?.();
          updateCameraMotion(world, true, world.metadata.renderTime);
          redrawPopup(closing.id);
          closing = undefined;
        } else closing.tick = tick;
      }
      if (opening?.seq === seq) {
        if (tick === null) {
          opening.view.hide();
          updateCameraMotion(world, true, world.metadata.renderTime);
          opening = undefined;
        }
        else opening.tick = tick;
      }
      const use = effects.get(seq);
      if (use && tick === null) { use.finish(true); effects.delete(seq); }
      else if (use && tick !== null) { use.tick = tick; use.effectId = effectId; }
    },
    applied(tick: number) {
      for (const [seq, use] of effects) if (use.tick !== undefined && tick >= use.tick) {
        use.finish(false, use.effectId);
        effects.delete(seq);
      }
      for (const entry of loadouts.values()) entry.view?.show();
      if (closing) {
        if (closing.tick !== undefined && tick >= closing.tick) closing = undefined;
        else closing.undo = previewClose(world, closing.id, closing.reference);
      }
      if (!opening) return;
      if (opening.tick === undefined || tick < opening.tick) {
        if (opening.pending.at(-1)?.kind !== "close") opening.view.show();
        return;
      }
      const { view, pending } = opening;
      opening = undefined;
      const target = view.adopt();
      if (target && pending.length)
        return pending.map(action => ({ ...action, target: { ...action.target!, ...target } }));
    },
    clear() {
      closing?.undo?.();
      closing = undefined;
      opening?.view.hide();
      opening = undefined;
      hideLoadouts();
      loadouts.clear();
      for (const use of effects.values()) use.finish(true);
      effects.clear();
    },
  };
};
