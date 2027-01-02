import { writing } from "../changes";
import { createDiscCast } from "../../game/levels/glacier/puzzles";
import { giantSize } from "../../game/levels/glacier/rooms";
import { add } from "../../game/math/std";
import { Position } from "../components/position";
import { World } from "../ecs";
import { TypedEntity } from "../entities";
import { isHomingActive, shootHoming } from "./homing";
import { disposeEntity, disposeFrame, registerEntity } from "./map";
import { createSequence } from "./sequence";
import { castSpell } from "./trigger";

export type GiantMaze = {
  castable: number;
  paths: { positions: Position[]; ttl: number }[];
};

export function giantMazePaths(center: Position, direction: number) {
  const edgeY = (giantSize.y - 1) / 2;
  const edgeX = (giantSize.x - 1) / 2 - 2;
  // Two interleaved arms leave one free row and two free columns between turns.
  // The top midpoint keeps homing from taking the shorter route around the map.
  const corners = [
    [[-5, 3], [-5, -3], [5, -3], [5, 7], [-11, 7], [-11, -7], [11, -7],
      [11, edgeY], [-edgeX, edgeY], [-edgeX, -edgeY], [0, -edgeY], [edgeX, -edgeY], [edgeX, edgeY - 1]],
    [[1, 3], [1, 2], [2, 2], [2, 5], [-8, 5], [-8, -5], [8, -5],
      [8, 9], [-14, 9], [-14, -9], [14, -9], [14, edgeY]],
  ];
  return corners.map(arm => arm.map(([x, y]) => add(center, { x: x * direction, y })));
}

export function startGiantMaze(world: World, boss: TypedEntity<"POSITION" | "BELONGABLE">, center: Position, direction: number): GiantMaze {
  const castable = createDiscCast(world, center);
  const cast = world.assertByIdAndComponents(castable, ["CASTABLE", "BELONGABLE", "POSITION"]);
  writing(cast.BELONGABLE).faction = boss.BELONGABLE.faction;
  writing(cast.CASTABLE).magic = 3;
  writing(cast.CASTABLE).outwardKnock = true;
  registerEntity(world, cast);
  const paths = giantMazePaths(center, direction).map(positions => ({
    positions,
    ttl: positions.reduce((distance, point, index) => {
      const previous = positions[index - 1] ?? boss.POSITION;
      return distance + Math.abs(point.x - previous.x) + Math.abs(point.y - previous.y);
    }, 2),
  }));
  return { castable, paths };
}

export function fireGiantMazeDiscs(world: World, boss: TypedEntity<"POSITION">, maze: GiantMaze) {
  const cast = world.assertByIdAndComponents(maze.castable, ["POSITION"]);
  for (const { positions, ttl } of maze.paths) {
    const shot = shootHoming(world, cast, { type: "goldDisc", positions, ttl }, boss.POSITION, false);
    writing(shot.EXERTABLE).castable = maze.castable;
    writing(shot.CASTABLE).retrigger = 1;
  }
}

export function clearGiantMaze(world: World, maze?: GiantMaze, letDiscsFinish = false) {
  const cast = world.getEntityByIdAndComponents(maze?.castable, ["CASTABLE"]);
  if (!cast) return;
  const clock = world.metadata.gameEntity;
  if (letDiscsFinish) {
    const remaining = world.getEntities(["CASTABLE", "HOMING"])
      .filter(shot => shot.CASTABLE.caster === maze?.castable && isHomingActive(world, shot))
      .map(({ HOMING }) => HOMING.generation + (HOMING.ttl ?? 0) - clock.RENDERABLE.generation + 2);
    if (remaining.length) {
      createSequence(world, cast, "dispose", "entityDispose", {
        delay: Math.max(...remaining) * clock.REFERENCE.tick,
      });
      return;
    }
  }
  for (const { frame } of Object.values(cast.CASTABLE.affected)) {
    const reference = world.getEntityByIdAndComponents(frame, ["RENDERABLE"]);
    if (reference) disposeFrame(world, reference, true);
  }
  disposeEntity(world, cast, false);
}

export function castGiantMazeWave(world: World, boss: TypedEntity<"POSITION">) {
  const wave = castSpell(world, boss, { ITEM: {
    carrier: world.getEntityId(boss), bound: true, amount: 1, spell: "wave", material: "iron",
  } });
  return world.getEntityId(wave);
}
