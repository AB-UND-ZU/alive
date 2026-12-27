import { combine, signedDistance } from "../../game/math/std";
import { systemsFrame } from "../../renderers/interface/clock";
import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import { Orientation, orientationPoints } from "../components/orientable";
import type { Position } from "../components/position";
import { getLocalPlayer } from "../players";
import { getMotion, getRenderedPosition, moveMotion, retargetMotion, setPredictedPosition, updateCameraMotion } from "../motion";
import { getClickable } from "../systems/click";
import { isFriendlyFire } from "../systems/damage";
import { isFlyable, isWalkable } from "../systems/movement";
import { getSpikable } from "../systems/spike";
import { tornadoMoveTicks } from "../systems/tornado";

type Actor = TypedEntity<"POSITION">;

// The wandering storm moves in Sequence. Its ring follows one update later
// and Magic can push the player on the next update after that.
export const createTornadoPrediction = (world: World) => {
  const pending = new Map<Actor, number>();
  let last = -Infinity;
  let pendingPush: { hero: Actor; origin: Position; target: Position; at: number } | undefined;
  const aim = (actor: Actor, target: Position) => {
    const size = world.metadata.gameEntity.LEVEL.size;
    if (!getMotion(actor)) moveMotion(world, actor, actor.POSITION.x, actor.POSITION.y, size, true);
    const motion = getMotion(actor);
    if (motion) retargetMotion(motion, motion.x + signedDistance(motion.x, target.x, size),
      motion.y + signedDistance(motion.y, target.y, size), world.metadata.renderTime);
  };
  const show = (actor: Actor, target: Position, time: number) => {
    pending.set(actor, time);
    setPredictedPosition(actor, target);
    aim(actor, target);
    if (actor.PLAYER) updateCameraMotion(world, true, world.metadata.renderTime);
  };
  return {
    owns: (actor: Actor) => pending.has(actor),
    receive(time: number, reset: boolean) {
      if (reset) last = -Infinity;
      if (reset || (pendingPush && time >= pendingPush.at - 0.001)) pendingPush = undefined;
      for (const [actor, at] of pending) {
        if (!reset && time + 0.001 < at) continue;
        pending.delete(actor);
        setPredictedPosition(actor);
        if (!reset && actor.POSITION) aim(actor, actor.POSITION);
      }
    },
    render(through: number, generation: number, moving: boolean) {
      if (pendingPush && through + 0.001 >= pendingPush.at) {
        const { hero, target, origin, at } = pendingPush;
        pendingPush = undefined;
        if (!moving && hero.POSITION?.x === origin.x && hero.POSITION.y === origin.y)
          show(hero, target, at);
      }
      const game = world.metadata.gameEntity;
      if (generation <= game.RENDERABLE.generation || generation <= last) return;
      last = generation;
      if (generation !== game.RENDERABLE.generation + 1) return;
      const at = through;
      const hero = getLocalPlayer(world, ["POSITION", "PLAYER", "MOVABLE", "STATS"]);
      const size = game.LEVEL.size;
      for (const storm of world.getEntities(["CASTABLE", "SEQUENCABLE", "POSITION", "MOVABLE"])) {
        const { tornado, npc } = storm.SEQUENCABLE.states;
        if (!tornado || !tornado.args.radius || npc?.name !== "wanderingTornadoNpc") continue;
        const { lastMove, orientation } = npc.args.memory;
        if (!orientation || generation - lastMove < tornadoMoveTicks) continue;
        const center = combine(size, storm.POSITION, orientationPoints[orientation as Orientation]);
        if (!isFlyable(world, center)) continue;
        show(storm, center, at);
        if (!hero || moving || hero.PLAYER.popup || hero.PLAYER.mount || hero.STATS.hp <= 0 ||
            hero.CONDITIONABLE?.block || hero.BELONGABLE?.faction === "fire" || hero.LAYER?.structure ||
            getRenderedPosition(hero) !== hero.POSITION || isFriendlyFire(world, storm, hero)) continue;
        const x = signedDistance(center.x, hero.POSITION.x, size);
        const y = signedDistance(center.y, hero.POSITION.y, size);
        const radius = tornado.args.radius;
        if (Math.max(Math.abs(x), Math.abs(y)) !== radius || Math.abs(x) === Math.abs(y)) continue;
        const delta = Math.abs(x) === radius ? { x: -Math.sign(x), y: 0 } : { x: 0, y: -Math.sign(y) };
        let target = hero.POSITION;
        for (let n = 0; n < Math.min(2, radius); n++) {
          const next = combine(size, target, delta);
          if (!isWalkable(world, next) || getClickable(world, next) || getSpikable(world, next)) break;
          target = next;
        }
        if (target !== hero.POSITION) pendingPush = { hero, origin: { ...hero.POSITION }, target, at: at + 2 * systemsFrame };
      }
    },
  };
};
