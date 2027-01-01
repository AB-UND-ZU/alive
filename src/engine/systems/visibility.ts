import { writing } from "../changes";
import { noteEffect } from "../effectEvents";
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
  size: number;
  x: number;
  y: number;
  radius: number;
  cells: Position[];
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
    x: position.x,
    y: position.y,
    radius,
    cells,
    obstructions: cells.map((cell) => getObstruction(world, cell)),
  };
};

// A partial host needs the owner's sight for pet AI, without revealing
// terrain or writing the owner's exploration record.
export function prepareSight(world: World, actor: TypedEntity<"POSITION" | "LIGHT">) {
  const radius = actor.LIGHT.visibility;
  if (radius >= aspectRatio)
    sights.set(actor, traceSight(world, world.metadata.gameEntity.LEVEL.size, actor.POSITION, radius));
}

// tracing reads nothing but these obstructions, so the same ones give the same sight
const isSightCurrent = (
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
  sight.cells.every(
    (cell, index) => obstruction(cell) === sight.obstructions[index]
  );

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
    // Pets and homing previews can react to a reveal before the next world tick.
    if (change.to === "visible" && (entity.LOOTABLE?.disposable || entity.NPC?.type === "ilexTulip"))
      noteEffect(world, "terrain", change.entityId, change);
    rerenderEntity(world, entity);
  }
};

function exploration(world: World, player: TypedEntity<"PLAYER">) {
  const name = world.metadata.gameEntity.LEVEL.name;
  const levels = player.PLAYER.explored ?? (writing(player.PLAYER).explored = {});
  return levels[name] ?? (writing(levels)[name] = { cells: {}, rooms: {} });
}

function explore(cells: Record<number, Record<number, true>>, index: number) {
  const page = explorationPage(index);
  const values = cells[page] ?? (writing(cells)[page] = {});
  if (!values[index]) writing(values)[index] = true;
}

export function forgetCell(world: World, index: number) {
  if (!world.metadata.warpPlayer) return;
  const level = world.metadata.gameEntity.LEVEL.name;
  for (const { PLAYER } of world.getEntities(["PLAYER"])) {
    delete writing(PLAYER.explored?.[level]?.cells[explorationPage(index)])?.[index];
    delete writing(PLAYER.sight)?.[index];
  }
}

export function revealRoom(
  world: World, topLeft: Position, bottomRight: Position,
  visitor?: TypedEntity<"PLAYER">, room?: string
) {
  if (world.metadata.warpPlayer) {
    if (!visitor || !room) return;
    const { cells, rooms } = exploration(world, visitor);
    if (rooms[room]) return;
    writing(rooms)[room] = true;
    const { size } = world.metadata.gameEntity.LEVEL;
    for (let x = topLeft.x; x <= bottomRight.x; x++)
      for (let y = topLeft.y; y <= bottomRight.y; y++)
        explore(cells, normalize(x, size) * size + normalize(y, size));
    return;
  }
  for (let x = topLeft.x; x <= bottomRight.x; x++) {
    for (let y = topLeft.y; y <= bottomRight.y; y++) {
      for (const entity of getCellEntities(world, { x, y })) {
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
  let referencesGeneration = -1;
  // increasing marks per cell, so they never need to be cleared
  let marks = new Uint32Array(0);
  let mark = 0;

  const onUpdate = (delta: number) => {
    const hosted = !!world.metadata.warpPlayer;
    const revealables = world
      .getEntities([LIGHT, POSITION])
      .filter((entity) => entity[LIGHT].visibility > 0 && entity.PLAYER?.connected !== false);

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
    visibleCells.clear();
    const observers = new Map<number, TypedEntity<"PLAYER">>();
    const previous = new Map<TypedEntity, Record<number, true> | undefined>();
    if (hosted) {
      for (const player of world.getEntities(["PLAYER"])) {
        if (player.PLAYER.connected === false) {
          if (player.PLAYER.sight) delete writing(player.PLAYER).sight;
          continue;
        }
        observers.set(world.getEntityId(player), player);
        previous.set(player, player.PLAYER.sight);
      }
    }

    let viewers: TypedEntity<"PLAYER">[] = [];
    // Multiple lights and layers can contribute the same cell. Build the
    // wire mask only when the union differs from the last published sight.
    const maps = new Map<TypedEntity<"PLAYER">, Set<number>>();
    const gained = new Set<TypedEntity<"PLAYER">>();
    const discoveries = new Map([...observers.values()].map(player => {
      maps.set(player, new Set());
      return [player, exploration(world, player).cells] as const;
    }));
    const reveal = (index: number) => {
      for (const viewer of viewers) {
        maps.get(viewer)!.add(index);
        if (!previous.get(viewer)?.[index]) {
          gained.add(viewer);
          explore(discoveries.get(viewer)!, index);
        }
      }
      if (marks[index] === visibleMark) return;
      writing(marks)[index] = visibleMark;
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
      for (const cell of getLayerCells(world, revealable))
        reveal(normalize(cell.x, size) * size + normalize(cell.y, size));
      const shared = origins.get(origin);
      if (shared?.radius === flooredRadius) {
        sights.set(revealable, shared);
        if (hosted) for (const cell of shared.cells) reveal(cell.x * size + cell.y);
        continue;
      }

      let sight = sights.get(revealable);
      if (
        !sight ||
        !isSightCurrent(obstruction, sight, size, revealable[POSITION], flooredRadius)
      ) {
        sight = traceSight(world, size, revealable[POSITION], flooredRadius);
        sights.set(revealable, sight);
      }

      origins.set(origin, sight);
      for (const cell of sight.cells) reveal(cell.x * size + cell.y);
    }

    if (hosted) {
      for (const [player, map] of maps) {
        const last = previous.get(player);
        // Stable identity lets the socket reuse its current visibility mask.
        if (last && !gained.has(player) && Object.keys(last).length === map.size) continue;
        const sight: Record<number, true> = {};
        for (const index of map) sight[index] = true;
        writing(player.PLAYER).sight = sight;
      }
      // Inspect a shared cell once, even if a structure appeared under
      // stationary observers. Only those who see a part learn its outline.
      const outlines = new Map<number, number[]>();
      for (const index of visibleCells) {
        const position = { x: Math.floor(index / size), y: index % size };
        for (const entity of getCellEntities(world, position)) {
          if (!entity.FOG || entity.FOG.fixed) continue;
          if (entity.LOOTABLE?.disposable || entity.NPC?.type === "ilexTulip") {
            for (const player of observers.values()) {
              if (player.PLAYER.sight![index] && !previous.get(player)?.[index]) {
                noteEffect(world, "terrain", world.getEntityId(entity), position);
                break;
              }
            }
          }
          const rootId = entity.STRUCTURABLE ? world.getEntityId(entity) : entity.FRAGMENT?.structure;
          if (!rootId) continue;
          let outline = outlines.get(rootId);
          if (!outline) {
            const root = world.getEntityByIdAndComponents(rootId, [FOG, POSITION]);
            if (!root) continue;
            outline = [root.POSITION.x * size + root.POSITION.y];
            for (const part of world.getEntities([FRAGMENT, FOG, POSITION])) {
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
      }
      return;
    }

    // compare each cell once and only keep actual changes
    const changes: Change[] = [];
    const checkCell = (x: number, y: number) => {
      const index = x * size + y;

      if (marks[index] === checkedMark) return;

      const to = marks[index] === visibleMark ? "visible" : "fog";
      writing(marks)[index] = checkedMark;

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
