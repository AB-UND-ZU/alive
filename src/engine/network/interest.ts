import type { Changes } from "./changes";
import { roomSize } from "../../game/levels/tutorial/areas";
import { maxPendingAxes } from "../protocol";
import { seesCell } from "../components/fog";
import type { World } from "../ecs";
import { getPrivateOwner, selectViewable } from "../players";
import { normalize, signedDistance } from "../../game/math/std";
import { POSITION } from "../components/position";
import { LEVEL } from "../components/level";
import { PLAYER } from "../components/player";
import type { Position } from "../components/position";
import type { TypedEntity } from "../entities";

const compactOverscan = { x: 5, y: 5 };
const overscan = { x: 12, y: 8 };
// Shared windows overlap by two cells on either side of the nearest grid line.
// A reversal at that line can keep the current window.
const regionSpan = 8;
const sharedOverscan = { x: 12, y: 12 };
const anchors = new WeakMap<TypedEntity, Position[]>();
const sightCells = new WeakMap<Record<number, true>, number[]>();

export type NetworkRegion = {
  center: Position;
  centers: Position[];
  entities: Set<number>;
  key: string;
  roots: Set<number>;
  linked: Set<number>;
  indirect: Set<number>;
  update: Set<number>;
  cells: Set<number>;
  privateIds: Map<number, number[]>;
  sorted: number[];
  distantPopups?: Set<number>;
};

