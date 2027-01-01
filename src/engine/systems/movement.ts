import { withSoundCause } from "../../game/sound/events";
import { writing } from "../changes";
import { noteEffect } from "../effectEvents";
import { HOMING } from "../components/homing";
import { resolveSprite } from "../../game/assets/spriteIds";
import { bumpEntity } from "../motion";
import { Position, POSITION } from "../components/position";
import { RENDERABLE } from "../components/renderable";
import { Movable, MOVABLE } from "../components/movable";
import { World } from "../ecs";
import { isMultiplayer } from "../mode";
import { Reference, REFERENCE } from "../components/reference";
import { getCellEntities, moveEntity } from "./map";
import { COLLIDABLE } from "../components/collidable";
import { rerenderEntity } from "./renderer";
import { combine, sum } from "../../game/math/std";
import {
  ORIENTABLE,
  Orientation,
  orientationPoints,
  orientations,
} from "../components/orientable";
import {
  getAttackable,
  getAttackables,
  getContactTarget,
  getEntityStats,
  getLimbs,
  getRoot,
  isDead,
  isCooperating,
  isFriendlyFire,
  isNeutral,
} from "./damage";
import { getCollecting, getLootable } from "./collect";
import { isImmersible, isSubmerged, nearestShallows } from "./immersion";
import { BiomeName, LEVEL } from "../components/level";
import { getLockable, isLocked } from "./action";
import { createBubble } from "./water";
import { getFragment, getOpaque } from "./enter";
import { requireComponent, hasComponent, TypedEntity } from "../entities";
import { TEMPO } from "../components/tempo";
import { freezeMomentum, isFrozen } from "./freeze";
import { isInPopup, isInTab } from "./popup";
import { TAMEABLE } from "../components/tameable";
import { PLAYER } from "../components/player";
import { BEHAVIOUR } from "../components/behaviour";
import { npcVariants, play } from "../../game/sound";
import { NPC } from "../components/npc";
import { fogVisibility } from "../components/fog";
import { SPRITE } from "../components/sprite";
import { getClickable } from "./click";
import { CLICKABLE } from "../components/clickable";
import { getSpikable } from "./spike";
import { invertOrientation, relativeOrientations } from "../../game/math/path";
import { getOverlappingCell } from "../../game/math/matrix";
import { STRUCTURABLE } from "../components/structurable";
import { FRAGMENT } from "../components/fragment";
import { BUMPABLE } from "../components/bumpable";
import { MOUNTABLE } from "../components/mountable";
import { isMounting, stopVessel } from "./vessel";
import { getActiveSpell } from "./magic";
import { BURNABLE } from "../components/burnable";
import { DISPLACABLE } from "../components/displacable";
import { EQUIPPABLE } from "../components/equippable";
import { ACTIONABLE } from "../components/actionable";
import { orderNativeAttempts, reportNativeMotion } from "../nativeOrder";

const chatHaste = -1001;
export const popupHaste = -1002;
export const boatHaste = 12;

export const getHasteInterval = (world: World, haste: number) =>
  haste === chatHaste
    ? 10
    : haste === popupHaste
    ? 175
    : Math.floor(1350 / (Math.max(haste, -5) + 6) + 125);

export const setMovementOrientations = (
  world: World,
  entity: TypedEntity,
  orientations: Orientation[]
) => {
  if (world.metadata.network) {
    world.metadata.network.move(orientations);
    return;
  }
  // Dash keeps the movement component on the spell until recovery finishes.
  const movable: Movable | undefined =
    entity[MOVABLE] ??
    getActiveSpell(world, entity, "castDash")?.args.memory?.movable;
  if (!movable) return;
  const reference = world.assertByIdAndComponents(movable.reference, [
    REFERENCE,
  ])[REFERENCE];

  if (world.metadata.dispatchInput) {
    world.metadata.dispatchInput(() => setMovementOrientations(world, entity, orientations), reference);
    return;
  }
  // A new dialog press steps immediately, then uses the normal repeat clock.
  if (
    orientations.length &&
    !movable.orientations.length &&
    isInPopup(world, entity)
  ) {
    writing(reference);
    reference.delta = reference.tick;
  }
  steer(movable, reference, orientations, !!entity[MOVABLE],
    !!(entity[ACTIONABLE]?.spellTriggered || entity[ACTIONABLE]?.skillTriggered ||
      entity[ACTIONABLE]?.interactTriggered || entity[PLAYER]?.actionTriggered));
};

