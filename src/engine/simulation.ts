import type { LevelName } from "./components/level";
import type { CommandKey } from "./network/commandLedger";

// Elapsed is simulation time in ms. Several commits may share an instant.
// Transport revisions, client clocks and render generations are independent.
export type SimulationPoint = Readonly<{
  epoch: number;
  elapsed: number;
  commit: number;
}>;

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
  command?: CommandKey & { scope: number };
}>;

// Match an input even when its authoritative turn moves. Autonomous actions
// have no command and instead use the actor's decision number.
export const actionKey = ({ actor, turn, command }: Action) =>
  JSON.stringify([actor, command ? [command.conn, command.scope, command.seq] : turn]);

export const effectKey = (action: Action, phase: string, occurrence = 0) =>
  JSON.stringify([actionKey(action), phase, occurrence]);
