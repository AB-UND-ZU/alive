import { combine } from "../../game/math/std";
import { orientationPoints } from "../components/orientable";
import type { Position } from "../components/position";
import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import { getDisplacable } from "../systems/push";
import type { NativeIntent } from "./input";
import { compareNativeRanks, NativeOrder } from "./nativeOrder";

type Actor = TypedEntity<"POSITION" | "PLAYER" | "ACTIONABLE">;
type Candidate = {
  id: number;
  intent: NativeIntent;
  phase: "movement" | "popup" | "trigger" | "mixed";
  cells?: number[];
  box?: number;
};

const candidateFor = (world: World, actor: Actor, intent: NativeIntent): Candidate => {
  const id = world.getEntityId(actor);
  const size = world.metadata.gameEntity.LEVEL.size;
  const cell = ({ x, y }: Position) => x * size + y;
  const popup = world.getEntityByIdAndComponents(actor.PLAYER.popup, ["POPUP", "POSITION"]);
  if (intent.kind === "motion" && !popup) {
    const targets = intent.dirs.map((direction) =>
      combine(size, actor.POSITION, orientationPoints[direction])
    );
    const box = getDisplacable(world, targets[0]);
    const pushed = box ? [combine(size, targets[0], orientationPoints[intent.dirs[0]])] : [];
    return {
      id, intent, phase: "movement",
      cells: [actor.POSITION, ...targets, ...pushed].map(cell),
      box: box && world.getEntityId(box),
    };
  }
  if (intent.kind === "motion" || ["right", "left", "up", "down", "tab", "backtab", "scroll", "close", "type"].includes(intent.verb)) {
    return { id, intent, phase: "popup" };
  }
  if (intent.verb === "interact") {
    const gate = world.getEntityByIdAndComponents(actor.ACTIONABLE.unlock, ["LOCKABLE", "POSITION"]);
    if (gate && actor.PLAYER.interact?.active === world.getEntityId(gate))
      return { id, intent, phase: "trigger", cells: [cell(gate.POSITION)] };
  }
  if (!popup && ["stats", "map", "gear", "inspect", "equip", "chat"].includes(intent.verb))
    return { id, intent, phase: "trigger", cells: [] };
  // Third-party effects and unproven targets may span systems. Do not infer a
  // disjoint write from a trigger flag, selected widget or the client's view.
  return { id, intent, phase: "mixed" };
};

const conflicts = (first: Candidate, next: Candidate) => {
  if (first.id === next.id) return false;
  // Push changes a box's orientation before the movement system consumes it.
  if (first.box !== undefined && first.box === next.box) return true;
  if (
    first.phase === next.phase && first.phase !== "mixed" &&
    first.phase !== "movement" &&
    first.box === undefined && next.box === undefined
  ) return false;
  if (first.cells?.length === 0 || next.cells?.length === 0)
    return false;
  return !first.cells || !next.cells || first.cells.some((cell) => next.cells!.includes(cell));
};

/** Runs only for an authoritative world, after its reference clocks advance. */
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
