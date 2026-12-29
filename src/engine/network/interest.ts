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
  const radius = local ? 2 : sharedWindow ? regionSpan / 2 + 2 : Math.min(margin.x, margin.y);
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
  const cameraMargin = local || sharedWindow ? { x: radius, y: radius } : margin;
  if (camera && covers(centers[0], camera.POSITION, cameraMargin.x, cameraMargin.y))
    centers.length = 1;
  anchors.set(player, centers);
  const center = centers[0];
  const width = Math.ceil(world.metadata.dimensions.renderedColumns / 2) + margin.x;
  const height = Math.ceil(world.metadata.dimensions.renderedRows / 2) + margin.y;
  // A window covering the entire wrapped axis selects the same rows
  // or columns at any center. Include a second camera in the comparison.
  const shared = regions?.find(region => region.centers.length === centers.length &&
    centers.every(({ x, y }, i) =>
      (width * 2 >= size || region.centers[i].x === x) &&
      (height * 2 >= size || region.centers[i].y === y)));
  const visible = (sorted: number[]) =>
    sorted.filter(index => seesCell(world, index, player));
  if (shared) return { ...shared, viewer, center, centers, visible: visible(shared.sorted) };
  const nearby = (position: Position) => {
    for (const center of centers)
      if (covers(center, position, width, height)) return true;
    return false;
  };
  const selected = new Set<number>();
  const privateIds = new Map<number, number[]>();
  const distantPopups = local ? new Set<number>() : undefined;
  const coversSeen = dungeon ? new Set<string>() : undefined;
  const pending = world
    .getEntities([])
    .filter((entity) => {
      // An offset-only particle renders through its sequence owner. The
      // dependency walk below adds it when that owner is in this view.
      if (!entity.POSITION) {
        if (compact && entity.ITEM?.carrier && !entity.IDENTIFIABLE) return false;
        return !entity.PARTICLE;
      }
      const weather = entity.SEQUENCABLE?.states.weather?.args;
      const name = entity.IDENTIFIABLE?.name;
      if (compact && name && !entity.VIEWABLE && !nearby(entity.POSITION)) {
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
  for (const center of centers)
    for (let dx = -width; dx <= width; dx++)
      for (let dy = -height; dy <= height; dy++) {
        const x = normalize(center.x + dx, size),
          y = normalize(center.y + dy, size);
        if (initialized[x]?.[y]) cells.add(x * size + y);
      }
  const sorted = [...cells].sort((a, b) => a - b);
  const region = { center, centers, entities: selected, cells, privateIds, sorted, distantPopups };
  regions?.push(region);
  return { viewer, ...region, visible: visible(sorted) };
};
