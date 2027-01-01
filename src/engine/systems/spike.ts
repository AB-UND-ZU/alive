import { writing } from "../changes";
import { noteEffect } from "../effectEvents";
import { recordPetOpponent } from "./petSkills";
import { bumpEntity } from "../motion";
import { requireComponent, hasComponent, TypedEntity } from "../entities";
import { World } from "../ecs";
import { Position, POSITION } from "../components/position";
import { RENDERABLE } from "../components/renderable";
import { add } from "../../game/math/std";
import { REFERENCE } from "../components/reference";
import { MOVABLE } from "../components/movable";
import { getCellEntities } from "./map";
import { Orientation, orientationPoints } from "../components/orientable";
import {
  calculateDamage,
  createAmountMarker,
  getEntityStats,
  getLimbs,
  getContactTarget,
  getRoot,
  isCooperating,
  isFightable,
} from "./damage";
import { EQUIPPABLE } from "../components/equippable";
import { rerenderEntity } from "./renderer";
import { STATS } from "../components/stats";
import { ATTACKABLE } from "../components/attackable";
import { MELEE } from "../components/melee";
import { relativeOrientations } from "../../game/math/path";
import { isControllable } from "./freeze";
import { play } from "../../game/sound";
import { attemptBubbleAbsorb } from "./magic";
import { STRUCTURABLE } from "../components/structurable";
import { BUMPABLE } from "../components/bumpable";
import { PLAYER } from "../components/player";
import { getBlockable } from "./action";

export const isSpikable = (world: World, entity: TypedEntity) => {
  if (!isFightable(world, entity)) return false;

  const entityStats = getEntityStats(world, entity);

  return entityStats.spike > 0;
};

export const getSpikable = (world: World, position: Position) => {
  if (getBlockable(world, position)) return;

  return getCellEntities(world, position).find((entity) =>
    isSpikable(world, entity)
  ) as TypedEntity<"POSITION" | "ATTACKABLE"> | undefined;
};

export const isStingable = (world: World, entity: TypedEntity) => hasComponent(entity, STATS);

export const stingEntity = (world: World, entity: TypedEntity<"POSITION">, target: TypedEntity) => {
  if (isCooperating(world, entity, getRoot(world, target))) return;
  let displayedDamage = 0;

  recordPetOpponent(world, entity, getRoot(world, target));

  // burst active bubble
  if (attemptBubbleAbsorb(world, target)) {
    return;
  } else {
    const entityStats = getEntityStats(world, entity);
    const attack = entityStats.spike;

    const { damage, hp } = calculateDamage(
      world,
      { magic: attack },
      entity,
      target
    );

    writing(requireComponent(target, STATS)).hp = hp;

    // propagate damage
    const rootEntity = getRoot(world, target);
    if (target !== rootEntity) {
      const { hp } = calculateDamage(world, { true: damage }, {}, rootEntity);
      writing(requireComponent(rootEntity, STATS)).hp = hp;
      rerenderEntity(world, rootEntity);
    }

    play(world, target, "magic", { actor: entity, intensity: damage });
    displayedDamage = damage;
  }

  const position = requireComponent(target, POSITION);
  noteEffect(world, "impact", world.getEntityId(entity), position, [world.getEntityId(target)]);
  const orientation = relativeOrientations(world, entity[POSITION], position)[0];
  // animate sting hit
  createAmountMarker(world, target, -displayedDamage, orientation, "magic");

  rerenderEntity(world, target);
};

export default function setupSpike(world: World) {
  let referenceGenerations = -1;
  const entityReferences: Record<string, number> = {};

  const onUpdate = (delta: number) => {
    const generation = world
      .getEntities([RENDERABLE, REFERENCE])
      .reduce((total, entity) => entity[RENDERABLE].generation + total, 0);

    if (referenceGenerations === generation) return;

    referenceGenerations = generation;

    // handle entities running into spikes
    for (const entity of world.getEntities([
      POSITION,
      MOVABLE,
      STATS,
      RENDERABLE,
    ])) {
      const entityId = world.getEntityId(entity);
      const entityReference = world.assertByIdAndComponents(
        entity[MOVABLE].reference,
        [RENDERABLE]
      )[RENDERABLE].generation;

      // skip if reference frame is unchanged
      if (entityReferences[entityId] === entityReference) continue;

      entityReferences[entityId] = entityReference;

      // skip if entity has already interacted
      if (entity[MOVABLE].lastInteraction === entityReference) continue;

      // skip if not controllable or flying
      if (!isControllable(world, entity) || entity[MOVABLE].flying) continue;

      const targetOrientation: Orientation | null =
        entity[MOVABLE].pendingOrientation || entity[MOVABLE].orientations[0];

      if (!targetOrientation) continue;

      const rigid = entity[STRUCTURABLE]?.rigid;
      const limbs = rigid ? getLimbs(world, entity) : [entity];
      const delta = orientationPoints[targetOrientation];

      let interacted = false;

      for (const limb of limbs) {
        const targetPosition = add(requireComponent(limb, POSITION), delta);
        const targetEntity = getSpikable(world, targetPosition);

        if (!targetEntity || !isStingable(world, limb)) continue;

        if (entity[PLAYER] && targetEntity[PLAYER] &&
            getContactTarget(world, entity, targetPosition) !== targetEntity) continue;

        stingEntity(world, targetEntity, limb);

        interacted =
          interacted ||
          (targetEntity[ATTACKABLE] &&
            !(entity[MELEE] && entity[EQUIPPABLE]?.weapon));
      }

      // already mark as interacted if not able to attack after stinging
      if (interacted) {
        writing(entity[MOVABLE]).pendingOrientation = undefined;
        writing(entity[MOVABLE]).lastInteraction = entityReference;

        if (entity[BUMPABLE]) {
          bumpEntity(world, entity, targetOrientation);
        }
      }
    }
  };

  return { onUpdate };
}
