import { lethalCause, withSoundCause } from "../../game/sound/events";
import { writing } from "../changes";
import { stumpFossilTree } from "../../bindings/creation";
import { noteEffect } from "../effectEvents";
import { recordPetOpponent } from "./petSkills";
import { World } from "../ecs";
import { entities } from "..";
import { Position, POSITION } from "../components/position";
import { RENDERABLE } from "../components/renderable";
import { REFERENCE } from "../components/reference";
import {
  AuraSequence,
  MeleeSequence,
  SEQUENCABLE,
  SequenceState,
  SlashSequence,
} from "../components/sequencable";
import {
  disposeEntity,
  disposeFrame,
  getCellEntities,
  isDisposed,
} from "./map";
import { createSequence, getSequence, getSequences } from "./sequence";
import { Castable, CASTABLE, getEmptyCastable } from "../components/castable";
import { EXERTABLE } from "../components/exertable";
import { requireComponent, hasComponent, TypedEntity } from "../entities";
import { AFFECTABLE, getEmptyAffectable } from "../components/affectable";
import {
  knockEntity,
  applyProcs,
  castFireBurst,
  getEntityStats,
  calculateDamage,
  calculateHealing,
  createAmountMarker,
  getAttackable,
  getAttackables,
  getRoot,
  isDead,
  isFriendlyFire,
} from "./damage";
import { STATS } from "../components/stats";
import { rerenderEntity } from "./renderer";
import { findPath, relativeOrientations } from "../../game/math/path";
import { BURNABLE } from "../components/burnable";
import { emptyReceivedStats, Player, PLAYER } from "../components/player";
import { extinguishEntity, getBurnables } from "./burn";
import { freezeTerrain, getFreezables, meltCell } from "./freeze";
import { BELONGABLE } from "../components/belongable";
import {
  ORIENTABLE,
  Orientation,
  orientationPoints,
} from "../components/orientable";
import { SPRITE } from "../components/sprite";
import { ITEM, Material } from "../components/item";
import { combine, copy, signedDistance } from "../../game/math/std";
import { none } from "../../game/assets/sprites";
import { brighten, colors } from "../../game/assets/colors";
import { MOVABLE } from "../components/movable";
import { spendItem } from "./trigger";
import { isInPopup } from "./popup";
import { queueMessage } from "../../game/assets/utils";
import { pickupOptions, play } from "../../game/sound";
import { LEVEL } from "../components/level";
import { getAbilityStats } from "../../game/balancing/abilities";
import { CONDITIONABLE } from "../components/conditionable";
import { isFragment, isStructurable } from "./enter";
import { FRAGMENT } from "../components/fragment";
import { HOMING } from "../components/homing";
import { ATTACKABLE } from "../components/attackable";
import { generateUnitData } from "../../game/balancing/units";
import { BUMPABLE } from "../components/bumpable";
import { COLLIDABLE } from "../components/collidable";
import { DISPLACABLE } from "../components/displacable";
import { FOG } from "../components/fog";
import { LAYER } from "../components/layer";
import { SHOOTABLE } from "../components/shootable";
import { DROPPABLE } from "../components/droppable";
import { getHasteInterval, isWalkable } from "./movement";
import { findNearbyDroppable } from "./drop";
import { HOOKABLE } from "../components/hookable";
import { LOOTABLE } from "../components/lootable";
import { getLootable, isLootable } from "./collect";
import { SWIMMABLE } from "../components/swimmable";
import { getBlockable } from "./action";
import { getEquipmentStats } from "../../game/balancing/equipment";
import { EQUIPPABLE } from "../components/equippable";
import { NPC } from "../components/npc";
import { createText, getStatColor, getStatSprite } from "../../game/assets/ui";

export function showStatGain(world: World, entity: TypedEntity, stat: "hp" | "mp" | "xp", amount: number) {
  if (amount <= 0) return;
  if (stat === "hp") {
    createAmountMarker(world, entity, amount, "up", "heal");
  } else {
    queueMessage(world, entity, {
      line: createText(`+${amount}`, getStatColor(stat)),
      orientation: "up", fast: false, delay: 0,
    });
  }
}

