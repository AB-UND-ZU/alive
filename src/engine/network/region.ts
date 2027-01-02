import { cellNames } from "../../bindings/creation";
import { createMatrix } from "../../game/math/matrix";
import { observeWrites } from "../changes";
import { createSystems, World } from "../ecs";
import type { Entity, TypedEntity } from "../entities";
import { bumpEntity, moveMotion, updateCameraMotion } from "../motion";
import { createSnapshot, restoreSnapshot } from "../snapshot";
import { invalidateOcclusion, registerEntity, setCellEntity, updateWalkable } from "../systems/map";
import { preservePopup } from "../systems/popupInput";
import type { Arrivals } from "./presentation";
import type { Frame } from "./protocol";

const derived = new Set(["SEQUENCABLE_ACTIVE", "BURNABLE_COMBUSTED", "DROPPABLE_PENDING"]);
const spatial = new Set(["map", "cells", "walkable", "objects", "biomes", "initialized"]);
const provisional = -0x40000000;

// Reuse the save write barrier. A simulation writes to live components only.
// Confirmed rows and the pre-input checkpoints always own detached records.
export function createRegion(world: World) {
  const { metadata } = world;
  let installed: Frame | undefined;
  const dirty = new Set<number>();
  type Owner = { id: number; component?: string };
  const owners = new WeakMap<object, Owner | Owner[]>();
  const modified = new Map<number, Set<string | undefined>>();
  function touch({ id, component }: Owner) {
    dirty.add(id);
    let fields = modified.get(id);
    if (!fields) modified.set(id, (fields = new Set()));
    fields.add(component);
  }
  const mark = (value: object) => {
    const owner = owners.get(value);
    if (Array.isArray(owner)) owner.forEach(touch);
    else if (owner) touch(owner);
  };
  const observer = new WeakRef(mark);
  function track(value: object, owner: Owner) {
    if (Object.isFrozen(value)) return;
    const previous = owners.get(value);
    if (!previous) {
      owners.set(value, owner);
      observeWrites(value, observer);
    } else {
      const list = Array.isArray(previous) ? previous : [previous];
      if (list.some(item => item.id === owner.id && item.component === owner.component)) return;
      list.push(owner);
      owners.set(value, list);
    }
    for (const key in value) {
      if (value === metadata.gameEntity.LEVEL && spatial.has(key)) continue;
      const child = (value as Record<string, unknown>)[key];
      if (child && typeof child === "object" && !metadata.ecs.entityIds.get(child))
        track(child, owner);
    }
  }
  metadata.ecs.membership = (id, entity) => {
    if (entity) mark(entity);
    if (id > 0 || id <= provisional) dirty.add(id);
  };
  function checkpoint() {
    const copy = createSnapshot(world, undefined, undefined, dirty);
    return {
      t: metadata.elapsed, tick: metadata.commit, allocator: metadata.provisionalId,
      changed: new Set(dirty), rows: new Map(copy.entities),
    };
  }
  function restore(frame: Frame, edits?: Set<number>, pin?: ReturnType<typeof checkpoint>) {
    const { size, epoch, player, game, sequence, render } = frame.reset;
    const previous = installed;
    const updated = new Set<number>(dirty);
    if (previous && edits) {
      for (const id of edits) updated.add(id);
    } else {
      for (const [id, row] of frame.rows)
        if (previous?.rows.get(id) !== row) updated.add(id);
      if (previous) for (const id of previous.rows.keys()) if (!frame.rows.has(id)) updated.add(id);
    }
    if (pin) for (const id of pin.changed) updated.add(id);
    const positions = new Set<number>();
    const removed: number[] = [];
    const stripped: [number, string[]][] = [];
    const changed: [number, Record<string, unknown>][] = [];
    for (const id of updated) {
      const entity = world.getEntityById(id);
      const row = pin?.changed.has(id) ? pin.rows.get(id) : frame.rows.get(id);
      if (entity?.POSITION) {
        const { x, y } = entity.POSITION;
        const cell = metadata.gameEntity.LEVEL.map[x]?.[y];
        if (cell) setCellEntity(cell, id);
        positions.add(x * size + y);
      }
      if (!row) {
        if (entity) removed.push(id);
        continue;
      }
      if (entity) {
        const names = Object.keys(entity).filter(key => !(key in row) && !derived.has(key));
        if (names.length) stripped.push([id, names]);
      }
      const before = previous?.rows.get(id);
      const writes = modified.get(id);
      if (!before || !entity || writes?.has(undefined) || pin) {
        changed.push([id, row]);
      } else {
        // Remote movement should not reinstall inventory, AI and every
        // other component of an otherwise unchanged actor.
        const fields: Record<string, unknown> = {};
        for (const key in row) {
          if (row[key] !== before[key] || !(key in entity) || writes?.has(key))
            fields[key] = row[key];
        }
        changed.push([id, fields]);
      }
    }
    Object.assign(metadata, {
      localPlayerId: player, epoch, commit: pin?.tick ?? frame.tick, elapsed: pin?.t ?? frame.t,
      provisionalId: pin?.allocator ?? provisional, scheduled: true, initial: false,
      pendingMagic: false, readOnlySaves: true, visibleCells: new Set(frame.visible),
    });
    restoreSnapshot({
      game, sequence, render, nextId: frame.next, playtime: frame.t, entities: changed,
    }, undefined, world, removed, stripped);
    const level = metadata.gameEntity.LEVEL;
    if (!previous) {
      level.initialized = createMatrix(size, size, false);
      level.cells = createMatrix(size, size, "air");
      level.biomes = createMatrix(size, size, "jungle");
      level.objects = createMatrix(size, size, undefined);
      level.walkable = createMatrix<0 | 1>(size * 2, size * 2, 0);
      createSystems(world);
    }
    if (previous && previous.cells !== frame.cells)
      for (const cell of previous.cells.keys()) if (!frame.cells.has(cell)) {
        level.initialized[Math.floor(cell / size)][cell % size] = false;
        positions.add(cell);
      }
    if (previous?.cells !== frame.cells) for (const [cell, tile] of frame.cells) {
      const x = Math.floor(cell / size), y = cell % size;
      if (!level.initialized[x][y]) positions.add(cell);
      level.initialized[x][y] = true;
      level.cells[x][y] = cellNames[tile];
    }
    for (const [id, fields] of changed) {
      const entity = world.assertById(id);
      if (entity.POSITION) registerEntity(world, entity);
      if (!owners.has(entity)) {
        owners.set(entity, { id });
        observeWrites(entity, observer);
      }
      for (const key in fields) {
        const root = entity[key as keyof Entity];
        if (root && typeof root === "object") track(root, { id, component: key });
      }
    }
    for (const index of positions)
      updateWalkable(world, { x: Math.floor(index / size), y: index % size });
    if (positions.size) invalidateOcclusion(world);
    world.cleanup();
    const turns: Record<number, number> = {};
    for (const actor of world.getEntities(["MOVABLE"]))
      turns[world.getEntityId(actor)] = world.assertByIdAndComponents(actor.MOVABLE.reference,
        ["RENDERABLE"]).RENDERABLE.generation;
    for (const reset of metadata.restoreClocks) reset(turns);
    for (const owner of world.getMarkedEntities(["SEQUENCABLE"], "SEQUENCABLE_ACTIVE"))
      for (const state of Object.values(owner.SEQUENCABLE.states))
        if (state?.started !== undefined && !pin?.changed.has(world.getEntityId(owner)))
          state.elapsed = Math.max(0, metadata.elapsed - state.started);
    installed = frame;
    dirty.clear();
    modified.clear();
    if (pin) for (const id of pin.changed) touch({ id });
  }

  // Keep intermediate rollback poses out of springs and the renderer.
  function reconcile(
    frame: Frame, replay: () => void, edits?: Set<number>, pin?: ReturnType<typeof checkpoint>,
    arrivals?: Arrivals
  ) {
    const old = new Map<TypedEntity, Entity["POSITION"]>();
    const bumps = new Map<TypedEntity, number | undefined>();
    if (installed) for (const entity of world.getEntities(["POSITION"])) {
      if (!entity.MOVABLE && !entity.BUMPABLE && !entity.VIEWABLE) continue;
      old.set(entity, { ...entity.POSITION });
      if (entity.BUMPABLE) bumps.set(entity, entity.BUMPABLE.generation);
    }
    const preserve = installed && preservePopup(world);
    metadata.reconciling = true;
    try {
      restore(frame, edits, pin);
      replay();
      preserve?.();
    } finally {
      metadata.reconciling = false;
    }
    // An entity may have entered the region and already moved between paints.
    if (arrivals) for (const [id, moves] of arrivals) {
      const from = moves.step?.[0].from;
      const entity = from && world.getEntityById(id);
      if (entity && !old.has(entity)) old.set(entity, from);
    }
    let cameraTime = metadata.renderTime;
    for (const [entity, from] of old) {
      const id = world.getEntityId(entity);
      if (!entity.POSITION || !id) continue;
      const moves = arrivals?.get(id);
      const { x, y } = entity.POSITION;
      if (from.x !== x || from.y !== y || (moves?.step?.length ?? 0) > 1) {
        const actor = world.assertComponents(entity, ["POSITION"]);
        const steps = moves?.step;
        const last = steps?.at(-1);
        // Fast-forward missed turns only if this is the actual path
        // between the previous and the corrected pose.
        if (steps && last && steps[0].from.x === from.x && steps[0].from.y === from.y &&
            last.to.x === x && last.to.y === y) {
          for (const step of steps) {
            moveMotion(world, actor, step.to.x, step.to.y, frame.reset.size, true, step.from, step.at);
            if (entity.VIEWABLE?.active) {
              cameraTime = step.at;
              if (step !== last)
                updateCameraMotion(world, false, step.at, { actor, position: step.to });
            }
          }
        } else moveMotion(world, actor, x, y, frame.reset.size, true, from);
      }
      if (entity.BUMPABLE && bumps.get(entity) !== entity.BUMPABLE.generation)
        bumpEntity(world, entity, entity.BUMPABLE.orientation, entity.BUMPABLE.generation, moves?.bump);
    }
    updateCameraMotion(world, false, cameraTime);
  }
  return { reconcile, checkpoint };
}
