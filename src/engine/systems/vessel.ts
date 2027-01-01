import { writing } from "../changes";
import { orderNativeAttempts, reportNativeMotion } from "../nativeOrder";
import { syncMovementSpring } from "../motion";
import { requireComponent, hasComponent, TypedEntity } from "../entities";
import { World } from "../ecs";
import { POSITION, Position } from "../components/position";
import { RENDERABLE } from "../components/renderable";
import { REFERENCE } from "../components/reference";
import { MOVABLE } from "../components/movable";
import { disposeSequence, getCellEntities, moveEntity, registerEntity, unregisterEntity } from "./map";
import { isControllable } from "./freeze";
import { Orientation, orientationPoints } from "../components/orientable";
import { SEQUENCABLE, Sequencable } from "../components/sequencable";
import { TAMEABLE } from "../components/tameable";
import { MOUNTABLE } from "../components/mountable";
import { PLAYER } from "../components/player";
import { invertOrientation } from "../../game/math/path";
import { ACTIONABLE } from "../components/actionable";
import { CONDITIONABLE } from "../components/conditionable";
import { tools } from "../components/item";
import { rerenderEntity } from "./renderer";
import { combine } from "../../game/math/std";
import { LEVEL } from "../components/level";
import { isFloatable, isWalkable } from "./movement";
import { initializeCell } from "./initialize";
import { hasWater, isImmersible, isSubmerged } from "./immersion";
import { stowHook } from "./fishing";
import { getLootable } from "./collect";
import { getSpikable } from "./spike";
import { bubbleSound } from "./water";
import { getClickable } from "./click";

export const getMountable = (world: World, position: Position) =>
  getCellEntities(world, position).find((entity) => hasComponent(entity, MOUNTABLE)) as
    | TypedEntity<"POSITION" | "MOUNTABLE">
    | undefined;

export const isMounting = (world: World, entity: TypedEntity) =>
  !!entity[PLAYER]?.mount;

export const canMount = (world: World, entity: TypedEntity, vessel: TypedEntity) =>
  !isMounting(world, entity) && !requireComponent(vessel, MOUNTABLE).passenger;

export const mountVessel = (world: World, entity: TypedEntity<"MOVABLE">, vessel: TypedEntity) => {
  const entityId = world.getEntityId(entity);
  const mountId = world.getEntityId(vessel);
  const movement = requireComponent(vessel, MOVABLE);
  const frameEntity = world.assertByIdAndComponents(movement.reference, [
    REFERENCE,
    RENDERABLE,
  ]);

  writing(movement);
  movement.orientations = [];
  const vesselMount = requireComponent(vessel, MOUNTABLE);
  writing(vesselMount).passenger = entityId;
  writing(vesselMount).boardedAt = { ...requireComponent(vessel, POSITION) };
  writing(vesselMount).spring = entity[MOVABLE].spring;
  writing(entity[MOVABLE]).spring = { duration: frameEntity[REFERENCE].tick };
  syncMovementSpring(world, entity);
  writing(entity[MOVABLE]).orientations = [];
  writing(entity[MOVABLE]).pendingOrientation = undefined;
  writing(entity[MOVABLE]).lastInteraction = frameEntity[RENDERABLE].generation;
  writing(requireComponent(entity, PLAYER)).mount = mountId;

  // Put away held tools and return bait if the hook was readied but never cast.
  const conditions = entity[CONDITIONABLE];
  if (conditions) {
    stowHook(world, entity);
    for (const tool of tools) delete writing(conditions)[tool];
    delete writing(conditions).build;
  }
  if (entity[ACTIONABLE]) writing(entity[ACTIONABLE]).toolEquipped = false;
  const condition = entity[SEQUENCABLE]?.states.condition;
  if (condition && ["toolCondition", "shovelCondition", "buildCondition", "hookCondition"].includes(condition.name))
    disposeSequence(world, entity, "condition");

  moveEntity(world, entity, requireComponent(vessel, POSITION));
};

export function boardPet(world: World, pet: TypedEntity<"POSITION">) {
  const states = pet[SEQUENCABLE]?.states;
  if (states?.collect || states?.progress || states?.aura) return;
  const petId = world.getEntityId(pet);
  if (world.getEntities(["LOOTABLE"]).some(drop => drop.LOOTABLE.offering?.pet === petId)) return;
  if (world.getEntities(["CASTABLE", SEQUENCABLE]).some(spell =>
    spell[SEQUENCABLE].states.xp?.args.offering?.pet === petId
  )) return;
  carryPet(world, pet);
}