export const isAffectable = (world: World, entity: TypedEntity): entity is TypedEntity<"AFFECTABLE"> =>
  hasComponent(entity, AFFECTABLE) && entity[PLAYER]?.connected !== false;

export const getAffectables = (
  world: World,
  position: Position,
  fragment = false
) => {
  if (getBlockable(world, position)) return [];

  const affectables: TypedEntity[] = [];

  getCellEntities(world, position).forEach((target) => {
    if (isAffectable(world, target)) {
      affectables.push(target);
      return;
    }

    if (!isFragment(world, target)) return;

    const structurableEntity = world.getEntityById(target[FRAGMENT].structure);

    if (!structurableEntity) return;

    if (fragment && isAffectable(world, structurableEntity)) {
      affectables.push(target);
      return;
    }

    if (isAffectable(world, structurableEntity)) {
      affectables.push(structurableEntity);
    }
  });

  return affectables;
};

export const getAffectable = (
  world: World,
  position: Position,
  fragment?: boolean
) => getAffectables(world, position, fragment)[0];

export const isExertable = (world: World, entity: TypedEntity): entity is TypedEntity<"EXERTABLE"> =>
  hasComponent(entity, EXERTABLE);

export const getExertables = (world: World, position: Position) =>
  getCellEntities(world, position).filter((target) =>
    isExertable(world, target)
  ) as TypedEntity<"POSITION" | "EXERTABLE">[];

export const getActiveSpell = (
  world: World,
  caster: TypedEntity,
  name?: SequenceState<unknown>["name"]
) => {
  const casterId = world.getEntityId(caster);
  for (const entity of world.getEntities([CASTABLE, SEQUENCABLE])) {
    if (entity[CASTABLE].caster !== casterId) continue;
    const spell = entity[SEQUENCABLE].states.spell;
    if (spell && (!name || spell.name === name)) return spell;
  }
};

export const hasTrap = (world: World, position: Position) =>
  getCellEntities(world, position).some(
    (entity) => getSequence(world, entity, "aura")?.name === "trapAura"
  );

// Dash can cross enemies, pets, totems and loot, but needs a free cell to land on.
export const getDashDistance = (world: World, entity: TypedEntity, range: number) => {
  const size = world.metadata.gameEntity[LEVEL].size;
  const delta = orientationPoints[entity[ORIENTABLE]?.facing || "up"];
  let position = requireComponent(entity, POSITION);
  let target = 0;
  for (let offset = 1; offset <= range; offset++) {
    position = combine(size, position, delta);
    if (isWalkable(world, position)) {
      target = offset;
      continue;
    }
    const attackable = getAttackable(world, position);
    if (attackable && (attackable.TAMEABLE || getSequence(world, attackable, "aura")?.name === "totemAura"))
      continue;
    if ((!attackable || isFriendlyFire(world, entity, attackable)) && !getLootable(world, position))
      break;
  }
  return target;
};

export const canCast = (world: World, entity: TypedEntity, item: TypedEntity) =>
  !isInPopup(world, entity) &&
  !getActiveSpell(world, entity) &&
  (item[ITEM]?.spell !== "dash" ||
    !entity[PLAYER] ||
    getDashDistance(world, entity, getAbilityStats(item[ITEM]).range) > 0) &&
  (item[ITEM]?.spell !== "trap" ||
    !hasTrap(world, requireComponent(entity, POSITION)));

// normalize particle amounts to spell damage
export const getParticleAmount = (world: World, amount: number) => {
  if (amount >= 5) return 3;
  if (amount >= 3) return 2;
  if (amount >= 1) return 1;
  return 0;
};

export const attemptBubbleAbsorb = (world: World, entity: TypedEntity, silent = false) => {
  if (entity[CONDITIONABLE]?.block) {
    writing(entity[CONDITIONABLE].block).amount -= 1;

    queueMessage(world, entity, {
      line: createText("BLOCKED", colors.grey),
      orientation: "up",
      fast: false,
      delay: 0,
    });

    const depleted = entity[CONDITIONABLE].block.amount <= 0;
    if (depleted) delete writing(entity[CONDITIONABLE]).block;
    if (!silent) play(world, entity, "block", { variant: depleted ? 3 : 2 });
    return true;
  }
  return false;
};