/** Keep dependencies outside the view without streaming unrelated terrain. */
export const selectNetworkView = (
  world: World, viewer: number, local = false, regions?: NetworkRegion[],
  changes?: Changes, last?: ReadonlyMap<string, { region: NetworkRegion }>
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
  const dungeon = level.name === "LEVEL_TUTORIAL";
  const sharedWindow = regions && !local;
  const compact = local || dungeon;
  const margin = compact ? compactOverscan : sharedWindow ? sharedOverscan : overscan;
  // Retain six cells for movement while the next strip is in transit.
  const radius = local ? 2 : sharedWindow ? regionSpan / 2 + 2 : Math.min(margin.x, margin.y) - maxPendingAxes;
  const previous = anchors.get(player);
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
  const cameraMargin = roomCameraId ? roomSize.x / 2 + radius : radius;
  if (camera && covers(centers[0], camera.POSITION, cameraMargin, cameraMargin))
    centers.length = 1;
  anchors.set(player, centers);
  const center = centers[0];
  // A door can change rooms on the next predicted step. Cover the far
  // wall even at the outer edge of the shared window's margin.
  const extra = sharedWindow ? radius : 0;
  const width = Math.max(Math.ceil(world.metadata.dimensions.renderedColumns / 2) + margin.x,
    roomCameraId ? roomSize.x + maxPendingAxes + extra : 0);
  const height = Math.max(Math.ceil(world.metadata.dimensions.renderedRows / 2) + margin.y,
    roomCameraId ? roomSize.y + maxPendingAxes + extra : 0);
  // A window covering the entire wrapped axis selects the same rows
  // or columns at any center. Include a second camera in the comparison.
  const shared = regions?.find(region => region.centers.length === centers.length &&
    centers.every(({ x, y }, i) =>
      (width * 2 + 1 >= size || region.centers[i].x === x) &&
      (height * 2 + 1 >= size || region.centers[i].y === y)));
  // The host replaces the mask when visibility changes. Enumerate its
  // cells once, then intersect with the current window of each viewer.
  const visible = (cells: Set<number>, sorted: number[]) => {
    if (!world.metadata.warpPlayer) return sorted.filter(index => seesCell(world, index, player));
    const sight = player.PLAYER.sight;
    if (!sight) return [];
    let indices = sightCells.get(sight);
    if (!indices) {
      indices = Object.keys(sight).map(Number);
      sightCells.set(sight, indices);
    }
    return indices.filter(index => cells.has(index));
  };
  if (shared) return { ...shared, viewer, center, centers, visible: visible(shared.cells, shared.sorted) };
  const nearby = (position: Position, reach = 0) => {
    for (const center of centers)
      if (covers(center, position, width + reach, height + reach)) return true;
    return false;
  };
  const key = [width, height, ...centers.map(p => p.x * size + p.y)].join(",");
  const retained = changes && last?.get(key)?.region;
  const selected = retained?.entities ?? new Set<number>();
  const roots = retained?.roots ?? new Set<number>();
  const linked = retained?.linked ?? new Set<number>();
  const update = new Set<number>();
  const indirect = new Set<number>();
  const privateIds = new Map<number, number[]>();
  const distantPopups = retained?.distantPopups ?? new Set<number>();
  const coversSeen = dungeon ? new Set<string>() : undefined;
  const includes = (entity: TypedEntity) => {
    // An offset-only particle renders through its sequence owner. The
    // dependency walk below adds it when that owner is in this view.
    if (!entity.POSITION) {
      if (entity.ITEM?.carrier && !entity.IDENTIFIABLE) return false;
      if (entity.REFERENCE) return entity === world.metadata.gameEntity ||
        entity === world.metadata.sequenceEntity || entity === world.metadata.renderEntity;
      return !entity.PARTICLE;
    }
    // A beam or wave can reach the viewport well before its caster.
    const states = entity.SEQUENCABLE?.states;
    const reach = entity.CASTABLE && states
      ? Math.max(states.spell?.args.range ?? 0, states.aura?.args.range ?? 0, states.tornado?.args.radius ?? 0)
      : 0;
    if (nearby(entity.POSITION, reach)) return true;
    // All heroes have a camera and an identifier. Neither makes a
    // distant character (and their equipment) part of this region.
    if (entity.PLAYER || entity.VIEWABLE?.owner !== undefined) return false;
    const weather = states?.weather?.args;
    const name = entity.IDENTIFIABLE?.name;
    if (name && !entity.VIEWABLE) {
      // Hundreds of dungeon cover tiles share each identifier. Keep a
      // representative for command completion and every tile in view.
      if (coversSeen && name.endsWith(":float")) {
        if (retained) return roots.has(world.getEntityId(entity));
        if (coversSeen.has(name)) return false;
        coversSeen.add(name);
      }
      // Keep the landmark and fog for quests, but leave closed shops
      // and signs on the host until they approach either camera.
      if (entity.POPUP && !entity.POPUP.active) distantPopups.add(world.getEntityId(entity));
    }
    return (
      entity.IDENTIFIABLE ||
      entity.VIEWABLE ||
      (weather && !weather.local) ||
      // A retained view may cover a landing cell but not the storm's origin.
      weather?.drops.some((drop) => nearby(drop.position))
    );
  };

  const pending: number[] = [];
  function consider(id: number, entity: TypedEntity | undefined) {
    distantPopups.delete(id);
    if (entity?.[level.name] && includes(entity)) {
      roots.add(id);
      selected.add(id);
      update.add(id);
      pending.push(id);
    } else if (roots.delete(id)) {
      update.add(id);
      selected.delete(id);
      linked.delete(id);
    }
  }

  if (retained && changes) {
    for (const [id, entity] of changes.roots) consider(id, entity);
    for (const id of linked) if (!update.has(id)) pending.push(id);
  } else {
    for (const entity of world.getEntities([])) consider(world.getEntityId(entity), entity);
  }

  // Revisit dependency owners even if they themselves stayed put.
  // When an item or clock loses its last owner it leaves the region.
  let hasLinks = false;
  const add = (id: number | undefined) => {
    if (!id) return;
    hasLinks = true;
    if (roots.has(id) || indirect.has(id) || !world.getEntityById(id)) return;
    indirect.add(id);
    pending.push(id);
    if (!selected.has(id) || changes?.edited.has(id)) update.add(id);
    selected.add(id);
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
  for (const id of pending) {
    const entity = world.assertById(id);
    if (update.has(id)) changes?.watch(id, entity);
    hasLinks = false;
    const owner = getPrivateOwner(world, entity, id);
    if (owner !== undefined) {
      hasLinks = true;
      const ids = privateIds.get(owner) || [];
      ids.push(id);
      privateIds.set(owner, ids);
    }
    // Carried items travel with their owner, even across a pickup or drop.
    if (entity.INVENTORY && !entity.INVENTORY.sealed) for (const item of entity.INVENTORY.items) {
      add(item);
      if (entity.PLAYER) update.add(item);
    }
    if (entity.EQUIPPABLE) for (const id of Object.values(entity.EQUIPPABLE)) add(id);
    add(entity.MOVABLE?.reference);
    add(entity.FRAGMENT?.structure);
    add(entity.LAYER?.structure);
    if (entity.CASTABLE) {
      add(entity.CASTABLE.caster);
      for (const hit of Object.values(entity.CASTABLE.affected)) add(hit.frame);
    }
    add(entity.EXERTABLE?.castable);
    add(entity.HOMING?.target);
    add(entity.SOUL?.tombstoneId);
    add(entity.POPUP?.source);
    add(entity.POPUP?.viewpoint);
    if (!owner) add(entity.POPUP?.owner);
    add(entity.FOCUSABLE?.target);
    add(entity.FOCUSABLE?.pendingTarget);
    const ui = entity.PLAYER?.interface;
    if (ui) {
      add(ui.use);
      add(ui.inspect);
      add(ui.camera);
      add(ui.focus);
      add(ui.server);
      for (const prompt of Object.values(ui.prompts ?? {})) add(prompt);
    }
    add(entity.PLAYER?.popup);
    add(entity.PLAYER?.mount);
    // A guard can remain in scope while the gate in its memory is outside.
    references(entity.BEHAVIOUR?.patterns);
    if (entity.SEQUENCABLE_ACTIVE && entity.SEQUENCABLE) {
      // A moving effect owns its whole footprint, including cells beyond
      // the window. Movement and disposal both walk these IDs.
      const { states } = entity.SEQUENCABLE;
      add(states.collect?.args.itemId);
      add(states.revive?.args.tombstoneId);
      add(states.burn?.args.castable);
      add(states.burn?.args.exertable);
      add(states.slash?.args.castable);
      add(states.spell?.args.memory?.teleport);
      add(states.npc?.args.memory?.arrow);
      states.tornado?.args.exertables.forEach(add);
      states.slash?.args.exertables.forEach(add);
      states.spell?.args.areas.forEach(add);
      states.aura?.args.areas.forEach(add);
      states.limb?.args.areas.forEach(add);
      states.branch?.args.limbs.forEach(add);
      for (const state of Object.values(states)) {
        add(state?.reference);
        references(state?.args);
        for (const particle of Object.values(state?.particles || {})) add(particle);
      }
    }
    if (roots.has(id)) {
      if (hasLinks) linked.add(id);
      else linked.delete(id);
    }
  }
  if (retained) for (const id of retained.indirect) {
    if (selected.has(id) && !indirect.has(id) && !roots.has(id)) {
      selected.delete(id);
      update.add(id);
    }
  }
  const region = { center, centers, key, roots, linked, indirect, update, entities: selected, privateIds, distantPopups };
  const finish = (cells: Set<number>, sorted: number[]) => {
    const view = { ...region, cells, sorted };
    regions?.push(view);
    return { viewer, ...view, visible: visible(cells, sorted) };
  };
  if (retained && changes && !changes.terrain.some(cell => nearby(cell)))
    return finish(retained.cells, retained.sorted);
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
  return finish(cells, sorted);
};
