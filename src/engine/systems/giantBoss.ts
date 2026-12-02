import { createShout } from "../../game/assets/ui";
import { giantRatio, giantRingRadius, giantSize } from "../../game/levels/glacier/rooms";
import { createRoomBarrier } from "../../game/levels/tutorial/barrier";
import { findPath, relativeOrientations } from "../../game/math/path";
import { add, choice, getDistance } from "../../game/math/std";
import { Pattern } from "../components/behaviour";
import { Position } from "../components/position";
import { World } from "../ecs";
import { TypedEntity } from "../entities";
import { getIdentifierAndComponents } from "../utils";
import { isDead, knockEntity } from "./damage";
import { giantTowersDefeated, startGiantTowers } from "./giantTowers";
import { disposeEntity } from "./map";
import { isPathable } from "./movement";
import { getSequence } from "./sequence";
import { castSpell, openDoor } from "./trigger";

type GiantMemory = {
  phase?: "watch" | "freeze" | "leave" | "align" | "strike" | "summon" | "return" | "towers" | "outside";
  barrier?: number[];
  stance?: Position;
  hits?: number;
};

const halfX = (giantSize.x - 1) / 2;
const halfY = (giantSize.y - 1) / 2;

const move = (targetPosition: Position): Pattern => ({ name: "move", memory: { targetPosition } });
const wait = (ticks: number): Pattern => ({ name: "wait", memory: { ticks } });
const shout = (text: string): Pattern[] => [
  { name: "shout", memory: { dialogs: [createShout(text)] } },
  wait(5),
  { name: "dialog", memory: { dialogs: [], override: "hidden" } },
];

export function updateGiant(
  world: World, boss: TypedEntity<"POSITION" | "BEHAVIOUR" | "MOVABLE">, memory: GiantMemory
) {
  const hero = world.getEntity(["PLAYER", "POSITION"]);
  const level = world.metadata.gameEntity.LEVEL;
  const door = getIdentifierAndComponents(world, "giant_door", ["POSITION", "LOCKABLE"]);
  if (!door) return;
  const center = add(door.POSITION, { x: 0, y: -1 });
  const inRoom = (p: Position) =>
    Math.abs(p.x - center.x) <= halfX && Math.abs(p.y - center.y) <= halfY;
  const inside = hero && !isDead(world, hero) && inRoom(hero.POSITION);
  const queue = boss.BEHAVIOUR.patterns;
  const outside = add(center, { x: 0, y: 2 });
  const passDoor = (destination: Position) => {
    openDoor(world, door);
    queue.unshift(move(destination), { name: "lock", memory: { target: world.getEntityId(door) } });
  };
  const distance = (p: Position, target: Position) => getDistance(p, target, level.size, 1);
  if (inside && memory.phase !== "outside" && !memory.barrier) {
    memory.barrier = createRoomBarrier(world, center, {
      x: giantSize.x + 1, y: giantSize.y + 1,
    }).map(world.getEntityId);
  } else if ((!inside || memory.phase === "outside") && memory.barrier) {
    for (const id of memory.barrier) {
      const barrier = world.getEntityById(id);
      if (barrier) disposeEntity(world, barrier);
    }
    delete memory.barrier;
  }
  switch (memory.phase) {
    case undefined: {
      if (!inside) return;
      memory.phase = "watch";
      return;
    }
    case "watch":
      if (!inside || getDistance(center, hero.POSITION, level.size, giantRatio) > giantRingRadius) return;
      queue.unshift(...shout(choice("Intruder\u0112", "Go away\u0112", "Leave me alone\u0112", "An enemy\u0112")), move(center));
      memory.phase = "freeze";
      return;
    case "freeze": {
      const wave = castSpell(world, boss, { ITEM: {
        carrier: world.getEntityId(boss), bound: true, amount: 1, spell: "wave", element: "water",
      } });
      const spell = getSequence(world, wave, "spell")!;
      const bounds: Record<string, boolean> = {};
      for (let x = -halfX; x <= halfX; x++)
        for (let y = -halfY; y <= halfY; y++) bounds[`${x},${y}`] = true;
      spell.args.memory.bounds = bounds;
      spell.args.memory.double = true;
      queue.unshift(wait(3));
      memory.phase = "leave";
      return;
    }
    case "leave":
      if (hero && !distance(hero.POSITION, outside))
        knockEntity(world, hero, "down", 1);
      passDoor(outside);
      memory.phase = "align";
      return;
    case "align": {
      if (!inside) return;
      const pairs = [
        [{ x: 0, y: -2 }, { x: 0, y: 2 }],
        [{ x: 0, y: -1 }, { x: 0, y: 1 }],
        [{ x: -1, y: 0 }, { x: 1, y: 0 }],
      ];
      const stances = pairs.flatMap(pair => pair
        .map(offset => add(hero.POSITION, offset))
        .filter(inRoom)
        .sort((a, b) => distance(boss.POSITION, a) - distance(boss.POSITION, b)));
      for (const stance of stances) {
        if (!distance(boss.POSITION, stance)) {
          memory.stance = stance;
          memory.hits = boss.MELEE!.hits;
          queue.unshift(...shout(choice("You have no chance.", "I will crush you.", "Say goodbye.")));
          memory.phase = "strike";
          return;
        }
        if (!isPathable(world, stance)) continue;
        const path = findPath(level.walkable, boss.POSITION, stance, false, true);
        if (path.length) {
          boss.MOVABLE.orientations = relativeOrientations(world, boss.POSITION, path[0], 1);
          return;
        }
      }
      return;
    }
    case "strike": {
      if (boss.MELEE!.hits !== memory.hits) {
        queue.unshift(move(memory.stance!));
        memory.phase = "summon";
        return;
      }
      if (!inside) return;
      const next = findPath(level.walkable, boss.POSITION, hero.POSITION, true, true)[0];
      if (next) boss.MOVABLE.orientations = relativeOrientations(world, boss.POSITION, next, 1);
      return;
    }
    case "summon":
      queue.unshift(...shout("Minions, fight\u0112"));
      memory.phase = "return";
      return;
    case "return":
      startGiantTowers(world);
      passDoor(add(center, { x: 1, y: 0 }));
      memory.phase = "towers";
      return;
    case "towers":
      if (!giantTowersDefeated(world)) return;
      passDoor(add(outside, { x: 1, y: 0 }));
      memory.phase = "outside";
      return;
    case "outside":
      queue.splice(queue.findIndex(pattern => pattern.name === "giant_boss"), 1);
  }
}
