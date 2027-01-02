import { writing } from "./changes";
import { applyPopupTarget } from "./systems/popupInput";
import { requestAction } from "./playerInput";
import { setMovementOrientations } from "./systems/movement";
import { getActiveSpell } from "./systems/magic";
import { isActionable, isFrozen } from "./systems/freeze";
import { isDead } from "./systems/damage";
import { POPUP } from "./components/popup";
import { isStrikingAnvil } from "./systems/popup";
import type { World } from "./ecs";
import { ACTIONABLE } from "./components/actionable";
import { MOVABLE } from "./components/movable";
import { PLAYER } from "./components/player";
import { REFERENCE } from "./components/reference";
import { RENDERABLE } from "./components/renderable";
import { Orientation } from "./components/orientable";
import { NativeRank } from "./nativeOrder";
import type { TerminalResult } from "./network/commandLedger";
import type { NativeVerb, InputAction } from "./network/input";

type QueuedInput = {
  ordinal: number;
  eligible?: number;
  deadline?: number;
  resolve?: (result: TerminalResult) => void;
};
type QueuedAction = QueuedInput & { action: NativeVerb };
type QueuedStep = QueuedInput & { dirs: Orientation[]; seq: number; deadline: number };
export type Motion = { axisSeq: number | null; nativeRef: number; tick: number; result: "moved" | "blocked" | "idle" };
export type NativeIntent = { rank: NativeRank; defer: () => void } & (
  | { kind: "motion"; dirs: Orientation[]; resolve?: (result: Motion["result"], nativeRef: number) => void }
  | { kind: "verb"; verb: InputAction["kind"]; resolve?: (effectId?: number) => void }
);

