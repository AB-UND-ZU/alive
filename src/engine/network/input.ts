import { isActionable } from "../systems/freeze";
import { isDead } from "../systems/damage";
import { POPUP } from "../components/popup";
import { frameWidth, frameHeight } from "../../game/assets/utils";
import { typeChat, navigateChat, completeChat, isStrikingAnvil } from "../systems/popup";
import {
  keyboardSize,
  keyboardPages,
  keyboardColumns,
  keyboardRows,
  getKeyFromIndex,
} from "../../game/assets/keyboard";
import type { World } from "../ecs";
import { ACTIONABLE } from "../components/actionable";
import { MOVABLE } from "../components/movable";
import { PLAYER } from "../components/player";
import { REFERENCE } from "../components/reference";
import { RENDERABLE } from "../components/renderable";
import { Orientation, orientations } from "../components/orientable";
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
export type PlayerInput = {
  sequence: number;
  move?: Orientation[];
  step?: Orientation[];
  action?: InputAction;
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

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const keys = (value: Record<string, unknown>, allowed: string[]) =>
  Object.keys(value).every((key) => allowed.includes(key));
const index = (value: unknown) =>
  value === undefined ||
  (Number.isSafeInteger(value) &&
    (value as number) >= 0 &&
    (value as number) <= 4096);

export const isPlayerInput = (value: unknown): value is PlayerInput => {
  if (
    !record(value) ||
    !keys(value, ["sequence", "move", "step", "action"]) ||
    !Number.isSafeInteger(value.sequence) ||
    (value.sequence as number) < 0
  )
    return false;
  if (
    value.step !== undefined &&
    (!Array.isArray(value.step) ||
      value.step.length < 1 ||
      value.step.length > 2 ||
      new Set(value.step).size !== value.step.length ||
      !value.step.every((entry) => orientations.includes(entry)))
  )
    return false;
  if (
    value.move !== undefined &&
    (!Array.isArray(value.move) ||
      value.move.length > 2 ||
      new Set(value.move).size !== value.move.length ||
      !value.move.every((entry) => orientations.includes(entry)))
  )
    return false;
  if (
    value.action !== undefined &&
    (!record(value.action) ||
      !keys(value.action, ["kind", "index", "indices", "offset", "tab"]) ||
      !inputActions.includes(value.action.kind as InputAction["kind"]) ||
      !(value.action.kind === "scroll"
        ? typeof value.action.index === "number" &&
          Number.isFinite(value.action.index) &&
          value.action.index >= 0 &&
          value.action.index <= 1
        : index(value.action.index)) ||
      !index(value.action.offset) ||
      !index(value.action.tab))
  )
    return false;
  if (
    record(value.action) &&
    value.action.kind === "text" &&
    value.action.index !== undefined &&
    ((value.action.index as number) >= keyboardSize * keyboardPages.length ||
      !getKeyFromIndex(value.action.index as number))
  )
    return false;
  if (
    record(value.action) &&
    value.action.indices !== undefined &&
    (value.action.kind !== "text" ||
      value.action.index !== undefined ||
      !Array.isArray(value.action.indices) ||
      value.action.indices.length > 128 ||
      !value.action.indices.every(
        (value) =>
          Number.isSafeInteger(value) &&
          value >= 0 &&
          value < keyboardSize * keyboardPages.length &&
          !!getKeyFromIndex(value)
      ))
  )
    return false;
  return (
    value.move !== undefined ||
    value.step !== undefined ||
    value.action !== undefined
  );
};

/** One bounded mailbox per authenticated player, driven only by server time. */
export const createPlayerInput = (world: World, playerId: number) => {
  let movementSequence = -1;
  let step:
    | {
        sequence: number;
        move: Orientation[];
        ordinal?: number;
        generation?: number;
        eligible?: number;
      }
    | undefined;
  const finishStep = () => {
    if (!step || step.generation === undefined) return;
    const player = world.getEntityById(playerId);
    const frame = world.getEntityById(player?.MOVABLE?.reference);
    if (frame?.RENDERABLE?.generation !== step.generation) {
      movementSequence = step.sequence;
      step = undefined;
      move = [];
      if (player?.MOVABLE) {
        player.MOVABLE.orientations = [];
        player.MOVABLE.pendingOrientation = undefined;
      }
    }
  };
  let received = -1;
  let move: Orientation[] = [];
  let tap: Orientation | undefined;
  let heldEdge: { ordinal: number; eligible?: number } | undefined;
  const actions: QueuedAction[] = [];
  let activeAction: QueuedAction | undefined;
  let beforeTick: number | undefined;
  let lastActionGeneration = -1;
  let lastMessageTime = -Infinity;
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

  const receive = (message: unknown, ordinal?: number) => {
    if (!isPlayerInput(message) || message.sequence <= received) return false;
    if (message.action && actions.length + Number(!!activeAction) >= 16)
      return false;
    const player = world.getEntityByIdAndComponents(playerId, [PLAYER]);
    if (
      player?.[PLAYER].naming &&
      (message.step?.length ||
        message.move?.length ||
        (message.action &&
          !["text", "type", "right", "left", "history"].includes(
            message.action.kind
          )))
    )
      return false;
    if (message.step && !step)
      step = { sequence: message.sequence, move: [...message.step], ordinal };
    received = message.sequence;
    lastMessageTime = world.metadata.elapsed;
    if (message.move) {
      if (message.move.length && message.move[0] !== move[0])
        tap = message.move[0];
      if (message.move.length && (message.move.length !== move.length ||
        message.move.some((direction, index) => direction !== move[index]))) {
        heldEdge = ordinal === undefined ? undefined : { ordinal };
      }
      move = [...message.move];
    }
    if (message.action)
      actions.push({
        action: {
          ...message.action,
          indices: message.action.indices && [...message.action.indices],
        },
        ordinal,
      });
    return true;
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
    if (step) movementSequence = step.sequence;
    step = undefined;
    move = [];
    tap = undefined;
    heldEdge = undefined;
    settle(activeAction, reason);
    for (const action of actions) settle(action, reason);
    actions.length = 0;
    activeAction = undefined;
    control = undefined;
    lastMessageTime = -Infinity;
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
    finishStep();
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
    // A stalled connection must not keep a character walking or replay old actions.
    if (!commandAxes && world.metadata.elapsed - lastMessageTime > 1000) release();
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
    if (step) {
      if (step.generation === undefined)
        step.generation = frame[RENDERABLE].generation;
      move = step.move;
      tap = move[0];
    }
    if (commandAxes) {
      control = commandAxes.control(commandNow, player[PLAYER].popup !== undefined);
      move = control?.held ? control.dirs : [];
      tap = control && !control.held ? control.dirs[0] : undefined;
      player[MOVABLE].pendingOrientation = undefined;
    }
    const wasMoving = player[MOVABLE].orientations.length > 0;
    player[MOVABLE].orientations = [...move];
    if (
      (wasMoving || commandAxes) &&
      !move.length &&
      !player[MOVABLE].momentum &&
      frame[REFERENCE].suspensionCounter === -1
    ) {
      frame[REFERENCE].suspensionCounter = player[MOVABLE].pendingOrientation
        ? 1
        : 0;
    }
    if (!commandAxes && world.metadata.elapsed - lastMessageTime > 1000)
      player[MOVABLE].pendingOrientation = undefined;
    if (move.length || tap) {
      if (tap) player[MOVABLE].pendingOrientation = tap;
      frame[REFERENCE].suspensionCounter = step ? 1 : move.length ? -1 : 1;
      tap = undefined;
      frame[REFERENCE].suspended = false;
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
        "up",
        "down",
        "content",
        "scroll",
        "tab",
        "backtab",
        "type",
      ].includes(action.kind)
    )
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
    else if (action.kind === "text") return;
    else if (action.kind === "spell") player[ACTIONABLE].spellTriggered = true;
    else if (action.kind === "skill") player[ACTIONABLE].skillTriggered = true;
    else if (action.kind === "interact")
      player[ACTIONABLE].interactTriggered = true;
    else {
      player[PLAYER].actionTriggered = action.kind;
      player[PLAYER].contentTriggered = action.index;
      player[PLAYER].offsetTriggered = action.offset;
      player[PLAYER].tabTriggered = action.tab;
    }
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
    const attempt = step;
    const dirs = movement.orientations.length ? movement.orientations :
      movement.pendingOrientation ? [movement.pendingOrientation] : [];
    if (referenceReady && dirs.length && !movement.momentum && isActionable(world, player)) {
      const current = control;
      const edge = !attempt ? current?.rank ?? heldEdge : undefined;
      if (attempt && attempt.ordinal === undefined) return intents;
      const ordinal = attempt?.ordinal ?? edge?.ordinal ?? repeatOrdinal;
      const eligible = attempt ? (attempt.eligible ??= tick) :
        edge?.eligible ?? tick;
      heldEdge = undefined;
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
          if (attempt) attempt.generation = generation;
          else if (current) current.defer({ ordinal, eligible });
          else {
            heldEdge = edge ?? { ordinal, eligible };
            if (!move.length) tap = dirs[0];
          }
        },
      });
    }
    return intents;
  };
  return {
    get movementSequence() {
      return movementSequence;
    },
    get motion() { return motion; },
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
    receive,
    release,
    onUpdate,
    finishStep,
    get received() {
      return received;
    },
  };
};
