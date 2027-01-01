import { createRng } from "../game/math/rng";
import type { LevelName } from "./components/level";
import type { CommandKey } from "./network/commandLedger";

// Elapsed is simulation time in ms. Several commits may share an instant.
// Transport revisions, client clocks and render generations are independent.
export type SimulationPoint = Readonly<{
  epoch: number;
  elapsed: number;
  commit: number;
}>;

// Namespace new games without drawing from any gameplay random stream.
let lastEpoch = 0;
export const startSimulation = (source?: SimulationPoint): SimulationPoint => {
  const epoch = source?.epoch ?? Math.max(Date.now(), lastEpoch + 1);
  lastEpoch = Math.max(epoch, lastEpoch);
  return { epoch, commit: source?.commit ?? 0, elapsed: source?.elapsed ?? 0 };
};

export const advanceSimulation = (point: SimulationPoint, elapsed: number): SimulationPoint => {
  if (!Number.isFinite(elapsed) || elapsed < point.elapsed)
    throw new RangeError("Simulation time must advance monotonically");
  return { epoch: point.epoch, elapsed, commit: point.commit + 1 };
};

// Authoritative ECS IDs increase within a realm and nextId survives restore.
// A peer's temporary presentation IDs must never enter a lifetime key.
export type Lifetime = readonly [epoch: number, realm: LevelName, entity: number];
export const lifetime = (point: SimulationPoint, realm: LevelName, entity: number): Lifetime => {
  if (!Number.isSafeInteger(entity) || entity < 0)
    throw new RangeError("Expected an authoritative entity ID");
  return [point.epoch, realm, entity];
};

export type Action = Readonly<{
  actor: Lifetime;
  turn: number;
  // Connections and scopes restart after load. Keep the opening commit.
  command?: CommandKey & { scope: number; openedAt: number };
}>;

// Match an input even when its authoritative turn moves. Autonomous actions
// have no command and instead use the actor's decision number.
export const actionKey = ({ actor, turn, command }: Action) =>
  JSON.stringify([actor, command ? [command.openedAt, command.conn, command.scope, command.seq] : turn]);

export const effectKey = (action: Action, phase: string, occurrence = 0) =>
  JSON.stringify([actionKey(action), phase, occurrence]);

// A predicted child keeps its birth identity when its server ID arrives.
export type Spawn = readonly [cause: string, child: number];

// FNV-1a over UTF-16 code units of a fixed tuple, followed by Mulberry32.
// Index each draw directly so a skipped neighbour or a replay cannot shift it.
export const decisionDraw = (
  seed: number,
  actor: Lifetime | Spawn,
  decision: number,
  choice: string,
  index = 0
) => {
  const key = JSON.stringify([seed, actor, decision, choice, index]);
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++)
    hash = Math.imul(hash ^ key.charCodeAt(i), 0x01000193);
  return createRng(hash)();
};
