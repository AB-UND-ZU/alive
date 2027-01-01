import { lethalCause, withSoundCause } from "../../game/sound/events";
import { writing } from "../changes";
import { recordPetOpponent } from "./petSkills";
import { groundShadow, SHADOWABLE } from "../components/shadowable";
import { PLAYER } from "../components/player";
import { World } from "../ecs";
import { noteEffect } from "../effectEvents";
import { Position, POSITION } from "../components/position";
import { RENDERABLE } from "../components/renderable";
import { add, copy } from "../../game/math/std";
import { play } from "../../game/sound";
import { REFERENCE } from "../components/reference";
import { MOVABLE } from "../components/movable";
import { disposeEntity, getCellEntities, registerEntity } from "./map";
import { ITEM, Material } from "../components/item";
import { ORIENTABLE, orientationPoints } from "../components/orientable";
import { createSequence, getSequence } from "./sequence";
import { ArrowSequence, SEQUENCABLE } from "../components/sequencable";
import { entities } from "..";
import { PROJECTILE } from "../components/projectile";
import { SPRITE } from "../components/sprite";
import { arrow } from "../../game/assets/sprites";
import { INVENTORY } from "../components/inventory";
import { createItemAsDrop, dropEntity, isDecayed, isDecaying } from "./drop";
import { BELONGABLE } from "../components/belongable";
import {
  calculateDamage,
  createAmountMarker,
  getRoot,
  isDead,
  isEnemy,
  isFriendlyFire,
} from "./damage";
import { isCollision } from "./movement";
import { isImmersible, isSubmerged } from "./immersion";
import { collectItem, getCollecting, getLootable } from "./collect";
import { rerenderEntity } from "./renderer";
import { emptyUnitStats, STATS } from "../components/stats";
import { getLockable } from "./action";
import { invertOrientation } from "../../game/math/path";
import { requireComponent, hasComponent, TypedEntity } from "../entities";
import { getAbilityStats } from "../../game/balancing/abilities";
import { getFragment } from "./enter";
import { FRAGMENT } from "../components/fragment";
import { SHOOTABLE } from "../components/shootable";
import { shot } from "../../game/assets/templates/particles";
import { attemptBubbleAbsorb } from "./magic";
import { NPC } from "../components/npc";
import { spendItem } from "./trigger";

export const getProjectiles = (world: World, position: Position) =>
  getCellEntities(world, position).filter(
    (target) => hasComponent(target, PROJECTILE)
  ) as TypedEntity<"POSITION" | "PROJECTILE">[];

export const isShootable = (world: World, entity: TypedEntity) =>
  hasComponent(entity, SHOOTABLE) &&
  hasComponent(entity, STATS) &&
  entity[PLAYER]?.connected !== false &&
  (!isDead(world, entity) || isDecaying(world, entity)) &&
  !isDecayed(world, entity);

export const getShootable = (
  world: World,
  position: Position,
  fragment = false
) => {
  const targetEntity = getCellEntities(world, position).find((target) =>
    isShootable(world, target)
  ) as TypedEntity | undefined;

  if (targetEntity) return targetEntity;

  const fragmentEntity = getFragment(world, position);

  if (!fragmentEntity) return;

  const structurableEntity = world.getEntityById(
    fragmentEntity[FRAGMENT].structure
  );

  if (!structurableEntity) return;

  if (fragment && isShootable(world, structurableEntity)) return fragmentEntity;

  if (isShootable(world, structurableEntity)) return structurableEntity;
};

export const isBouncable = (world: World, position: Position) =>
  isCollision(world, position) ||
  isSubmerged(world, position) ||
  getLockable(world, position) ||
  getLootable(world, position);

export const getStackableArrow = (world: World, position: Position) => {
  const lootable = getLootable(world, position);

  if (!lootable) return;

  const arrowId = lootable[INVENTORY].items.findLast((itemId: number) => {
    const arrowEntity = world.assertByIdAndComponents(itemId, [ITEM]);
    return arrowEntity[ITEM].stackable === "arrow";
  });

  return arrowId && world.assertById(arrowId);
};