export const chargeSlash = (
  world: World, entity: TypedEntity, slash: TypedEntity<"ITEM">, spendCharge = true,
  { sweep, windup, warnings }: Pick<SlashSequence, "sweep" | "windup" | "warnings"> = {}
) => {
  const weaponEntity = world.getEntityByIdAndComponents(
    entity[EQUIPPABLE]?.weapon,
    [ITEM]
  );

  if (!weaponEntity) return;

  if (spendCharge) spendItem(world, entity, { stackable: "charge", amount: 1 });

  const weaponStats = getEquipmentStats(weaponEntity[ITEM], entity[NPC]?.type);
  const abilityStats = getAbilityStats(slash[ITEM], entity[NPC]?.type);

  const slashStats = {
    ...abilityStats,
    melee: abilityStats.melee + weaponStats.melee + (weaponEntity[ITEM].element3 === "air" ? weaponStats.true : 0),
    ...(sweep ? { melee: 3, knock: 2, retrigger: 3 } : {}),
  };

  const spellEntity = entities.createSpell(world, {
    [BELONGABLE]: { faction: requireComponent(entity, BELONGABLE).faction },
    [CASTABLE]: {
      ...getEmptyCastable(world, entity),
      ...slashStats,
    },
    [ORIENTABLE]: {},
    [POSITION]: copy(requireComponent(entity, POSITION)),
    [RENDERABLE]: { generation: 0 },
    [SEQUENCABLE]: { states: {} },
    [SPRITE]: none,
  });
  const tick = world.assertByIdAndComponents(requireComponent(entity, MOVABLE).reference, [
    REFERENCE,
  ])[REFERENCE].tick;

  // create rotating slash
  createSequence<"slash", SlashSequence>(
    world,
    spellEntity,
    "slash",
    "chargeSlash",
    {
      tick: sweep ? tick * 5 : tick,
      material: slash[ITEM].material,
      castable: world.getEntityId(spellEntity),
      exertables: [],
      sweep, windup, warnings,
    }
  );

  if (sweep) return spellEntity;

  createSequence<"melee", MeleeSequence>(
    world,
    entity,
    "melee",
    "swordAttack",
    { facing: "right", tick, rotate: true }
  );

  play(world, entity, "slash");
  return spellEntity;
};

const totemUnits = {
  wood: "woodTotem",
  iron: "ironTotem",
  gold: "goldTotem",
  diamond: "diamondTotem",
  ruby: "rubyTotem",
} as const;

export const summonTotem = (world: World, entity: TypedEntity, totem: TypedEntity<"ITEM">) => {
  spendItem(world, entity, { stackable: "charge", amount: 1 });

  const size = world.metadata.gameEntity[LEVEL].size;
  const orientation = requireComponent(entity, ORIENTABLE).facing as Orientation | undefined;
  const totemStats = getAbilityStats(totem[ITEM]);
  const totemUnit = generateUnitData(
    totemUnits[totem[ITEM].material as Material]
  );
  const target = findNearbyDroppable(
    world,
    combine(
      size,
      requireComponent(entity, POSITION),
      orientation ? orientationPoints[orientation] : { x: 0, y: 0 }
    )
  );
  const frameEntity = entities.createFrame(world, {
    [REFERENCE]: {
      tick: getHasteInterval(world, 7),
      delta: 0,
      suspended: true,
      suspensionCounter: -1,
    },
    [RENDERABLE]: { generation: 0 },
  });

  const totemEntity = entities.createTotem(world, {
    [AFFECTABLE]: getEmptyAffectable(),
    [ATTACKABLE]: { scratchColor: totemUnit.scratch },
    [BELONGABLE]: { faction: requireComponent(entity, BELONGABLE).faction },
    [BUMPABLE]: { generation: 0 },
    [CASTABLE]: {
      ...getEmptyCastable(world, entity),
      ...totemStats,
    },
    [COLLIDABLE]: {},
    [DISPLACABLE]: {},
    [DROPPABLE]: { decayed: false, evaporate: totemUnit.evaporate },
    [EXERTABLE]: { castable: -1 },
    [FOG]: { visibility: "hidden", type: "object" },
    [LAYER]: {},
    [MOVABLE]: {
      orientations: [],
      reference: world.getEntityId(frameEntity),
      spring: {
        duration: frameEntity[REFERENCE].tick,
      },
      lastInteraction: 0,
      flying: false,
      swimming: false,
    },
    [POSITION]: target,
    [RENDERABLE]: { generation: 0 },
    [SEQUENCABLE]: { states: {} },
    [SHOOTABLE]: { shots: 0 },
    [STATS]: {
      ...totemUnit.stats,
      maxHp: totemStats.duration,
      hp: totemStats.duration,
      armor: -totemStats.duration,
      resist: -totemStats.duration,
    },
    [SPRITE]: totemUnit.sprite,
    [SWIMMABLE]: { swimming: false },
  });
  writing(totemEntity[CASTABLE]).caster = world.getEntityId(entity);
  writing(totemEntity[EXERTABLE]).castable = world.getEntityId(totemEntity);

  // cast totem aura
  createSequence<"aura", AuraSequence>(
    world,
    totemEntity,
    "aura",
    "totemAura",
    {
      progress: 0,
      range: totemStats.range,
      duration: totemStats.duration,
      delay: totemStats.delay,
      areas: [],
      material: totem[ITEM].material,
      element: totem[ITEM].element,
    }
  );
  play(world, totemEntity, "totem", { actor: entity });
  return totemEntity;
};