export const steer = (
  movable: Pick<Movable, "orientations" | "pendingOrientation" | "momentum">,
  reference: Reference,
  orientations: Orientation[],
  canTap = true,
  actionPending = false
) => {
  writing(movable);
  movable.orientations = orientations;
  if (!canTap) movable.pendingOrientation = undefined;
  else if (orientations[0]) movable.pendingOrientation = orientations[0];

  if (!orientations.length && !movable.momentum) {
    // A release early in cooldown cancels the tap. Keep late taps and actions.
    const late = reference.tick - reference.delta < 50 && movable.pendingOrientation;
    writing(reference);
    reference.suspensionCounter = late || actionPending ? 1 : 0;
    // A canceled tap must not resurface when another action wakes the clock.
    writing(movable);
    if (!late && !actionPending) movable.pendingOrientation = undefined;
  } else {
    writing(reference);
    reference.suspensionCounter = -1;
    reference.suspended = false;
  }
};

export const getTempo = (world: World, position: Position) =>
  sum(
    getCellEntities(world, position).map((target) => target[TEMPO]?.amount || 0)
  );

export const getEntityHaste = (world: World, entity: TypedEntity) =>
  isInTab(world, entity, "chat")
    ? chatHaste
    : isInPopup(world, entity)
    ? popupHaste
    : isMounting(world, entity)
    ? boatHaste
    : getEntityStats(world, entity).haste;

export const updateMovementInterval = (
  world: World,
  entity: TypedEntity,
  reference = world.assertByIdAndComponents(requireComponent(entity, MOVABLE).reference, [
    REFERENCE,
  ])[REFERENCE]
) => {
  const interval = getHasteInterval(world, getEntityHaste(world, entity));
  if (reference.tick === interval) return;
  writing(reference);
  reference.delta = Math.min(reference.delta / reference.tick, 1) * interval;
  reference.tick = interval;
};

export const getCollidable = (world: World, position: Position) =>
  getCellEntities(world, position).find(
    (entity) => COLLIDABLE in (entity as TypedEntity)
  );

export const isCollision = (world: World, position: Position) =>
  !!getCollidable(world, position);

export const isPassable = (
  world: World,
  position: Position,
  exclude?: TypedEntity,
  ignoreSnow = false
) => {
  if (
    !getOverlappingCell(
      world.metadata.gameEntity[LEVEL].initialized,
      position.x,
      position.y
    )
  )
    return false;

  const lockable = getLockable(world, position);
  const collidable = getCollidable(world, position);
  const attackable = exclude?.[PLAYER]
    ? getContactTarget(world, exclude, position)
    : getAttackable(world, position);

  return (
    (!collidable || collidable === exclude ||
      !!(exclude?.[PLAYER] && collidable[PLAYER] && isMultiplayer(world))) &&
    (!attackable || attackable === exclude) &&
    !(lockable && isLocked(world, lockable)) &&
    !getLootable(world, position, exclude) &&
    !getCollecting(world, position) &&
    !getClickable(world, position, ignoreSnow)
  );
};

export const isFloatable = (
  world: World,
  position: Position,
  exclude?: TypedEntity
) => isPassable(world, position, exclude) && isImmersible(world, position);

export const isWalkable = (
  world: World,
  position: Position,
  exclude?: TypedEntity
) => isPassable(world, position, exclude) && !isSubmerged(world, position);

// Planning can cross snow; the click system still spends a turn clearing it.
export const isPathable = (world: World, position: Position) =>
  isPassable(world, position, undefined, true) && !isSubmerged(world, position);

export const isRoamable = (
  world: World,
  entity: TypedEntity,
  position: Position
) => {
  const eternalFire = getCellEntities(world, position).some(
    (target) => target[BURNABLE]?.eternal && target[BURNABLE].burning
  );
  if (eternalFire) return false;

  // don't walk through open locks
  const isLockable = getLockable(world, position);
  if (isLockable) return false;

  if (!isMovable(world, entity, position)) return false;

  return true;
};

