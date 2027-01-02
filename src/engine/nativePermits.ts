import { combine } from "../game/math/std";
import { orientationPoints } from "./components/orientable";
import type { Position } from "./components/position";
import type { World } from "./ecs";
import type { TypedEntity } from "./entities";
import { getDisplacable } from "./systems/push";
import type { createPlayerInput, NativeIntent } from "./actorInput";
import { compareNativeRanks, NativeOrder, withNativeOrder } from "./nativeOrder";

type Actor = TypedEntity<"POSITION" | "PLAYER" | "ACTIONABLE">;
type Candidate = {
  id: number;
  intent: NativeIntent;
  cells: number[];
  exclusive?: boolean;
};

const candidateFor = (world: World, actor: Actor, intent: NativeIntent): Candidate => {
  const id = world.getEntityId(actor);
  const size = world.metadata.gameEntity.LEVEL.size;
  const cell = ({ x, y }: Position) => x * size + y;
  if (intent.kind === "motion" && !actor.PLAYER.popup) {
    const targets = intent.dirs.map((direction) =>
      combine(size, actor.POSITION, orientationPoints[direction])
    );
    const box = getDisplacable(world, targets[0]);
    const pushed = box ? [combine(size, targets[0], orientationPoints[intent.dirs[0]])] : [];
    return {
      id, intent,
      cells: [actor.POSITION, ...targets, ...pushed].map(cell),
      exclusive: !!box,
    };
  }
  if (intent.kind === "verb" && intent.verb === "interact") {
    const gate = world.getEntityByIdAndComponents(actor.ACTIONABLE.unlock, ["LOCKABLE", "POSITION"]);
    if (gate && actor.PLAYER.interact?.active === world.getEntityId(gate))
      return { id, intent, cells: [cell(gate.POSITION)], exclusive: true };
  }
  return { id, intent, cells: [] };
};

// Trigger, Popup, Collect and Movement already order their own attempts.
// Opening a gate or pushing a box can change passability before Movement.
const conflicts = (first: Candidate, next: Candidate) =>
  first.id !== next.id && (first.exclusive || next.exclusive) &&
  (first.intent.kind === "motion" || next.intent.kind === "motion") &&
  first.cells.some(cell => next.cells.includes(cell));

/** Resolve competing intents after the reference clocks advance. */
export const grantNativePermits = (
  world: World,
  actors: { actor: Actor; intents: NativeIntent[] }[]
) => {
  const candidates = actors.flatMap(({ actor, intents }) =>
    intents.map((intent) => candidateFor(world, actor, intent))
  );
  candidates.sort((a, b) => compareNativeRanks(a.intent.rank, b.intent.rank));
  const granted: Candidate[] = [];
  const order = new Map<number, NativeOrder>();
  for (const candidate of candidates) {
    const { id, intent } = candidate;
    if (granted.some((earlier) => conflicts(earlier, candidate))) {
      intent.defer();
      continue;
    }
    granted.push(candidate);
    const ranks = order.get(id) || {};
    ranks[intent.kind === "motion" ? "movement" : "action"] = intent.rank;
    if (intent.kind === "motion") ranks.motion = intent.resolve;
    else ranks.verb = intent.resolve;
    order.set(id, ranks);
  }
  return order;
};

export type ActorSlot = {
  world: World;
  id: number;
  seat: number;
  input: ReturnType<typeof createPlayerInput>;
};

// Both ends grant contact and actions after AI and before trigger systems.
export function runActors(world: World, slots: Iterable<ActorSlot>, tick: number, cutoff: number, delta: number) {
  const active = [...slots].filter(slot => slot.world === world);
  withNativeOrder(world, () => {
    const actors = active.flatMap(slot => {
      const actor = world.getEntityByIdAndComponents(slot.id, ["POSITION", "PLAYER", "ACTIONABLE"]);
      if (!actor) return [];
      const intents = slot.input.nativeIntents(tick, cutoff + slot.seat);
      return intents.length ? [{ actor, intents }] : [];
    });
    return grantNativePermits(world, actors);
  }, () => world.update(delta));
  for (const { input } of active) input.finishNative();
}
