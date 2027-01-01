import { viewIndexes } from "./viewIndex";
import { roomSize } from "../../game/levels/tutorial/areas";
import { maxPendingAxes } from "../protocol";
import { seesCell } from "../components/fog";
import type { World } from "../ecs";
import { getInterfaceOwner, selectViewable } from "../players";
import { normalize, signedDistance } from "../../game/math/std";
import { POSITION } from "../components/position";
import { LEVEL } from "../components/level";
import { PLAYER } from "../components/player";
import type { Position } from "../components/position";
import type { TypedEntity } from "../entities";

// Dungeon windows follow each step. Local windows can lag two cells,
// leaving at least three extra cells beyond the moving viewport.
const compactOverscan = { x: 5, y: 5 };
const overscan = { x: 12, y: 8 };
// Shared windows overlap by two cells on either side of the nearest grid line.
// A reversal at that line can keep the current window.
const regionSpan = 8;
const sharedOverscan = { x: 12, y: 12 };
const anchors = new WeakMap<TypedEntity, Position[]>();

export type NetworkRegion = {
  center: Position;
  centers: Position[];
  entities: Set<number>;
  cells: Set<number>;
  privateIds: Map<number, number[]>;
  sorted: number[];
  distantPopups?: Set<number>;
};

/** Keep dependencies outside the view without streaming unrelated terrain. */
export const selectNetworkView = (
  world: World, viewer: number, local = false, regions?: NetworkRegion[]
) => {
  const player = world.assertByIdAndComponents(viewer, [PLAYER, POSITION]);
  const camera = selectViewable(
    world.getEntities(["VIEWABLE", POSITION]),
    world,
    local ? undefined : viewer
  );
  const positions = [player[POSITION]];
  if (camera) positions.push(camera[POSITION]);
  const level = world.metadata.gameEntity[LEVEL];
  const { size } = level;
  // Reuse the off-screen margin between small moves. A room or dialog
  // camera inside that margin needs no second copy of the surroundings.
  // Dungeon cameras jump a room at a time. Follow the hero cell by cell
  // there so crossing the doorway never shifts both windows at once.
  const dungeon = level.name === "LEVEL_TUTORIAL";
  const sharedWindow = regions && !local && !dungeon;
  const compact = local || dungeon;
  const margin = compact ? compactOverscan : sharedWindow ? sharedOverscan : overscan;
  // Retain six cells for movement while the next strip is in transit.
  const radius = local ? 2 : sharedWindow ? regionSpan / 2 + 2 : Math.min(margin.x, margin.y) - maxPendingAxes;
  const previous = dungeon ? undefined : anchors.get(player);
  const covers = (center: Position, position: Position, x = radius, y = radius) =>
    Math.abs(signedDistance(center.x, position.x, size)) <= x &&
    Math.abs(signedDistance(center.y, position.y, size)) <= y;
  const centers = positions.map((position, i) => {
    const anchor = previous?.[i];
    if (anchor && covers(anchor, position)) return anchor;
    if (sharedWindow && i === 0) {
      const align = (n: number) =>
        n >= size - regionSpan / 2 ? 0 : Math.round(n / regionSpan) * regionSpan;
      return { x: align(position.x), y: align(position.y) };
    }
    return { x: Math.floor(position.x), y: Math.floor(position.y) };
  });
  // The player can reach either wall while the room camera stays centered.
  const roomCameraId = dungeon && !local && player.PLAYER.interface?.camera;
  const cameraMargin = dungeon && !local ? margin.x : radius;
  if (camera && covers(centers[0], camera.POSITION, cameraMargin, cameraMargin))
    centers.length = 1;
  anchors.set(player, centers);
  const center = centers[0];
  // Send the far wall before a predicted doorway step can move the room camera.
  const width = Math.max(Math.ceil(world.metadata.dimensions.renderedColumns / 2) + margin.x,
    roomCameraId ? roomSize.x + maxPendingAxes : 0);
  const height = Math.max(Math.ceil(world.metadata.dimensions.renderedRows / 2) + margin.y,
    roomCameraId ? roomSize.y + maxPendingAxes : 0);
  // A window covering the entire wrapped axis selects the same rows
  // or columns at any center. Include a second camera in the comparison.
  const shared = regions?.find(region => region.centers.length === centers.length &&
    centers.every(({ x, y }, i) =>
      (width * 2 + 1 >= size || region.centers[i].x === x) &&
      (height * 2 + 1 >= size || region.centers[i].y === y)));
  // Sight usually covers only a small part of the window. Numeric object
  // keys enumerate in cell order, as required by the sight delta.
  const visible = (cells: Set<number>, sorted: number[]) =>
    world.metadata.warpPlayer
      ? Object.keys(player.PLAYER.sight || {}).map(Number).filter(index => cells.has(index))
      : sorted.filter(index => seesCell(world, index, player));
  if (shared) return { ...shared, viewer, center, centers, visible: visible(shared.cells, shared.sorted) };
  const nearby = (position: Position, reach = 0) => {
    for (const center of centers)
      if (covers(center, position, width + reach, height + reach)) return true;
    return false;
  };
  const selected = new Set<number>();
  const privateIds = new Map<number, number[]>();
  const distantPopups = local ? new Set<number>() : undefined;
  const coversSeen = dungeon ? new Set<string>() : undefined;
  const pending = (viewIndexes.get(world)?.candidates(player, centers, width, height) ?? world.getEntities([]))
    .filter((entity) => {
      // An offset-only particle renders through its sequence owner. The
      // dependency walk below adds it when that owner is in this view.
      if (!entity.POSITION) {
        if (compact && entity.ITEM?.carrier && !entity.IDENTIFIABLE) return false;
        return !entity.PARTICLE;
      }
      // A beam or wave can reach the viewport well before its caster.
      const states = entity.SEQUENCABLE?.states;
      const reach = entity.CASTABLE && states
        ? Math.max(states.spell?.args.range ?? 0, states.aura?.args.range ?? 0, states.tornado?.args.radius ?? 0)
        : 0;
      if (nearby(entity.POSITION, reach)) return true;
      const weather = states?.weather?.args;
      const name = entity.IDENTIFIABLE?.name;
      if (compact && name && !entity.VIEWABLE) {
        // Hundreds of dungeon cover tiles share each identifier. Keep a
        // representative for command completion and every tile in view.
        if (coversSeen && name.endsWith(":float")) {
          if (coversSeen.has(name)) return false;
          coversSeen.add(name);
        }
        // Keep the landmark and fog for quests, but leave closed shops
        // and signs on the host until they approach either camera.
        if (entity.POPUP && !entity.POPUP.active) distantPopups?.add(world.getEntityId(entity));
      }
      return (
        entity.IDENTIFIABLE ||
        entity.VIEWABLE ||
        (weather && !weather.local) ||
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
    const owner = getInterfaceOwner(entity);
    if (owner !== undefined) {
      const ids = privateIds.get(owner) || [];
      ids.push(id);
      privateIds.set(owner, ids);
    }
    if (compact) {
      // Carried items travel with their owner, even across a pickup or drop.
      if (entity.INVENTORY) for (const id of entity.INVENTORY.items) add(id);
      if (entity.EQUIPPABLE) for (const id of Object.values(entity.EQUIPPABLE)) add(id);
      add(entity.SEQUENCABLE?.states.collect?.args.itemId);
    }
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
    if (!entity.SEQUENCABLE) continue;
    for (const state of Object.values(entity.SEQUENCABLE.states)) {
      add(state?.reference);
      references(state?.args);
      for (const particle of Object.values(state?.particles || {}))
        add(particle);
    }
  }
  const cells = new Set<number>();
  const initialized = world.metadata.gameEntity[LEVEL].initialized;
  // Visit each wrapped row and column only once, in map order.
  const axis = (center: number, radius: number) => {
    const length = Math.min(size, radius * 2 + 1);
    const start = length === size ? 0 : normalize(center - radius, size);
    const points = Array.from({ length }, (_, i) => (start + i) % size);
    if (start + length > size) points.sort((a, b) => a - b);
    return points;
  };
  for (const center of centers) {
    const rows = axis(center.y, height);
    for (const x of axis(center.x, width)) {
      const column = initialized[x];
      if (!column) continue;
      for (const y of rows) if (column[y]) cells.add(x * size + y);
    }
  }
  const sorted = [...cells];
  if (centers.length > 1) sorted.sort((a, b) => a - b);
  const region = { center, centers, entities: selected, cells, privateIds, sorted, distantPopups };
  regions?.push(region);
  return { viewer, ...region, visible: visible(cells, sorted) };
};