export const isLimbWalkable = (
  world: World,
  entity: TypedEntity,
  position: Position
) => {
  if (entity[FRAGMENT]?.structure) {
    const fragmentEntity = getFragment(world, position);

    if (
      fragmentEntity &&
      entity[FRAGMENT].structure === fragmentEntity[FRAGMENT]?.structure
    )
      return true;
  }

  const pet = entity[PLAYER] && getAttackable(world, position);
  return isWalkable(world, position,
    pet && pet[TAMEABLE]?.owner === world.getEntityId(entity)
      ? pet
      : entity[PLAYER] ? entity : undefined);
};

export const walkTarget = (
  world: World, entity: TypedEntity, origin: Position, directions: Orientation[]
) => {
  for (const direction of directions) {
    const target = combine(world.metadata.gameEntity[LEVEL].size, origin, orientationPoints[direction]);
    if (isLimbWalkable(world, entity, target)) return { direction, target };
  }
  return undefined;
};

// Monsters move before players. A nearby player cannot turn this step into a hit.
export const isContested = (
  world: World, entity: TypedEntity, target: Position, canMove?: (unit: TypedEntity) => boolean
) =>
  orientations.some(direction => {
    const neighbor = combine(world.metadata.gameEntity[LEVEL].size, target, orientationPoints[direction]);
    return getAttackables(world, neighbor).some(unit =>
      unit[MOVABLE] && !unit[PLAYER] && !isDead(world, unit) &&
      (!isCooperating(world, entity, unit) || unit[BEHAVIOUR]?.patterns.some(p => p.name === "tumbleweed")) &&
      (!canMove || canMove(unit))
    );
  });

export const isFlyable = (world: World, position: Position) => {
  const lockable = getLockable(world, position);
  return (
    !getOpaque(world, position) && !(lockable && isLocked(world, lockable))
  );
};

export const isMovable = (world: World, entity: TypedEntity, position: Position) => {
  if (!entity[MOVABLE]) return false;

  // An unloaded side lane is not a candidate. Keep resolving known contact
  // in front of the actor without querying a hidden trap or opponent.
  if (world.metadata.region && !getOverlappingCell(
    world.metadata.gameEntity.LEVEL.initialized, position.x, position.y
  )) return false;
  if (isLimbWalkable(world, entity, position)) return true;

  const spikable = getSpikable(world, position);
  if (spikable && isNeutral(world, spikable)) return false;

  // allow attacking opposing entities
  const attackable = getAttackable(world, position);
  if (
    getRoot(world, entity)[EQUIPPABLE]?.weapon &&
    attackable &&
    !isFriendlyFire(world, entity, attackable)
  )
    return true;

  // allow clicking
  const clickable = getClickable(world, position);
  if (clickable && (!requireComponent(clickable, CLICKABLE).player || entity[PLAYER]))
    return true;

  return false;
};

export const getBiome = (world: World, position: Position): BiomeName => {
  const biomes = world.metadata.gameEntity[LEVEL].biomes;
  if (biomes.length === 0) return "jungle";

  return getOverlappingCell(
    world.metadata.gameEntity[LEVEL].biomes,
    position.x,
    position.y
  );
};

export function biomeDirections(world: World, entity: TypedEntity) {
  if (!entity.POSITION || !entity.BEHAVIOUR) return;
  const pattern = entity.BEHAVIOUR.patterns.find(p => p.name === "prism" || p.name === "tumbleweed");
  if (!pattern) return;
  const position = entity.POSITION;
  const desert = pattern.name === "tumbleweed";
  const choices = desert ? ["right"] as const : orientations;
  const biome = desert ? "desert" : getBiome(world, position);
  return choices.filter(direction =>
    getBiome(world, combine(world.metadata.gameEntity.LEVEL.size, position, orientationPoints[direction])) === biome);
}

export function playStep(world: World, entity: TypedEntity, rootPosition: Position,
  tick: number, destination = getCellEntities(world, rootPosition)) {
  const variant = isImmersible(world, rootPosition)
    ? 3
    : getTempo(world, rootPosition) < 0
    ? 2
    : 1;
  play(world, entity, "move", {
    intensity: tick,
    variant,
    volume: destination.some(
      (cell) =>
        cell[RENDERABLE] && resolveSprite(cell[SPRITE])?.layers.length
    )
      ? 1
      : 0.5,
  });
}

