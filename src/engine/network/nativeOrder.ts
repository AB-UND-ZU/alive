import type { World } from "../ecs";
import type { TypedEntity } from "../entities";

export type NativeRank = { eligible: number; ordinal: number };
export type NativeOrder = { movement?: NativeRank; action?: NativeRank };
const nativeOrder = new WeakMap<World, {
  prepare: () => ReadonlyMap<number, NativeOrder>;
  ranks?: ReadonlyMap<number, NativeOrder>;
}>();

export const compareNativeRanks = (a: NativeRank, b: NativeRank) =>
  a.eligible - b.eligible || a.ordinal - b.ordinal;

export const prepareNativeOrder = (world: World) => {
  const active = nativeOrder.get(world);
  if (active) active.ranks = active.prepare();
};

export const withNativeOrder = (
  world: World,
  prepare: () => ReadonlyMap<number, NativeOrder>,
  update: () => void
) => {
  nativeOrder.set(world, { prepare });
  try {
    update();
  } finally {
    nativeOrder.delete(world);
  }
};

/** Keep NPCs and forced movement in their native slots. Only rank hosted attempts. */
export const orderNativeAttempts = <T extends TypedEntity<"MOVABLE">>(
  world: World,
  entities: T[],
  phase: "movement" | "action" | "popup"
): T[] => {
  const order = nativeOrder.get(world)?.ranks;
  if (!order || order.size < 2) return entities;
  const ranked: { entity: T; rank: NativeRank; index: number }[] = [];
  entities.forEach((entity, index) => {
    if (entity.MOVABLE.momentum) return;
    const intents = order.get(world.getEntityId(entity));
    const rank = phase === "popup" ? intents?.action ?? intents?.movement : intents?.[phase];
    if (rank) ranked.push({ entity, rank, index });
  });
  if (ranked.length < 2) return entities;
  const result = [...entities];
  const slots = ranked.map(({ index }) => index);
  ranked.sort((a, b) => compareNativeRanks(a.rank, b.rank));
  ranked.forEach(({ entity }, index) => {
    result[slots[index]] = entity;
  });
  return result;
};
