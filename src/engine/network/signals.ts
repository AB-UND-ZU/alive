import { Material, Element, materials, elements } from "../components/item";
import type { World } from "../ecs";
import type { Orientation } from "../components/orientable";
import type { LevelName } from "../components/level";
import type { SimulationPoint } from "../simulation";
import type { EffectEvent, Waypoint } from "./networkState";
import type { ViewInput } from "./views";
import { isWireInteger, isWireRecord } from "../protocol";
import { orientations } from "../components/orientable";

export type Signal = {
  kind: "move" | "impact" | "launch";
  actor: number;
  cell: number;
  origin: number;
  turn: number;
  next: number;
  event?: number;
  cast?: { id: number; name: "castBolt1" | "castBeam1"; orientation: Orientation;
    range: number; duration: number; material?: Material; element?: Element };
  bump?: Orientation;
};

export function isSignal(value: unknown): value is Signal {
  return isWireRecord(value) && (value.kind === "move" || value.kind === "impact" || value.kind === "launch") &&
    isWireInteger(value.actor) && isWireInteger(value.cell) && isWireInteger(value.origin) &&
    isWireInteger(value.turn) && typeof value.next === "number" && Number.isFinite(value.next) &&
    (value.event === undefined || isWireInteger(value.event)) &&
    (value.cast === undefined || validCast(value.cast)) &&
    (value.bump === undefined || orientations.some(o => o === value.bump));
}

function validCast(value: unknown) {
  return isWireRecord(value) && isWireInteger(value.id) &&
    (value.name === "castBolt1" || value.name === "castBeam1") &&
    orientations.some(o => o === value.orientation) &&
    isWireInteger(value.range, 256) && isWireInteger(value.duration, 60000) &&
    (value.material === undefined || materials.some(m => m === value.material)) &&
    (value.element === undefined || elements.some(e => e === value.element));
}

// The authority produces one list of public facts per realm. The socket
// worker intersects them with current sight, independently of scene ACKs.
export function createSignals() {
  const last = new WeakMap<object, { scope: number; sight?: Record<number, true> }>();
  return (tick: number, point: SimulationPoint, inputs: ReadonlyMap<string, ViewInput>,
    sessions: ReadonlyMap<string, { scope: number }>, paths: WeakMap<World, Waypoint[]>,
    effects: WeakMap<World, EffectEvent[]>) => {
    const masks: { scope: number; realm: LevelName; actor: number; cells: number[] }[] = [];
    const groups = new Map<World, Signal[]>();
    const add = (world: World, rows: Signal[], kind: Signal["kind"], id: number, cell?: number, event?: number) => {
      if (rows.length >= 256) return;
      const source = world.getEntityById(id);
      const caster = source?.CASTABLE?.caster ?? id;
      const actor = world.getEntityByIdAndComponents(caster, ["POSITION", "MOVABLE"]);
      if (!actor || (!actor.NPC && !actor.PLAYER)) return;
      const { size } = world.metadata.gameEntity.LEVEL;
      const origin = actor.POSITION.x * size + actor.POSITION.y;
      const ref = world.getEntityById(actor.MOVABLE.reference);
      const clock = ref?.REFERENCE;
      const next = point.elapsed + (clock ? Math.max(0, clock.tick - clock.delta) : 0);
      const states = kind === "launch" && source?.SEQUENCABLE?.states;
      const spell = states && (states.spell ?? states.aura);
      const orientation = source?.ORIENTABLE?.facing;
      let cast: Signal["cast"];
      if (spell && orientation && (spell.name === "castBolt1" || spell.name === "castBeam1")) {
        const { range, duration, material, element } = spell.args;
        cast = { id, name: spell.name, orientation, range, duration, material, element };
      }
      rows.push({ kind, actor: caster, cell: cell ?? origin, origin, event, cast,
        turn: ref?.RENDERABLE?.generation ?? tick, next,
        bump: kind === "impact" && caster === id ? actor.BUMPABLE?.orientation : undefined });
    };
    for (const [id, slot] of inputs) {
      const session = sessions.get(id);
      if (!session) continue;
      const { world } = slot;
      const sight = world.getEntityById(slot.id)?.PLAYER?.sight;
      const previous = last.get(slot);
      if (!previous || previous.scope !== session.scope || previous.sight !== sight) {
        last.set(slot, { scope: session.scope, sight });
        masks.push({ scope: session.scope, actor: slot.id, realm: world.metadata.gameEntity.LEVEL.name,
          cells: Object.keys(sight ?? {}).map(Number) });
      }
      let rows = groups.get(world);
      if (!rows) {
        groups.set(world, rows = []);
        const path = paths.get(world);
        if (path) for (let i = path.length - 1; i >= 0 && path[i][0] === tick; i--)
          add(world, rows, "move", path[i][1], path[i][2]);
        const events = effects.get(world);
        if (events) for (let i = events.length - 1; i >= 0 && events[i].tick === tick; i--) {
          const { effect, source, cells, id } = events[i];
          if (source !== null && (effect === "impact" || effect === "launch"))
            add(world, rows, effect, source, cells[0], id);
        }
        rows.reverse();
      }
      const motion = slot.input.motion;
      if (motion?.tick === tick && motion.result === "moved") add(world, rows, "move", slot.id);
    }
    const scenes = Array.from(groups, ([world, rows]) => ({ realm: world.metadata.gameEntity.LEVEL.name, rows }));
    return { masks, scenes, commit: point.commit, time: point.elapsed, epoch: point.epoch };
  };
}
