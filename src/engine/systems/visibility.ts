import { writing } from "../changes";
import { World } from "../ecs";
import { Position, POSITION } from "../components/position";
import { LEVEL } from "../components/level";
import { RENDERABLE } from "../components/renderable";
import { normalize } from "../../game/math/std";
import { explorationPage, fogVisibility, FOG, Fog } from "../components/fog";
import { Light, LIGHT } from "../components/light";
import { aspectRatio } from "../../renderers/interface/dimensions";
import {
  getObstruction,
  traceCircularVisiblity,
} from "../../game/math/tracing";
import { REFERENCE } from "../components/reference";
import { disposeEntity, getCellEntities } from "./map";
import { rerenderEntity } from "./renderer";
import { FRAGMENT } from "../components/fragment";
import { STRUCTURABLE } from "../components/structurable";
import { requireComponent, hasComponent, TypedEntity } from "../entities";
import { LAYER } from "../components/layer";
import { getEntityStats } from "./damage";
import { levelConfig } from "../../game/levels";

type Change = {
  x: number;
  y: number;
  entityId: number;
  to: Fog["visibility"];
};

type Sight = {
  occlusion: number;
  size: number;
  x: number;
  y: number;
  radius: number;
  cells: Position[];
  indexes?: Set<number>;
  obstructions: ReturnType<typeof getObstruction>[];
};

const sights = new WeakMap<TypedEntity, Sight>();
export const getSightCells = (entity: TypedEntity): Position[] =>
  entity.PLAYER?.connected !== false && (entity[LIGHT]?.visibility ?? 0) >= aspectRatio ? sights.get(entity)?.cells || [] : [];

export const isHidden = (world: World, position: Position, viewer?: TypedEntity) =>
  getCellEntities(world, position).some(
    (entity) => fogVisibility(world, entity, viewer) === "hidden"
  );

const getLayerCells = (world: World, hero: TypedEntity) => {
  const structure = hero[LAYER]?.structure;

  if (!structure) return [];

  return world
    .getEntities([POSITION, LAYER])
    .filter((entity) => entity[LAYER].structure === structure)
    .map((entity) => entity[POSITION]);
};

// keep only plain values, so a sight never holds on to a previous level
const traceSight = (
  world: World,
  size: number,
  position: Position,
  radius: number
): Sight => {
  const cells = traceCircularVisiblity(world, position, radius).map((cell) => ({
    x: normalize(cell.x, size),
    y: normalize(cell.y, size),
  }));

  return {
    size,
    occlusion: world.metadata.occlusionGeneration,
    x: position.x,
    y: position.y,
    radius,
    cells,
    obstructions: cells.map((cell) => getObstruction(world, cell)),
  };
};

// tracing reads nothing but these obstructions, so the same ones give the same sight
const isSightCurrent = (
  occlusion: number | undefined,
  obstruction: (cell: Position) => ReturnType<typeof getObstruction>,
  sight: Sight,
  size: number,
  position: Position,
  radius: number
) =>
  sight.size === size &&
  sight.x === position.x &&
  sight.y === position.y &&
  sight.radius === radius &&
  (sight.occlusion === occlusion || sight.cells.every(
    (cell, index) => obstruction(cell) === sight.obstructions[index]
  ));

const commitVisibility = (world: World, changes: Change[]) => {
  const level = world.metadata.gameEntity[LEVEL];

  // apply in map order, regardless of which revealable found a change first
  changes.sort(
    (left, right) =>
      left.x - right.x || left.y - right.y || left.entityId - right.entityId
  );

  for (const change of changes) {
    const entity = level.map[change.x][change.y][change.entityId];

    // skip if air already removed, or fixed
    if (!entity || requireComponent(entity, FOG).fixed) continue;

    // remove revealed air
    const entityFog = requireComponent(entity, FOG);
    if (entityFog.type === "air" && change.to !== "hidden") {
      disposeEntity(world, entity);
      continue;
    }

    // reveal attached structure and fragments
    const structureId =
      hasComponent(entity, STRUCTURABLE) ? change.entityId : entity[FRAGMENT]?.structure;
    const structure = world.getEntityByIdAndComponents(structureId, [FOG]);
    if (
      structure &&
      structure[FOG].visibility === "hidden" &&
      change.to === "visible"
    ) {
      world
        .getEntities([FRAGMENT, FOG, POSITION])
        .filter((fragment) => fragment[FRAGMENT].structure === structureId)
        .forEach((fragment) => {
          if (fragment[FOG].visibility === "hidden") {
            writing(fragment[FOG]).visibility = "fog";
            rerenderEntity(world, fragment);

            // also remove any air above fragments
            getCellEntities(world, fragment[POSITION]).forEach((cell) => {
              if (
                hasComponent(cell, FOG) &&
                cell[FOG].type === "air" &&
                change.to !== "hidden"
              ) {
                disposeEntity(world, cell);
              }
            });
          }
        });

      writing(structure[FOG]).visibility = "fog";
      rerenderEntity(world, structure);
    }

    // reveal entity itself
    writing(entityFog).visibility = change.to;
    rerenderEntity(world, entity);
  }
};