export const shootArrow = (
  world: World,
  origin: TypedEntity,
  bow: TypedEntity,
  overrides: TypedEntity = {},
  { range = 9, spend = true, damage }: { range?: number; spend?: boolean; damage?: number } = {}
) => {
  const entity = { ...origin, ...overrides } as TypedEntity<
    "MOVABLE" | "EQUIPPABLE" | "BELONGABLE" | "ORIENTABLE" | "POSITION"
  >;
  const orientation = entity[ORIENTABLE].facing || "up";

  if (spend) spendItem(world, entity, { stackable: "arrow", amount: 1 });

  const tick =
    world.assertByIdAndComponents(entity[MOVABLE].reference, [REFERENCE])[
      REFERENCE
    ].tick / 2;

  const frameId = world.getEntityId(
    entities.createFrame(world, {
      [REFERENCE]: {
        tick,
        delta: 0,
        suspended: true,
        suspensionCounter: -1,
      },
      [RENDERABLE]: { generation: 0 },
    })
  );
  const item = requireComponent(bow, ITEM);
  const material = item.material as Material;
  const sprite = shot[material].default;
  const bowStats = getAbilityStats(item, entity[NPC]?.type);
  const impact = damage ?? calculateDamage(world, bowStats, entity, emptyUnitStats).damage;
  const shotEntity = entities.createShot(world, {
    [BELONGABLE]: { faction: entity[BELONGABLE].faction },
    [MOVABLE]: {
      orientations: [],
      reference: frameId,
      lastInteraction: 0,
      spring: { duration: tick },
      flying: false,
      swimming: false,
    },
    [ORIENTABLE]: { facing: orientation },
    [POSITION]: copy(entity[POSITION]),
    [PROJECTILE]: {
      damage: impact,
      moved: false,
      material,
    },
    [RENDERABLE]: { generation: 0 },
    [SEQUENCABLE]: { states: {} },
    [SPRITE]: sprite,
    [SHADOWABLE]: groundShadow,
  });
  registerEntity(world, shotEntity);
  play(world, shotEntity, "arrow", { actor: origin, variant: 1 });

  // let arrow move
  createSequence<"arrow", ArrowSequence>(
    world,
    shotEntity,
    "arrow",
    "arrowShot",
    {
      range,
      origin: copy(entity[POSITION]),
      caster: world.getEntityId(origin),
    }
  );
  return shotEntity;
};

