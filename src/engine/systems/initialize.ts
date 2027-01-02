import { writing } from "../changes";
import { hasComponent } from "../entities";
import { maxPendingAxes } from "../protocol";
import { PLAYER } from "../components/player";
import { World } from "../ecs";
import { Position, POSITION } from "../components/position";
import { LEVEL } from "../components/level";
import { VIEWABLE } from "../components/viewable";
import { getActiveViewable } from "../../renderers/interface/hooks";
import { createCell } from "../../bindings/creation";
import { add, directedDistance, normalize } from "../../game/math/std";
import { registerEntity } from "./map";
import { getWalkableMatrix } from "../../game/math/path";

const initializeOverscan = { x: 10, y: 6 };

export const initializeCell = (world: World, x: number, y: number) => {
  if (world.metadata.gameEntity[LEVEL].initialized[x][y]) return;

  const cells = [
    world.metadata.gameEntity[LEVEL].cells[x][y],
    ...(world.metadata.gameEntity[LEVEL].objects[x][y] || []),
  ];

  for (const cell of cells) {
    const createdEntities = createCell(world, { x, y }, cell, "hidden").all;

    for (const createdEntity of createdEntities) {
      if (hasComponent(createdEntity, POSITION)) {
        registerEntity(world, createdEntity);
      }
    }
  }

  writing(world.metadata.gameEntity[LEVEL].initialized[x])[y] = true;
};

const queueCells = (
  cells: Set<number>,
  world: World,
  topLeft: Position,
  bottomRight: Position
) => {
  const size = world.metadata.gameEntity[LEVEL].size;
  const delta = {
    x: directedDistance(topLeft.x, bottomRight.x, size),
    y: directedDistance(topLeft.y, bottomRight.y, size),
  };

  for (let offsetX = 0; offsetX <= delta.x; offsetX += 1) {
    for (let offsetY = 0; offsetY <= delta.y; offsetY += 1) {
      const x = normalize(topLeft.x + offsetX, size);
      const y = normalize(topLeft.y + offsetY, size);

      if (!world.metadata.gameEntity[LEVEL].initialized[x][y]) {
        cells.add(x * size + y);
      }
    }
  }
};

export const initializeArea = (
  world: World,
  topLeft: Position,
  bottomRight: Position
) => {
  const size = world.metadata.gameEntity[LEVEL].size;
  const delta = {
    x: directedDistance(topLeft.x, bottomRight.x, size),
    y: directedDistance(topLeft.y, bottomRight.y, size),
  };

  for (let offsetX = 0; offsetX <= delta.x; offsetX += 1) {
    for (let offsetY = 0; offsetY <= delta.y; offsetY += 1) {
      initializeCell(
        world,
        normalize(topLeft.x + offsetX, size),
        normalize(topLeft.y + offsetY, size)
      );
    }
  }
};

function terrainWindow(world: World, currentPosition: Position) {
  const size = world.metadata.gameEntity.LEVEL.size;
  const initializeCorner = {
    x:
      currentPosition.x -
      Math.floor(world.metadata.dimensions.renderedColumns / 2) -
      initializeOverscan.x,
    y:
      currentPosition.y -
      Math.floor(world.metadata.dimensions.renderedRows / 2) -
      initializeOverscan.y,
  };
  const initializeSize = {
    x: Math.min(
      size - 1,
      world.metadata.dimensions.renderedColumns + initializeOverscan.x * 2
    ),
    y: Math.min(
      size - 1,
      world.metadata.dimensions.renderedRows + initializeOverscan.y * 2
    ),
  };
  return { initializeCorner, initializeSize };
}

// Prepare both first and returning entry points without invoking AI, scripts,
// visibility or discovery. Distant encounters keep their approach trigger.
export function prepareEntry(world: World, positions: Position[]) {
  for (const position of positions) {
    const { initializeCorner, initializeSize } = terrainWindow(world, position);
    initializeArea(world, initializeCorner, add(initializeCorner, initializeSize));
  }
  const level = world.metadata.gameEntity.LEVEL;
  if (!level.walkable.length) writing(level).walkable = getWalkableMatrix(world);
}

export default function setupInitialize(world: World) {
  const positions = new Map<number, Position>();
  let worldName = "";
  const pendingCells = new Set<number>();

  const onUpdate = (delta: number) => {
    if (world.metadata.regional) return;
    const level = world.metadata.gameEntity[LEVEL];

    // reset tracked position on changing worlds
    const reset = worldName !== level.name;
    if (reset) {
      worldName = level.name;
      positions.clear();
      pendingCells.clear();
    }

    const size = world.metadata.gameEntity[LEVEL].size;
    const viewables = world.getEntities([VIEWABLE, POSITION]);
    const viewable = getActiveViewable(viewables);
    const targets = world.metadata.warpPlayer
      ? world
          .getEntities([PLAYER, POSITION])
          .filter((player) => player[PLAYER].connected !== false)
      : viewable
      ? [viewable]
      : [];
    for (const target of targets) {
      const id = world.getEntityId(target);
      const currentPosition = target[POSITION];
      const viewablePosition = positions.get(id);

      if (
        currentPosition &&
        (!viewablePosition ||
          viewablePosition.x !== currentPosition.x ||
          viewablePosition.y !== currentPosition.y)
      ) {
        if (world.metadata.warpPlayer) {
          // The next frame must contain even the far edge of a predicted view.
          // Only the outer margin can wait behind other players' queued cells.
          const { renderedColumns, renderedRows } = world.metadata.dimensions;
          const x = Math.ceil(renderedColumns / 2) + maxPendingAxes;
          const y = Math.ceil(renderedRows / 2) + maxPendingAxes;
          const corner = add(currentPosition, { x: -x, y: -y });
          initializeArea(world, corner, add(corner, {
            x: Math.min(size - 1, 2 * x),
            y: Math.min(size - 1, 2 * y),
          }));
        }
        const { initializeCorner, initializeSize } = terrainWindow(world, currentPosition);
        queueCells(
          pendingCells,
          world,
          initializeCorner,
          add(initializeCorner, initializeSize)
        );

        positions.set(id, { ...currentPosition });
      }
    }

    // gradually initialize more cells
    let remaining = reset ? pendingCells.size : Math.ceil(pendingCells.size / 10);
    for (const cell of pendingCells) {
      pendingCells.delete(cell);
      initializeCell(world, Math.floor(cell / size), cell % size);
      if (--remaining === 0) break;
    }

    // initally create walkable matrix
    if (level.walkable.length === 0) {
      writing(level).walkable = getWalkableMatrix(world);
    }
  };

  return { onUpdate };
}
