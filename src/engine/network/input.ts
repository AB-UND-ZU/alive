import { actorTick } from "./axes";
import { requestAction } from "../playerInput";
import { setMovementOrientations } from "../systems/movement";
import { isActionable } from "../systems/freeze";
import { isDead } from "../systems/damage";
import { POPUP } from "../components/popup";
import { activeMap } from "../mapPresentation";
import { frameWidth, frameHeight } from "../../game/assets/utils";
import { typeChat, navigateChat, completeChat, isStrikingAnvil } from "../systems/popup";
import {
  keyboardPages,
  keyboardColumns,
  keyboardRows,
} from "../../game/assets/keyboard";
import type { World } from "../ecs";
import { ACTIONABLE } from "../components/actionable";
import { MOVABLE } from "../components/movable";
import { PLAYER } from "../components/player";
import { REFERENCE } from "../components/reference";
import { RENDERABLE } from "../components/renderable";
import { Orientation } from "../components/orientable";
import { NativeRank, popupResult } from "./nativeOrder";
import type { createAxesLease } from "./axes";
import type { NativeVerb } from "./protocol";
import type { TerminalResult } from "./commandLedger";

export const inputActions = [
  "text",
  "history",
  "complete",
  "spell",
  "skill",
  "interact",
  "inspect",
  "use",
  "equip",
  "gear",
  "stats",
  "map",
  "chat",
  "type",
  "close",
  "left",
  "right",
  "up",
  "down",
  "content",
  "scroll",
  "tab",
  "backtab",
] as const;
export type InputAction = {
  kind: (typeof inputActions)[number];
  index?: number;
  indices?: number[];
  offset?: number;
  tab?: number;
};

