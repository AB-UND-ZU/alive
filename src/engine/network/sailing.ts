import { combine } from "../../game/math/std";
import { invertOrientation } from "../../game/math/path";
import { systemsFrame } from "../../renderers/interface/clock";
import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import { Orientation, orientationPoints } from "../components/orientable";
import type { Position } from "../components/position";
import { aim, getRenderedPosition, updateCameraMotion } from "../motion";
import { riding } from "../presentation";
import { advanceReference } from "../systems/tick";
import { isFloatable, isWalkable } from "../systems/movement";
import { isImmersible } from "../systems/immersion";
import { getClickable } from "../systems/click";
import { getLootable } from "../systems/collect";
import { getSpikable } from "../systems/spike";
import { previewPosition, refresh } from "./turnPreview";

type Rider = TypedEntity<"POSITION" | "PLAYER" | "MOVABLE">;
type Boat = TypedEntity<"POSITION" | "MOUNTABLE" | "MOVABLE">;
const same = (a: Position, b: Position) => a.x === b.x && a.y === b.y;

export const createSailing = (world: World) => {
  const start = (hero: Rider, id: number, seq: number) => {
    const boat = world.getEntityByIdAndComponents(id, ["POSITION", "MOUNTABLE", "MOVABLE"]);
    const frame = boat && world.getEntityById(boat.MOVABLE.reference)?.REFERENCE;
    if (!boat || !frame || boat.MOUNTABLE.medium !== "water") return;
    return {
      hero, boat, seq, frame: { ...frame }, path: [{ ...boat.POSITION }],
      direction: boat.MOVABLE.orientations[0] as Orientation | undefined,
      anchor: undefined as number | undefined, elapsed: 0, landing: false, deadline: world.metadata.renderTime + 1000,
    };
  };
  let course: ReturnType<typeof start>;
  const show = (hero: Rider, boat: Boat, position: Position, landing = false) => {
    riding.set(hero, !landing);
    refresh(hero);
    previewPosition(world, hero, position);
    aim(world, hero, position, landing ? boat.MOUNTABLE.spring : boat.MOVABLE.spring);
    if (!landing) {
      previewPosition(world, boat, position);
      aim(world, boat, position);
    }
    updateCameraMotion(world, true, world.metadata.renderTime);
  };
  const clear = (reset = false) => {
    if (!course) return;
    const { hero, boat } = course;
    course = undefined;
    riding.delete(hero);
    refresh(hero);
    for (const actor of [hero, boat]) {
      previewPosition(world, actor);
      if (!reset && actor.POSITION) aim(world, actor, actor.POSITION);
    }
    if (!reset) updateCameraMotion(world, true, world.metadata.renderTime);
  };
  return {
    clear,
    owns: (id: number) => !!course &&
      (world.getEntityId(course.hero) === id || world.getEntityId(course.boat) === id),
    board(hero: Rider, id: number, seq: number) {
      const boarding = start(hero, id, seq);
      if (!boarding || boarding.boat.MOUNTABLE.passenger) return;
      course = boarding;
      show(hero, boarding.boat, boarding.boat.POSITION);
      return () => { if (course === boarding) clear(); };
    },
    steer(hero: Rider, facing: Orientation, seq: number) {
      if (!hero.PLAYER.mount) return false;
      const next = course ?? start(hero, hero.PLAYER.mount, seq);
      if (!next) return false;
      const { boat, direction, frame } = next;
      const to = combine(world.metadata.gameEntity.LEVEL.size, getRenderedPosition(boat), orientationPoints[facing]);
      if (getLootable(world, to) || getClickable(world, to) || getSpikable(world, to)) return false;
      next.seq = seq;
      next.deadline = world.metadata.renderTime + 1000;
      course = next;
      if (!isImmersible(world, to) && isWalkable(world, to)) {
        if (!direction) {
          next.landing = true;
          show(hero, boat, to, true);
        }
        next.direction = undefined;
      } else if (direction && invertOrientation(direction) === facing) {
        next.direction = undefined;
      } else {
        if (!direction) frame.delta = frame.tick;
        frame.suspended = false;
        frame.suspensionCounter = -1;
        next.direction = facing;
      }
      return true;
    },
    rejected(seq: number) {
      if (course?.seq === seq) clear();
    },
    receive(seq: number, reset: boolean, serverTime: number) {
      if (!course) return;
      if (reset) return clear(true);
      const { hero, boat, path, landing, direction } = course;
      if (seq < course.seq) return;
      if (landing || !hero.PLAYER?.mount || !boat.POSITION || !hero.POSITION ||
          world.getEntityById(hero.PLAYER.mount) !== boat ||
          !same(boat.POSITION, hero.POSITION)) return clear();
      const index = path.findIndex(point => same(point, boat.POSITION));
      if (index < 0 || !boat.MOVABLE.orientations.length ||
          (direction && direction !== boat.MOVABLE.orientations[0])) return clear();
      path.splice(0, index);
      // Rebase at a confirmed cell only. Never count the time on a leg
      // already in the displayed path a second time.
      const clock = world.getEntityById(boat.MOVABLE.reference)?.REFERENCE;
      if (path.length === 1 && clock && !world.metadata.network?.local) {
        course.elapsed = 0;
        course.anchor = serverTime;
        course.frame = { ...clock };
      }
      course.deadline = world.metadata.renderTime + 1000;
    },
    render(delta: number, through?: number) {
      if (!course) return;
      if (world.metadata.renderTime >= course.deadline || delta > 1000) return clear();
      const { hero, boat, frame, path, direction } = course;
      if (!direction) return;
      if (course.anchor !== undefined && through !== undefined) {
        course.elapsed += Math.max(0, through - course.anchor);
        course.anchor = Math.max(through, course.anchor);
      } else {
        course.anchor = undefined;
        course.elapsed += delta;
      }
      while (course.elapsed + 0.001 >= systemsFrame) {
        course.elapsed -= systemsFrame;
        if (!advanceReference(frame, systemsFrame)) continue;
        const to = combine(world.metadata.gameEntity.LEVEL.size, path[path.length - 1], orientationPoints[direction]);
        if (!isFloatable(world, to)) {
          course.direction = undefined;
          break;
        }
        path.push(to);
        show(hero, boat, to);
      }
    },
  };
};
