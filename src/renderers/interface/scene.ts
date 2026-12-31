import { getTutorialRoom, roomSize } from "../../game/levels/tutorial/areas";
import type { World } from "../../engine";
import { Position, POSITION } from "../../engine/components/position";
import { LEVEL } from "../../engine/components/level";
import { MOVABLE } from "../../engine/components/movable";
import { RENDERABLE } from "../../engine/components/renderable";
import { SPRITE } from "../../engine/components/sprite";
import { CASTABLE } from "../../engine/components/castable";
import { DISPLACABLE } from "../../engine/components/displacable";
import { HOMING } from "../../engine/components/homing";
import { FRAGMENT } from "../../engine/components/fragment";
import { STATS } from "../../engine/components/stats";
import { ATTACKABLE } from "../../engine/components/attackable";
import { BUILDABLE } from "../../engine/components/buildable";
import { FOG } from "../../engine/components/fog";
import { hasComponent, TypedEntity } from "../../engine/entities";
import { getCell } from "../../engine/systems/map";
import { TAMEABLE } from "../../engine/components/tameable";
import { LAYER } from "../../engine/components/layer";
import { getEnterable, isOutside } from "../../engine/systems/enter";
import { normalize, signedDistance } from "../../game/math/std";
import { getClosestQuadrant } from "../../game/math/path";
import { SEQUENCABLE } from "../../engine/components/sequencable";
import { PARTICLE } from "../../engine/components/particle";
import { traceCircularVisiblity } from "../../game/math/tracing";
import { getRenderedPosition } from "../../engine/motion";
import { aspectRatio } from "./dimensions";
import { completedPresentations } from "../../engine/presentation";
import { getSequence } from "../../engine/systems/sequence";

export type SceneEntity = [
  x: number,
  y: number,
  inside: boolean,
  id: string | number,
  entity: TypedEntity<"POSITION">,
  health?: "visible" | "only"
];

export type SceneViewport = {
  position: Position;
  fraction: Position;
  overscan: Position;
  columns: number;
  rows: number;
  viewable?: { MOVABLE?: { flying?: boolean } } | null;
  structure?: number;
  fragmentHealth?: boolean;
  roomCover?: string;
};

export const hasHealthBar = (
  entity: TypedEntity
): entity is TypedEntity<"STATS"> =>
  !!entity[STATS] && !!(entity[ATTACKABLE] || entity[BUILDABLE]);

const isAnchoredSpell = (entity: TypedEntity, id: number) =>
  !!entity[CASTABLE] &&
  !entity[HOMING] &&
  !entity[DISPLACABLE] &&
  entity[CASTABLE].caster !== id;

// Trace the local step without changing the host's sight or exploration record.
export const getPreviewSight = (world: World, hero?: TypedEntity<"POSITION"> | null) => {
  if (!hero || world.getEntityId(hero) !== world.metadata.localPlayerId) return;
  const position = getRenderedPosition(hero);
  const radius = hero.LIGHT?.visibility ?? 0;
  if (radius < aspectRatio || (position.x === hero.POSITION.x && position.y === hero.POSITION.y)) return;

  const { size, initialized } = world.metadata.gameEntity[LEVEL];
  const cells = new Set<number>();
  // Dungeon covers hide whole rooms. Preview only their static terrain until
  // the host publishes the player's own sight and room discovery.
  if (world.metadata.gameEntity.LEVEL.name === "LEVEL_TUTORIAL" && hero.PLAYER?.interface?.camera) {
    const room = getTutorialRoom(position, size, hero.POSITION);
    if (room) {
      for (let dx = -roomSize.x / 2; dx <= roomSize.x / 2; dx++)
        for (let dy = -roomSize.y / 2; dy <= roomSize.y / 2; dy++) {
          const x = normalize(room.offsetX + dx, size);
          const y = normalize(room.offsetY + dy, size);
          if (initialized[x]?.[y]) cells.add(x * size + y);
        }
      return { cells, roomCover: room.name + ":float" };
    }
  }
  for (const { x, y } of traceCircularVisiblity(world, position, radius)) {
    // A missing cell could contain an obstruction.
    if (!initialized[x]?.[y]) return;
    cells.add(x * size + y);
  }
  return { cells };
};

