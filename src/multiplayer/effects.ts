import type { World } from "../engine/ecs";
import type { Position } from "../engine/components/position";
import type { Sequencable, SequenceState } from "../engine/components/sequencable";
import type { TypedEntity } from "../engine/entities";

// Only sequences whose result is visual can run on the presentation clock.
// A future timestamp schedules a synchronized effect on the same clock.
export const timing = {
  melee: "immediate",
  marker: "immediate",
  swing: "immediate",
  flash: "synchronized",
} as const;

type Slot = keyof typeof timing;
export const isEffect = (slot: string): slot is Slot => Object.hasOwn(timing, slot);

export const isReaderSequence = (slot: string, owner: number, controlled?: number) =>
  slot === "dialog" || slot === "interact" || (slot === "message" && owner === controlled);

export type Effect = {
  id: number;
  at: number;
  owner: number;
  slot: Slot;
  name: SequenceState<unknown>["name"];
  args: unknown;
  command?: number;
  position?: Position;
};

type Prediction = Pick<Effect, "owner" | "slot" | "id">;

// One short queue per connected reader, drained when projecting the next update.
export function createEffects() {
  return {
    readers: new Map<number, Effect[]>(),
    command: undefined as { player: number; seq: number } | undefined,
    predicted: new Map<number, Prediction[]>(),
    incoming: undefined as number | undefined,
    last: 0,
  };
}

export const anchors = new WeakSet<TypedEntity>();
export const starts = new WeakMap<SequenceState<unknown>, number>();

export function recordEffect(
  world: World,
  entity: TypedEntity,
  slot: Slot,
  state: NonNullable<Sequencable["states"][Slot]>
) {
  const { effects, elapsed, controlled, renderTime } = world.metadata;
  if (!effects) return;
  const id = state.reference;
  const owner = world.getEntityId(entity);
  const { command, incoming } = effects;
  if (controlled) {
    starts.set(state, incoming ?? renderTime);
    if (command) {
      const list = effects.predicted.get(command.seq) ?? [];
      list.push({ owner, slot, id });
      effects.predicted.set(command.seq, list);
    }
    return;
  }

  if (!effects.readers.size) return;
  const effect: Effect = {
    id, owner, slot, at: elapsed, name: state.name,
    // Handlers can mutate nested arguments (for example, the blink sprites).
    args: JSON.parse(JSON.stringify(state.args)),
    position: slot === "marker" && entity.POSITION ? { ...entity.POSITION } : undefined,
  };
  for (const [player, queue] of effects.readers) {
    queue.push(command?.player === player ? { ...effect, command: command.seq } : effect);
  }
}