export function carryPet(world: World, pet: TypedEntity<"POSITION">) {
  for (const name of Object.keys(pet[SEQUENCABLE]?.states ?? {})) {
    disposeSequence(world, pet, name as keyof Sequencable["states"]);
  }
  unregisterEntity(world, pet);
  world.removeComponentFromEntity(pet, POSITION, false);
  rerenderEntity(world, world.metadata.sequenceEntity);
}

export function landPets(world: World, owner: TypedEntity, position: Position) {
  const ownerId = world.getEntityId(owner);
  for (const pet of world.getEntities([TAMEABLE, MOVABLE, RENDERABLE])) {
    if (pet[POSITION] || pet[TAMEABLE].owner !== ownerId) continue;
    const pattern = pet.BEHAVIOUR?.patterns.find(pattern => pattern.name === "pet");
    if (pattern) {
      delete writing(pattern.memory).boarding;
      writing(pattern.memory).landing = true;
    }
    world.addComponentToEntity(pet, POSITION, { ...position });
    registerEntity(world, pet);
    rerenderEntity(world, pet);
  }
}

export const stopVessel = (world: World, vessel: TypedEntity<"MOVABLE">) => {
  const mount = requireComponent(vessel, MOUNTABLE);
  if (
    mount.medium === "water" &&
    mount.passenger &&
    vessel[MOVABLE].orientations.length > 0 &&
    isImmersible(world, requireComponent(vessel, POSITION))
  ) {
    bubbleSound(world, vessel, "bubble");
  }
  writing(vessel[MOVABLE]).orientations = [];
  writing(vessel[MOVABLE]).pendingOrientation = undefined;
};

export const unmountVessel = (world: World, entity: TypedEntity<"MOVABLE" | "PLAYER">, vessel: TypedEntity) => {
  const frameEntity = world.assertByIdAndComponents(requireComponent(vessel, MOVABLE).reference, [
    REFERENCE,
    RENDERABLE,
  ]);

  landPets(world, entity, requireComponent(vessel, POSITION));
  writing(entity[PLAYER]).mount = undefined;
  const vesselMount = requireComponent(vessel, MOUNTABLE);
  writing(entity[MOVABLE]).spring = vesselMount.spring;
  syncMovementSpring(world, entity);
  writing(entity[MOVABLE]).lastInteraction = frameEntity[RENDERABLE].generation;
  writing(vesselMount).passenger = undefined;
  delete writing(vesselMount).boardedAt;
  writing(vesselMount).spring = undefined;

  stopVessel(world, world.assertComponents(vessel, [MOVABLE]));

  // reset boat being displacable
  if (frameEntity === world.metadata.gameEntity) return;

  writing(frameEntity[REFERENCE]).delta = 0;
  writing(frameEntity[REFERENCE]).suspended = true;
  writing(frameEntity[REFERENCE]).suspensionCounter = -1;
};

// An empty boat in deep water cannot be boarded from shore. Follow the
// shortest navigable route back, including water beyond the explored area.
function shoreRoute(world: World, origin: Position) {
  const level = world.metadata.gameEntity[LEVEL];
  const queue = [{ position: origin, parent: -1 }];
  const visited = new Set([origin.x * level.size + origin.y]);
  for (let i = 0; i < queue.length; i++) {
    for (const offset of Object.values(orientationPoints)) {
      const next = combine(level.size, queue[i].position, offset);
      const key = next.x * level.size + next.y;
      if (visited.has(key)) continue;
      visited.add(key);
      if (
        level.initialized[next.x][next.y]
          ? !isFloatable(world, next)
          : !hasWater(world, next)
      )
        continue;
      if (!isSubmerged(world, next)) {
        const route = [next];
        for (let j = i; j > 0; j = queue[j].parent)
          writing(route).push(queue[j].position);
        return route;
      }
      queue.push({ position: next, parent: i });
    }
  }
  return [];
}

