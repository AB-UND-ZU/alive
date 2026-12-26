import type { World } from "./ecs";
import type { TypedEntity } from "./entities";
import type { Motion } from "./actorInput";

export type NativeRank = { eligible: number; ordinal: number };
export type NativeOrder = {
  movement?: NativeRank;
  action?: NativeRank;
  motion?: (result: Motion["result"], nativeRef: number) => void;
  verb?: (effectId?: number) => void;
};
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

export const reportNativeMotion = (world: World, entity: TypedEntity<"MOVABLE">, nativeRef: number, result: Motion["result"]) => {
  const ranks = nativeOrder.get(world)?.ranks;
  if (!ranks || entity.MOVABLE.momentum) return;
  const order = ranks.get(world.getEntityId(entity));
  const resolve = order?.motion;
  if (order && resolve) {
    order.motion = undefined;
    resolve(result, nativeRef);
  }
};

const orderFor = (world: World, entity: TypedEntity) =>
  nativeOrder.get(world)?.ranks?.get(world.getEntityId(entity));

export const reportNativeVerb = (world: World, entity: TypedEntity, effectId?: number) => {
  const order = orderFor(world, entity);
  const resolve = order?.verb;
  if (order && resolve) {
    order.verb = undefined;
    resolve(effectId);
  }
};

/** Snapshot only the fields a popup operation can commit; never count a redraw. */
export const popupResult = (world: World, entity: TypedEntity) => {
  const player = entity.PLAYER;
  const popup = world.getEntityById(player?.popup)?.POPUP;
  const anvil = world.getEntityById(entity.ACTIONABLE?.use)?.FORGABLE;
  return JSON.stringify([
    player?.popup, player?.chatHistory, player?.quickItems, player?.naming,
    popup?.horizontalIndex, popup?.verticalIndezes, popup?.selections, popup?.chatSuggestion,
    popup?.deals.map(({ stock }) => stock), popup?.sprite,
    entity.EQUIPPABLE, entity.INVENTORY?.items.map((id) => [id, world.getEntityById(id)?.ITEM]),
    entity.STATS, entity.CONDITIONABLE, anvil,
  ]);
};

export const observePopupResult = (world: World, entity: TypedEntity, update: () => void) => {
  const watching = orderFor(world, entity)?.verb;
  const before = watching && popupResult(world, entity);
  update();
  if (watching && before !== popupResult(world, entity)) reportNativeVerb(world, entity);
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
