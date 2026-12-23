import { isActionable } from "../systems/freeze";
import { isDead } from "../systems/damage";
import { POPUP } from "../components/popup";
import { frameWidth, frameHeight } from "../../game/assets/utils";
import { typeChat, navigateChat, completeChat } from "../systems/popup";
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
import type { NativeRank } from "./nativeOrder";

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

type QueuedAction = { action: InputAction; ordinal?: number; eligible?: number };
export type NativeIntent = { rank: NativeRank; defer: () => void } & (
  | { kind: "motion"; dirs: Orientation[] }
  | { kind: "verb"; verb: InputAction["kind"] }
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
  const actions: QueuedAction[] = [];
  let activeAction: QueuedAction | undefined;
  let beforeTick: number | undefined;
  let lastActionGeneration = -1;
  let lastMessageTime = -Infinity;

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
  const release = () => {
    if (step) movementSequence = step.sequence;
    step = undefined;
    move = [];
    tap = undefined;
    actions.length = 0;
    activeAction = undefined;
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
    if (world.metadata.elapsed - lastMessageTime > 1000) release();
    const triggered = () =>
      player[ACTIONABLE].spellTriggered ||
      player[ACTIONABLE].skillTriggered ||
      player[ACTIONABLE].interactTriggered ||
      player[PLAYER].actionTriggered;
    if (!triggered()) {
      activeAction = undefined;
      for (let count = 0; count < 4 && actions[0]?.action.kind === "text"; count++) {
        const { action: edit } = actions.shift()!;
        typeChat(world, player, edit.indices || edit.index);
      }
    }
    if (step) {
      if (step.generation === undefined)
        step.generation = frame[RENDERABLE].generation;
      move = step.move;
      tap = move[0];
    }
    const wasMoving = player[MOVABLE].orientations.length > 0;
    player[MOVABLE].orientations = [...move];
    if (
      wasMoving &&
      !move.length &&
      frame[REFERENCE].suspensionCounter === -1
    ) {
      frame[REFERENCE].suspensionCounter = player[MOVABLE].pendingOrientation
        ? 1
        : 0;
    }
    if (world.metadata.elapsed - lastMessageTime > 1000)
      player[MOVABLE].pendingOrientation = undefined;
    if (move.length || tap) {
      if (tap) player[MOVABLE].pendingOrientation = tap;
      frame[REFERENCE].suspensionCounter = step ? 1 : move.length ? -1 : 1;
      tap = undefined;
      frame[REFERENCE].suspended = false;
    }
    if (!isActionable(world, player)) {
      const dead = isDead(world, player);
      if (!dead || actions[0]?.action.kind !== "interact") actions.length = 0;
      if (!dead || !player[ACTIONABLE].interactTriggered) activeAction = undefined;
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
      return;
    if (
      action.kind === "tab" &&
      action.tab !== undefined &&
      (!popup || action.tab >= popup[POPUP].tabs.length)
    )
      return;
    if (
      action.kind === "content" &&
      (action.index === undefined ||
        action.offset === undefined ||
        action.index > frameHeight + 1 ||
        action.offset > frameWidth)
    )
      return;
    if (
      ["type", "chat"].includes(action.kind) &&
      ((action.index !== undefined && action.index >= keyboardColumns) ||
        (action.offset !== undefined && action.offset >= keyboardRows) ||
        (action.tab !== undefined && action.tab >= keyboardPages.length))
    )
      return;
    if (action.kind === "history" && action.index !== 0 && action.index !== 1)
      return;
    if (action.kind === "use" && action.index !== undefined && action.index > 9)
      return;
    lastActionGeneration = frame[RENDERABLE].generation;
    if (action.kind === "complete") completeChat(world, player);
    else if (action.kind === "history")
      navigateChat(world, player, action.index === 0 ? -1 : 1);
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
  const nativeIntents = (tick: number): NativeIntent[] => {
    const player = world.getEntityByIdAndComponents(playerId, [PLAYER, MOVABLE, ACTIONABLE]);
    if (!player) return [];
    const movement = player[MOVABLE];
    const frame = world.getEntityByIdAndComponents(movement.reference, [RENDERABLE]);
    const generation = frame?.[RENDERABLE].generation;
    if (generation === undefined || generation === beforeTick ||
        generation === movement.lastInteraction) return [];
    const intents: NativeIntent[] = [];
    const pending = activeAction;
    if (pending?.ordinal !== undefined && (
      isActionable(world, player) ||
      (pending.action.kind === "interact" && isDead(world, player))
    ) && (
      player[ACTIONABLE].spellTriggered || player[ACTIONABLE].skillTriggered ||
      player[ACTIONABLE].interactTriggered || player[PLAYER].actionTriggered
    )) {
      intents.push({
        kind: "verb",
        verb: pending.action.kind,
        rank: { ordinal: pending.ordinal, eligible: pending.eligible ??= tick },
        defer: () => {
          clearTriggers(player);
          activeAction = undefined;
          actions.unshift(pending);
        },
      });
    }
    const attempt = step;
    if (attempt?.ordinal !== undefined && !movement.momentum &&
        movement.orientations.length && isActionable(world, player)) {
      intents.push({
        kind: "motion",
        dirs: movement.orientations,
        rank: { ordinal: attempt.ordinal, eligible: attempt.eligible ??= tick },
        defer: () => {
          movement.orientations = [];
          movement.pendingOrientation = undefined;
          attempt.generation = generation;
        },
      });
    }
    return intents;
  };
  return {
    get movementSequence() {
      return movementSequence;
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