/** Adapts admitted server commands to the native actor systems. */
export const createPlayerInput = (world: World, playerId: number) => {
  const actions: QueuedAction[] = [];
  let activeAction: QueuedAction | undefined;
  let beforeTick: number | undefined;
  let lastActionGeneration = -1;
  const steps: QueuedStep[] = [];
  let attempted: QueuedStep | undefined;
  let motion: Motion | null = null;
  let commandNow = 0;
  let commandTick = 0;

  const commit = (queued: QueuedInput, effectId?: number) => {
    const tick = commandTick;
    queued.resolve?.(effectId === undefined
      ? { status: "applied", reason: "ok", attemptTick: tick, commitTick: tick }
      : { status: "started", reason: "ok", attemptTick: tick, commitTick: tick, effectId });
    writing(queued).resolve = undefined;
  };

  const settle = (queued: QueuedInput | undefined, reason: "invalid-target" | "native-block" | "cooldown" | "paused" | "disconnect" | "transfer") => {
    queued?.resolve?.({
      status: reason === "cooldown" ? "expired" : reason === "native-block" ? "blocked" :
        reason === "invalid-target" ? "rejected" : "canceled",
      reason, commitTick: null, attemptTick: reason === "invalid-target" || reason === "native-block" ? commandTick : null,
    });
  };
  const enqueueCommand = (verb: NativeVerb, ordinal: number, arrival: number, resolve: NonNullable<QueuedAction["resolve"]>) => {
    const player = world.getEntityByIdAndComponents(playerId, [PLAYER]);
    if (!player || (player[PLAYER].naming && verb.kind !== "right")) return false;
    // Closing is valid for exactly one open view, even after a stalled host
    // update. Other actions must never form a backlog after a stall.
    const deadline = verb.kind === "close" ? undefined : arrival + 750;
    actions.push({ action: verb, ordinal, deadline, resolve });
    return true;
  };

  const enqueueStep = (dirs: Orientation[], ordinal: number, seq: number, arrival: number, resolve: NonNullable<QueuedInput["resolve"]>) => {
    writing(steps).push({ dirs, ordinal, seq, deadline: arrival + 750, resolve });
  };
  const clearSteps = (reason: "disconnect" | "transfer" | "paused" | "cooldown" = "transfer") => {
    for (const step of writing(steps).splice(0)) settle(step, reason);
    attempted = undefined;
  };
  const clearTriggers = (player = world.getEntityById(playerId)) => {
    if (player?.[ACTIONABLE]) {
      writing(player[ACTIONABLE]).spellTriggered = false;
      writing(player[ACTIONABLE]).skillTriggered = false;
      writing(player[ACTIONABLE]).interactTriggered = false;
    }
    if (player?.[PLAYER]) {
      writing(player[PLAYER]).actionTriggered = undefined;
      writing(player[PLAYER]).tabTriggered = undefined;
      writing(player[PLAYER]).contentTriggered = undefined;
      writing(player[PLAYER]).offsetTriggered = undefined;
    }
  };
  const isTriggered = (player: ReturnType<typeof world.getEntityById> | undefined) =>
    player?.ACTIONABLE?.spellTriggered || player?.ACTIONABLE?.skillTriggered ||
    player?.ACTIONABLE?.interactTriggered || player?.PLAYER?.actionTriggered;

  const release = (reason: "disconnect" | "transfer" | "paused" | "cooldown" = "disconnect") => {
    settle(activeAction, reason);
    for (const action of actions) settle(action, reason);
    actions.length = 0;
    activeAction = undefined;
    clearSteps(reason);
    motion = null;
    const player = world.getEntityById(playerId);
    clearTriggers(player);
    if (player?.[MOVABLE]) {
      writing(player[MOVABLE]).orientations = [];
      writing(player[MOVABLE]).pendingOrientation = undefined;
      const frame = world.getEntityByIdAndComponents(
        player[MOVABLE].reference,
        [REFERENCE]
      );
      if (frame && !player[MOVABLE].momentum)
        writing(frame[REFERENCE]).suspensionCounter = 0;
    }
  };
  const onUpdate = () => {
    const player = world.getEntityByIdAndComponents(playerId, [
      PLAYER,
      MOVABLE,
      ACTIONABLE,
    ]);
    if (!player) {
      const caster = world.getEntityById(playerId);
      release(caster && getActiveSpell(world, caster, "castDash") ? "cooldown" : "disconnect");
      return;
    }
    const frame = world.getEntityByIdAndComponents(player[MOVABLE].reference, [
      REFERENCE,
      RENDERABLE,
    ]);
    if (!frame) return;
    beforeTick = frame[RENDERABLE].generation;
    const triggered = () => isTriggered(player);
    if (activeAction?.deadline !== undefined && commandNow >= activeAction.deadline) {
      settle(activeAction, "cooldown");
      activeAction = undefined;
      clearTriggers(player);
    }
    while (actions[0]?.deadline !== undefined && commandNow >= actions[0].deadline)
      settle(actions.shift(), "cooldown");
    if (!triggered()) {
      settle(activeAction, "native-block");
      activeAction = undefined;
    }
    while (steps.length && (player.PLAYER.naming || commandNow >= steps[0].deadline))
      settle(writing(steps).shift(), player.PLAYER.naming ? "invalid-target" : "cooldown");
    // Frozen turns consume held input. Never walk old directions after thawing.
    if (steps.length && isFrozen(world, player)) clearSteps("cooldown");
    const step = steps[0];
    // A later action must not take the turn of an earlier sampled step.
    if (step && !activeAction && isActionable(world, player) &&
        (!actions.length || step.ordinal < actions[0].ordinal)) {
      setMovementOrientations(world, player, step.dirs);
      return;
    }
    if (player[MOVABLE].orientations.length) {
      setMovementOrientations(world, player, []);
      writing(player[MOVABLE]).pendingOrientation = undefined;
    }
    if (!isActionable(world, player)) {
      const dead = isDead(world, player);
      if (!dead || actions[0]?.action.kind !== "interact") {
        for (const queued of actions.splice(0)) settle(queued, "invalid-target");
      }
      if (!dead || !player[ACTIONABLE].interactTriggered) {
        settle(activeAction, "native-block");
        activeAction = undefined;
      }
      writing(player[ACTIONABLE]).spellTriggered = false;
      writing(player[ACTIONABLE]).skillTriggered = false;
      if (!dead) writing(player[ACTIONABLE]).interactTriggered = false;
      writing(player[PLAYER]).actionTriggered = undefined;
    }
    if (actions.length || triggered()) {
      if (frame[REFERENCE].suspensionCounter === 0)
        writing(frame[REFERENCE]).suspensionCounter = 1;
      writing(frame[REFERENCE]).suspended = false;
    }
    if (
      !actions.length ||
      lastActionGeneration === frame[RENDERABLE].generation ||
      triggered()
    )
      return;
    const next = actions.shift()!;
    const { action } = next;
    const popup = world.getEntityByIdAndComponents(player[PLAYER].popup, [
      POPUP,
    ]);
    if (
      !popup &&
      [
        "close",
        "left",
        "right",
      ].includes(action.kind)
    )
      return settle(next, "invalid-target");
    if (action.kind === "use" && action.index !== undefined && action.index > 9)
      return settle(next, "invalid-target");
    lastActionGeneration = frame[RENDERABLE].generation;
    if (!requestAction(world, player, action)) return settle(next, "native-block");
    activeAction = next;
  };
  const nativeIntents = (tick: number, repeatOrdinal: number): NativeIntent[] => {
    const player = world.getEntityByIdAndComponents(playerId, [PLAYER, MOVABLE, ACTIONABLE]);
    if (!player) return [];
    const movement = player[MOVABLE];
    const frame = world.getEntityByIdAndComponents(movement.reference, [RENDERABLE]);
    const generation = frame?.[RENDERABLE].generation;
    if (generation === undefined) return [];
    const referenceReady = generation !== beforeTick && generation !== movement.lastInteraction;
    const intents: NativeIntent[] = [];
    const pending = activeAction;
    const actionReady = (referenceReady || isStrikingAnvil(world, player)) && (
      isActionable(world, player) ||
      (pending?.action.kind === "interact" && isDead(world, player))
    ) && isTriggered(player);
    if (pending && actionReady && !applyPopupTarget(world, player, pending.action)) {
      settle(pending, "invalid-target");
      activeAction = undefined;
      clearTriggers(player);
      return intents;
    }
    if (pending && actionReady) {
      if ("direction" in pending.action && pending.action.direction && player.ORIENTABLE)
        writing(player.ORIENTABLE).facing = pending.action.direction;
      intents.push({
        kind: "verb",
        verb: pending.action.kind,
        rank: { ordinal: pending.ordinal, eligible: writing(pending).eligible ??= tick },
        resolve: pending.resolve && ((effectId) => commit(pending, effectId)),
        defer: () => {
          clearTriggers(player);
          activeAction = undefined;
          actions.unshift(pending);
        },
      });
    } else if (pending?.resolve && isTriggered(player)) {
      // Some popup paths also wake on a redraw. They must not see an
      // unpermitted command before its native reference (except anvil strikes).
      clearTriggers(player);
      activeAction = undefined;
      lastActionGeneration = -1;
      actions.unshift(pending);
    }
    const dirs = movement.orientations.length ? movement.orientations :
      movement.pendingOrientation ? [movement.pendingOrientation] : [];
    if (referenceReady && dirs.length && !movement.momentum && isActionable(world, player)) {
      const current = steps[0];
      attempted = current;
      const { ordinal = repeatOrdinal, eligible = tick } = current ?? {};
      intents.push({
        kind: "motion",
        dirs,
        rank: { ordinal, eligible },
        resolve: current && ((result, nativeRef) => {
          motion = { axisSeq: current.seq, nativeRef, tick, result };
          commit(current);
        }),
        defer: () => {
          writing(movement);
          movement.orientations = [];
          movement.pendingOrientation = undefined;
          attempted = undefined;
          if (current) writing(current).eligible = eligible;
        },
      });
    }
    return intents;
  };
  return {
    // A rollback may resume between two inputs waiting on the same turn.
    checkpoint() {
      const queue = actions.map(action => ({ ...action }));
      const movement = steps.map(step => ({ ...step }));
      const active = activeAction && { ...activeAction };
      const generation = lastActionGeneration;
      const last = motion;
      return () => {
        actions.splice(0, actions.length, ...queue.map(action => ({ ...action })));
        steps.splice(0, steps.length, ...movement.map(step => ({ ...step })));
        activeAction = active && { ...active };
        lastActionGeneration = generation;
        motion = last;
        attempted = undefined;
      };
    },
    get motion() { return motion; },
    get expiry() {
      return Math.min(activeAction?.deadline ?? Infinity, actions[0]?.deadline ?? Infinity, steps[0]?.deadline ?? Infinity);
    },
    enqueueStep,
    clearSteps,
    finishNative() {
      // Combat or another system may have consumed this turn before Movement.
      if (attempted) {
        settle(attempted, "native-block");
        writing(steps).shift();
        attempted = undefined;
      }
      if (activeAction?.resolve && !isTriggered(world.getEntityById(playerId))) {
        settle(activeAction, "native-block");
        activeAction = undefined;
      }
    },
    enqueueCommand,
    setClock(now: number, tick: number) {
      commandNow = now;
      commandTick = tick;
    },
    nativeIntents,
    release,
    onUpdate,
  };
};