export default function setupBallistics(world: World, shot?: TypedEntity) {
  let referenceGenerations = -1;

  const onUpdate = (delta: number) => {
    const generation = world
      .getEntities([RENDERABLE, REFERENCE])
      .reduce((total, entity) => entity[RENDERABLE].generation + total, 0);

    if (referenceGenerations === generation) return;

    referenceGenerations = generation;

    // handle projectile collision
    const selectedProjectiles = [
      ...world.getEntities([
        ORIENTABLE,
        POSITION,
        PROJECTILE,
        RENDERABLE,
        SEQUENCABLE,
      ]),
    ];
    for (const entity of selectedProjectiles) {
      if (shot && entity !== shot) continue;
      // hit crossing enemies
      const isFlying = getSequence(world, entity, "arrow");
      const shootable = getShootable(world, entity[POSITION]);
      let bouncable = isBouncable(world, entity[POSITION]);
      const hitBoxes = [];
      const orientation = entity[ORIENTABLE].facing || "up";
      const oppositeOrientation = invertOrientation(orientation);

      if (!isFlying) {
        hitBoxes.push(entity[POSITION]);
      }

      if (entity[PROJECTILE].moved) {
        hitBoxes.push(
          add(entity[POSITION], orientationPoints[oppositeOrientation])
        );
      }

      let hit = false;
      for (const hitBox of hitBoxes) {
        const targetEntity = getShootable(world, hitBox);
        const fragmentEntity =
          getShootable(world, hitBox, true) || targetEntity;

        if (
          fragmentEntity &&
          targetEntity &&
          !isFriendlyFire(world, entity, targetEntity)
        ) {
          recordPetOpponent(world, world.getEntityById(isFlying?.args.caster), getRoot(world, targetEntity));
          if (attemptBubbleAbsorb(world, targetEntity)) {
            bouncable = true;
            break;
          }

          // inflict damage
          const attack = entity[PROJECTILE].damage;
          const { damage, hp } = calculateDamage(
            world,
            { melee: attack },
            {},
            targetEntity
          );
          writing(requireComponent(targetEntity, STATS)).hp = hp;

          // propagate damage
          const rootEntity = getRoot(world, targetEntity);
          if (targetEntity !== rootEntity) {
            const { hp } = calculateDamage(
              world,
              { true: damage },
              {},
              rootEntity
            );
            writing(requireComponent(rootEntity, STATS)).hp = hp;
            rerenderEntity(world, rootEntity);
          }

          // increment arrow hit counter on target
          if (!isEnemy(world, entity)) {
            writing(requireComponent(fragmentEntity, SHOOTABLE)).shots += 1;
          }
          hit = true;
          noteEffect(world, "impact", world.getEntityId(entity), hitBox, [
            world.getEntityId(targetEntity),
          ]);
          lethalCause(targetEntity, entity);
          withSoundCause(entity, "arrowImpact", () =>
            play(world, fragmentEntity, "arrow", {
              actor: world.getEntityById(isFlying?.args.caster),
              variant: 3,
            }));
          disposeEntity(world, entity, false);

          // add hit marker
          createAmountMarker(
            world,
            fragmentEntity,
            -damage,
            orientation,
            "melee"
          );

          break;
        }
      }
      if (hit) continue;

      // drop arrows only after fully reaching end
      if (isFlying) continue;

      // don't drop enemy arrows
      if (isEnemy(world, entity)) {
        disposeEntity(world, entity);
        continue;
      }

      // stack into arrows
      const arrowStack = getStackableArrow(world, entity[POSITION]);
      if (arrowStack) {
        const item = requireComponent(arrowStack, ITEM);
        writing(item);
        item.amount += 1;
        const containerEntity = world.assertById(item.carrier);
        rerenderEntity(world, containerEntity);
        disposeEntity(world, entity, false);
        continue;
      }

      // bounce off walls or allies but not oneself
      if (
        bouncable ||
        (shootable &&
          isFriendlyFire(world, entity, shootable) &&
          getSequence(world, entity, "arrow")?.args.caster !==
            world.getEntityId(shootable))
      ) {
        withSoundCause(entity, "arrowImpact", () => {
          play(world, entity, "arrow", { variant: 2 });
          play(world, entity, "arrow", { variant: 4, delay: 160 });
        });
        const targetPosition = add(
          entity[POSITION],
          orientationPoints[oppositeOrientation]
        );

        const lootable = getLootable(world, targetPosition);
        const collecting = getCollecting(world, targetPosition);
        const container = collecting ? undefined : lootable;

        if (!isEnemy(world, entity)) {
          const drop = dropEntity(
            world,
            { [SHOOTABLE]: { shots: 1 } },
            entity[POSITION],
            !!container,
            2,
            container ? undefined : oppositeOrientation
          )[0];

          // add to container that finished bouncing
          if (container) {
            collectItem(world, container, drop);
          }
        }

        disposeEntity(world, entity, false);
        continue;
      }

      // drop finished projectiles
      const arrowEntity = createItemAsDrop(
        world,
        entity[POSITION],
        entities.createItem,
        {
          [ITEM]: {
            stackable: "arrow",
            amount: 1,
            bound: false,
          },
          [SPRITE]: arrow,
        },
        !isImmersible(world, entity[POSITION])
      );
      const containerEntity = world.assertById(arrowEntity[ITEM].carrier);
      registerEntity(world, containerEntity);
      disposeEntity(world, entity);
      continue;
    }
  };

  return { onUpdate };
}