export const hasTriggered = (
  world: World,
  affected: Castable["affected"][number],
  retrigger: number
) => {
  const worldGeneration = world.metadata.gameEntity[RENDERABLE].generation;
  const worldDelta = world.metadata.gameEntity[REFERENCE].delta;

  return (
    !affected ||
    (retrigger > 0 &&
      (worldGeneration > affected.generation + retrigger ||
        (worldGeneration >= affected.generation + retrigger &&
          worldDelta >= affected.delta)))
  );
};

export const trapWarningStep = 100;
export const glacierWarningStep = 225;
export const getWarningStep = (world: World, fallback = trapWarningStep) =>
  world.metadata.gameEntity.LEVEL.name === "LEVEL_GLACIER" ? glacierWarningStep : fallback;
export const trapBurstDuration = 500;

export const getTrapBurstTime = (
  state: SequenceState<AuraSequence>,
  delta = 0
) =>
  state.args.memory?.triggered
    ? Math.round((state.elapsed + delta) * 1000) / 1000 - state.args.delay * trapWarningStep
    : -Infinity;

export default function setupMagic(world: World) {
  let referenceGenerations = -1;
  // continue from restored entities, so loading a saved game doesn't replay
  // received stats or damage over time
  const receivedStats = new WeakMap<TypedEntity, Player["receivedStats"]>();
  for (const player of world.getEntities([PLAYER]))
    receivedStats.set(player, { ...player[PLAYER].receivedStats });
  const entityDots: Record<number, number> = {};
  for (const entity of world.getEntities([AFFECTABLE])) {
    writing(entityDots)[world.getEntityId(entity)] = entity[AFFECTABLE].dot;
  }

  const onUpdate = (delta: number) => {
    const generation = world
      .getEntities([RENDERABLE, REFERENCE])
      .reduce((total, entity) => entity[RENDERABLE].generation + total, 0);
    const worldGeneration = world.metadata.gameEntity[RENDERABLE].generation;
    const worldDelta = world.metadata.gameEntity[REFERENCE].delta;

    if (referenceGenerations === generation && !world.metadata.pendingMagic) return;
    world.metadata.pendingMagic = false;

    referenceGenerations = generation;

    for (const entity of world.getEntities([POSITION, CASTABLE, RENDERABLE])) {
      // unmark when entity leaves retriggering AoE
      if (entity[CASTABLE].retrigger > 0) {
        Object.entries(entity[CASTABLE].affected).forEach(
          ([entityId, affected]) => {
            if (!hasTriggered(world, affected, entity[CASTABLE].retrigger))
              return;

            const affectedEntity = world.getEntityByIdAndComponents(
              parseInt(entityId),
              [AFFECTABLE, POSITION]
            );
            const castableId = world.getEntityId(entity);

            if (
              !affectedEntity ||
              !getExertables(world, affectedEntity[POSITION]).some(
                (exertable) => exertable[EXERTABLE].castable === castableId
              )
            ) {
              // stop ticking frames
              const frameId = entity[CASTABLE].affected[entityId].frame;
              if (frameId) {
                disposeFrame(world, world.assertByIdAndComponents(frameId, [RENDERABLE]));
                delete writing(entity[CASTABLE].affected[entityId]).frame;
              }

              delete writing(entity[CASTABLE].affected)[entityId];
            }
          }
        );
      }

      // keep eternal fires
      const casterEntity = world.getEntityById(entity[CASTABLE].caster);
      if (casterEntity?.[BURNABLE]?.eternal) continue;

      // delete finished spell entities and smoke anchors
      if (
        getSequences(world, entity).length === 0 &&
        !entity[HOMING] &&
        (!entity[FRAGMENT] || isStructurable(world, entity)) &&
        casterEntity !== entity
      ) {
        // ensure any remaining retrigger frames are disposed properly
        Object.values(entity[CASTABLE].affected).forEach((affected) => {
          if (affected.frame) {
            const frameEntity = world.assertByIdAndComponents(affected.frame, [RENDERABLE]);
            disposeFrame(world, frameEntity);
            delete affected.frame;
          }
        });
        disposeEntity(world, entity);
      }
    }

    for (const entity of world.getEntities([POSITION, EXERTABLE])) {
      // affect entities only once within all exertable areas of a spell
      // unless it is eternal burning fire
      const castableEntity = world.getEntityByIdAndComponents(
        entity[EXERTABLE].castable,
        [CASTABLE, POSITION]
      );

      // clean up orphaned AoE
      if (!castableEntity || isDisposed(castableEntity)) {
        disposeEntity(world, entity);
        continue;
      }

      // Moving areas can share a cast and still track their own impact.
      const projectile =
        entity[HOMING] && entity !== castableEntity ? entity[CASTABLE] : undefined;
      const casterEntity = world.getEntityById(
        projectile?.caster ?? castableEntity[CASTABLE].caster
      );
      if (casterEntity?.NPC?.type === "giantBoss") {
        const spell = getSequence(world, castableEntity, "spell");
        if (spell?.name === "castWave1" && spell.args.material === "iron" && !spell.args.element)
          stumpFossilTree(world, entity[POSITION]);
        if (getSequence(world, castableEntity, "slash")?.args.sweep && isDead(world, casterEntity))
          continue;
      }
      const aura = getSequence(world, castableEntity, "aura");
      const trap = aura?.name === "trapAura" ? aura : undefined;
      // Frame-based fixtures advance sequence clocks after Magic.
      const burstTime = trap && getTrapBurstTime(trap, world.metadata.scheduled ? 0 : delta);
      if (burstTime !== undefined && burstTime >= trapBurstDuration) continue;
      const waiting = burstTime !== undefined && burstTime < 0;

      const spear = castableEntity[SEQUENCABLE]?.states.slash?.name === "chargeSpear";
      const targetEntities = spear || castableEntity[CASTABLE].melee
        ? getAttackables(world, entity[POSITION], spear)
        : getAffectables(world, entity[POSITION]);

      for (const hit of targetEntities) {
        const rootEntity = getRoot(world, hit);
        const targetEntity = hit[STATS] ? hit : rootEntity;
        const affectableId = world.getEntityId(spear ? hit : rootEntity);
        const previousAffected =
          castableEntity[CASTABLE].affected[affectableId];

        if (
          isDead(world, targetEntity) ||
          (entity[HOMING] && rootEntity === casterEntity &&
            !castableEntity[CASTABLE].heal) ||
          (castableEntity[HOMING]?.type === "healDisc" &&
            castableEntity[HOMING].target !== affectableId) ||
          (["wormBoss", "wormTower"].includes(rootEntity[NPC]?.type || "") &&
            casterEntity?.[BURNABLE]?.burning) ||
          (rootEntity[NPC]?.type === "wormTower" &&
            (castableEntity[CASTABLE].burn > 0 ||
              getSequences(world, castableEntity).some(
                ({ args }) => typeof args === "object" && args !== null && "element" in args && args.element === "fire"
              ))) ||
          (isFriendlyFire(world, castableEntity, targetEntity) &&
            !castableEntity[CASTABLE].heal) ||
          projectile?.affected[affectableId] ||
          !hasTriggered(
            world,
            previousAffected,
            castableEntity[CASTABLE].retrigger
          )
        )
          continue;

        if (trap && waiting) {
          const friendly = isFriendlyFire(world, castableEntity, targetEntity);
          if (
            !trap.args.memory?.triggered &&
            (!friendly ||
              (entity[POSITION].x === castableEntity[POSITION].x &&
                entity[POSITION].y === castableEntity[POSITION].y &&
                targetEntity[STATS] &&
                calculateHealing(
                  targetEntity[STATS],
                  castableEntity[CASTABLE].heal
                ).healing > 0))
          ) {
            writing(trap.args).memory = { triggered: true };
            writing(trap).started = world.metadata.elapsed;
            writing(trap).elapsed = world.metadata.scheduled ? 0 : -delta; // The sequence starts its warning at zero this update.
            // Wake magic at detonation even when nothing else is moving.
            const clock = world.assertByIdAndComponents(trap.reference, [
              REFERENCE,
            ])[REFERENCE];
            writing(clock);
            clock.tick = trap.args.delay * trapWarningStep;
            clock.delta = 0;
          }
          continue;
        }

        let hasAffected = castableEntity[CASTABLE].forceAffecting;
        const hasDamage =
          castableEntity[CASTABLE].melee ||
          castableEntity[CASTABLE].magic ||
          castableEntity[CASTABLE].true;
        const hasProcs =
          castableEntity[CASTABLE].burn ||
          castableEntity[CASTABLE].freeze ||
          castableEntity[CASTABLE].knock ||
          castableEntity[CASTABLE].drain ||
          castableEntity[CASTABLE].flux ||
          castableEntity[CASTABLE].burstBurn ||
          casterEntity?.[CONDITIONABLE]?.zap;
        const fragmentEntity =
          (spear ? hit : castableEntity[CASTABLE].melee
            ? getAttackable(world, entity[POSITION], true)
            : getAffectable(world, entity[POSITION], true)) || targetEntity;

        if (hasDamage || hasProcs) recordPetOpponent(world, casterEntity, rootEntity);

        // prevent spell if bubble is active
        if (
          (hasDamage || hasProcs) &&
          attemptBubbleAbsorb(world, targetEntity, castableEntity[CASTABLE].silent)
        ) {
          hasAffected = true;
        } else if (isFriendlyFire(world, castableEntity, targetEntity)) {
          // process healing
          if (castableEntity[CASTABLE].heal && targetEntity[STATS]) {
            const { healing, hp } = calculateHealing(
              targetEntity[STATS],
              castableEntity[CASTABLE].heal,
              casterEntity ? getEntityStats(world, casterEntity).bless : 0
            );

            // create hit marker
            if (healing > 0) {
              writing(targetEntity[STATS]).hp = hp;
              createAmountMarker(world, fragmentEntity, healing, "up", "heal");
              play(world, fragmentEntity, "pickup", { ...pickupOptions.hp });
              hasAffected = true;
            }
          }
        } else {
          const orientation = relativeOrientations(
            world,
            projectile ? entity[POSITION] : castableEntity[POSITION],
            requireComponent(targetEntity, POSITION)
          )[0];

          // inflict direct damage
          if (hasDamage) {
            hasAffected = true;

            const { damage, hp } = calculateDamage(
              world,
              castableEntity[CASTABLE],
              casterEntity || {},
              targetEntity
            );
            writing(requireComponent(targetEntity, STATS)).hp = hp;

            // propagate damage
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

            lethalCause(targetEntity, castableEntity);
            if (targetEntity !== rootEntity) lethalCause(rootEntity, castableEntity);
            if (!castableEntity[CASTABLE].silent)
              withSoundCause(castableEntity, "magic", () =>
                play(world, fragmentEntity, "magic", { actor: casterEntity, intensity: damage }));

            // add hit marker
            createAmountMarker(
              world,
              fragmentEntity,
              -damage,
              orientation,
              castableEntity[CASTABLE].melee
                ? "melee"
                : castableEntity[CASTABLE].true
                ? "true"
                : "magic"
            );
          }

          if (hasProcs) {
            if (entity[HOMING]?.type === "giantFreeze" && casterEntity?.[POSITION] && rootEntity[POSITION]) {
              const level = world.metadata.gameEntity[LEVEL];
              const from = casterEntity[POSITION];
              const to = rootEntity[POSITION];
              const route = findPath(level.walkable, from, to, true, true);
              const steps = route.length || Math.abs(signedDistance(from.x, to.x, level.size)) +
                Math.abs(signedDistance(from.y, to.y, level.size));
              writing(castableEntity[CASTABLE]).freeze = steps + 7;
            }
            if (casterEntity && castableEntity[CASTABLE].burstBurn)
              castFireBurst(world, casterEntity, entity[POSITION], castableEntity[CASTABLE].burstBurn!);
            // let cascades proc only once
            const cascadeEntity = world.getEntityById(
              castableEntity[CASTABLE].cascade
            );

            // process burning and freezing on hit
            const procced = applyProcs(
              world,
              casterEntity,
              castableEntity[CASTABLE],
              cascadeEntity
                ? castableEntity[CASTABLE].cascade!
                : entity[EXERTABLE].castable,
              rootEntity,
              fragmentEntity,
              castableEntity[CASTABLE].outwardKnock
                ? relativeOrientations(world, castableEntity[POSITION], entity[POSITION])[0]
                : entity[ORIENTABLE]?.facing || orientation
            );
            hasAffected = hasAffected || procced;
          }
        }

        if (hasAffected) {
          noteEffect(world, "impact", world.getEntityId(castableEntity), entity[POSITION], [affectableId]);
          const reveal = entity[EXERTABLE].revealOnHit;
          if (reveal) {
            if (entity[SPRITE]?.id === none.id) {
              writing(entity);
              entity[SPRITE] = reveal;
              rerenderEntity(world, entity);
            }
            delete writing(entity[EXERTABLE]).revealOnHit;
          }
          // set affected generation
          writing(castableEntity[CASTABLE].affected)[affectableId] = previousAffected
            ? {
                ...previousAffected,
                generation:
                  previousAffected.generation +
                  castableEntity[CASTABLE].retrigger,
              }
            : {
                generation: worldGeneration,
                delta: worldDelta,
              };

          if (projectile)
            writing(projectile.affected)[affectableId] = {
              generation: worldGeneration,
              delta: worldDelta,
            };

          // start ticking empty frame to ensure next tick is called in time
          if (
            castableEntity[CASTABLE].retrigger > 0 &&
            !castableEntity[CASTABLE].affected[affectableId].frame
          ) {
            const retriggerEntity = entities.createFrame(world, {
              [REFERENCE]: {
                tick:
                  world.metadata.gameEntity[REFERENCE].tick *
                  castableEntity[CASTABLE].retrigger,
                delta: 0,
                suspended: false,
                suspensionCounter: -1,
              },
              [RENDERABLE]: { generation: 1 },
            });

            writing(castableEntity[CASTABLE].affected[affectableId]).frame =
              world.getEntityId(retriggerEntity);
          }
        }
        rerenderEntity(world, targetEntity);
      }

      if (waiting) continue;

      const spell = castableEntity[CASTABLE];
      if (spell.knock) {
        for (const drop of getCellEntities(world, entity[POSITION])) {
          if (!drop[HOOKABLE] || !drop[LOOTABLE]?.disposable || !isLootable(world, drop)) continue;
          const id = world.getEntityId(drop);
          if (projectile?.affected[id] ||
              !hasTriggered(world, spell.affected[id], spell.retrigger || spell.reproc)) continue;
          const direction = spell.outwardKnock
            ? relativeOrientations(world, castableEntity[POSITION], entity[POSITION])[0]
            : entity[ORIENTABLE]?.facing ||
              relativeOrientations(world, projectile ? entity[POSITION] : castableEntity[POSITION], drop[POSITION])[0];
          knockEntity(world, drop, direction, spell.knock, casterEntity);
          const impact = { generation: worldGeneration, delta: worldDelta };
          writing(spell.affected)[id] = impact;
          if (projectile) writing(projectile.affected)[id] = impact;
        }
      }

      // prevent cascades from affecting terrain
      if (castableEntity[CASTABLE].cascade) continue;

      const targetBurn = castableEntity[CASTABLE].burn;
      const targetFreeze = castableEntity[CASTABLE].freeze;

      for (const burnableEntity of getBurnables(world, entity[POSITION])) {
        if (
          burnableEntity[BURNABLE].combusted ||
          castableEntity[CASTABLE].caster === world.getEntityId(burnableEntity)
        )
          continue;

        const isBurning = burnableEntity[BURNABLE].burning;

        // set terrain on fire
        if (targetBurn > 0 && !isBurning) {
          writing(burnableEntity[BURNABLE]).burning = true;
        }

        // extinguish burning fires
        if (targetFreeze > 0 && isBurning) {
          extinguishEntity(world, burnableEntity);
        }
      }

      if (targetBurn > 0 && !casterEntity?.[BURNABLE]?.eternal) {
        meltCell(world, entity[POSITION]);
      } else if (targetFreeze > 0) {
        for (const terrain of getFreezables(world, entity[POSITION])) {
          if (terrain !== casterEntity) freezeTerrain(world, terrain);
        }
      }
    }

    // process healing, mana and XP animation after consumption
    for (const entity of world.getEntities([SEQUENCABLE, PLAYER, STATS])) {
      let previousStats = 0;
      const playerStats = receivedStats.get(entity) || {
        ...emptyReceivedStats,
      };
      receivedStats.set(entity, playerStats);

      for (const key in entity[PLAYER].receivedStats) {
        const statName = key as keyof Player["receivedStats"];
        const statValue = entity[PLAYER].receivedStats[statName];
        const pendingStat = statValue - playerStats[statName];
        writing(playerStats)[statName] = statValue;

        if (pendingStat <= 0) continue;

        const delay = previousStats * 500;

        if (statName === "hp" || statName === "mp") {
          showStatGain(world, entity, statName, pendingStat);
          if (entity[POSITION]) noteEffect(world, "presentation", world.getEntityId(entity), entity[POSITION]);
        } else if (["maxHp", "maxMp"].includes(statName)) {
          const statSprite = getStatSprite(statName);
          const statColor = getStatColor(statName);
          queueMessage(world, entity, {
            line: createText(
              `+${pendingStat} ${statSprite.name}`,
              colors.black,
              brighten(statColor)
            ),
            orientation: "up",
            fast: false,
            delay,
          });
          previousStats += 1;
        } else continue;

        play(world, undefined, "pickup", {
          actor: entity,
          delay,
          ...pickupOptions[statName as "hp" | "maxHp" | "mp" | "maxMp"],
        });
      }
    }

    // process DoT on affectable units
    for (const entity of world.getEntities([
      SEQUENCABLE,
      AFFECTABLE,
      STATS,
      POSITION,
    ])) {
      const entityId = world.getEntityId(entity);
      const dot = entity[AFFECTABLE].dot;
      if (entity[PLAYER]?.connected === false) {
        writing(entityDots)[entityId] = dot;
        continue;
      }
      const delta = dot - (entityDots[entityId] || 0);

      writing(entityDots)[entityId] = dot;
      if (delta <= 0) continue;

      // burst bubble on dot
      if (attemptBubbleAbsorb(world, entity)) continue;

      const { damage, hp } = calculateDamage(
        world,
        { true: delta },
        {},
        entity
      );
      writing(entity[STATS]).hp = hp;

      // propagate damage
      const rootEntity = getRoot(world, entity);
      if (entity !== rootEntity) {
        const { hp } = calculateDamage(world, { true: damage }, {}, rootEntity);
        writing(requireComponent(rootEntity, STATS)).hp = hp;
        rerenderEntity(world, rootEntity);
      }

      noteEffect(world, "impact", null, entity[POSITION], [entityId]);
      play(world, entity, "magic", { intensity: damage });

      // add hit marker
      createAmountMarker(world, entity, -damage, "up", "true");
    }
  };

  return { onUpdate };
}
