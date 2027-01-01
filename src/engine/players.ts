import { writing } from "./changes";
import type { World } from "./ecs";
import type { Entity, TypedEntity } from "./entities";
import { isPrivatePopup, POPUP } from "./components/popup";
import { getIdentifierAndComponents } from "./utils";
import { VIEWABLE } from "./components/viewable";
import { renderedStructure } from "./components/layer";
import { STRUCTURABLE } from "./components/structurable";
import { Interaction, PLAYER } from "./components/player";
import { POSITION, Position } from "./components/position";
import { STATS } from "./components/stats";
import { LEVEL } from "./components/level";
import { getDistance } from "../game/math/std";

// An avatar owns its camera but remains visible to the other players.
export const getPrivateOwner = (world: World, entity: TypedEntity, id: number) => {
  // Other players need worn equipment and the object currently in flight.
  // A settled bag item belongs only to its carrier's personal update.
  const carrier = entity.ITEM?.carrier;
  if (carrier) {
    const owner = world.getEntityById(carrier);
    if (owner?.PLAYER && !Object.values(owner.EQUIPPABLE ?? {}).includes(id) &&
        owner.SEQUENCABLE?.states.collect?.args.itemId !== id) return carrier;
  }
  if (entity[PLAYER]) return;
  if (entity[POPUP] && !isPrivatePopup(entity)) return;
  return entity[POPUP]?.owner ?? entity[VIEWABLE]?.owner ?? entity.FOCUSABLE?.owner;
};

/** A network view must never fall back to controlling somebody else's hero. */
export const getLocalPlayer = <C extends keyof Entity>(
  world: World,
  components: C[]
) =>
  world.metadata.localPlayerId === undefined
    ? world.getEntity([PLAYER, ...components])
    : world.getEntityByIdAndComponents(world.metadata.localPlayerId, [
        PLAYER,
        ...components,
      ]);

/** Stable ties follow entity order, as single-player queries already do. */
export const getClosestPlayer = <C extends keyof Entity>(
  world: World,
  position: Position,
  components: C[],
  includesPosition?: (position: Position, player: TypedEntity<"PLAYER" | "POSITION">) => boolean
) => {
  let closest: TypedEntity<"PLAYER" | "POSITION" | "STATS" | C> | undefined;
  let distance = Infinity;
  const size = world.metadata.gameEntity[LEVEL].size;
  for (const player of world.getEntities([
    PLAYER,
    POSITION,
    STATS,
    ...components,
  ])) {
    if (
      player[PLAYER].connected === false ||
      player[PLAYER].ghost ||
      player[STATS].hp <= 0 ||
      (includesPosition && !includesPosition(player[POSITION], player))
    )
      continue;
    const next = getDistance(position, player[POSITION], size);
    if (next < distance || (next === distance && closest && world.getEntityId(player) < world.getEntityId(closest))) {
      closest = player;
      distance = next;
    }
  }
  return closest;
};

export const selectViewable = (
  viewables: TypedEntity<"VIEWABLE" | "POSITION">[],
  world?: World,
  // Solo rooms and scripted cameras have no multiplayer owner.
  id = world?.metadata.network?.local ? undefined : world?.metadata.localPlayerId
) => {
  const player =
    id === undefined
      ? undefined
      : world?.getEntityByIdAndComponents(id, [PLAYER]);
  return viewables
    .filter((entity) => {
      if (id === undefined) return entity[VIEWABLE].active;
      if (!player) return false;
      if (entity[PLAYER] && world?.getEntityId(entity) !== id) return false;
      if (entity[VIEWABLE].owner !== undefined && entity[VIEWABLE].owner !== id)
        return false;
      if (entity[STRUCTURABLE])
        return renderedStructure(player) === world?.getEntityId(entity);
      if (!entity[PLAYER] && entity[VIEWABLE].owner === undefined) {
        const radius = entity[VIEWABLE].radius;
        if (
          radius === undefined ||
          !player?.[POSITION] ||
          !player[STATS] ||
          player[STATS].hp <= 0 ||
          getDistance(
            player[POSITION],
            entity[POSITION],
            world!.metadata.gameEntity[LEVEL].size
          ) >= radius
        )
          return false;
      }
      return entity[VIEWABLE].active;
    })
    .sort(
      (left, right) => right[VIEWABLE].priority - left[VIEWABLE].priority
    )[0];
};

export const getPopupPlayer = <C extends keyof Entity>(
  world: World,
  entity: Partial<Entity>,
  components: C[]
) => {
  const owner = entity[POPUP]?.owner;
  return owner === undefined
    ? getIdentifierAndComponents(world, "hero", components)
    : world.getEntityByIdAndComponents(owner, components);
};

export const getPlayerInterface = <C extends keyof Entity>(
  world: World,
  player: Partial<Entity>,
  kind: "use" | "inspect",
  components: C[]
) => {
  const id = player[PLAYER]?.interface?.[kind];
  return id === undefined
    ? getIdentifierAndComponents(world, kind, components)
    : world.getEntityByIdAndComponents(id, components);
};
export const assertPlayerInterface = <C extends keyof Entity>(
  world: World,
  player: Partial<Entity>,
  kind: "use" | "inspect",
  components: C[]
) => {
  const target = getPlayerInterface(world, player, kind, components);
  if (!target) throw new Error(`Missing player interface: ${kind}`);
  return target;
};

export const predictedInteractions = new WeakMap<Partial<Entity>, Interaction>();

export const getInteraction = (world: World, player: Partial<Entity>) => {
  if (world.metadata.network)
    return predictedInteractions.get(player) || player[PLAYER]?.interact || world.metadata.interact;
  if (!player[PLAYER]?.accountId) return world.metadata.interact;
  return (writing(player[PLAYER]).interact ||= {
    position: { x: 0, y: 0 },
    size: { x: 0, y: 0 },
    origin: { x: 0, y: 0 },
  });
};

export const getScriptPlayer = <C extends keyof Entity>(
  world: World,
  entity: Partial<Entity>,
  components: C[]
) => {
  if (world.metadata.network || world.metadata.presentation)
    return getLocalPlayer(world, components);
  if (!world.metadata.warpPlayer)
    return getIdentifierAndComponents(world, "hero", components);
  if (entity[PLAYER])
    return entity[PLAYER].connected === false
      ? undefined
      : world.getEntityByIdAndComponents(world.getEntityId(entity), components);
  if (entity[POPUP]?.active && entity[POPUP].owner !== undefined) {
    const owner = world.getEntityByIdAndComponents(entity[POPUP].owner, [
      PLAYER,
      ...components,
    ]);
    if (owner && owner[PLAYER].connected !== false) return owner;
  }
  return getClosestPlayer(
    world,
    entity[POSITION] || { x: 0, y: 0 },
    components
  );
};