function exploration(world: World, player: TypedEntity<"PLAYER">) {
  const name = world.metadata.gameEntity.LEVEL.name;
  const levels = player.PLAYER.explored ?? (writing(player.PLAYER).explored = {});
  return levels[name] ?? (writing(levels)[name] = { cells: {}, rooms: {} });
}

// Room reveals and map edits can change a stationary player's fog.
const revisions = new WeakMap<object, number>();
const discoveries = new WeakMap<object, Set<number>>();
export function takeDiscoveries(cells?: object) {
  const changes = cells && discoveries.get(cells);
  if (cells) discoveries.delete(cells);
  return changes;
}
export const explorationRevision = (cells?: object) =>
  cells ? revisions.get(cells) ?? 0 : 0;

function explore(cells: Record<number, Record<number, true>>, index: number) {
  const page = explorationPage(index);
  const values = cells[page] ?? (writing(cells)[page] = {});
  if (!values[index]) {
    writing(values)[index] = true;
    let changes = discoveries.get(cells);
    if (!changes) discoveries.set(cells, changes = new Set());
    changes.add(index);
    revisions.set(cells, explorationRevision(cells) + 1);
  }
}

export function forgetCell(world: World, index: number) {
  if (!world.metadata.warpPlayer) return;
  const level = world.metadata.gameEntity.LEVEL.name;
  for (const { PLAYER } of world.getEntities(["PLAYER"])) {
    const cells = PLAYER.explored?.[level]?.cells;
    if (cells) {
      delete writing(cells[explorationPage(index)])?.[index];
      revisions.set(cells, explorationRevision(cells) + 1);
    }
    if (PLAYER.sight?.[index]) {
      const { [index]: forgotten, ...sight } = PLAYER.sight;
      writing(PLAYER).sight = sight;
    }
  }
}

export function revealRoom(
  world: World, topLeft: Position, bottomRight: Position,
  visitor?: TypedEntity<"PLAYER">, room?: string
) {
  if (world.metadata.warpPlayer && !world.metadata.regional) {
    if (!visitor || !room) return;
    const { cells, rooms } = exploration(world, visitor);
    if (rooms[room]) return;
    writing(rooms)[room] = true;
    revisions.set(cells, explorationRevision(cells) + 1);
    const { size } = world.metadata.gameEntity.LEVEL;
    for (let x = topLeft.x; x <= bottomRight.x; x++)
      for (let y = topLeft.y; y <= bottomRight.y; y++)
        explore(cells, normalize(x, size) * size + normalize(y, size));
    return;
  }
  for (let x = topLeft.x; x <= bottomRight.x; x++) {
    for (let y = topLeft.y; y <= bottomRight.y; y++) {
      for (const entity of getCellEntities(world, { x, y })) {
        if (room && entity.IDENTIFIABLE?.name === room + ":float") {
          disposeEntity(world, entity);
          continue;
        }
        if (entity[FOG]?.visibility !== "hidden" || !entity[RENDERABLE]) continue;
        writing(entity[FOG]).visibility = "fog";
        rerenderEntity(world, entity);
      }
    }
  }
}

export const getEntityVision = (world: World, entity: TypedEntity): Light => {
  const level = world.metadata.gameEntity[LEVEL].name;
  const vision =
    levelConfig[level].vision + getEntityStats(world, entity).vision;

  return calculateVision(vision);
};

export function calculateVision(vision: number) {
  const baseLight = 3.55;
  const extra = (vision * 43) / 64;

  return {
    darkness: 0,
    brightness: baseLight + extra,
    visibility: baseLight + extra,
  };
}