type QueuedAction = {
  action: InputAction;
  ordinal?: number;
  eligible?: number;
  deadline?: number;
  resolve?: (result: TerminalResult) => void;
};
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
  let commandAxes: ReturnType<typeof createAxesLease> | undefined;
  let control: ReturnType<NonNullable<typeof commandAxes>["control"]>;
  let motion: Motion | null = null;
  let commandNow = 0;
  let commandTick = 0;

  const commit = (queued: QueuedAction, effectId?: number) => {
    const tick = commandTick;
    queued.resolve?.(effectId === undefined
      ? { status: "applied", reason: "ok", attemptTick: tick, commitTick: tick }
      : { status: "started", reason: "ok", attemptTick: tick, commitTick: tick, effectId });
    queued.resolve = undefined;
  };

  const settle = (queued: QueuedAction | undefined, reason: "invalid-target" | "native-block" | "cooldown" | "paused" | "disconnect" | "transfer") => {
    queued?.resolve?.({
      status: reason === "cooldown" ? "expired" : reason === "native-block" ? "blocked" :
        reason === "invalid-target" ? "rejected" : "canceled",
      reason, commitTick: null, attemptTick: reason === "invalid-target" || reason === "native-block" ? commandTick : null,
    });
  };
  const enqueueCommand = (verb: NativeVerb, ordinal: number, deadline: number, resolve: NonNullable<QueuedAction["resolve"]>) => {
    const player = world.getEntityByIdAndComponents(playerId, [PLAYER]);
    if (!player || (player[PLAYER].naming && !["text", "type", "right", "left", "history"].includes(verb.kind))) return false;
    const action = "erase" in verb ? { kind: "text" as const } : verb;
    actions.push({ action, ordinal, deadline, resolve });
    return true;
  };

  const editPopup = (queued: QueuedAction, player: Parameters<typeof popupResult>[1], edit: () => void) => {
    const before = queued.resolve && popupResult(world, player);
    edit();
    if (before !== undefined && before !== popupResult(world, player)) commit(queued);
    else settle(queued, "native-block");
  };

  const clearTriggers = (player = world.getEntityById(playerId)) => {
    if (player?.[ACTIONABLE]) {
      player[ACTIONABLE].spellTriggered = false;
      player[ACTIONABLE].skillTriggered = false;
      player[ACTIONABLE].interactTriggered = false;
    }
    if (player?.[PLAYER]) {
      player[PLAYER].actionTriggered = undefined;
      player[PLAYER].tabTriggered = undefined;
      player[PLAYER].contentTriggered = undefined;
      player[PLAYER].offsetTriggered = undefined;
    }
  };
  const isTriggered = (player: ReturnType<typeof world.getEntityById> | undefined) =>
    player?.ACTIONABLE?.spellTriggered || player?.ACTIONABLE?.skillTriggered ||
    player?.ACTIONABLE?.interactTriggered || player?.PLAYER?.actionTriggered;

  const release = (reason: "disconnect" | "transfer" | "paused" = "disconnect") => {
    settle(activeAction, reason);
    for (const action of actions) settle(action, reason);
    actions.length = 0;
    activeAction = undefined;
    control = undefined;
    const player = world.getEntityById(playerId);
    clearTriggers(player);
    if (player?.[MOVABLE]) {
      player[MOVABLE].orientations = [];
      player[MOVABLE].pendingOrientation = undefined;
      const frame = world.getEntityByIdAndComponents(
        player[MOVABLE].reference,
        [REFERENCE]
      );
      if (frame && !player[MOVABLE].momentum)
        frame[REFERENCE].suspensionCounter = 0;
    }
  };
  const onUpdate = () => {
    const player = world.getEntityByIdAndComponents(playerId, [
      PLAYER,
      MOVABLE,
      ACTIONABLE,
    ]);
    if (!player) {
      release();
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
      for (let count = 0; count < 4 && actions[0]?.action.kind === "text"; count++) {
        const queued = actions.shift()!;
        editPopup(queued, player, () => typeChat(world, player, queued.action.indices || queued.action.index));
      }
    }
    control = commandAxes?.control(commandNow, player[PLAYER].popup !== undefined);
    if (commandAxes) {
      const directions = control?.held ? control.dirs : [];
      const held = player[MOVABLE].orientations;
      if (control && !control.held && player[MOVABLE].pendingOrientation !== control.dirs[0]) {
        // Both press and release arrived before the same host update.
        setMovementOrientations(world, player, control.dirs);
      }
      if (held.length !== directions.length || held.some((dir, i) => dir !== directions[i]) ||
          (control && !control.held)) {
        setMovementOrientations(world, player, directions);
      }
      if (control && !control.held && control.rank?.eligible !== undefined) {
        // This tap was eligible but another actor won the contested turn.
        frame[REFERENCE].suspensionCounter = 1;
      } else if (control && !control.held && frame[REFERENCE].suspensionCounter === 0) {
        player[MOVABLE].pendingOrientation = undefined;
        control.take();
      }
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
      player[ACTIONABLE].spellTriggered = false;
      player[ACTIONABLE].skillTriggered = false;
      if (!dead) player[ACTIONABLE].interactTriggered = false;
      player[PLAYER].actionTriggered = undefined;
    }
    if (actions.length || triggered()) {
      if (frame[REFERENCE].suspensionCounter === 0)
        frame[REFERENCE].suspensionCounter = 1;
      frame[REFERENCE].suspended = false;
    }
    if (
      actions[0]?.action.kind === "text" ||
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
        "content",
        "scroll",
        "tab",
        "backtab",
        "type",
      ].includes(action.kind)
    )
      return settle(next, "invalid-target");
    // Zoom is a native queued action and must not turn into Chat history or
    // another tab's navigation if an earlier action changed the dialog.
    if ((action.kind === "up" || action.kind === "down") && !activeMap(world, playerId))
      return settle(next, "invalid-target");
    if (
      action.kind === "tab" &&
      action.tab !== undefined &&
      (!popup || action.tab >= popup[POPUP].tabs.length)
    )
      return settle(next, "invalid-target");
    if (
      action.kind === "content" &&
      (action.index === undefined ||
        action.offset === undefined ||
        action.index > frameHeight + 1 ||
        action.offset > frameWidth)
    )
      return settle(next, "invalid-target");
    if (
      ["type", "chat"].includes(action.kind) &&
      ((action.index !== undefined && action.index >= keyboardColumns) ||
        (action.offset !== undefined && action.offset >= keyboardRows) ||
        (action.tab !== undefined && action.tab >= keyboardPages.length))
    )
      return settle(next, "invalid-target");
    if (action.kind === "history" && action.index !== 0 && action.index !== 1)
      return settle(next, "invalid-target");
    if (action.kind === "use" && action.index !== undefined && action.index > 9)
      return settle(next, "invalid-target");
    lastActionGeneration = frame[RENDERABLE].generation;
    if (action.kind === "complete") editPopup(next, player, () => completeChat(world, player));
    else if (action.kind === "history")
      editPopup(next, player, () => navigateChat(world, player, action.index === 0 ? -1 : 1));
    else if (!requestAction(world, player, action)) return settle(next, "native-block");
    if (triggered()) activeAction = next;
    if (frame[REFERENCE].suspensionCounter !== -1)
      frame[REFERENCE].suspensionCounter = 1;
    frame[REFERENCE].suspended = false;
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
    if (pending?.ordinal !== undefined && actionReady) {
      intents.push({
        kind: "verb",
        verb: pending.action.kind,
        rank: { ordinal: pending.ordinal, eligible: pending.eligible ??= tick },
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
      const current = control;
      const { ordinal = repeatOrdinal, eligible = tick } = current?.rank ?? {};
      intents.push({
        kind: "motion",
        dirs,
        rank: { ordinal, eligible },
        resolve: current && ((result, nativeRef) => {
          current.take();
          motion = { axisSeq: current.seq, nativeRef, tick, result };
        }),
        defer: () => {
          movement.orientations = [];
          movement.pendingOrientation = undefined;
          current?.defer({ ordinal, eligible });
        },
      });
    }
    return intents;
  };
  return {
    get motion() { return motion; },
    actorTick: () => actorTick(world, playerId),
    allowsAxes() { return !world.getEntityById(playerId)?.PLAYER?.naming; },
    finishNative() {
      if (activeAction?.resolve && !isTriggered(world.getEntityById(playerId))) {
        settle(activeAction, "native-block");
        activeAction = undefined;
      }
    },
    enqueueCommand,
    setAxes(axes: NonNullable<typeof commandAxes>, now: number, tick: number) {
      commandAxes = axes;
      commandNow = now;
      commandTick = tick;
    },
    nativeIntents,
    release,
    onUpdate,
  };
};
