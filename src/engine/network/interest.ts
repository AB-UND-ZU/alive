import type { World } from "../ecs";
import { selectViewable } from "../players";
import { normalize, signedDistance } from "../../game/math/std";
import { POSITION } from "../components/position";
import { LEVEL } from "../components/level";
import { PLAYER } from "../components/player";
import type { Position } from "../components/position";
import type { TypedEntity } from "../entities";

const interestMargin = 8;
const overscan = { x: 12, y: 8 };
const anchors = new WeakMap<TypedEntity, Position[]>();

/** Keep dependencies outside the view without streaming unrelated terrain. */
export const selectNetworkView = (world: World, playerId: number, scopedMap = false) => {
  const player = world.getEntityByIdAndComponents(playerId, [PLAYER, POSITION]);
  if (!player) return;
  const popup = world.getEntityById(player[PLAYER].popup)?.POPUP;
  if (!scopedMap && popup?.active && popup.tabs[popup.horizontalIndex] === "map") {
    const level = world.metadata.gameEntity[LEVEL];
    return {
      entities: undefined,
      cells: level.initialized.flatMap((column, x) =>
        column.flatMap((initialized, y) =>
          initialized ? [x * level.size + y] : []
        )
      ),
    };
  }
  const camera = selectViewable(
    world.getEntities(["VIEWABLE", POSITION]),
    world,
    playerId
  );
  const positions = [player[POSITION], camera?.[POSITION]].filter(
    Boolean
  ) as (typeof player.POSITION)[];
  const level = world.metadata.gameEntity[LEVEL];
  const { size } = level;
  const roomCameraCovered = scopedMap && level.name === "LEVEL_TUTORIAL" &&
    camera && world.getEntityId(camera) === player[PLAYER].interface?.camera &&
    Math.abs(signedDistance(player[POSITION].x, camera[POSITION].x, size)) <= overscan.x &&
    Math.abs(signedDistance(player[POSITION].y, camera[POSITION].y, size)) <= overscan.y;
  let centers = positions;
  if (roomCameraCovered) {
    // The actor window already covers the viewport. A second window jumps a
    // whole room on entry and can force a full repair.
    centers = [player[POSITION]];
  } else if (scopedMap) {
    // Reuse the off-screen margin between small moves; recenter on large jumps.
    const previous = anchors.get(player);
    centers = positions.map((position, i) => {
      const anchor = previous?.[i];
      return anchor && Math.abs(signedDistance(anchor.x, position.x, size)) <= interestMargin &&
        Math.abs(signedDistance(anchor.y, position.y, size)) <= interestMargin
        ? anchor : { x: Math.floor(position.x), y: Math.floor(position.y) };
    });
    anchors.set(player, centers);
  }
  const width = Math.ceil(world.metadata.dimensions.renderedColumns / 2) + overscan.x;
  const height = Math.ceil(world.metadata.dimensions.renderedRows / 2) + overscan.y;
  const nearby = (position: Position) => centers.some((center) =>
    Math.abs(signedDistance(center.x, position.x, size)) <= width &&
    Math.abs(signedDistance(center.y, position.y, size)) <= height
  );
  const selected = new Set<number>();
  const pending = world
    .getEntities([])
    .filter((entity) => {
      // An offset-only particle renders through its sequence owner. The
      // dependency walk below adds it when that owner is in this view.
      if (!entity.POSITION) return !scopedMap || !entity.PARTICLE;
      const weather = scopedMap ? entity.SEQUENCABLE?.states.weather?.args : undefined;
      return (
        entity.IDENTIFIABLE ||
        entity.VIEWABLE ||
        (!scopedMap && entity.POI) ||
        (weather && !weather.local) ||
        nearby(entity.POSITION) ||
        // A retained view may cover a landing cell but not the storm's origin.
        weather?.drops.some((drop) => nearby(drop.position))
      );
    });
  const add = (id: number | undefined) => {
    if (!id || selected.has(id)) return;
    const entity = world.getEntityById(id);
    if (entity) pending.push(entity);
  };
  const visited = new Set<object>();
  const references = (value: unknown) => {
    if (!value || typeof value !== "object" || visited.has(value)) return;
    visited.add(value);
    const id = world.getEntityId(value);
    if (id) {
      add(id);
      return;
    }
    for (const child of Object.values(value)) references(child);
  };
  for (let index = 0; index < pending.length; index++) {
    const entity = pending[index],
      id = world.getEntityId(entity);
    if (selected.has(id)) continue;
    selected.add(id);
    add(entity.FRAGMENT?.structure);
    add(entity.LAYER?.structure);
    add(entity.CASTABLE?.caster);
    add(entity.EXERTABLE?.castable);
    add(entity.HOMING?.target);
    add(entity.SOUL?.tombstoneId);
    add(entity.POPUP?.source);
    add(entity.POPUP?.viewpoint);
    add(entity.POPUP?.owner);
    add(entity.FOCUSABLE?.target);
    add(entity.FOCUSABLE?.pendingTarget);
    add(entity.PLAYER?.popup);
    add(entity.PLAYER?.mount);
    for (const state of Object.values(entity.SEQUENCABLE?.states || {})) {
      add(state?.reference);
      references(state?.args);
      for (const particle of Object.values(state?.particles || {}))
        add(particle);
    }
  }
  const cells = new Set<number>();
  const initialized = world.metadata.gameEntity[LEVEL].initialized;
  for (const center of centers)
    for (let dx = -width; dx <= width; dx++)
      for (let dy = -height; dy <= height; dy++) {
        const x = normalize(center.x + dx, size),
          y = normalize(center.y + dy, size);
        if (initialized[x]?.[y]) cells.add(x * size + y);
      }
  return { entities: selected, cells: [...cells].sort((a, b) => a - b) };
};