export default function setupVisibility(world: World) {
  // Players illuminated by exactly the same light can share its read-only mask.
  const masks = new WeakMap<Set<number>, Record<number, true>>();
  let previousLights: Set<Set<number>> | undefined;
  let referencesGeneration = -1;
  if (world.metadata.regional) world.metadata.restoreClocks.push(() => { referencesGeneration = -1; });
  // increasing marks per cell, so they never need to be cleared
  let marks = new Uint32Array(0);
  let mark = 0;

  const onUpdate = (delta: number) => {
    const hosted = !!world.metadata.warpPlayer && !world.metadata.regional;
    const revealables = world
      .getEntities([LIGHT, POSITION])
      .filter((entity) => entity[LIGHT].visibility > 0 && entity.PLAYER?.connected !== false &&
        (!world.metadata.regional || (entity.LIGHT.viewers ??
          [entity.BAITABLE?.caster ?? world.getEntityId(entity)]).includes(world.metadata.localPlayerId!)));

    if (
      (!hosted && revealables.length === 0) ||
      world.metadata.gameEntity[LEVEL].initialized.length === 0
    )
      return;

    const generation = world
      .getEntities([RENDERABLE, REFERENCE])
      .reduce((total, entity) => entity[RENDERABLE].generation + total, 0);

    // A peer may join, move a light or leave between reference ticks.
    if (!hosted && referencesGeneration === generation) return;

    referencesGeneration = generation;

    const size = world.metadata.gameEntity[LEVEL].size;

    // start over for another map size, or before marks exceed their range
    if (marks.length !== size * size || mark + 2 > 0xffffffff) {
      marks = new Uint32Array(size * size);
      mark = 0;
    }
    const visibleMark = mark + 1;
    const checkedMark = mark + 2;
    mark = checkedMark;

    // cells in sight and within hero layer
    const { visibleCells } = world.metadata;
    if (!hosted) visibleCells.clear();
    const observers = new Map<number, TypedEntity<"PLAYER">>();
    if (hosted) {
      for (const player of world.getEntities(["PLAYER"])) {
        if (player.PLAYER.connected === false) {
          if (player.PLAYER.sight) delete writing(player.PLAYER).sight;
          continue;
        }
        observers.set(world.getEntityId(player), player);
      }
    }

    let viewers: TypedEntity<"PLAYER">[] = [];
    // Each light owns its cells. Only combine sets for observers who
    // actually share a second light or are inside a building.
    const maps = new Map<TypedEntity<"PLAYER">, Set<number>>();
    const reveal = (index: number) => {
      if (marks[index] === visibleMark) return;
      marks[index] = visibleMark;
      visibleCells.add(index);
    };
    const origins = new Map<number, Sight>();
    // Players in sight of one another check many of the same cells.
    const obstructions = new Map<number, ReturnType<typeof getObstruction>>();
    const obstruction = (cell: Position) => {
      if (revealables.length === 1) return getObstruction(world, cell);
      const index = cell.x * size + cell.y;
      if (!obstructions.has(index)) obstructions.set(index, getObstruction(world, cell));
      return obstructions.get(index);
    };
    for (const revealable of revealables) {
      const radius = revealable[LIGHT].visibility;
      const flooredRadius = radius < aspectRatio ? 0 : radius;

      if (flooredRadius === 0) continue;

      if (hosted) {
        const owners = revealable.LIGHT.viewers ??
          [revealable.BAITABLE?.caster ?? world.getEntityId(revealable)];
        viewers = owners.flatMap(id => observers.get(id) ?? []);
        if (!viewers.length) continue;
      }

      // Co-located players see the same obstructions during this update.
      const origin = revealable[POSITION].x * size + revealable[POSITION].y;
      const layer = getLayerCells(world, revealable);
      if (!hosted) for (const cell of layer)
        reveal(normalize(cell.x, size) * size + normalize(cell.y, size));
      let sight = origins.get(origin);
      if (sight?.radius !== flooredRadius) {
        sight = sights.get(revealable);
        if (!sight || !isSightCurrent(hosted ? world.metadata.occlusionGeneration : undefined,
          obstruction, sight, size, revealable[POSITION], flooredRadius)) {
          sight = traceSight(world, size, revealable[POSITION], flooredRadius);
        }
        sight.occlusion = world.metadata.occlusionGeneration;
        origins.set(origin, sight);
        if (!hosted) for (const cell of sight.cells) reveal(cell.x * size + cell.y);
      }
      sights.set(revealable, sight);
      if (hosted) {
        const cells = sight.indexes ??= new Set(sight.cells.map(cell => cell.x * size + cell.y));
        for (const viewer of viewers) {
          const other = maps.get(viewer);
          if (!other && !layer.length) maps.set(viewer, cells);
          else {
            const combined = new Set(other);
            for (const index of cells) combined.add(index);
            for (const cell of layer) combined.add(normalize(cell.x, size) * size + normalize(cell.y, size));
            maps.set(viewer, combined);
          }
        }
      }
    }

    if (hosted) {
      // Reuse the union while all light footprints stay the same. Changes
      // of ownership still update each player's sight and exploration.
      const lights = new Set(maps.values());
      const lastLights = previousLights;
      if (!lastLights || lights.size !== lastLights.size || [...lights].some(map => !lastLights.has(map))) {
        visibleCells.clear();
        for (const cells of lights) for (const index of cells) visibleCells.add(index);
        previousLights = lights;
      }
      for (const player of observers.values()) {
        const map = maps.get(player);
        const last = player.PLAYER.sight;
        if (!map && last && !Object.keys(last).length) continue;
        let sight = map && masks.get(map);
        if (sight && sight === last) continue;
        const { cells } = exploration(world, player);
        if (!sight) {
          sight = {};
          if (map) {
            for (const index of map) sight[index] = true;
            masks.set(map, sight);
          }
        }
        if (map) for (const index of map) if (!last?.[index]) explore(cells, index);
        writing(player.PLAYER).sight = sight;
      }
      // Check building parts directly. Their number stays the same as
      // more players spread out and reveal different parts of the map.
      const outlines = new Map<number, number[]>();
      const fragments = world.getEntities([FRAGMENT, FOG, POSITION]);
      for (const entity of [...world.getEntities([STRUCTURABLE, FOG, POSITION]), ...fragments]) {
        if (entity.FOG.fixed) continue;
        const index = entity.POSITION.x * size + entity.POSITION.y;
        if (!visibleCells.has(index)) continue;
        const rootId = entity.STRUCTURABLE ? world.getEntityId(entity) : entity.FRAGMENT?.structure;
        if (!rootId) continue;
        let outline = outlines.get(rootId);
        if (!outline) {
          const root = world.getEntityByIdAndComponents(rootId, [FOG, POSITION]);
          if (!root) continue;
          outline = [root.POSITION.x * size + root.POSITION.y];
          for (const part of fragments) {
            if (part.FRAGMENT.structure === rootId)
              outline.push(part.POSITION.x * size + part.POSITION.y);
          }
          outlines.set(rootId, outline);
        }
        for (const player of observers.values()) {
          if (!player.PLAYER.sight![index]) continue;
          const { cells } = exploration(world, player);
          for (const cell of outline) explore(cells, cell);
        }
      }
      return;
    }

    // compare each cell once and only keep actual changes
    const changes: Change[] = [];
    const checkCell = (x: number, y: number) => {
      const index = x * size + y;

      if (marks[index] === checkedMark) return;

      const to = marks[index] === visibleMark ? "visible" : "fog";
      marks[index] = checkedMark;

      for (const entity of getCellEntities(world, { x, y })) {
        const visibility = entity[FOG]?.visibility;

        // mark entity as changed unless trying to settle fog on darkness, thus revealing it
        if (
          visibility &&
          visibility !== to &&
          !(visibility === "hidden" && to === "fog")
        ) {
          changes.push({ x, y, entityId: world.getEntityId(entity), to });
        }
      }
    };

    // apply fog with one extra cell around revealables
    for (const revealable of revealables) {
      const radius = revealable[LIGHT].visibility;
      const flooredRadius = radius < aspectRatio ? 0 : radius;

      const visionHorizontal = Math.ceil(flooredRadius / aspectRatio);
      const visionVertical = Math.ceil(flooredRadius);

      const { x, y } = revealable[POSITION];
      for (let dx = -visionHorizontal - 1; dx <= visionHorizontal + 1; dx++) {
        const column = normalize(x + dx, size);
        for (let dy = -visionVertical - 1; dy <= visionVertical + 1; dy++)
          checkCell(column, normalize(y + dy, size));
      }
    }

    // reveal visible area, also where it exceeds the fog area
    for (const index of visibleCells)
      checkCell(Math.floor(index / size), index % size);

    // apply changes
    commitVisibility(world, changes);
  };

  return { onUpdate };
}