export default function setupMovement(world: World) {
  let referenceGenerations = -1;
  const entityReferences: Record<string, number> = {};
  const nextSail: Record<string, number> = {};

  const onUpdate = (delta: number) => {
    const size = world.metadata.gameEntity[LEVEL].size;

    const generation = world
      .getEntities([RENDERABLE, REFERENCE])
      .reduce((total, entity) => entity[RENDERABLE].generation + total, 0);

    if (referenceGenerations === generation) return;

    referenceGenerations = generation;

    // let displacable units and mobs take precendence over player movements
    const orderedEntities: TypedEntity<"POSITION" | "MOVABLE" | "RENDERABLE">[] = [];
    const waitingPets: typeof orderedEntities = [];
    for (const entity of world.getEntities([POSITION, MOVABLE, RENDERABLE])) {
      if (entity[PLAYER]) continue;
      if (entity[TAMEABLE]?.owner && !entity[MOVABLE].orientations.length && !entity[MOVABLE].momentum) {
        waitingPets.push(entity);
      } else orderedEntities.push(entity);
    }
    // An idle companion can take the square its owner just vacated on this tick.
    const players = world.getEntities([POSITION, MOVABLE, RENDERABLE, PLAYER]);
    orderedEntities.push(...orderNativeAttempts(world, players, "movement"), ...waitingPets);

    for (const entity of orderedEntities) {
      const entityId = world.getEntityId(entity);
      const movableReference = world.assertByIdAndComponents(
        entity[MOVABLE].reference,
        [REFERENCE, RENDERABLE]
      );
      const entityReference = movableReference[RENDERABLE].generation;

      // skip if reference frame is unchanged
      if (entityReferences[entityId] === entityReference) continue;

      entityReferences[entityId] = entityReference;

      const pushSound = entity[DISPLACABLE]?.pushSound;
      delete writing(entity[DISPLACABLE])?.pushSound;
      const pendingOrientation = entity[MOVABLE].pendingOrientation;
      writing(entity[MOVABLE]).pendingOrientation = undefined;

      // skip if immovable or not sliding
      if (
        (isDead(world, entity) && !entity[TAMEABLE]?.ghost) ||
        (hasComponent(entity, FRAGMENT) && isDead(world, getRoot(world, entity))) ||
        (isFrozen(world, entity) && !entity[MOVABLE].momentum)
      )
        continue;

      const attemptedOrientations: Orientation[] = [
        ...entity[MOVABLE].orientations,
      ];

      if (
        pendingOrientation &&
        !attemptedOrientations.includes(pendingOrientation)
      ) {
        writing(attemptedOrientations).push(pendingOrientation);
      }

      if (entity[MOVABLE].momentum) {
        writing(attemptedOrientations).unshift(entity[MOVABLE].momentum);
      }

      // skip if no attempted movement
      if (attemptedOrientations.length === 0) continue;

      // set facing regardless of movement
      const rigid = entity[STRUCTURABLE]?.rigid;
      if (entity[ORIENTABLE] && !entity[MOVABLE].flying && !rigid)
        writing(entity[ORIENTABLE]).facing = attemptedOrientations[0];

      // skip if already interacted
      if (
        entity[MOVABLE].lastInteraction === entityReference &&
        !entity[MOVABLE].momentum
      )
        continue;

      // move whole rigid body
      const limbs = rigid ? getLimbs(world, entity) : [entity];
      let movedOrientation: Orientation | undefined;

      // Ordinary walkers and the owner's replay use the same direction priority.
      const walking = !rigid && !entity[MOVABLE].swimming && !entity[MOVABLE].flying &&
        !isImmersible(world, entity[POSITION]);
      if (walking) movedOrientation = walkTarget(world, entity, entity[POSITION], attemptedOrientations)?.direction;
      else for (const orientation of attemptedOrientations) {
        const delta = orientationPoints[orientation];
        let obstructed = false;

        for (const limb of limbs) {
          const limbPosition = requireComponent(limb, POSITION);
          const position = combine(size, limbPosition, delta);
          const movement = requireComponent(limb, MOVABLE);
          if (
            (!movement.swimming &&
              isLimbWalkable(world, limb, position)) ||
            (movement.flying && isFlyable(world, position)) ||
            (movement.swimming &&
              isFloatable(world, position) &&
              isImmersible(world, limbPosition))
          ) {
            continue;
          }
          // A thaw can strand a walker in deep water. Only allow a step towards shore.
          if (
            !movement.flying && !movement.swimming &&
            isImmersible(world, limbPosition) && isPassable(world, position) &&
            isSubmerged(world, limbPosition) &&
            orientations.every((side) =>
              isSubmerged(world, combine(size, requireComponent(limb, POSITION), orientationPoints[side]))
            )
          ) {
            const shore = nearestShallows(world, limbPosition);
            if (shore && relativeOrientations(world, limbPosition, shore, 1)[0] === orientation)
              continue;
          }
          obstructed = true;
          break;
        }

        if (!obstructed) {
          movedOrientation = orientation;
          break;
        }
      }

      if (movedOrientation) {
        if (pushSound !== undefined)
          withSoundCause(world.getEntityById(pushSound) ?? entity, "push", () => play(world, entity, "push"));
        const delta = orientationPoints[movedOrientation];
        const rootPosition = combine(size, entity[POSITION], delta);
        const boat = entity[MOUNTABLE]?.medium === "water";
        if (
          boat &&
          entityReference >= (nextSail[entityId] ?? 0) &&
          isImmersible(world, entity[POSITION])
        ) {
          play(world, entity, "sail");
          writing(nextSail)[entityId] = entityReference + 5;
        }

        if (entity[PLAYER]) {
          const destination = getCellEntities(world, rootPosition);
          const pet = destination.find(other => other[TAMEABLE]?.owner === entityId);
          if (pet?.[MOVABLE]) writing(pet[MOVABLE]).pendingOrientation = invertOrientation(movedOrientation);
          playStep(world, entity, rootPosition, movableReference[REFERENCE].tick, destination);
        } else if (
          entity[MOVABLE].flying &&
          entity[BEHAVIOUR]?.patterns.some((pattern) => pattern.name === "tumbleweed")
        ) {
          play(world, entity, "tumbleweed");
        } else if (entity[NPC] && fogVisibility(world, entity) === "visible") {
          play(world, entity, "slide", {
            intensity: movableReference[REFERENCE].tick,
            variant: npcVariants[entity[NPC].type],
          });
        }

        const passenger = world.getEntityByIdAndComponents(
          entity[MOUNTABLE]?.passenger,
          [MOVABLE]
        );
        const parts = [...limbs, ...(passenger ? [passenger] : [])];

        for (const part of parts) {
          // leave bubble trail if walking through water
          const position = requireComponent(part, POSITION);
          if (isImmersible(world, position) && !requireComponent(part, MOVABLE).flying) {
            createBubble(world, requireComponent(part, POSITION), "water", !boat);
          }

          // set facing to actual movement
          if (!rigid && part[ORIENTABLE] && (!requireComponent(part, MOVABLE).flying || part[HOMING])) {
            writing(part[ORIENTABLE]).facing = movedOrientation;
          }

          const limbPosition = combine(size, position, delta);
          moveEntity(world, part, limbPosition);
          if (part[NPC] && part[MOVABLE]?.spring && !part[TAMEABLE]?.owner &&
              !part[FRAGMENT] && !part[STRUCTURABLE] && fogVisibility(world, part) === "visible")
            noteEffect(world, "move", world.getEntityId(part), limbPosition);
          rerenderEntity(world, part);
        }
      } else {
        if (
          entity[MOVABLE].swimming &&
          !isImmersible(world, entity[POSITION])
        ) {
          // bump stranded entities
          if (!hasComponent(entity, BUMPABLE)) {
            world.addComponentToEntity(entity, BUMPABLE, {
              generation: 0,
            });
          }

          if (entity[BUMPABLE]) {
            bumpEntity(world, entity, "up");
            rerenderEntity(world, entity);
          }
        }
        if (entity[MOUNTABLE]) {
          // reset movement for vessels
          stopVessel(world, entity);
        }
      }

      // preserve momentum before suspending frame
      reportNativeMotion(world, entity, entityReference, movedOrientation ? "moved" : "blocked");
      freezeMomentum(world, entity, movedOrientation);

      // mark as interacted but keep pending movement
      writing(entity[MOVABLE]).lastInteraction = entityReference;
    }
  };

  return { onUpdate };
}