export default function setupVessel(world: World) {
  let referenceGenerations = -1;
  let lastDrift = -1;
  const routes = new WeakMap<TypedEntity, { position: Position; steps: Position[]; retry: number }>();
  const entityReferences: Record<string, number> = {};

  const onUpdate = (delta: number) => {
    const generation = world
      .getEntities([RENDERABLE, REFERENCE])
      .reduce((total, entity) => entity[RENDERABLE].generation + total, 0);

    if (referenceGenerations === generation) return;

    referenceGenerations = generation;

    const tick = world.metadata.gameEntity[RENDERABLE].generation;
    if (tick !== lastDrift) {
      lastDrift = tick;
      for (const boat of world.getEntities([MOUNTABLE, POSITION])) {
        const position = boat[POSITION];
        if (boat[MOUNTABLE].medium !== "water" || boat[MOUNTABLE].passenger || !isSubmerged(world, position)) {
          routes.delete(boat);
          continue;
        }
        const level = world.metadata.gameEntity[LEVEL];
        const reachable = Object.values(orientationPoints).some(offset => {
          const next = combine(level.size, position, offset);
          return isWalkable(world, next) || getCellEntities(world, next).some(e => e[PLAYER]);
        });
        if (reachable) continue;

        let route = routes.get(boat);
        if (!route || route.position.x !== position.x || route.position.y !== position.y ||
            (!route.steps.length && tick >= route.retry)) {
          route = { position: { ...position }, steps: shoreRoute(world, position), retry: tick + 8 };
          routes.set(boat, route);
        }
        const next = writing(route.steps).pop();
        if (!next) continue;
        initializeCell(world, next.x, next.y);
        if (!isFloatable(world, next)) {
          routes.delete(boat);
          continue;
        }
        moveEntity(world, boat, next);
        rerenderEntity(world, boat);
        writing(route).position = next;
      }
    }

    // handle entities inside a vessel
    const passengers = world.getEntities([PLAYER, POSITION, MOVABLE, RENDERABLE]);
    for (const entity of orderNativeAttempts(world, passengers, "movement")) {
      const entityId = world.getEntityId(entity);
      const entityReference = world.assertByIdAndComponents(
        entity[MOVABLE].reference,
        [RENDERABLE]
      )[RENDERABLE].generation;

      // skip if reference frame is unchanged
      if (entityReferences[entityId] === entityReference) continue;

      entityReferences[entityId] = entityReference;

      // skip if not mounted
      const mount = world.getEntityByIdAndComponents(entity[PLAYER].mount, [
        MOUNTABLE,
        MOVABLE,
        POSITION,
      ]);
      if (!isControllable(world, entity) || !mount) continue;

      const targetOrientation: Orientation | null =
        entity[MOVABLE].pendingOrientation || entity[MOVABLE].orientations[0];

      if (!targetOrientation) continue;

      // leave vessel on beach
      const size = world.metadata.gameEntity[LEVEL].size;
      const targetPosition = combine(
        size,
        entity[POSITION],
        orientationPoints[targetOrientation]
      );

      // allow picking up and spiking
      const mountOrientation = mount[MOVABLE].orientations[0];
      const lootable = getLootable(world, targetPosition);
      const spikable = getSpikable(world, targetPosition);
      const clickable = getClickable(world, targetPosition);
      if (lootable || spikable || clickable) {
        if (mountOrientation) {
          stopVessel(world, mount);
        } else continue;
      } else if (
        isWalkable(world, targetPosition) &&
        !isImmersible(world, targetPosition)
      ) {
        if (mountOrientation) {
          stopVessel(world, mount);
        } else {
          unmountVessel(world, entity, mount);
          // Movement still owns the step ashore. The boat's generation
          // can coincide with the passenger's independent turn counter.
          writing(entity.MOVABLE).lastInteraction = entityReference - 1;
          continue;
        }
      }

      // mark as interacted and remove pending movements
      writing(entity[MOVABLE]).lastInteraction = entityReference;
      reportNativeMotion(world, entity, entityReference, "idle");
      writing(entity[MOVABLE]).pendingOrientation = undefined;
      writing(entity[MOVABLE]).orientations = [];

      const targetReference = world.assertByIdAndComponents(
        mount[MOVABLE].reference,
        [REFERENCE]
      );

      if (targetOrientation === mountOrientation) continue;

      if (
        mountOrientation &&
        targetOrientation === invertOrientation(mountOrientation)
      ) {
        writing(targetReference[REFERENCE]).delta = 0;
        writing(targetReference[REFERENCE]).suspended = true;
        writing(targetReference[REFERENCE]).suspensionCounter = -1;
        stopVessel(world, mount);
      } else {
        if (
          mount[MOUNTABLE].medium === "water" &&
          isImmersible(world, mount[POSITION])
        ) {
          bubbleSound(world, mount, "bubble");
        }
        // instantly start movement
        if (!mountOrientation) {
          writing(targetReference[REFERENCE]).delta = targetReference[REFERENCE].tick;
        }

        writing(targetReference[REFERENCE]).suspended = false;
        writing(targetReference[REFERENCE]).suspensionCounter = -1;
        writing(mount[MOVABLE]).orientations = [targetOrientation];
      }
    }
  };

  return { onUpdate };
}
