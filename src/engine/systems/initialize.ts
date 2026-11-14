import { hasComponent } from "../entities";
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

  world.metadata.gameEntity[LEVEL].initialized[x][y] = true;
};

export const getUninitializedCells = (
  world: World,
  topLeft: Position,
  bottomRight: Position
) => {
  const cells = [];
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
        cells.push({ x, y });
      }
    }
  }
  return cells;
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

export default function setupInitialize(world: World) {
  const positions = new Map<number, Position>();
  let worldName = "";
  let pendingCells: Position[] = [];

  const onUpdate = (delta: number) => {
    const level = world.metadata.gameEntity[LEVEL];

    // reset tracked position on changing worlds
    const reset = worldName !== level.name;
    if (reset) {
      worldName = level.name;
      positions.clear();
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
        if (world.metadata.warpPlayer)
          initializeArea(
            world,
            add(currentPosition, { x: -2, y: -2 }),
            add(currentPosition, { x: 2, y: 2 })
          );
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

        pendingCells.push(
          ...getUninitializedCells(
            world,
            initializeCorner,
            add(initializeCorner, initializeSize)
          )
        );

        positions.set(id, { ...currentPosition });
      }
    }

    // gradually initialize more cells
    const pendingCount = pendingCells.length;
    const factor = reset ? 1 : 0.1;
    for (let index = 0; index < pendingCount * factor; index += 1) {
      const cell = pendingCells.shift();
      initializeCell(world, cell!.x, cell!.y);
    }

    // initally create walkable matrix
    if (level.walkable.length === 0) {
      level.walkable = getWalkableMatrix(world);
    }
  };

  return { onUpdate };
}