export const previewsTerrain = (entity: TypedEntity<"POSITION">, cells: Set<number> | undefined, size: number) => {
  const fog = entity.FOG;
  return !!cells && !!fog && fog.visibility !== "visible" && !fog.fixed && !entity.LOOTABLE && !entity.NPC &&
    (fog.type === "air" || fog.type === "terrain" || fog.type === "object") &&
    cells.has(entity.POSITION.x * size + entity.POSITION.y);
};

export const collectScene = (
  world: World,
  {
    position,
    fraction,
    overscan,
    columns,
    rows,
    viewable,
    structure,
    fragmentHealth,
    roomCover,
  }: SceneViewport,
  castableQuadrants: Record<number, Position>
): SceneEntity[] => {
  const size = world.metadata.gameEntity[LEVEL].size;
  const flyingPadding = viewable?.[MOVABLE]?.flying ? 4 : 0;
  const fractionX = Math.sign(fraction.x);
  const fractionY = Math.sign(fraction.y);

  const renderableEntities: SceneEntity[] = [];
  const fragmentBars = fragmentHealth ? new Map<string, SceneEntity>() : undefined;
  const left = position.x - Math.floor(columns / 2) - Math.max(0, overscan.x) -
    Math.max(0, fractionX) - flyingPadding / 2;
  const top = position.y - Math.floor(rows / 2) - Math.max(0, overscan.y) -
    Math.max(0, fractionY) - flyingPadding / 2;
  const right = left + columns + Math.abs(overscan.x) + Math.abs(fractionX) + flyingPadding;
  const bottom = top + rows + Math.abs(overscan.y) + Math.abs(fractionY) + flyingPadding + 1;
  for (let renderedX = left; renderedX < right; renderedX++) {
    for (let renderedY = top; renderedY < bottom; renderedY++) {
      const renderedPosition = { x: renderedX, y: renderedY };
      const cell = getCell(world, renderedPosition);
      const inside =
        !!structure &&
        getEnterable(world, renderedPosition)?.[FRAGMENT]?.structure ===
          structure;

      for (const entityId in cell) {
        const entity = cell[entityId] as TypedEntity<"POSITION">;

        if (roomCover && entity.IDENTIFIABLE?.name === roomCover) continue;
        // A companion under a closed facade is hidden along with its bar and particles.
        if (entity[TAMEABLE] && entity[LAYER]?.structure && !inside) continue;

        // A snapshot can retain an expired effect or corpse until the host publishes its removal.
        if (entity.LIQUID && completedPresentations.has(getSequence(world, entity, "splash")!)) continue;
        if (entity.SEQUENCABLE?.states.decay?.name === "creatureDecay" &&
            completedPresentations.has(getSequence(world, entity, "decay")!)) continue;

        // render anchored spells separately
        if (
          entity.PLAYER?.connected === false ||
          (entity.PROJECTILE && world.metadata.network && !world.metadata.network.local &&
            !world.metadata.visibleCells.has(entity.POSITION.x * size + entity.POSITION.y)) ||
          !hasComponent(entity, RENDERABLE) ||
          !hasComponent(entity, SPRITE) ||
          isAnchoredSpell(entity, Number(entityId))
        )
          continue;

        renderableEntities.push([
          renderedX,
          renderedY,
          inside,
          entityId,
          entity,
        ]);

        const rootId = entity[FRAGMENT]?.structure;
        const fog = entity[FOG];
        if (
          !fragmentBars || !rootId || rootId === Number(entityId) ||
          fog?.visibility !== "visible" || fog.type === "air" ||
          (!inside && !fog.fixed && isOutside(world, entity, structure))
        ) continue;
        const root = world.getEntityByIdAndComponents(rootId, [POSITION, SPRITE, RENDERABLE]);
        if (!root || !hasHealthBar(root)) continue;
        // Anchor the bar to the root in the same wrapped copy as this segment.
        const x = renderedX + signedDistance(entity[POSITION].x, root[POSITION].x, size);
        const y = renderedY + signedDistance(entity[POSITION].y, root[POSITION].y, size);
        fragmentBars.set(`${rootId}:${x}:${y}`, [x, y, false, String(rootId), root, "only"]);
      }
    }
  }

  // given that hero is positioned absolutely,
  // find closest quadrant to virtually place all castables
  const castableEntities = world.getEntities([CASTABLE, POSITION]);
  for (const entity of castableEntities) {
    const entityId = world.getEntityId(entity);

    const tornado = getSequence(world, entity, "tornado");
    if (tornado) {
      // Gusts keep their original radius while the eye shrinks or moves.
      const reach = 1 + tornado.args.gusts.reduce(
        (radius, gust) => Math.max(radius, gust.radius), tornado.args.radius
      );
      const eye = entity[POSITION];
      const firstX = left - reach + normalize(eye.x - left + reach, size);
      const firstY = top - reach + normalize(eye.y - top + reach, size);
      for (let x = firstX; x < right + reach; x += size) {
        for (let y = firstY; y < bottom + reach; y += size) {
          if (x >= left && x < right && y >= top && y < bottom) continue;
          const inside = !!structure &&
            getEnterable(world, eye)?.[FRAGMENT]?.structure === structure;
          renderableEntities.push([x, y, inside, String(entityId), entity]);
        }
      }
      continue;
    }
    if (!isAnchoredSpell(entity, entityId)) continue;

    let castableQuadrant = castableQuadrants[entityId];

    // check if quadrant has been calculated before
    if (!castableQuadrant) {
      const normalizedX = normalize(position.x, size);
      const normalizedY = normalize(position.y, size);
      const { quadrant } = getClosestQuadrant(
        { x: normalizedX, y: normalizedY },
        entity[POSITION],
        size,
        1
      );
      const wrapX = Math.floor((position.x - normalizedX) / size);
      const wrapY = Math.floor((position.y - normalizedY) / size);
      castableQuadrant = {
        x: wrapX + quadrant.x,
        y: wrapY + quadrant.y,
      };
      castableQuadrants[entityId] = castableQuadrant;
    }

    renderableEntities.push([
      entity[POSITION].x + castableQuadrant.x * size,
      entity[POSITION].y + castableQuadrant.y * size,
      !!structure,
      entityId,
      entity,
    ]);
  }

  // Host-targeted and local presentation weather can cross into the viewport
  // even when the storm's invisible anchor is outside the grid scan.
  for (const entity of world.getEntities([POSITION, RENDERABLE, SPRITE, SEQUENCABLE])) {
    const weather = getSequence(world, entity, "weather");
    if (!weather || (!weather.args.local && weather === entity[SEQUENCABLE].states.weather))
      continue;
    const id = world.getEntityId(entity);
    const copies = new Set<string>();
    for (const particleId of Object.values(weather.particles)) {
      const particle = world.getEntityById(particleId)?.[PARTICLE];
      if (!particle) continue;
      const { offsetX, offsetY } = particle;
      const minX = Math.ceil(left - offsetX), minY = Math.ceil(top - offsetY);
      const firstX = minX + normalize(entity[POSITION].x - minX, size);
      const firstY = minY + normalize(entity[POSITION].y - minY, size);
      for (let x = firstX; x + offsetX < right; x += size) {
        for (let y = firstY; y + offsetY < bottom; y += size) {
          if (x >= left && x < right && y >= top && y < bottom) continue;
          const key = `${id}:${x}:${y}`;
          if (copies.has(key)) continue;
          copies.add(key);
          renderableEntities.push([x, y, false, key, entity]);
        }
      }
    }
  }

  if (fragmentBars?.size) {
    for (const entry of renderableEntities) {
      const [x, y, , id, entity] = entry;
      if (hasHealthBar(entity) && fragmentBars.delete(`${id}:${x}:${y}`))
        entry[5] = "visible";
    }
    renderableEntities.push(...fragmentBars.values());
  }

  return renderableEntities;
};
