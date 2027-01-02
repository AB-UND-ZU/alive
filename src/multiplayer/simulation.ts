import { isEffect } from "./effects";
import type { World } from "../engine/ecs";
import { combine } from "../game/math/std";
import { getLootable } from "../engine/systems/collect";
import { Orientation, orientations, orientationPoints } from "../engine/components/orientable";
import { setMovementOrientations } from "../engine/systems/movement";
import { createRng } from "../game/math/rng";
import { systemsFrame } from "../renderers/interface/clock";

const clientFrame = Math.round(systemsFrame);

export const actions = [
  "spell",
  "skill",
  "interact",
  "inspect",
  "use",
  "equip",
  "gear",
  "stats",
  "map",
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
export type Action = (typeof actions)[number];
export type Input =
  | { move: Orientation; take?: number }
  | {
      action: Action;
      target?: number;
      index?: number;
      offset?: number;
      tab?: number;
      choice?: string;
    };
export type Command = Input & { seq: number; view: number };

export type Controller = {
  move: (directions: Orientation[]) => void;
  act: (input: Input) => void;
  advance: (delta?: number, paused?: boolean) => number;
  replaying: boolean;
  stop: () => void;
  stats?: { ping: number; rollbacks: number };
};

export function validInput(input: Command) {
  if (!input || !Number.isSafeInteger(input.seq) || !Number.isSafeInteger(input.view)) return false;
  if ("move" in input)
    return (
      orientations.includes(input.move) &&
      (input.take === undefined || Number.isSafeInteger(input.take))
    );
  if (!actions.includes(input.action)) return false;
  if (input.target !== undefined && !Number.isSafeInteger(input.target)) return false;
  if (input.choice !== undefined && typeof input.choice !== "string") return false;
  if (input.action === "scroll")
    return (
      input.index !== undefined &&
      Number.isFinite(input.index) &&
      input.index >= 0 &&
      input.index <= 1
    );
  return [input.tab, input.index, input.offset].every(
    (n) => n === undefined || (Number.isInteger(n) && Math.abs(n) <= 1000)
  );
}

export function actor(world: World, id: number) {
  return world.getEntityByIdAndComponents(id, ["PLAYER", "MOVABLE", "POSITION", "ACTIONABLE"]);
}

export function readyIn(world: World, id: number) {
  const hero = actor(world, id);
  if (!hero) return Infinity;
  const frame = world.assertByIdAndComponents(hero.MOVABLE.reference, ["REFERENCE"]).REFERENCE;
  return Math.max(0, Math.ceil(frame.tick - frame.delta));
}

export function pickupAt(world: World, id: number, move: Orientation) {
  const hero = actor(world, id);
  if (!hero || hero.PLAYER.popup) return;
  const position = combine(
    world.metadata.gameEntity.LEVEL.size,
    hero.POSITION,
    orientationPoints[move]
  );
  const loot = getLootable(world, position);
  return loot?.INVENTORY.items.at(-1);
}

// Give an intent exactly one turn. Holding a direction queues another intent
// only when the actor is ready, so a delayed release cannot invent more hits.
export function perform(world: World, id: number, input: Input) {
  const hero = actor(world, id);
  if (!hero || readyIn(world, id)) return false;
  const { PLAYER: player, ACTIONABLE: actions, MOVABLE: movable } = hero;
  const frame = world.assertByIdAndComponents(movable.reference, ["REFERENCE"]).REFERENCE;
  if ("move" in input) {
    if (input.take !== undefined && input.take !== pickupAt(world, id, input.move)) return false;
    setMovementOrientations(world, hero, [input.move]);
  } else {
    if (
      input.target !== targetOf(world, id, input.action) ||
      input.choice !== choiceOf(world, id, input.action)
    )
      return false;
    if (input.action === "spell") actions.spellTriggered = true;
    else if (input.action === "skill") actions.skillTriggered = true;
    else if (input.action === "interact") actions.interactTriggered = true;
    else {
      player.actionTriggered = input.action;
      player.tabTriggered = input.tab;
      player.contentTriggered = input.index;
      player.offsetTriggered = input.offset;
    }
  }
  frame.suspensionCounter = 1;
  frame.suspended = false;
  const effects = world.metadata.effects;
  if (effects && "seq" in input && typeof input.seq === "number")
    effects.command = { player: id, seq: input.seq };
  try {
    tick(world, 0);
  } finally {
    if (effects) effects.command = undefined;
    movable.orientations = [];
  }
  return true;
}

export function choiceOf(world: World, id: number, action: Action) {
  if (!["content", "right", "interact"].includes(action)) return;
  const hero = actor(world, id);
  const popup = world.getEntityById(hero?.PLAYER.popup)?.POPUP;
  if (!popup) return;
  const tab = popup.tabs[popup.horizontalIndex];
  const row = popup.verticalIndezes[popup.horizontalIndex];
  const item = tab === "sell" ? hero?.INVENTORY?.items[row] : undefined;
  return [tab, row, item].join("/");
}

export function targetOf(world: World, id: number, action: Action) {
  const hero = actor(world, id);
  if (!hero) return;
  const a = hero.ACTIONABLE;
  return hero.PLAYER.popup ?? (action === "interact" ? a.unlock ?? a.popup ?? a.plant : undefined);
}

// If a delayed entry agrees with a landing already shown, replay that
// automatic turn now. Movement still checks the destination for obstructions.
export function replayLanding(world: World, id: number, shown: { x: number; y: number }) {
  const hero = actor(world, id);
  const direction = hero?.MOVABLE.momentum;
  if (!hero || !direction) return;
  const next = combine(world.metadata.gameEntity.LEVEL.size, hero.POSITION, orientationPoints[direction]);
  if (shown.x !== next.x || shown.y !== next.y) return;
  const frame = world.assertByIdAndComponents(hero.MOVABLE.reference, ["REFERENCE"]).REFERENCE;
  const remaining = frame.tick - frame.delta;
  frame.delta = frame.tick;
  tick(world, 0);
  // The next input must still wait for the server's turn.
  frame.delta -= remaining;
}

function tick(world: World, delta: number) {
  const random = Math.random;
  Math.random = createRng(world.metadata.elapsed + delta);
  try {
    world.update(delta);
  } finally {
    Math.random = random;
    world.metadata.reader = undefined;
  }
}

// Idle worlds sleep until a reference is due. Active sequences need sub-turn
// work (flying items, spells and popup animation).
export function nextDeadline(world: World) {
  let wait = Infinity;
  for (const { REFERENCE: r } of world.getEntities(["REFERENCE"])) {
    if (r.tick > 0 && !r.suspended) wait = Math.min(wait, Math.max(1, Math.ceil(r.tick - r.delta)));
  }
  // The live client draws every phase, including the gap between two
  // sequences. Only the server and replay can skip cosmetic frames.
  const controller = world.metadata.controller;
  if (controller && !controller.replaying)
    return Math.min(wait, clientFrame - (world.metadata.elapsed % clientFrame));

  for (const e of world.getEntities(["SEQUENCABLE_ACTIVE", "SEQUENCABLE"])) {
    if (
      Object.keys(e.SEQUENCABLE.states).some(
        (key) =>
          !["pointer", "focus", "discovery", "dialog", "splash"].includes(key) &&
          !(controller?.replaying && (isEffect(key) || ["interact", "message", "vision"].includes(key)))
      )
    ) {
      return Math.min(wait, 50 - (world.metadata.elapsed % 50));
    }
  }
  return wait;
}

export function advanceTo(world: World, time: number) {
  while (world.metadata.elapsed < time) {
    tick(world, Math.min(time - world.metadata.elapsed, nextDeadline(world)));
  }
}
