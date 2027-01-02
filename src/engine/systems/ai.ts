import { isMultiplayer } from "../mode";
import { writing } from "../changes";
import {
  customSprite,
  namedSprite,
  resolveSprite,
  spriteRef,
} from "../../game/assets/spriteIds";
import { updateGiantTower } from "./giantTowers";
import { showSpawnerCountdown, spawnerCountdownTicks } from "./spawner";
import { getClosestPlayer } from "../players";
import { bumpEntity, syncMovementSpring } from "../motion";
import { Position, POSITION } from "../components/position";
import { RENDERABLE } from "../components/renderable";
import { World } from "../ecs";
import { rerenderEntity } from "./renderer";
import { MOVABLE } from "../components/movable";
import { Behaviour, BEHAVIOUR, Pattern } from "../components/behaviour";
import {
  getBiome,
  getTempo,
  isFlyable,
  isMovable,
  isPathable,
  isRoamable,
  isWalkable,
} from "./movement";
import {
  add,
  combine,
  copy,
  distribution as privateDistribution,
  directedDistance,
  getDistance,
  normalize,
  range,
  repeat,
  reversed,
  rotate,
  signedDistance,
  within,
} from "../../game/math/std";
import { choice, random, distribution, shuffle, decisions, draw, waitTurns } from "../decisions";
import {
  calculateHealing,
  createAmountMarker,
  getAttackable,
  getLimbs,
  isDead,
  isEnemy,
  isFriendlyFire,
  isNeutral,
} from "./damage";
import {
  ORIENTABLE,
  Orientation,
  orientationPoints,
  orientations,
} from "../components/orientable";
import {
  findPath,
  invertOrientation,
  relativeOrientations,
  rotateOrientation,
} from "../../game/math/path";
import { TOOLTIP } from "../components/tooltip";
import { ACTIONABLE } from "../components/actionable";
import { castableSpell, getLockable, isLocked } from "./action";
import { ITEM } from "../components/item";
import { castSpell, lockDoor, openDoor, spendItem } from "./trigger";
import { createItemAsDrop, dropEntity } from "./drop";
import {
  chestBoss,
  golem,
  chickFemale,
  golemArm,
  golemBody,
  golemFist,
  golemLimb,
  golemShoulderLeft,
  golemShoulderRight,
  heart,
  none,
  rock1,
  shadow,
  waveTowerCharged,
  wormCorner,
  wormMouthBody,
  warnOn,
  wormSide,
} from "../../game/assets/sprites";
import { colors, goldGolemColors } from "../../game/assets/colors";
import { INVENTORY } from "../components/inventory";
import { FOG, seesCell, fogVisibility } from "../components/fog";
import { LEVEL } from "../components/level";
import { BELONGABLE } from "../components/belongable";
import {
  degreesToOrientations,
  iterations,
  pixelCircle,
  pointToDegree,
  reversedIterations,
} from "../../game/math/tracing";
import { getProjectiles, shootArrow } from "./ballistics";
import { canCast, hasTrap } from "./magic";
import {
  disposeEntity,
  disposeSequence,
  getCell,
  getCellEntities,
  moveEntity,
  registerEntity,
} from "./map";
import { getEnterable, getFragment, getFragments } from "./enter";
import { requireComponent, TypedEntity } from "../entities";
import { STATS } from "../components/stats";
import { EXERTABLE } from "../components/exertable";
import { CASTABLE, getEmptyCastable } from "../components/castable";
import { createPopup } from "./popup";
import { isControllable, isSnowy } from "./freeze";
import {
  getIdentifier,
  getIdentifierAndComponents,
  getIdentifiersAndComponents,
  setIdentifier,
} from "../utils";
import { Sprite, SPRITE } from "../components/sprite";
import { IDENTIFIABLE } from "../components/identifiable";
import { createCell, populateInventory, populateItems } from "../../bindings/creation";
import addAttackable, { ATTACKABLE } from "../components/attackable";
import { RECHARGABLE } from "../components/rechargable";
import { addAffectable, addCollidable, addShootable } from "../components";
import { COLLIDABLE } from "../components/collidable";
import { NPC } from "../components/npc";
import { getItemBaseSprite } from "../../game/assets/utils";
import { pickupOptions, play } from "../../game/sound";
import { iterateMatrixFromCenter } from "../../game/math/matrix";
import { getImmersible, isImmersible, isSubmerged, isSwimming } from "./immersion";
import { CLICKABLE } from "../components/clickable";
import { AFFECTABLE, getEmptyAffectable } from "../components/affectable";
import { HARVESTABLE } from "../components/harvestable";
import { PLAYER } from "../components/player";
import { decayHoming, shootHoming } from "./homing";
import { EQUIPPABLE } from "../components/equippable";
import { SHOOTABLE } from "../components/shootable";
import { createSequence, getSequence } from "./sequence";
import {
  BranchSequence,
  LimbSequence,
  SlashSequence,
  SEQUENCABLE,
} from "../components/sequencable";
import { generateNpcData, henEgg, rawDrumstick, unitDefinitions } from "../../game/balancing/units";
import { entities } from "..";
import { FRAGMENT } from "../components/fragment";
import { LAYER } from "../components/layer";
import { DROPPABLE } from "../components/droppable";
import { waveTower } from "../../game/assets/templates/creatures";
import { BUMPABLE } from "../components/bumpable";
import { getActiveViewable } from "../../renderers/interface/hooks";
import { VIEWABLE } from "../components/viewable";
import { HOMING } from "../components/homing";
import { FISHABLE } from "../components/fishable";
import { BAITABLE } from "../components/baitable";
import { createBubble } from "./water";
import { HOOKABLE } from "../components/hookable";
import {
  fishingDistributionLevels,
  habitatRegenerationChance,
  habitatPopulationWeights,
} from "../../game/balancing/fishing";
import {
  rage,
  foodHeart,
  growthAlert,
  confused,
  sleep1,
  sleep2,
  whistle1,
  whistle2,
  createShout,
  rage2,
  recolorSprite,
  createDialog,
} from "../../game/assets/ui";
import { chickenFeed, consumeChickenFeed, getLootable, getStackable } from "./collect";
import { getFarmable, getHarvestable, getRefillElement, harvestResource } from "./harvest";
import { wormRadius, wormSize } from "../../game/levels/island/areas";
import { REFERENCE } from "../components/reference";
import { BURNABLE } from "../components/burnable";
import { convertPlantBurn, getBurning, isBurnable } from "./burn";
import { getAbilityStats } from "../../game/balancing/abilities";
import { evaporate } from "../../game/assets/templates/particles";
import { FARMABLE } from "../components/farmable";
import { CONDITIONABLE } from "../components/conditionable";

import { TAMEABLE } from "../components/tameable";
import { updateRevivedGiant } from "./giantCombat";
import { resetGiantAfterHaloLeaves, updateGiant } from "./giantBoss";
import { updateEvilPet } from "./evilPet";
import { updatePet } from "./petAI";

// The guard stays at the entrance even if the original gate is broken.
function gateVisitor(
  world: World,
  entrance: TypedEntity<"POSITION">,
  radius: number,
  gate: ReturnType<typeof getLockable>,
  inside: (pos: Position) => boolean
) {
  const hero = isMultiplayer(world)
    ? getClosestPlayer(world, entrance[POSITION], [POSITION])
    : getIdentifierAndComponents(world, "hero", [POSITION]);
  if (!hero) return;
  const size = world.metadata.gameEntity[LEVEL].size;
  const owner = world.getEntityId(hero);
  const pet = world.getEntities([TAMEABLE, POSITION]).find(pet =>
    pet[TAMEABLE].owner === owner && !pet[TAMEABLE].ghost &&
    getDistance(entrance[POSITION], pet[POSITION], size, 1) <= radius &&
    (!gate || !isLocked(world, gate) || inside(pet[POSITION]) || inside(hero[POSITION]))
  );
  if (!pet) return hero;
  if (gate && isLocked(world, gate)) openDoor(world, gate);
  return pet;
}

const approachCamp = (world: World, position: Position, target: Position) => {
  const directions = relativeOrientations(world, position, target, 1);
  if (
    getDistance(position, target, world.metadata.gameEntity[LEVEL].size, 1) ===
    1
  )
    return directions;
  const direct = directions.filter((direction) =>
    isPathable(world, add(position, orientationPoints[direction]))
  );
  if (direct.length) return direct;

  const step = findPath(
    world.metadata.gameEntity[LEVEL].walkable,
    position,
    target,
    true
  )[0];
  return step ? relativeOrientations(world, position, step, 1) : [];
};

const retreatFrom = (world: World, position: Position, target: Position) => {
  const away = relativeOrientations(world, target, position, 1);
  if (away.length === 1) {
    away.push(rotateOrientation(away[0], 1), rotateOrientation(away[0], -1));
  }
  return away.filter((direction) => {
    const next = add(position, orientationPoints[direction]);
    return isPathable(world, next) && !getBurning(world, next);
  });
};

const inPursuitRange = (origin: Position, target: Position, size: number) =>
  getDistance(origin, target, size, 1, false) <= 10;

const banditWarning = (idle: typeof rage, ticks: number): Pattern[] => [
  { name: "dialog", memory: { idle, override: "idle" } },
  { name: "wait", memory: { ticks } },
  { name: "dialog", memory: { idle: undefined, override: undefined } },
];

function playRage(world: World, entity: TypedEntity<"POSITION">, charged = false) {
  const type = entity[NPC]?.type || "";
  const pitch = [...type].reduce(
    (hash, char) => (hash * 33 + char.charCodeAt(0)) % 1009,
    150
  );
  play(world, entity, "danger", {
    variant: (pitch % 72) + 1,
    intensity: charged || type.toLowerCase().includes("boss") ? 2 : 1,
  });
}

const awakenedGolem = namedSprite("golem_awake", { ...golem, name: "" });
const goldGolemParts = new Map([
  awakenedGolem, rock1, golemBody, golemArm, golemFist, golemLimb, golemShoulderRight, golemShoulderLeft,
].map(sprite =>
  [sprite, recolorSprite(sprite, goldGolemColors, `gold_${sprite.id}`)]
));

// Only the unfolding poses are fixed. Later turns depend on the target
// and on which limbs are still alive.
export const ilexTurn = (world: World, center: Position, limb: Position) => {
  const facing = relativeOrientations(world, center, limb)[0];
  const index = reversedIterations.findIndex(iteration => iteration.orientation === facing);
  return { index, iteration: reversedIterations[index] || reversedIterations[0] };
};

export const golemPose = (world: World, entity: TypedEntity<"POSITION">, phase: number) => {
  const stone = (sprite: Sprite) => spriteRef(
    entity.NPC?.type === "goldGolem" ? goldGolemParts.get(sprite)! : sprite
  );
  if (phase === 1) return [{ limb: entity, sprite: stone(awakenedGolem), position: entity.POSITION }];
  if (phase !== 2 && phase !== 4 && phase !== 5) return [];
  return getLimbs(world, entity).flatMap(part => {
    if (part === entity || !part.POSITION) return [];
    const limb = world.assertComponents(part, ["POSITION"]);
    if (phase === 2) return [{ limb, sprite: stone(rock1), position: entity.POSITION }];
    const facing = part.ORIENTABLE?.facing;
    if (!facing || (phase === 4) !== (facing === "up" || facing === "down")) return [];
    return [{ limb, sprite: stone(phase === 4 ? golemBody : golemArm),
      position: combine(world.metadata.gameEntity.LEVEL.size, entity.POSITION, orientationPoints[facing]) }];
  });
};

const canAdvancePrism = (
  world: World, entity: TypedEntity<"POSITION" | "BEHAVIOUR">, target: Position, facing: Orientation
) =>
  (world.metadata.regional && entity.BEHAVIOUR.biomeDirections
    ? entity.BEHAVIOUR.biomeDirections.includes(facing)
    : getBiome(world, entity.POSITION) === getBiome(world, target)) &&
  isRoamable(world, entity, target) &&
  !(entity[IDENTIFIABLE]?.name === "giant:prism" && getEnterable(world, target));

const eyeCanChase = (distance: number, moving: boolean) =>
  distance < (moving ? 4.25 : 3.5);

const chaseOrientations = (
  world: World, position: Position, range = 7,
  hero: TypedEntity<"POSITION"> | undefined = getClosestPlayer(world, position, [POSITION])
) => {
  if (hero && getDistance(position, hero[POSITION], world.metadata.gameEntity[LEVEL].size, 0.69) <= range)
    return relativeOrientations(world, position, hero[POSITION]);
};

const roseEscape = (world: World, position: Position,
  hero: TypedEntity<"POSITION"> | undefined = getClosestPlayer(world, position, [POSITION])) => {
  if (hero && getDistance(position, hero.POSITION, world.metadata.gameEntity.LEVEL.size) < 4)
    return relativeOrientations(world, hero.POSITION, position);
};

export const chickenEmote = (bird: TypedEntity, memory: Pattern["memory"], until: number, sprite: typeof heart) => {
  writing(memory);
  memory.noise = until;
  const tooltip = requireComponent(bird, TOOLTIP);
  writing(tooltip);
  tooltip.idle = sprite;
  tooltip.dialogs = [];
  tooltip.override = "idle";
  tooltip.changed = true;
};

export function growChicken(world: World, bird: TypedEntity<"INVENTORY" | "POSITION">) {
  const type = bird[SPRITE]?.id === chickFemale.id ? "hen" : "rooster";
  writing(requireComponent(bird, NPC)).type = type;
  const adult = unitDefinitions[type];
  writing(bird)[SPRITE] = spriteRef(adult.sprite);
  Object.assign(writing(requireComponent(bird, STATS)), adult.stats, { maxHp: adult.stats.hp });
  writing(requireComponent(bird, ATTACKABLE)).scratchColor = adult.scratch;
  populateInventory(world, bird, getStackable(world, bird, rawDrumstick)
    ? [rawDrumstick] : [rawDrumstick, rawDrumstick]);
  rerenderEntity(world, bird);
}

export function layEgg(world: World, hen: TypedEntity<"INVENTORY" | "POSITION">) {
  const [egg] = populateItems(world, hen, [henEgg], false);
  const [nest] = dropEntity(world, { [INVENTORY]: { items: [world.getEntityId(egg)] } }, hen[POSITION], false);
  return { egg, nest };
}

function regenerate(world: World, entity: TypedEntity<"STATS">, memory: { heal?: number }, generation: number) {
  const stats = entity[STATS];
  if (stats.hp >= stats.maxHp || stats.hp <= 0) {
    writing(memory);
    delete memory.heal;
    return;
  }
  writing(memory);
  memory.heal ??= generation + 15;
  if (generation < memory.heal + 2) return;
  memory.heal = generation;
  const { hp, healing } = calculateHealing(stats, Math.floor(stats.maxHp / 5));
  writing(stats);
  stats.hp = hp;
  if (healing > 0) {
    createAmountMarker(world, entity, healing, "up", "heal");
    play(world, entity, "pickup", { ...pickupOptions.hp });
  }
}

const canRollTumbleweed = (world: World, position: Position, allowed?: boolean) =>
  (allowed ?? getBiome(world, position) === "desert") &&
  isFlyable(world, position) &&
  !isImmersible(world, position);

// Do not defer losing an invalid target. Voluntary switches require the
// same candidate to remain eligible through the announced world tick.
// A player can leave between world turns. Keep any other announced deadline.
export function forgetTarget(world: World, id: number) {
  for (const mob of world.getEntities([BEHAVIOUR, POSITION])) {
    const behaviour = mob.BEHAVIOUR;
    if (behaviour.challenger?.id === id) delete writing(behaviour).challenger;
    const plan = behaviour.targeting;
    if (plan?.active === id || plan?.pending === id) {
      writing(behaviour).targeting = plan.pending === id
        ? { active: plan.active }
        : { ...plan, active: null };
    }
  }
}

export function chooseTarget(world: World, entity: TypedEntity<"POSITION" | "BEHAVIOUR">, generation: number) {
  const eye = entity.BEHAVIOUR.patterns.some(p => p.name === "eye");
  const eligible = (player: TypedEntity<"POSITION" | "PLAYER">) =>
    !eye || fogVisibility(world, entity, player) === "visible";
  const search = () => getClosestPlayer(world, entity.POSITION, [PLAYER], eye ? (_, p) => eligible(p) : undefined);
  if (!entity.NPC || entity.TAMEABLE || !isEnemy(world, entity)) return search();
  const behaviour = entity.BEHAVIOUR;
  const before = behaviour.targeting;
  if (world.metadata.regional && before) {
    const id = before.effective !== undefined && generation >= before.effective
      ? before.pending : before.active;
    if (id == null) return;
    const announced = world.getEntityByIdAndComponents(id, [POSITION, PLAYER, STATS]);
    if (!announced) return;
    if (announced.PLAYER.connected !== false && !announced.PLAYER.ghost && announced.STATS.hp > 0)
      return announced;
    return;
  }
  const valid = (id?: number | null) => {
    const player = world.getEntityByIdAndComponents(id ?? undefined, [POSITION, PLAYER, STATS]);
    return player && player.PLAYER.connected !== false && !player.PLAYER.ghost &&
      player.STATS.hp > 0 && eligible(player) ? player : undefined;
  };
  const current = valid(before?.active);
  const pending = valid(before?.pending);
  const active = current ? world.getEntityId(current) : null;
  let next: Behaviour["targeting"];
  let target = current;
  if (pending && before?.effective !== undefined) {
    // A committed switch survives crossings and the old target leaving.
    if (generation < before.effective) next = { ...before, active };
    else {
      target = pending;
      next = { active: world.getEntityId(pending) };
    }
  } else {
    const nearest = search();
    const candidate = nearest && world.getEntityId(nearest);
    const size = world.metadata.gameEntity.LEVEL.size;
    const closer = nearest && (!current ||
      getDistance(entity.POSITION, nearest.POSITION, size) < getDistance(entity.POSITION, current.POSITION, size));
    const last = behaviour.challenger;
    next = before && { active };
    if (!before && nearest) {
      target = nearest;
      next = { active: world.getEntityId(nearest) };
    } else if (closer && candidate !== undefined) {
      if (!current || (last?.id === candidate && last.generation === generation - 1))
        next = { active, pending: candidate, effective: generation + 2 };
      else {
        writing(behaviour).challenger = { id: candidate, generation };
        if (before?.pending === undefined) return current;
      }
    }
    if (last && last === behaviour.challenger) delete writing(behaviour).challenger;
  }
  if (next?.active !== before?.active || next?.pending !== before?.pending ||
      next?.effective !== before?.effective) {
    writing(behaviour).targeting = next;
  }
  return target;
}

export default function setupAi(world: World) {
  const onUpdate = (delta: number) => {
    const generation = world.metadata.gameEntity[RENDERABLE].generation;
    // Preloading a saved level must not choose another move for this tick.
    const level = world.metadata.gameEntity[LEVEL];
    const worldTick = (level.aiGeneration ?? -1) !== generation;
    if (worldTick) writing(level).aiGeneration = generation;
    const rageHero = worldTick ? world.getEntity([PLAYER, POSITION]) : undefined;
    let bandits: TypedEntity<"POSITION" | "STATS" | "BELONGABLE">[] | undefined;
    if (worldTick && (rageHero?.PLAYER.ghost ||
        (isMultiplayer(world) && world.metadata.gameEntity[LEVEL].name === "LEVEL_GLACIER"))) {
      const giant = getIdentifierAndComponents(world, "giantBoss", ["POSITION", "MOVABLE", "BEHAVIOUR"]);
      if (giant) resetGiantAfterHaloLeaves(world, giant, rageHero);
    }

    const actors = worldTick ? world.getEntities([POSITION, MOVABLE, BEHAVIOUR]) :
      world.getEntities([POSITION, MOVABLE, BEHAVIOUR, TAMEABLE]);
    for (const entity of decisions(world, actors, "ai")) {
      const patterns = (entity[BEHAVIOUR] as Behaviour).patterns;
      const entityId = world.getEntityId(entity);
      const size = world.metadata.gameEntity[LEVEL].size;

      if (entity[TAMEABLE]) {
        const memory = patterns.find(pattern => pattern.name === "pet")?.memory;
        const frame = world.getEntityByIdAndComponents(entity[MOVABLE].reference, [RENDERABLE]);
        if (!frame || !memory || (memory.tick === frame[RENDERABLE].generation &&
          !(worldTick && memory.sleeping !== undefined))) continue;
        writing(memory);
        memory.tick = frame[RENDERABLE].generation;
      }

      // always reset movement first to cover cases of changed patterns
      if (entity[MOVABLE]) {
        writing(entity[MOVABLE]).orientations = [];
      }

      const wildPet = entity[TAMEABLE] && entity[TAMEABLE].owner === undefined;

      // skip if dead, no patterns or frozen
      if (
        patterns.length === 0 ||
        (!entity[TAMEABLE]?.ghost && !isControllable(world, entity)) ||
        (!wildPet && (world.metadata.interact.active === entityId ||
          (isMultiplayer(world) && world.getEntities([PLAYER]).some(
            (player) => player[PLAYER].interact?.active === entityId
          ))))
      ) {
        if (entity[NPC]?.type === "wormBoss") {
          for (const limb of getLimbs(world, entity)) {
            if (!limb[MOVABLE]) continue;
            writing(limb[MOVABLE]).orientations = [];
            writing(limb[MOVABLE]).pendingOrientation = undefined;
          }
        }
        continue;
      }

      const target = isMultiplayer(world) ? chooseTarget(world, entity, generation) : undefined;
      const localTarget = isMultiplayer(world) ? target : rageHero;
      const heroForPattern = () => isMultiplayer(world)
        ? target : getClosestPlayer(world, entity[POSITION], [PLAYER]);
      let chaseTarget: TypedEntity<"POSITION"> | undefined = target;
      for (const pattern of [...patterns]) {
        let movement = pattern.name;
        if (pattern.name === "pet") {
          const pet = world.assertComponents(entity, [TAMEABLE, STATS, TOOLTIP, INVENTORY]);
          if (wildPet) regenerate(world, pet, pattern.memory, generation);
          if (updatePet(world, pet, pattern.memory, generation)) continue;
          break;
        } else if (pattern.name === "evil_pet") {
          updateEvilPet(world, world.assertComponents(entity, [
            STATS, TOOLTIP, INVENTORY, BELONGABLE,
          ]), pattern.memory);
          break;
        } else if (pattern.name === "giant_revived") {
          updateRevivedGiant(world, entity, pattern.memory, generation);
          break;
        } else if (pattern.name === "giant_boss") {
          updateGiant(world, entity, pattern.memory);
          break;
        } else if (pattern.name === "defend") {
          const hp = entity[STATS]!.hp;
          const damaged = hp < (pattern.memory.hp ?? entity[STATS]!.maxHp);
          writing(pattern.memory).hp = hp;
          if (!damaged) continue;

          const next = patterns.indexOf(pattern) + 1;
          if (patterns[next]?.memory.pursuitOrigin) continue;
          const origin = entity[POSITION];
          const hostile = world
            .getEntities([ATTACKABLE, BELONGABLE, POSITION, STATS])
            .find(
              (unit) =>
                (unit[NPC] || unit[PLAYER]) &&
                isEnemy(world, unit) &&
                !isFriendlyFire(world, entity, unit) &&
                !isNeutral(world, unit) &&
                !isDead(world, unit) &&
                getDistance(origin, unit[POSITION], size, 1, false) <= 5
            );
          if (!hostile) continue;

          const pursuitOrigin = copy(origin);
          writing(patterns).splice(
            next,
            0,
            {
              name: "kill",
              memory: { target: world.getEntityId(hostile), pursuitOrigin },
            },
            { name: "move", memory: { targetPosition: pursuitOrigin } }
          );
          break;
        } else if (pattern.name === "bandit_camp") {
          if (!entity[STATS]) break;
          const group = entity[BELONGABLE]?.group;
          const priest = patterns.find(({ name }) => name === "bandit_priest");
          bandits ??= world
            .getEntities([BELONGABLE, STATS, POSITION, BEHAVIOUR])
            .filter((member) => member[BELONGABLE].group !== undefined);
          const groupMates =
            group === undefined
              ? []
              : bandits.filter(
                  (member) =>
                    member !== entity && member[BELONGABLE].group === group
                );
          const mates = groupMates.filter((mate) => !isDead(world, mate));
          const distance = (position: Position) =>
            localTarget
              ? getDistance(position, localTarget[POSITION], size, 1, false)
              : Infinity;
          const fire = world.getEntityByIdAndComponents(group, [POSITION]);
          writing(pattern.memory);
          const home =
            fire?.[POSITION] ||
            mates[0]?.[POSITION] ||
            (pattern.memory.home ??= copy(entity[POSITION]));
          const closest = Math.min(
            distance(entity[POSITION]),
            ...mates.map((mate) => distance(mate[POSITION]))
          );
          const wounds = groupMates.reduce(
            (total, mate) => total + (mate[STATS].maxHp - mate[STATS].hp),
            entity[STATS].maxHp - entity[STATS].hp
          );
          const attacked = wounds > (pattern.memory.wounds || 0);
          pattern.memory.wounds = wounds;
          const seesHero = (position: Position) =>
            seesCell(world, position.x * size + position.y, localTarget) &&
            distance(position) <= 15;
          const inSight =
            seesHero(entity[POSITION]) ||
            mates.some((mate) => seesHero(mate[POSITION]));
          const previouslyEngaged = pattern.memory.engaged;
          const engaged =
            closest <= 2 ||
            (distance(home) <= 15 &&
              (attacked || (wounds ? inSight : previouslyEngaged)));
          pattern.memory.engaged = !!engaged;
          if (engaged && !previouslyEngaged) {
            writing(patterns).unshift(...banditWarning(rage, 1));
            break;
          }
          const tooltip = entity[TOOLTIP];
          if (tooltip && !engaged) {
            const offsetY = (position: Position) =>
              fire ? signedDistance(fire[POSITION].y, position.y, size) : 0;
            const y = offsetY(entity[POSITION]);
            const lookout = !mates.some((mate) => {
              const mateY = offsetY(mate[POSITION]);
              return (
                mateY < y || (mateY === y && world.getEntityId(mate) < entityId)
              );
            });
            const idle =
              !lookout || wounds
                ? undefined
                : closest === 3
                ? confused
                : [whistle1, whistle2][generation % 2];
            if (tooltip.idle?.id !== idle?.id) {
              writing(tooltip);
              tooltip.idle = idle;
              tooltip.changed = true;
            }
          }
          if (priest) {
            const tendSelf =
              !engaged &&
              mates.length > 0 &&
              entity[STATS].hp < entity[STATS].maxHp;
            const patient =
              mates
                .filter((mate) => mate[STATS].hp < mate[STATS].maxHp)
                .sort(
                  (first, second) => first[STATS].hp - second[STATS].hp
                )[0] || (tendSelf ? entity : undefined);
            const ally = patient || mates[0];
            writing(priest.memory).ally = ally && world.getEntityId(ally);
            if (
              patient &&
              getDistance(patient[POSITION], home, size, 1, false) <= 2
            )
              continue;
          }
          if (engaged) continue;
          if (getDistance(entity[POSITION], home, size, 1, false) > 1) {
            writing(entity[MOVABLE]).orientations = approachCamp(
              world,
              entity[POSITION],
              home
            );
          }
          break;
        } else if (pattern.name === "bandit_priest") {
          if (!entity[STATS] || !entity[ACTIONABLE]) break;
          const memory = pattern.memory;
          const position = entity[POSITION];
          if (memory.giant) {
            bandits ??= world.getEntities([BELONGABLE, STATS, POSITION, BEHAVIOUR])
              .filter(member => member[BELONGABLE].group !== undefined);
            const mates = bandits.filter(member =>
              member !== entity && member[BELONGABLE].group === entity[BELONGABLE]?.group &&
              !isDead(world, member)
            );
            const hasBandits = mates.some(member => member[NPC]?.type !== "giantTower");
            const patient = hasBandits && [...mates, entity]
              .filter(member => member[STATS] && member[STATS].hp < member[STATS].maxHp)
              .sort((first, second) => first[STATS]!.hp - second[STATS]!.hp)[0];
            writing(memory);
            memory.ally = patient ? world.getEntityId(patient) : undefined;
          }
          const ally = world.getEntityByIdAndComponents(memory.ally, [
            POSITION,
            STATS,
          ]);
          const canUseMagic = memory.giant || entity[STATS].hp >= entity[STATS].maxHp * 0.15;
          const now = world.metadata.playtime;
          if (!ally) {
            if (!localTarget) break;
            if (
              canUseMagic &&
              !entity[CONDITIONABLE]?.block &&
              now >= (memory.nextBubble || 0)
            ) {
              writing(entity[ACTIONABLE]).skillTriggered = true;
              writing(memory);
              memory.nextBubble = now + 3000;
            } else if (!memory.giant) {
              const fire = world.getEntityByIdAndComponents(
                entity[BELONGABLE]?.group,
                [POSITION]
              );
              const nearFire = (point: Position) =>
                !fire ||
                getDistance(point, fire[POSITION], size, 1, false) <= 6;
              writing(entity[MOVABLE]).orientations =
                fire && !nearFire(position)
                  ? approachCamp(world, position, fire[POSITION])
                  : retreatFrom(world, position, localTarget[POSITION]).filter(
                      (direction) =>
                        nearFire(add(position, orientationPoints[direction]))
                    );
            }
            break;
          }

          const target = ally[POSITION];
          const distance = getDistance(position, target, size, 1);
          if (ally[STATS].hp >= ally[STATS].maxHp) {
            writing(memory);
            delete memory.meleeUntil;
            delete memory.waves;
            if (distance > 2)
              writing(entity[MOVABLE]).orientations = approachCamp(
                world,
                position,
                target
              );
            break;
          }
          writing(memory);
          memory.meleeUntil ??= now + 3000;
          if (ally !== entity && (!canUseMagic || now < memory.meleeUntil)) {
            writing(entity[MOVABLE]).orientations = approachCamp(
              world,
              position,
              target
            );
            break;
          }
          const wave = world.getEntityByIdAndComponents(
            entity[EQUIPPABLE]?.spell,
            [ITEM]
          );
          if (!wave) break;
          const range = getAbilityStats(wave[ITEM], entity[NPC]?.type).range;
          const retreat =
            !memory.giant && ally !== entity && distance < 2
              ? retreatFrom(world, position, target)
              : [];
          if (distance > range) {
            writing(entity[MOVABLE]).orientations = approachCamp(
              world,
              position,
              target
            );
          } else if (retreat.length) {
            writing(entity[MOVABLE]).orientations = retreat;
          } else if (canCast(world, entity, wave)) {
            writing(memory);
            memory.waves ??= random(1, 2);
            writing(entity[ACTIONABLE]).spellTriggered = true;
            if (--memory.waves === 0) {
              writing(memory);
              delete memory.waves;
              memory.meleeUntil = now + 3000;
            }
          }
          break;
        } else if (pattern.name === "bandit_rogue") {
          if (!entity[STATS]) break;
          movement =
            entity[STATS].hp < entity[STATS].maxHp / 2 ? "archer" : "kill";
          if (movement === "kill" && entity[TOOLTIP]?.idle) {
            writing(entity[TOOLTIP]).idle = undefined;
            writing(entity[TOOLTIP]).changed = true;
          }
        } else if (
          pattern.name === "bandit_knight" ||
          pattern.name === "bandit_mage"
        ) {
          if (!localTarget || !entity[ACTIONABLE]) break;
          const mage = pattern.name === "bandit_mage";
          const nearby =
            getDistance(entity[POSITION], localTarget[POSITION], size, 1, false) <=
            (mage ? 2 : 1);
          if (
            nearby &&
            !entity[TOOLTIP]?.idle &&
            world.metadata.playtime >= (pattern.memory.ready || 0) &&
            (!mage || !hasTrap(world, entity[POSITION]))
          ) {
            writing(pattern.memory).ready =
              world.metadata.playtime + (mage ? 4000 : 3000);
            if (mage) {
              writing(entity[ACTIONABLE]).spellTriggered = true;
            } else {
              writing(patterns).unshift(...banditWarning(rage2, 2), {
                name: "action",
                memory: { skill: true },
              });
            }
            break;
          }
          movement = mage ? "archer" : "kill";
        }
        if (pattern.name === "wait") {
          if (pattern.memory.ticks === 0) {
            writing(patterns).splice(patterns.indexOf(pattern), 1);
            continue;
          }

          writing(pattern.memory).ticks -= 1;
          break;
        } else if (pattern.name === "passive") {
          if (
            !entity[STATS] ||
            !entity[SPRITE] ||
            !entity[TOOLTIP] ||
            !entity[BELONGABLE]
          ) {
            writing(patterns).splice(patterns.indexOf(pattern), 1);
            continue;
          }

          if (
            !entity[BURNABLE]?.combusted &&
            (pattern.memory.awake || entity[CLICKABLE]?.clicked)
          ) {
            writing(entity[BELONGABLE]).faction = "wild";
            writing(entity);
            entity[SPRITE] = spriteRef(
              customSprite({ ...resolveSprite(entity[SPRITE]), name: "" })
            );
            writing(entity[TOOLTIP]).idle = rage;
            writing(entity[TOOLTIP]).changed = true;

            // apply dialog manually to avoid extra tick
            world.removeComponentFromEntity(
              entity as TypedEntity<"CLICKABLE">,
              "CLICKABLE"
            );

            if (entity[HARVESTABLE]) {
              world.removeComponentFromEntity(
                entity as TypedEntity<"HARVESTABLE">,
                "HARVESTABLE"
              );
            }

            if (isBurnable(world, entity)) convertPlantBurn(world, entity);

            const textSequence = getSequence(world, entity, "dialog");
            if (textSequence) {
              writing(textSequence.args).text = [rage];
            }
            playRage(world, entity);

            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              { name: "wait", memory: { ticks: 4 } },
              {
                name: "dialog",
                memory: { idle: undefined },
              },
              { name: "wait", memory: { ticks: 1 } },
              { name: "vulnerable", memory: {} }
            );
          }
          break;
        } else if (pattern.name === "tumbleweed") {
          if (!entity[FOG]) continue;
          const facingPosition = add(entity[POSITION], orientationPoints.right);

          if (pattern.memory.hidden === true) {
            // The respawn scan can cross the entire desert outside this view.
            // No confirmed destination means its neighbours remain contested.
            if (world.metadata.regional) continue;
            const spawnPosition = copy(entity[POSITION]);
            for (let step = 0; step < size; step += 1) {
              writing(spawnPosition).x = normalize(spawnPosition.x - 1, size);
              if (!canRollTumbleweed(world, spawnPosition)) break;
            }
            moveEntity(world, entity, spawnPosition);
            writing(pattern.memory).hidden = false;
            pattern.memory.rollAt = generation + waitTurns(1 / 4, draw("roll"));

            // restore full hp
            if (entity[STATS]) {
              writing(entity[STATS]).hp = entity[STATS].maxHp;
            }
          } else if (pattern.memory.hidden === false) {
            if (generation >= (pattern.memory.rollAt ?? generation)) {
              writing(entity[FOG]).fixed = false;
              writing(entity[MOVABLE]).orientations = ["right"];
              delete writing(pattern.memory).hidden;
              delete pattern.memory.rollAt;
            }
          } else if (entity[ORIENTABLE] && !entity[ORIENTABLE].facing) {
            writing(entity[ORIENTABLE]).facing = orientations[random(0, 3)];
          } else if (
            !getCellEntities(world, facingPosition).some((cell: TypedEntity) =>
              (cell[BEHAVIOUR]?.patterns || []).some(
                (pattern) => pattern.name === "tumbleweed"
              )
            )
          ) {
            if (!canRollTumbleweed(world, facingPosition, entity.BEHAVIOUR.biomeDirections?.includes("right"))) {
              writing(entity[FOG]).fixed = true;
              writing(entity[FOG]).visibility = "hidden";
              writing(pattern.memory).hidden = true;
              moveEntity(world, entity, facingPosition);
            } else {
              writing(entity[MOVABLE]).orientations = ["right"];
            }
          }

          // rotate tumbleweed
          if (entity[ORIENTABLE]?.facing) {
            writing(entity[ORIENTABLE]).facing =
              orientations[
                (orientations.indexOf(entity[ORIENTABLE].facing) + 1) % 4
              ];
          }

          rerenderEntity(world, entity);
          break;
        } else if (pattern.name === "worm") {
          const wormItem =
            world.getEntityById(entity[INVENTORY]?.items[0]) ||
            (entity[STATS] && entity[SPRITE] ? entity : undefined);
          if (!wormItem) continue;

          if (!wormItem[ORIENTABLE]) {
            world.addComponentToEntity(wormItem, ORIENTABLE, {});
            continue;
          }

          // Knockback or a thaw can leave the worm several cells from dry ground.
          if (isImmersible(world, entity[POSITION])) {
            const deep = isSubmerged(world, entity[POSITION]);
            const shore = iterateMatrixFromCenter(
              world.metadata.gameEntity[LEVEL].cells,
              entity[POSITION],
              (x, y) => deep
                ? !isSubmerged(world, { x, y })
                : !isImmersible(world, { x, y }) && isWalkable(world, { x, y })
            );
            if (shore) {
              const directions = relativeOrientations(world, entity[POSITION], shore, 1);
              writing(entity[MOVABLE]).orientations = directions;
              writing(wormItem[ORIENTABLE]).facing = directions[0];
              rerenderEntity(world, wormItem);
            }
            continue;
          }

          if (!pattern.memory.origin) {
            writing(pattern.memory).origin = copy(entity[POSITION]);
            writing(pattern.memory).wait = random(0, 2);
          }

          if (pattern.memory.wait > 0) {
            writing(pattern.memory).wait -= 1;
            writing(wormItem[ORIENTABLE]).facing = undefined;
            rerenderEntity(world, wormItem);
            writing(entity[MOVABLE]).orientations = [];
            continue;
          }

          const distance = getDistance(
            entity[POSITION],
            pattern.memory.origin,
            size,
            1
          );

          const orientation =
            distance > 3
              ? choice(
                  ...relativeOrientations(
                    world,
                    entity[POSITION],
                    pattern.memory.origin,
                    1
                  )
                )
              : choice(...orientations);

          const target = combine(
            size,
            entity[POSITION],
            orientationPoints[orientation]
          );
          const immersible = isImmersible(world, target);

          if (isRoamable(world, entity, target) && !immersible) {
            writing(wormItem[ORIENTABLE]).facing = orientation;
            rerenderEntity(world, wormItem);
            writing(entity[MOVABLE]).orientations = [orientation];
            writing(pattern.memory).wait = choice(1, 3);
          } else if (distance > 3 && immersible) {
            // After washing ashore, roam here instead of trying to cross the lake.
            delete writing(pattern.memory).origin;
            writing(entity[MOVABLE]).orientations = [];
          }
        } else if (pattern.name === "fish") {
          const fishItem = world.getEntityById(entity[INVENTORY]?.items[0]);
          if (!fishItem) continue;

          if (!pattern.memory.origin) {
            writing(pattern.memory);
            pattern.memory.origin = copy(entity[POSITION]);
            pattern.memory.wait = random(0, 5);
            pattern.memory.move = 0;
          }

          const heroEntity = heroForPattern();
          const proximity = heroEntity
            ? getDistance(entity[POSITION], heroEntity[POSITION], size, 1)
            : Infinity;

          if (pattern.memory.wait > 0 && proximity >= 3) {
            writing(pattern.memory).wait -= 1;
            rerenderEntity(world, fishItem);
            writing(entity[MOVABLE]).orientations = [];
            continue;
          } else if (pattern.memory.move === 0) {
            writing(pattern.memory).move = random(2, 8);
          }

          const distance = getDistance(
            entity[POSITION],
            pattern.memory.origin,
            size,
            1
          );

          const orientation =
            proximity < 3 && heroEntity
              ? relativeOrientations(
                  world,
                  heroEntity[POSITION],
                  entity[POSITION],
                  1
                )[0]
              : distance > 5
              ? choice(
                  ...relativeOrientations(
                    world,
                    entity[POSITION],
                    pattern.memory.origin,
                    1
                  )
                )
              : choice(...orientations);

          rerenderEntity(world, fishItem);
          const offset = choice(-1, 1);
          const movements = [
            orientation,
            rotateOrientation(orientation, offset),
            rotateOrientation(orientation, -offset),
            invertOrientation(orientation),
          ];
          writing(entity[MOVABLE]).orientations = movements;
          writing(pattern.memory).move -= 1;
          if (pattern.memory.move <= 0) {
            writing(pattern.memory).wait = choice(5, 15);
          }
        } else if (pattern.name === "chick") {
          if (!entity[TOOLTIP]) {
            writing(patterns).splice(patterns.indexOf(pattern), 1);
            continue;
          }

          const memory = pattern.memory;
          const bird = requireComponent(entity, NPC);
          const stats = requireComponent(entity, STATS);
          const faction = requireComponent(entity, BELONGABLE);
          const carrier = world.assertComponents(entity, [INVENTORY, POSITION]);
          let pursuit: Position | undefined;
          let movement: Orientation | undefined;

          if (bird.type === "chick") {
            if (stats.hp <= 0) continue;
            if (!memory.growAt && draw("growth") < 0.003 && chickenFeed(world, entity).length) {
              writing(memory);
              memory.growAt = generation + 2;
              chickenEmote(entity, memory, memory.growAt - 1, growthAlert);
            }
            if (memory.growAt) {
              if (generation < memory.growAt) continue;
              writing(memory);
              delete memory.growAt;
              if (!consumeChickenFeed(world, entity)) continue;
              growChicken(world, carrier);
            }
          } else if (bird.type === "rooster") {
            const origin: Position = memory.pursuitOrigin ?? entity[POSITION];
            const wounded = stats.hp < (memory.calmHp ?? stats.maxHp);
            const away = entity[POSITION].x !== origin.x || entity[POSITION].y !== origin.y;
            const player = wounded && (memory.target || !away)
              ? world.getEntities([PLAYER, POSITION, STATS]).find((target) => {
                  if (isDead(world, target)) return false;
                  const distance = getDistance(entity[POSITION], target[POSITION], size, 1, false);
                  return memory.target
                    ? world.getEntityId(target) === memory.target && distance <= 10 &&
                        inPursuitRange(origin, target[POSITION], size)
                    : distance <= 5;
                })
              : undefined;

            if (player && !memory.target) {
              writing(memory);
              memory.target = world.getEntityId(player);
              memory.pursuitOrigin = copy(entity[POSITION]);
              writing(faction).faction = "hostile";
              delete memory.noise;
              delete memory.courtUntil;
              delete memory.mate;
              Object.assign(writing(entity[TOOLTIP]), { idle: rage, dialogs: [], enemy: true, override: undefined, changed: true });
              playRage(world, entity);
              populateItems(world, carrier, [{ weapon: "sword", material: "wood", bound: true, amount: 0 }]);
            } else if (!player && memory.target) {
              writing(memory);
              delete memory.target;
              const weapon = world.getEntityByIdAndComponents(entity[EQUIPPABLE]?.weapon, [ITEM]);
              if (weapon) spendItem(world, entity, weapon[ITEM], weapon);
              Object.assign(writing(entity[TOOLTIP]), { idle: undefined, enemy: undefined, changed: true });
            }

            if (!player && (!wounded || !away)) {
              writing(memory);
              delete memory.pursuitOrigin;
            }
            pursuit = player?.[POSITION] ?? memory.pursuitOrigin;
          }

          if (bird.type !== "chick" && stats.hp === stats.maxHp) {
            if (generation < memory.restUntil) continue;
            if (memory.courtUntil && (generation >= memory.courtUntil || !chickenFeed(world, entity).length)) {
              writing(memory);
              memory.noise = generation - 1;
              delete memory.courtUntil;
              delete memory.mate;
            }
            if (!memory.courtUntil && draw("court") < 0.005 && chickenFeed(world, entity).length) {
              writing(memory);
              memory.courtUntil = generation + 30;
              chickenEmote(entity, memory, memory.courtUntil, heart);
            }
            if (memory.courtUntil) {
              const opposite = bird.type === "hen" ? "rooster" : "hen";
              const candidates = memory.mate
                ? [world.getEntityByIdAndComponents(memory.mate, [NPC, BEHAVIOUR, POSITION, STATS])]
                : world.getEntities([NPC, BEHAVIOUR, POSITION, STATS]);
              const mate = candidates.find((other) => {
                if (!other || other[NPC].type !== opposite ||
                    other[STATS].hp !== other[STATS].maxHp ||
                    other[BELONGABLE]?.faction !== "animal" ||
                    getDistance(entity[POSITION], other[POSITION], size, 1) > 5) return false;
                const partner = other[BEHAVIOUR].patterns.find((p) => p.name === "chick")?.memory;
                return partner && (!partner.mate || partner.mate === entityId) &&
                  generation >= (partner.restUntil ?? 0) && chickenFeed(world, other).length > 0;
              });
              if (mate) {
                const partner = mate[BEHAVIOUR].patterns.find((p) => p.name === "chick")!.memory;
                if (memory.mate !== world.getEntityId(mate)) {
                  writing(memory);
                  memory.mate = world.getEntityId(mate);
                  writing(partner).mate = entityId;
                  writing(partner).courtUntil = memory.courtUntil;
                  chickenEmote(mate, partner, memory.courtUntil, heart);
                }
                if (getDistance(entity[POSITION], mate[POSITION], size, 1) === 1) {
                  const facing = relativeOrientations(world, entity[POSITION], mate[POSITION], 1)[0];
                  bumpEntity(world, entity, facing, generation);
                  bumpEntity(world, mate, invertOrientation(facing), generation);
                  consumeChickenFeed(world, entity);
                  const hen = bird.type === "hen" ? carrier : world.assertComponents(mate, [INVENTORY, POSITION]);
                  layEgg(world, hen);
                  for (const state of [memory, partner]) {
                    writing(state);
                    delete state.courtUntil;
                    delete state.mate;
                    state.restUntil = generation + 3;
                    state.noise = state.restUntil;
                  }
                  writing(requireComponent(mate, MOVABLE)).orientations = [];
                  continue;
                }
                // The hen holds the meeting point while the rooster approaches.
                if (bird.type === "rooster") {
                  const next = findPath(world.metadata.gameEntity[LEVEL].walkable, entity[POSITION], mate[POSITION], true, true)[0];
                  if (next) writing(entity[MOVABLE]).orientations = relativeOrientations(world, entity[POSITION], next, 1);
                }
                continue;
              }
              writing(memory);
              delete memory.mate;
            }
          }

          const lootStackables = ["grain", "worm"];
          // pick up grains and worms
          let lootEntity = world.getEntityByIdAndComponents(
            pattern.memory.loot,
            [POSITION]
          );
          if (pattern.memory.loot && !lootEntity) {
            writing(pattern.memory).loot = undefined;
          }

          if (!movement && !pattern.memory.loot) {
            const lootDistance = 5;
            for (
              let offsetX = -lootDistance;
              offsetX <= lootDistance && !lootEntity;
              offsetX += 1
            ) {
              for (
                let offsetY = -lootDistance;
                offsetY <= lootDistance;
                offsetY += 1
              ) {
                const scanned = combine(size, entity[POSITION], {
                  x: offsetX,
                  y: offsetY,
                });
                const lootable = getLootable(world, scanned);
                if (
                  lootable &&
                  lootStackables.includes(
                    world.getEntityByIdAndComponents(
                      lootable[INVENTORY].items[0],
                      [ITEM]
                    )?.[ITEM].stackable!
                  )
                ) {
                  lootEntity = lootable as TypedEntity<"POSITION">;
                  writing(pattern.memory).loot = world.getEntityId(lootable);
                  if (!pursuit && !memory.courtUntil) chickenEmote(entity, pattern.memory, generation + 4, foodHeart);
                  break;
                }
              }
            }
          }

          if (!movement && lootEntity) {
            movement = relativeOrientations(
              world,
              entity[POSITION],
              lootEntity[POSITION],
              1
            )[0];
          }

          if (pursuit && !movement) {
            const next = findPath(world.metadata.gameEntity[LEVEL].walkable, entity[POSITION], pursuit, true, true)[0];
            if (next && (!memory.target || inPursuitRange(memory.pursuitOrigin, next, size))) {
              writing(entity[MOVABLE]).orientations = relativeOrientations(world, entity[POSITION], next, 1);
            }
            continue;
          }

          // flee from hero
          const heroEntity = heroForPattern();
          if (!movement && heroEntity) {
            const distance = getDistance(
              entity[POSITION],
              heroEntity[POSITION],
              size,
              1
            );
            const adjacent = distance === 1;
            const flee = distance <= 3;
            const nearby = distance <= 5;
            const outward = relativeOrientations(
              world,
              heroEntity[POSITION],
              entity[POSITION],
              1
            )[0];
            if (adjacent) {
              movement = rotateOrientation(outward, choice(-1, 1));
              writing(pattern.memory).wander = undefined;
            } else if (flee) {
              movement = outward;
              writing(pattern.memory).wander = undefined;
            } else if (
              nearby &&
              draw("food") < 0.01 &&
              !pattern.memory.noise
            ) {
              const call = bird.type === "hen" ? "Bok bok bok" : bird.type === "rooster" ? "\u010d" : "Chirp";
              writing(entity[TOOLTIP]).dialogs = [createDialog(call)];
              writing(entity[TOOLTIP]).override = "visible";
              writing(entity[TOOLTIP]).changed = true;
              writing(pattern.memory).noise = generation + 2;
            }
          }

          // Wander or peck the cell in front of the chick's beak.
          if (!movement && !pattern.memory.wander) {
            if (entity[BUMPABLE] && draw("peck") < 0.2) {
              const target = combine(size, entity[POSITION], orientationPoints.right);
              const soil = getFarmable(world, target);
              const resource = getHarvestable(world, target)?.[
                HARVESTABLE
              ].resource;
              if (soil || resource === "grass" || resource === "bush") {
                bumpEntity(world, entity, "right", generation);
                if (soil?.[FARMABLE].planted && draw("grain") < (bird.type === "chick" ? 0.2 : 0.4)) {
                  const sapling = world.getEntityByIdAndComponents(
                    soil[FARMABLE].sapling,
                    [HARVESTABLE]
                  );
                  if (sapling) harvestResource(world, sapling, 1);
                }
              }
            } else if (draw("rest") < 0.15) {
              movement = choice(...orientations);
              writing(pattern.memory).wander = movement;
            }
          } else if (!movement && pattern.memory.wander) {
            if (draw("turn") < 0.5) {
              writing(pattern.memory).wander = undefined;
            } else {
              movement = pattern.memory.wander;
            }
          }

          if (pattern.memory.noise && generation > pattern.memory.noise) {
            writing(entity[TOOLTIP]).idle = undefined;
            writing(entity[TOOLTIP]).dialogs = [];
            writing(entity[TOOLTIP]).override = "hidden";
            writing(entity[TOOLTIP]).changed = true;
            writing(pattern.memory).noise = undefined;
          }

          if (!movement) {
            writing(entity[MOVABLE]).orientations = [];
            continue;
          }

          const offset = choice(-1, 1);
          const movements = [
            movement,
            rotateOrientation(movement, offset),
            rotateOrientation(movement, -offset),
            invertOrientation(movement),
          ];
          movement = undefined;
          for (const attemptedMovement of movements) {
            const target = combine(
              size,
              entity[POSITION],
              orientationPoints[attemptedMovement]
            );

            // let chick only steal farm crops and certain items
            const lootable = getLootable(world, target);

            if (
              !(
                isRoamable(world, entity, target) ||
                (lootable &&
                  lootStackables.includes(
                    world.getEntityByIdAndComponents(
                      lootable[INVENTORY].items[0],
                      [ITEM]
                    )?.[ITEM].stackable!
                  ))
              )
            ) {
              continue;
            }
            movement = attemptedMovement;
            break;
          }

          if (movement) {
            writing(entity[MOVABLE]).orientations = [movement];
          }
        } else if (pattern.name === "prism") {
          const facing = (entity[ORIENTABLE]?.facing ||
            orientations[random(0, orientations.length - 1)]) as Orientation;

          writing(entity[MOVABLE]).orientations = [facing];

          const delta = orientationPoints[facing];
          const target = add(entity[POSITION], delta);

          if (!canAdvancePrism(world, entity, target, facing)) {
            const preferredFacing =
              orientations[
                (orientations.indexOf(facing) + 1 + random(0, 1) * 2) %
                  orientations.length
              ];
            const attemptedFacings = [
              preferredFacing,
              invertOrientation(preferredFacing),
              invertOrientation(facing),
            ];
            let newFacing;
            for (const attemptedFacing of attemptedFacings) {
              const attemptedPosition = add(
                entity[POSITION],
                orientationPoints[attemptedFacing]
              );
              if (isMovable(world, entity, attemptedPosition)) {
                newFacing = attemptedFacing;
                break;
              }
            }
            if (!newFacing) {
              newFacing =
                orientations[
                  (orientations.indexOf(facing) +
                    random(1, orientations.length - 1)) %
                    orientations.length
                ];
            }

            if (entity[ORIENTABLE]) writing(entity[ORIENTABLE]).facing = newFacing;
            writing(entity[MOVABLE]).orientations = [];
            rerenderEntity(world, entity);
          }

          // show rage if player is in walkable line
          const PRISM_RANGE = 8;
          let inWalkableRange = false;
          for (let range = 1; range <= PRISM_RANGE; range += 1) {
            const ragePosition = add(entity[POSITION], {
              x: delta.x * range,
              y: delta.y * range,
            });
            if (!isMovable(world, entity, ragePosition)) break;

            const attackable = getAttackable(world, ragePosition);
            if (
              attackable &&
              !isFriendlyFire(world, entity, attackable) &&
              entity[TOOLTIP]
            ) {
              inWalkableRange = true;
              break;
            }
          }
          if (inWalkableRange && entity[TOOLTIP] && !entity[TOOLTIP]?.idle) {
            playRage(world, entity);
            writing(entity[TOOLTIP]).idle = rage;
            writing(entity[TOOLTIP]).changed = true;
          } else if (!inWalkableRange && entity[TOOLTIP]?.idle) {
            writing(entity[TOOLTIP]).idle = undefined;
            writing(entity[TOOLTIP]).changed = true;
          }

          break;
        } else if (pattern.name === "eye") {
          if (!entity[TOOLTIP] || !entity[FOG]) continue;

          const heroEntity = heroForPattern();
          const distance = heroEntity
            ? getDistance(entity[POSITION], heroEntity[POSITION], size, 0.69)
            : Infinity;
          const close = distance < 4.25;
          const isVisible = fogVisibility(world, entity, heroEntity) === "visible";
          const isMoving = !entity[TOOLTIP].idle;
          const attackingOrientations = heroEntity
            ? relativeOrientations(
                world,
                entity[POSITION],
                heroEntity[POSITION]
              )
            : [];

          if (!heroEntity || !isVisible || !eyeCanChase(distance, isMoving)) {
            const sprite = close
              ? confused
              : [sleep1, sleep2][
                  world.metadata.gameEntity[RENDERABLE].generation % 2
                ];
            if (entity[TOOLTIP].idle?.id !== sprite.id) {
              writing(entity[TOOLTIP]).idle = sprite;
              writing(entity[TOOLTIP]).changed = true;
            }

            // open eyes by setting orientation
            if (entity[ORIENTABLE]) {
              if (close && !entity[ORIENTABLE].facing)
                writing(entity[ORIENTABLE]).facing = attackingOrientations[0];
              else if (!close) writing(entity[ORIENTABLE]).facing = undefined;
            }

            break;
          }

          chaseTarget = heroEntity;
          if (entity[TOOLTIP].idle?.id === rage.id) {
            writing(entity[TOOLTIP]).idle = undefined;
            writing(entity[TOOLTIP]).changed = true;
          } else if (!isMoving) {
            playRage(world, entity);
            writing(entity[TOOLTIP]).idle = rage;
            writing(entity[TOOLTIP]).changed = true;
          }
        } else if (pattern.name === "chase" || pattern.name === "chase_slow") {
          if (isMultiplayer(world) && !chaseTarget) break;
          const attackingOrientations = chaseOrientations(world, entity[POSITION], pattern.memory.range, chaseTarget);
          if (!attackingOrientations) break;
          const halfStep = pattern.name === "chase_slow";

          // sidestep if against a wall
          const movements = shuffle(attackingOrientations);
          if (attackingOrientations.length === 1) {
            const linearOrientation = attackingOrientations[0];
            const sidestepOrientation =
              orientations[
                (orientations.indexOf(linearOrientation) +
                  random(0, 1) * 2 +
                  3) %
                  4
              ];
            movements.push(sidestepOrientation);
            movements.push(invertOrientation(sidestepOrientation));
          }

          if (pattern.memory.stepped && halfStep) {
            writing(entity[MOVABLE]).orientations = [];
            writing(pattern.memory).stepped = false;
          } else {
            // don't run into spikes with any limb
            const limbs = getLimbs(world, entity);
            const movableOrientations = movements.filter((movingOrientation) =>
              limbs.every((limb) =>
                isMovable(
                  world,
                  limb,
                  add(requireComponent(limb, POSITION), orientationPoints[movingOrientation])
                )
              )
            );
            writing(entity[MOVABLE]).orientations = movableOrientations;
            writing(pattern.memory).stepped = true;
          }
          rerenderEntity(world, entity);
          break;
        } else if (pattern.name === "tutorial_boss") {
          const spellItem = world.getEntityByIdAndComponents(
            entity[EQUIPPABLE]?.spell,
            [ITEM]
          );
          if (
            !entity[STATS] ||
            !entity[INVENTORY] ||
            !spellItem ||
            !entity[ORIENTABLE] ||
            !entity[ACTIONABLE]
          )
            continue;

          if (pattern.memory.percentage === undefined) {
            writing(pattern.memory).percentage = 100;
          }

          const percentage = (100 * entity[STATS].hp) / entity[STATS].maxHp;

          if (
            percentage <= pattern.memory.percentage &&
            canCast(world, entity, spellItem) &&
            castableSpell(world, entity as TypedEntity<"INVENTORY">, spellItem)
          ) {
            writing(pattern.memory).percentage -= 20;
            if (entity[TOOLTIP]?.idle) {
              writing(entity[TOOLTIP]).idle = undefined;
              writing(entity[TOOLTIP]).changed = true;
            }
            const viewable = isMultiplayer(world)
              ? target
              : getActiveViewable(world.getEntities([VIEWABLE, POSITION]));
            if (!viewable) continue;
            const orientations = relativeOrientations(
              world,
              entity[POSITION],
              viewable[POSITION]
            );
            writing(entity[ORIENTABLE]).facing = choice(...orientations);
            writing(entity[MOVABLE]).pendingOrientation = undefined;
            writing(entity[MOVABLE]).orientations = [];
            writing(entity[ACTIONABLE]).spellTriggered = true;
            break;
          }
        } else if (
          pattern.name === "orb" ||
          movement === "archer" ||
          pattern.name === "violet"
        ) {
          if (!entity[TOOLTIP]) continue;

          const isSpell = pattern.name === "orb" || pattern.name === "violet";
          const stationary = pattern.memory.stationary;
          const halfStep = isSpell;
          const canReposition =
            movement === "archer" || pattern.name === "violet";
          const wand =
            pattern.name === "bandit_mage" &&
            world.getEntityByIdAndComponents(entity[EQUIPPABLE]?.skill, [ITEM]);
          const range = wand
            ? getAbilityStats(wand[ITEM], entity[NPC]?.type).range
            : pattern.name === "violet"
            ? 6
            : 9;
          const gap = pattern.name === "violet" ? 1 : 2;

          const heroEntity = heroForPattern();
          const circularDistance = heroEntity
            ? getDistance(entity[POSITION], heroEntity[POSITION], size)
            : Infinity;
          const blockDistance = heroEntity
            ? getDistance(
                entity[POSITION],
                heroEntity[POSITION],
                size,
                1,
                false
              )
            : Infinity;
          const visualDistance = heroEntity
            ? getDistance(
                entity[POSITION],
                heroEntity[POSITION],
                size,
                0.69,
                false
              )
            : Infinity;
          const canShoot = isSpell
            ? canCast(
                world,
                entity,
                world.assertByIdAndComponents(
                  entity[INVENTORY]?.items.find(
                    (itemId) =>
                      world.assertByIdAndComponents(itemId, [ITEM])[ITEM].spell
                  ),
                  [ITEM]
                )
              )
            : true;
          const isShooting = !!entity[TOOLTIP].idle;
          const flee = canReposition
            ? blockDistance < gap + 1
            : circularDistance < 4;
          const attack =
            (stationary || blockDistance > gap) &&
            (isSpell
              ? visualDistance < (range / 9) * 7
              : blockDistance <= range);
          const repositioning = canReposition && blockDistance <= range;
          const delta = heroEntity
            ? {
                x: signedDistance(
                  entity[POSITION].x,
                  heroEntity[POSITION].x,
                  size
                ),
                y: signedDistance(
                  entity[POSITION].y,
                  heroEntity[POSITION].y,
                  size
                ),
              }
            : { x: 0, y: 0 };

          if (isShooting && entity[ACTIONABLE]) {
            writing(entity[TOOLTIP]).idle = undefined;
            writing(entity[TOOLTIP]).changed = true;

            if (isSpell) {
              writing(entity[ACTIONABLE]).spellTriggered = true;
            } else {
              writing(entity[ACTIONABLE]).skillTriggered = true;
            }
            break;
          } else if (canShoot && attack && heroEntity) {
            let shootingOrientation: Orientation | undefined;

            // shoot straight
            for (const direction in orientationPoints) {
              const orientation = direction as Orientation;
              if (
                Math.sign(delta.x) ===
                  Math.sign(orientationPoints[orientation].x) &&
                Math.sign(delta.y) ===
                  Math.sign(orientationPoints[orientation].y)
              ) {
                shootingOrientation = orientation;
                break;
              }
            }

            // shoot into momentum
            const speedFactor = 1.5;
            for (const iteration of iterations) {
              if (shootingOrientation || !heroEntity[MOVABLE]) break;

              const directionOffset =
                (delta.x * iteration.direction.x) / speedFactor +
                (delta.y * iteration.direction.y) / speedFactor / 0.69;
              const normalOffset =
                delta.x * iteration.normal.x + delta.y * iteration.normal.y;
              if (
                directionOffset > 0 &&
                Math.abs(normalOffset) < directionOffset &&
                heroEntity[MOVABLE].orientations[0] ===
                  orientations[
                    (orientations.indexOf(iteration.orientation) +
                      (normalOffset > 0 ? 3 : 1)) %
                      4
                  ]
              ) {
                shootingOrientation = iteration.orientation;
              }
            }

            if (!shootingOrientation && stationary && blockDistance <= 3)
              shootingOrientation = relativeOrientations(world, entity[POSITION], heroEntity[POSITION])[0];

            if (
              entity[ORIENTABLE] &&
              entity[ACTIONABLE] &&
              shootingOrientation
            ) {
              writing(entity[ORIENTABLE]).facing = shootingOrientation;
              if (entity[TOOLTIP].idle?.id !== rage.id) {
                playRage(world, entity);
              }
              writing(entity[TOOLTIP]).idle = rage;
              writing(entity[TOOLTIP]).changed = true;
              rerenderEntity(world, entity);
              break;
            }
          }

          if (stationary) break;
          let movements: Orientation[] = [];
          if (flee && heroEntity) {
            // invert direction by argument order
            const fleeingOrientations = relativeOrientations(
              world,
              heroEntity[POSITION],
              entity[POSITION],
              1
            );

            // sidestep if against a wall
            if (fleeingOrientations.length === 1) {
              const linearOrientation = fleeingOrientations[0];
              const sidestepOrientation =
                orientations[
                  (orientations.indexOf(linearOrientation) +
                    random(0, 1) * 2 +
                    3) %
                    4
                ];
              writing(fleeingOrientations).push(sidestepOrientation);
              writing(fleeingOrientations).push(invertOrientation(sidestepOrientation));
            }
            movements = fleeingOrientations;
          } else if (heroEntity && repositioning) {
            if (delta.x === 0 || delta.y === 0) break;

            const repositionOrientations: Orientation[] = [];
            if (Math.abs(delta.x) < Math.abs(delta.y)) {
              repositionOrientations.push(
                degreesToOrientations(pointToDegree({ x: delta.x, y: 0 }))[0]
              );
              repositionOrientations.push(
                invertOrientation(
                  degreesToOrientations(pointToDegree({ x: 0, y: delta.y }))[0]
                )
              );
            } else {
              repositionOrientations.push(
                degreesToOrientations(pointToDegree({ x: 0, y: delta.y }))[0]
              );
              repositionOrientations.push(
                invertOrientation(
                  degreesToOrientations(pointToDegree({ x: delta.x, y: 0 }))[0]
                )
              );
            }

            movements = repositionOrientations;
          } else if (
            heroEntity && (wand || pattern.name === "bandit_rogue" || blockDistance <= pattern.memory.range)
          ) {
            movements = relativeOrientations(
              world,
              entity[POSITION],
              heroEntity[POSITION]
            );
          }

          // casters only walk every second tick
          if (entity[ORIENTABLE]?.facing && halfStep) {
            writing(entity[MOVABLE]).orientations = [];
            writing(entity[ORIENTABLE]).facing = undefined;
          } else {
            // don't run into spikes
            const movableOrientations = movements.filter((movingOrientation) =>
              isMovable(
                world,
                entity,
                add(entity[POSITION], orientationPoints[movingOrientation])
              )
            );
            writing(entity[MOVABLE]).orientations = movableOrientations;
          }
          rerenderEntity(world, entity);
          break;
        } else if (pattern.name === "fairy") {
          const heroEntity = heroForPattern();
          const distance = heroEntity
            ? getDistance(entity[POSITION], heroEntity[POSITION], size)
            : Infinity;
          const flee = distance < 5.5;
          const sidestep = distance < 7;
          let sidestepped = false;
          let movements: Orientation[] = [];

          if (sidestep && heroEntity) {
            // dodge incoming projectiles
            for (const iteration of iterations) {
              if (sidestepped) break;
              for (let direction = 1; direction < 3; direction += 1) {
                const position = add(entity[POSITION], {
                  x: iteration.direction.x * direction,
                  y: iteration.direction.y * direction,
                });
                const projectile = getProjectiles(world, position)[0];
                if (
                  projectile &&
                  !isFriendlyFire(world, entity, projectile) &&
                  requireComponent(projectile, ORIENTABLE).facing ===
                    invertOrientation(iteration.orientation)
                ) {
                  const sidestepOrientations = [
                    orientations[
                      (orientations.indexOf(iteration.orientation) + 1) % 4
                    ],
                  ];
                  writing(sidestepOrientations).push(
                    invertOrientation(sidestepOrientations[0])
                  );
                  if (draw("evade") > 0.5) {
                    writing(sidestepOrientations).reverse();
                  }
                  writing(sidestepOrientations).push(
                    invertOrientation(iteration.orientation)
                  );
                  movements = sidestepOrientations;
                  sidestepped = true;
                  break;
                }
              }
            }
          }

          if (!sidestepped && flee && heroEntity) {
            // invert direction by argument order
            const fleeingOrientations = relativeOrientations(
              world,
              heroEntity[POSITION],
              entity[POSITION]
            );
            let randomize = 0;
            if (fleeingOrientations.length === 1) {
              randomize = draw("distance") ** (distance - 0.5);
              writing(fleeingOrientations).push(
                orientations[
                  (orientations.indexOf(fleeingOrientations[0]) +
                    1 +
                    random(0, 1) * 2) %
                    4
                ]
              );
            }
            writing(fleeingOrientations).push(invertOrientation(fleeingOrientations[1]));

            if (randomize > 0.9) {
              if (draw("dodge") > 0.5) {
                writing(fleeingOrientations).reverse();
              } else {
                writing(fleeingOrientations).push(writing(fleeingOrientations).shift()!);
              }
            }

            movements = fleeingOrientations;
          }

          const canFly = (direction: Orientation) =>
            isMovable(world, entity, add(entity[POSITION], orientationPoints[direction]));
          writing(entity[MOVABLE]).orientations = movements.filter(canFly);

          if (!sidestepped && flee) {
            let escape: Position[] = pattern.memory.escape || [];
            if (escape[0]?.x === entity[POSITION].x && escape[0].y === entity[POSITION].y) {
              writing(escape).shift();
            }
            if (!escape.length && !entity[MOVABLE].orientations.length) {
              const exit = orientations.find(canFly);
              if (exit) {
                const forward = orientationPoints[exit];
                const side = orientationPoints[rotateOrientation(exit, 1)];
                const depth = random(3, 5);
                for (const offset of shuffle(range(-depth, depth))) {
                  const target = combine(size, entity[POSITION], {
                    x: forward.x * depth + side.x * offset,
                    y: forward.y * depth + side.y * offset,
                  });
                  if (!isPathable(world, target)) continue;
                  escape = findPath(world.metadata.gameEntity[LEVEL].walkable, entity[POSITION], target);
                  if (escape.length) break;
                }
                writing(entity[MOVABLE]).orientations = [exit];
              }
            }
            if (escape.length) {
              const direction = relativeOrientations(world, entity[POSITION], escape[0])[0];
              if (direction && canFly(direction)) {
                writing(entity[MOVABLE]).orientations = [direction];
              } else escape = [];
            }
            writing(pattern.memory).escape = escape;
          } else delete writing(pattern.memory).escape;
          break;
        } else if (pattern.name === "shout") {
          if (!entity[TOOLTIP]) continue;
          const memory = pattern.memory;

          writing(entity[TOOLTIP]).enemy = true;
          writing(entity[TOOLTIP]).override = "visible";
          for (const [key, value] of Object.entries(memory)) {
            // TODO: find a better way to infer types
            writing((entity[TOOLTIP] as any))[key] = value;
          }
          writing(entity[TOOLTIP]).changed = true;

          writing(patterns).splice(patterns.indexOf(pattern), 1);
        } else if (pattern.name === "dialog") {
          if (!entity[TOOLTIP]) continue;
          const memory = pattern.memory;

          if (
            (memory.idle?.id === rage.id || memory.idle?.id === rage2.id) &&
            entity[TOOLTIP].idle?.id !== memory.idle?.id
          ) {
            playRage(world, entity, memory.idle?.id === rage2.id);
          }

          if (
            (memory.override === "idle" ||
              entity[TOOLTIP].override === "idle") &&
            getSequence(world, entity, "dialog")
          ) {
            disposeSequence(world, entity, "dialog");
          }
          for (const [key, value] of Object.entries(memory)) {
            // TODO: find a better way to infer types
            writing((entity[TOOLTIP] as any))[key] = value;
          }
          writing(entity[TOOLTIP]).changed = true;

          writing(patterns).splice(patterns.indexOf(pattern), 1);
        } else if (pattern.name === "lock") {
          const memory = pattern.memory;

          // lock door
          const targetEntity = world.assertById(memory.target);
          lockDoor(world, targetEntity);

          writing(patterns).splice(patterns.indexOf(pattern), 1);
          break;
        } else if (pattern.name === "enrage") {
          if (!entity[TOOLTIP] || !entity[BELONGABLE]) continue;
          const memory = pattern.memory;
          writing(entity[BELONGABLE]).faction = "hostile";
          writing(entity[TOOLTIP]).changed = true;
          playRage(world, entity);
          writing(entity[TOOLTIP]).idle = rage;
          writing(entity[TOOLTIP]).enemy = true;
          writing(entity[TOOLTIP]).override = memory.shout ? "visible" : undefined;
          writing(entity[TOOLTIP]).dialogs = memory.shout
            ? [createShout(memory.shout)]
            : [];

          writing(patterns).splice(patterns.indexOf(pattern), 1);
        } else if (pattern.name === "soothe") {
          if (!entity[TOOLTIP] || !entity[BELONGABLE]) continue;
          writing(entity[BELONGABLE]).faction = pattern.memory.faction || "settler";
          writing(entity[TOOLTIP]).changed = true;
          writing(entity[TOOLTIP]).idle = undefined;
          writing(entity[TOOLTIP]).enemy = undefined;
          writing(entity[TOOLTIP]).override = undefined;
          writing(entity[TOOLTIP]).dialogs = [];

          writing(patterns).splice(patterns.indexOf(pattern), 1);
        } else if (pattern.name === "watch") {
          const memory = pattern.memory;
          const nextIndex = patterns.indexOf(pattern) + 1;
          const isSquare = memory.topLeft && memory.bottomRight;
          const isCircle = memory.center && memory.radius && memory.ratio;

          if (memory.target) {
            const targetEntity = world.getEntityByIdAndComponents(
              memory.target,
              [POSITION]
            );

            // handle target leaving watched area
            if (
              !targetEntity ||
              isFriendlyFire(world, entity, targetEntity) ||
              (isSquare &&
                !within(
                  memory.topLeft,
                  memory.bottomRight,
                  targetEntity[POSITION],
                  size
                )) ||
              (isCircle &&
                getDistance(
                  memory.center,
                  targetEntity[POSITION],
                  size,
                  memory.ratio
                ) > memory.radius)
            ) {
              writing(memory);
              memory.target = undefined;

              if (patterns[nextIndex]?.name === "kill") {
                writing(patterns).splice(nextIndex, 1);
              }

              if (entity[TOOLTIP]) {
                writing(entity[TOOLTIP]).idle = undefined;
                writing(entity[TOOLTIP]).changed = true;
              }

              // walk back to beginning
              writing(patterns).splice(nextIndex, 0, {
                name: "move",
                memory: { targetPosition: memory.origin },
              });
            }

            continue;
          }

          // scan area
          let scannedArea: Position[] = [];

          if (isSquare) {
            const delta = {
              x: directedDistance(memory.topLeft.x, memory.bottomRight.x, size),
              y: directedDistance(memory.topLeft.y, memory.bottomRight.y, size),
            };

            for (let offsetX = 0; offsetX <= delta.x; offsetX += 1) {
              for (let offsetY = 0; offsetY <= delta.y; offsetY += 1) {
                const target = add(memory.topLeft, { x: offsetX, y: offsetY });
                scannedArea.push(target);
              }
            }
          } else if (isCircle) {
            scannedArea = pixelCircle(
              memory.center,
              memory.radius,
              memory.ratio,
              true
            ).map((point) => combine(size, point));
          }

          for (const target of scannedArea) {
            const attackable = getAttackable(world, target);

            // attack intruders
            if (
              attackable &&
              !isNeutral(world, attackable) &&
              !isFriendlyFire(world, entity, attackable) &&
              isEnemy(world, entity) !== isEnemy(world, attackable)
            ) {
              writing(memory);
              memory.target = world.getEntityId(attackable);
              writing(patterns).splice(nextIndex, 0, {
                name: "kill",
                memory: { target: memory.target },
              });

              if (entity[TOOLTIP]) {
                if (entity[TOOLTIP].idle?.id !== rage.id) {
                  playRage(world, entity);
                }
                writing(entity[TOOLTIP]).idle = rage;
                writing(entity[TOOLTIP]).changed = true;
              }
              break;
            }
          }
        } else if (pattern.name === "guard") {
          const memory = pattern.memory;
          writing(entity[MOVABLE]).orientations = [];

          // assign entrance
          if (!memory.entrance) {
            for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
              for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
                const target = add(entity[POSITION], {
                  x: offsetX,
                  y: offsetY,
                });
                const lockable = getLockable(world, target);
                if (lockable) {
                  writing(memory);
                  memory.entrance = lockable;
                }
              }
            }
          }

          // invalid placement of guard
          if (!memory.entrance) {
            writing(patterns).splice(patterns.indexOf(pattern), 1);
            continue;
          }

          const gate = getLockable(world, memory.entrance[POSITION]);
          const visitor = gateVisitor(world, memory.entrance, 2.5, gate, pos =>
            Math.sign(signedDistance(memory.entrance[POSITION].y, pos.y, size)) ===
            Math.sign(signedDistance(memory.entrance[POSITION].y, entity[POSITION].y, size))
          );
          const distance = visitor
            ? getDistance(
                memory.entrance[POSITION],
                visitor[POSITION],
                size,
                1
              )
            : Infinity;
          const unlocked = !gate || !isLocked(world, gate);
          const fromInside =
            visitor && entity[POSITION].y === visitor[POSITION].y;
          const shouldOpen =
            visitor && (unlocked || fromInside) && distance <= 2.5;
          const shouldClose = !(unlocked || fromInside) || distance >= 3;
          const delta = {
            x: memory.entrance[POSITION].x - entity[POSITION].x,
            y: 0,
          };
          const sidesteppedOrientation = relativeOrientations(world, delta, {
            x: 0,
            y: 0,
          })[0];

          if (
            shouldOpen &&
            (!sidesteppedOrientation || Math.abs(delta.x) < 2)
          ) {
            const awayFromVisitor = relativeOrientations(
              world,
              visitor[POSITION],
              { x: entity[POSITION].x, y: visitor[POSITION].y }
            )[0];
            const leftPath =
              getTempo(world, add(entity[POSITION], orientationPoints.left)) !==
              0;
            const rightPath =
              getTempo(
                world,
                add(entity[POSITION], orientationPoints.right)
              ) !== 0;
            writing(entity[MOVABLE]).orientations = [
              sidesteppedOrientation ||
                awayFromVisitor ||
                (leftPath && !rightPath && "right") ||
                (rightPath && !leftPath && "left") ||
                choice("left", "right"),
            ];
            break;
          } else if (shouldClose && sidesteppedOrientation) {
            writing(entity[MOVABLE]).orientations = [
              invertOrientation(sidesteppedOrientation),
            ];
            break;
          }
        } else if (pattern.name === "gate") {
          const memory = pattern.memory;
          writing(entity[MOVABLE]).orientations = [];

          if (!memory.entrance && memory.gate) {
            const lockable = getLockable(world, memory.gate);
            if (lockable) {
              writing(memory);
              memory.entrance = lockable;
            }
          }

          // invalid placement of guard
          if (
            !memory.entrance ||
            !memory.origin ||
            !memory.target ||
            !memory.inn ||
            !memory.radius
          ) {
            writing(patterns).splice(patterns.indexOf(pattern), 1);
            continue;
          }

          const inside = (pos: Position) => getDistance(memory.inn, pos, size) < memory.radius;
          const gate = getLockable(world, memory.entrance[POSITION]);
          const visitor = gateVisitor(world, memory.entrance, 3.5, gate, inside);
          const distance = visitor
            ? getDistance(
                memory.entrance[POSITION],
                visitor[POSITION],
                size,
                1
              )
            : Infinity;
          const unlocked = !gate || !isLocked(world, gate);
          const fromInside =
            visitor && inside(visitor[POSITION]);
          const shouldOpen =
            visitor && (unlocked || fromInside) && distance <= 3.5;
          const shouldClose = !(unlocked || fromInside) || distance >= 4;
          const originDistance = getDistance(
            memory.origin,
            entity[POSITION],
            size
          );
          const targetDistance = getDistance(
            memory.target,
            entity[POSITION],
            size
          );

          if (shouldOpen && targetDistance > 0) {
            writing(entity[MOVABLE]).orientations = relativeOrientations(
              world,
              entity[POSITION],
              memory.target
            );
            break;
          } else if (shouldClose && originDistance > 0) {
            writing(entity[MOVABLE]).orientations = relativeOrientations(
              world,
              entity[POSITION],
              memory.origin
            );
            break;
          }
        } else if (pattern.name === "move") {
          const memory = pattern.memory;
          writing(entity[MOVABLE]).orientations = [];

          // recalculate path if path obstructed
          const uninitialized = !memory.path;
          let attemptedPosition = memory.path?.[0] as Position | undefined;
          const hasArrived =
            entity[POSITION].x === memory.targetPosition.x &&
            entity[POSITION].y === memory.targetPosition.y;

          // finish if path reached
          if (hasArrived) {
            writing(patterns).splice(patterns.indexOf(pattern), 1);
            continue;
          }

          // recalculate path if route changed or path obstructed
          let pathObstructed =
            attemptedPosition && (!isPathable(world, attemptedPosition) ||
              (!!entity[TAMEABLE] && !!getBurning(world, attemptedPosition)));
          const remainingPath =
            !uninitialized && !hasArrived && memory.path.length === 0;
          const originChanged =
            !memory.originPosition ||
            memory.originPosition.x !== entity[POSITION].x ||
            memory.originPosition.y !== entity[POSITION].y;

          if (
            uninitialized ||
            pathObstructed ||
            remainingPath ||
            originChanged
          ) {
            writing(memory);
            memory.originPosition = copy(entity[POSITION]);
            const path = findPath(
              world.metadata.gameEntity[LEVEL].walkable,
              memory.originPosition,
              memory.targetPosition,
              false, false, undefined,
              entity[TAMEABLE] ? (x, y, terrain) => terrain && Number(
                !getBurning(world, { x, y }) && !getEnterable(world, { x, y }) &&
                !(entity[TAMEABLE]!.attributes.water === false && getRefillElement(world, { x, y }) === "water")
              ) : undefined
            );
            if (path.length > 0) {
              writing(memory);
              memory.path = path;
              attemptedPosition = memory.path[0];
              pathObstructed = false;
            } else {
              writing(memory);
              memory.path = undefined;
            }
          }

          if (attemptedPosition && !pathObstructed) {
            if (!isSnowy(world, attemptedPosition)) writing(memory.path).shift();

            const targetOrientation = relativeOrientations(
              world,
              entity[POSITION],
              attemptedPosition,
              1
            )[0];
            writing(entity[MOVABLE]).orientations = targetOrientation
              ? [targetOrientation]
              : [];
          }
          break;
        } else if (pattern.name === "rose") {
          if (!entity[STATS] || !entity[ORIENTABLE]) {
            writing(patterns).splice(patterns.indexOf(pattern), 1);
            continue;
          }

          if (isMultiplayer(world) && !target) break;
          const fleeingOrientations = roseEscape(world, entity.POSITION, target);
          if (fleeingOrientations) {
            // sidestep if against a wall
            if (fleeingOrientations.length === 1) {
              const linearOrientation = fleeingOrientations[0];
              const sidestepOrientation =
                orientations[
                  (orientations.indexOf(linearOrientation) +
                    random(0, 1) * 2 +
                    3) %
                    4
                ];
              writing(fleeingOrientations).push(sidestepOrientation);
              writing(fleeingOrientations).push(invertOrientation(sidestepOrientation));
            }

            if (entity[ORIENTABLE].facing) {
              writing(entity[MOVABLE]).orientations = [];
              writing(entity[ORIENTABLE]).facing = undefined;
            } else {
              writing(entity[MOVABLE]).orientations = fleeingOrientations;
            }
          }
        } else if (pattern.name === "clover") {
          if (!entity[STATS] || !entity[ORIENTABLE] || !entity[TOOLTIP]) {
            writing(patterns).splice(patterns.indexOf(pattern), 1);
            continue;
          }

          const heroEntity = heroForPattern();

          if (!heroEntity) break;

          const distance = getDistance(
            entity[POSITION],
            heroEntity[POSITION],
            size,
            0.69
          );
          if (distance > (pattern.memory.range ?? 5)) break;

          const generation = (pattern.memory.generation || 0) + 1;
          writing(pattern.memory).generation = generation;

          const healingDelay = 16;
          const healingPause = 3;
          const healingDuration = 8;
          const healingAmount = 5;
          const healingInterval = 2;
          const wait = generation > healingDelay;
          const healing = generation > healingDelay + healingPause;
          const done =
            generation > healingDelay + healingPause * 2 + healingDuration;
          const restart =
            generation > healingDelay + healingPause * 3 + healingDuration;

          if (wait) {
            if (healing && !done && generation % healingInterval === 0) {
              const { hp, healing } = calculateHealing(
                entity[STATS],
                healingAmount
              );
              writing(entity[STATS]).hp = hp;
              createAmountMarker(world, entity, healing, "up", "heal");
              if (healing > 0) {
                play(world, entity, "pickup", { ...pickupOptions.hp });
              }
            }

            if ((healing && !done && entity[TOOLTIP].idle) || restart) {
              writing(entity[TOOLTIP]).idle = undefined;
              writing(entity[TOOLTIP]).changed = true;
              if (restart) writing(pattern.memory).generation = 0;
            } else if (((wait && !healing) || done) && !entity[TOOLTIP].idle) {
              playRage(world, entity);
              writing(entity[TOOLTIP]).idle = rage;
              writing(entity[TOOLTIP]).changed = true;
            }
            break;
          }
        } else if (
          movement === "kill" ||
          pattern.name === "heal" ||
          pattern.name === "unlock" ||
          pattern.name === "collect" ||
          pattern.name === "drop"
        ) {
          const pursuingHero = movement === "kill" && pattern.name !== "kill";
          const movablePattern = ["kill", "heal", "collect"].includes(movement);
          const placementPattern = ["drop", "sell"].includes(pattern.name);
          const memory = pattern.memory;
          const itemEntity =
            (memory.item && world.getEntityById(memory.item)) ||
            (memory.identifier &&
              world
                .getEntities([IDENTIFIABLE, ITEM])
                .filter(
                  (item) =>
                    item[IDENTIFIABLE].name === memory.identifier &&
                    item[ITEM].carrier !== entityId
                )[0]);

          const targetEntity = pursuingHero
            ? localTarget
            : pattern.name === "collect"
            ? itemEntity && world.getEntityById(itemEntity[ITEM].carrier)
            : placementPattern
            ? { [POSITION]: pattern.memory.targetPosition }
            : world.getEntityById(memory.target);
          writing(entity[MOVABLE]).orientations = [];

          // end if target not actionable
          const killed =
            movement === "kill" &&
            (!targetEntity ||
              isDead(world, targetEntity) ||
              isFriendlyFire(world, entity, targetEntity) ||
              (memory.pursuitOrigin &&
                !inPursuitRange(
                  memory.pursuitOrigin,
                  targetEntity[POSITION],
                  size
                )));
          const healed =
            pattern.name === "heal" &&
            (!targetEntity ||
              !targetEntity[STATS] ||
              targetEntity[STATS].hp >= targetEntity[STATS].maxHp ||
              !isFriendlyFire(world, entity, targetEntity));
          const collected =
            pattern.name === "collect" &&
            (!itemEntity ||
              !targetEntity ||
              (itemEntity && itemEntity[ITEM].carrier === entityId));
          const dropped =
            placementPattern &&
            itemEntity &&
            itemEntity[ITEM].carrier !== entityId;
          const unlocked =
            pattern.name === "unlock" &&
            targetEntity &&
            !isLocked(world, targetEntity);

          if (killed || healed || unlocked || collected || dropped) {
            if (pursuingHero) break;
            writing(patterns).splice(patterns.indexOf(pattern), 1);
            continue;
          }

          if (memory.halfStep) {
            writing(memory);
            memory.stepped = !memory.stepped;
            if (!memory.stepped) break;
          }

          // recalculate path if route changed or path obstructed
          const uninitialized = !memory.path;
          const targetMoved =
            targetEntity[POSITION].x !== memory.targetPosition?.x ||
            targetEntity[POSITION].y !== memory.targetPosition?.y;
          let attemptedPosition = memory.path?.[0] as Position | undefined;
          let hasArrived =
            attemptedPosition &&
            attemptedPosition?.x === memory.targetPosition?.x &&
            attemptedPosition?.y === memory.targetPosition?.y;
          let pathObstructed =
            !hasArrived &&
            attemptedPosition &&
            !isPathable(world, attemptedPosition);
          const remainingPath =
            !uninitialized && !hasArrived && memory.path.length === 0;
          const originChanged =
            !memory.originPosition ||
            memory.originPosition.x !== entity[POSITION].x ||
            memory.originPosition.y !== entity[POSITION].y;

          if (
            uninitialized ||
            targetMoved ||
            pathObstructed ||
            remainingPath ||
            originChanged
          ) {
            writing(memory);
            memory.originPosition = copy(entity[POSITION]);
            memory.targetPosition = copy(targetEntity[POSITION]);
            const path = findPath(
              world.metadata.gameEntity[LEVEL].walkable,
              entity[POSITION],
              memory.targetPosition,
              true
            );

            if (path.length > 0) {
              writing(memory);
              memory.path = path;
              attemptedPosition = memory.path[0];
              pathObstructed = false;
              hasArrived =
                attemptedPosition &&
                attemptedPosition?.x === memory.targetPosition?.x &&
                attemptedPosition?.y === memory.targetPosition?.y;
            } else {
              writing(memory);
              memory.path = undefined;
            }
          }

          // A detour around an obstacle must also stay inside the pursuit area.
          if (
            memory.pursuitOrigin &&
            (!memory.path ||
              !attemptedPosition ||
              !inPursuitRange(memory.pursuitOrigin, attemptedPosition, size))
          ) {
            writing(patterns).splice(patterns.indexOf(pattern), 1);
            continue;
          }

          // move or act depending on pattern
          if (attemptedPosition && !pathObstructed) {
            if (!hasArrived || movablePattern) {
              const targetOrientation = relativeOrientations(
                world,
                entity[POSITION],
                attemptedPosition,
                1
              )[0];
              writing(entity[MOVABLE]).orientations = [targetOrientation];
            }

            if (hasArrived && pattern.name === "unlock" && entity[ACTIONABLE]) {
              writing(entity[ACTIONABLE]).interactTriggered = true;
            } else if (hasArrived && placementPattern) {
              if (pattern.name === "drop") {
                dropEntity(
                  world,
                  { [INVENTORY]: { items: [memory.item] } },
                  memory.targetPosition
                );
              }
            }

            if ((!hasArrived || !movablePattern) && memory.path)
              writing(memory.path).shift();
          }
          break;
        } else if (pattern.name === "sell") {
          createPopup(world, entity, {
            deals: pattern.memory.deals,
            tabs: ["buy"],
          });
          writing(patterns).splice(patterns.indexOf(pattern), 1);
          break;
        } else if (pattern.name === "action") {
          if (entity[ACTIONABLE] && pattern.memory.spell) {
            writing(entity[ACTIONABLE]).spellTriggered = true;
          } else if (entity[ACTIONABLE] && pattern.memory.skill) {
            writing(entity[ACTIONABLE]).skillTriggered = true;
          }
          writing(patterns).splice(patterns.indexOf(pattern), 1);
          break;
        } else if (pattern.name === "invincible") {
          // drop loaded charges
          if (entity[RECHARGABLE]) {
            dropEntity(
              world,
              {
                [RECHARGABLE]: entity[RECHARGABLE],
              },
              entity[POSITION]
            );
            writing(entity[RECHARGABLE]).hit = false;
          }

          // drop any stuck arrows of all limbs
          const limbs = getLimbs(world, entity);

          for (const limbEntity of limbs) {
            if (limbEntity[SHOOTABLE]) {
              dropEntity(
                world,
                {
                  [SHOOTABLE]: limbEntity[SHOOTABLE],
                },
                requireComponent(limbEntity, POSITION)
              );
              writing(limbEntity[SHOOTABLE]).shots = 0;
              world.removeComponentFromEntity(
                limbEntity as TypedEntity<"SHOOTABLE">,
                "SHOOTABLE"
              );
            }
          }

          // prevent attacks and walking into entity
          if (entity[ATTACKABLE]) {
            world.removeComponentFromEntity(
              entity as TypedEntity<"ATTACKABLE">,
              "ATTACKABLE"
            );
          }
          if (entity[AFFECTABLE]) {
            world.removeComponentFromEntity(
              entity as TypedEntity<"AFFECTABLE">,
              "AFFECTABLE"
            );
          }

          addCollidable(world, entity, {});
          writing(patterns).splice(patterns.indexOf(pattern), 1);
        } else if (pattern.name === "vulnerable") {
          const limbs = getLimbs(world, entity);
          for (const limbEntity of limbs) {
            addShootable(world, limbEntity, { shots: 0 });
          }

          const mobType = entity[NPC]?.type;
          const mobUnit = mobType && generateNpcData(mobType);
          addAttackable(world, entity, { scratchColor: mobUnit?.scratch });
          if (!entity[AFFECTABLE] || mobUnit?.harvestable.resource !== "plant")
            addAffectable(world, entity, getEmptyAffectable());
          world.removeComponentFromEntity(
            entity as TypedEntity<"COLLIDABLE">,
            "COLLIDABLE"
          );
          writing(patterns).splice(patterns.indexOf(pattern), 1);
        } else if (pattern.name === "spawner") {
          const spawners = world
            .getEntities([IDENTIFIABLE, BEHAVIOUR])
            .filter(
              (spawner) =>
                spawner[IDENTIFIABLE].name === entity[IDENTIFIABLE]?.name
            );
          const spawnedEntities = world
            .getEntities([IDENTIFIABLE, NPC])
            .filter(
              (mob) => mob[IDENTIFIABLE].name === `${pattern.memory.name}:mob`
            );

          const nextSpawn: string | undefined = pattern.memory.types[0];
          if (
            spawnedEntities.length > 0 &&
            pattern.memory.countdown === undefined
          )
            break;

          const countdown =
            pattern.memory.countdown === undefined
              ? undefined
              : pattern.memory.countdown - generation;

          if (countdown === undefined) {
            // remove spawner
            if (pattern.memory.types.length === 0) {
              writing(patterns).splice(patterns.indexOf(pattern), 1);
              disposeEntity(world, entity);
              break;
            }

            // trigger all spawners
            spawners.forEach((spawner) => {
              const spawnerPattern = spawner[BEHAVIOUR].patterns[0];
              if (!spawnerPattern) return;

              writing(spawnerPattern.memory).countdown = generation + spawnerCountdownTicks + 1;
            });
          } else if (countdown === 0) {
            // spawn next mob
            writing(pattern.memory.types).shift();
            writing(pattern.memory).countdown = undefined;

            if (nextSpawn) {
              const mobEntity = createCell(
                world,
                entity[POSITION],
                nextSpawn,
                "fog"
              ).cell;
              const wave = `${pattern.memory.name}:mob`;
              if (mobEntity[IDENTIFIABLE]) writing(mobEntity[IDENTIFIABLE]).name = wave;
              else setIdentifier(world, mobEntity, wave);
              registerEntity(world, mobEntity);
            }
          }

          if (countdown !== undefined && nextSpawn)
            showSpawnerCountdown(world, entity, countdown);
        } else if (pattern.name === "dummy") {
          if (!entity[STATS]) {
            writing(patterns).splice(patterns.indexOf(pattern), 1);
            continue;
          }

          regenerate(world, world.assertComponents(entity, [STATS]), pattern.memory, generation);
        } else if (pattern.name === "habitat") {
          const immersible = getImmersible(world, entity[POSITION]);
          if (!entity[FISHABLE] || !immersible) {
            disposeEntity(world, entity);
            break;
          }

          // check surrounding baits
          const baitDistance = 3;
          const spawnDistance = 5;

          const baitEntity = world
            .getEntities([BAITABLE, POSITION])
            .filter(
              (bait) =>
                isSwimming(world, bait) &&
                getDistance(entity[POSITION], bait[POSITION], size, 1) <=
                  baitDistance
            )[0];
          const fishEntity = world.getEntityByIdAndComponents(
            pattern.memory.fish,
            [HOOKABLE, INVENTORY, MOVABLE, POSITION, RENDERABLE]
          );
          const baitId = baitEntity && world.getEntityId(baitEntity);

          // clear invalid references
          if (pattern.memory.fish && !fishEntity) {
            writing(pattern.memory);
            pattern.memory.fish = undefined;
            pattern.memory.caught = undefined;
            pattern.memory.stranded = undefined;
          } else if (
            pattern.memory.escaping &&
            baitEntity &&
            world.getEntityById(pattern.memory.escaping) !== baitEntity
          ) {
            writing(pattern.memory).escaping = undefined;
          } else if (fishEntity && fishEntity[HOOKABLE].escaping) {
            writing(pattern.memory).escaping = fishEntity[HOOKABLE].hooked;
          } else if (
            baitEntity &&
            baitEntity[BAITABLE].caught &&
            fishEntity &&
            fishEntity[HOOKABLE].hooked !== baitId
          ) {
            // abort if other fish caught first
            writing(pattern.memory).escaping = baitId;
          } else if (fishEntity && fishEntity[HOOKABLE].catching) {
            writing(pattern.memory).caught = fishEntity[HOOKABLE].catching;
            writing(fishEntity[MOVABLE]).orientations = [];
          }

          if (
            !pattern.memory.escaping &&
            baitEntity &&
            !baitEntity[BAITABLE].caught &&
            !fishEntity &&
            entity[FISHABLE].population > 0
          ) {
            if (world.metadata.regional) continue;
            // create fish
            const fishingArea = shuffle(
              range(0, spawnDistance * 2).map((offsetX) =>
                shuffle(
                  range(0, spawnDistance * 2)
                    .map((offsetY) =>
                      combine(size, entity[POSITION], {
                        x: offsetX - spawnDistance,
                        y: offsetY - spawnDistance,
                      })
                    )
                    .filter((position) => isImmersible(world, position))
                )
              )
            ).flat();
            const fishingSpawn = fishingArea.find(
              (fishingPosition) =>
                getDistance(baitEntity[POSITION], fishingPosition, size, 1) >=
                spawnDistance
            );

            const fishingDistribution =
              fishingDistributionLevels[baitEntity[BAITABLE].amount];
            const fishChoice =
              fishingDistribution[
                privateDistribution(...fishingDistribution.map((fish) => fish[0]))
              ][1];
            const fishItem = { ...fishChoice, bound: false };

            if (fishingSpawn) {
              const newFish = createItemAsDrop(
                world,
                fishingSpawn,
                entities.createItem,
                {
                  [ITEM]: fishItem,
                  [SPRITE]: getItemBaseSprite(fishItem, "resource"),
                },
                false
              );
              const carrierEntity = world.assertByIdAndComponents(
                newFish[ITEM].carrier,
                [POSITION]
              );
              registerEntity(world, carrierEntity);
              world.addComponentToEntity(carrierEntity, "SHADOWABLE", { shape: "ground" });
              world.addComponentToEntity(carrierEntity, MOVABLE, {
                orientations: [],
                reference: world.getEntityId(world.metadata.gameEntity),
                spring: {
                  duration: 200,
                },
                lastInteraction: 0,
                flying: false,
                swimming: true,
              });
              writing(pattern.memory).fish = newFish[ITEM].carrier;
              writing(entity[FISHABLE]).population -= 1;
            }
          } else if (
            fishEntity &&
            (!baitEntity || pattern.memory.escaping) &&
            !fishEntity[HOOKABLE].catching
          ) {
            if (
              getDistance(fishEntity[POSITION], entity[POSITION], size) === 0
            ) {
              // despawn fish
              disposeEntity(world, fishEntity, false);
              writing(pattern.memory);
              pattern.memory.fish = undefined;
              pattern.memory.caught = undefined;
              pattern.memory.stranded = undefined;
              writing(entity[FISHABLE]).population += 1;
            } else if (pattern.memory.caught) {
              // let fish sit for one tick after being caught
              writing(pattern.memory).caught = undefined;
            } else {
              // let fish swim back to habitat
              const movement = relativeOrientations(
                world,
                fishEntity[POSITION],
                entity[POSITION]
              );

              const stranded = !isImmersible(world, fishEntity[POSITION]);

              const hopping =
                stranded &&
                pattern.memory.stranded &&
                generation - pattern.memory.stranded > 10;

              if (
                hopping ||
                (stranded && pattern.memory.stranded === undefined)
              ) {
                writing(pattern.memory).stranded = generation;
              }

              writing(fishEntity[MOVABLE]).swimming = !hopping;

              if (
                !stranded ||
                hopping ||
                generation % 4 === 0 ||
                random(0, 10) === 0
              ) {
                writing(fishEntity[MOVABLE]).orientations = movement;
              } else {
                writing(fishEntity[MOVABLE]).orientations = [];
              }
            }
          } else if (baitEntity && fishEntity && fishEntity[INVENTORY].items.length) {
            // let fish swim towards bait or attempt escaping
            const movements = relativeOrientations(
              world,
              fishEntity[POSITION],
              baitEntity[POSITION]
            );
            const fishType = world.assertByIdAndComponents(
              fishEntity[INVENTORY].items[0],
              [ITEM]
            )[ITEM].stackable;
            if (fishType === "seastar") {
              if (fishEntity[MOVABLE].orientations.length > 0) {
                writing(fishEntity[MOVABLE]).orientations = [];
              } else {
                writing(fishEntity[MOVABLE]).orientations = movements;
              }
            } else {
              writing(fishEntity[MOVABLE]).orientations =
                movements.length === 0
                  ? [choice(...orientations)]
                  : getDistance(
                      fishEntity[POSITION],
                      baitEntity[POSITION],
                      size,
                      1
                    ) >= 4
                  ? movements
                  : shuffle([...movements, ...orientations]);
            }
          } else if (
            !baitEntity &&
            !fishEntity &&
            entity[FISHABLE].population > 0
          ) {
            // indicate available spawn
            if (
              (generation + entity[POSITION].x + entity[POSITION].y) % 15 ===
                0 &&
              !pattern.memory.fish
            ) {
              createBubble(world, entity[POSITION], "water");
            }
          } else if (!fishEntity && entity[FISHABLE].population === 0 && !world.metadata.regional) {
            const habitat = entity[FISHABLE];
            const recoverAt = habitat.recoverAt ??
              generation + waitTurns(habitatRegenerationChance, draw("regenerate")) - 1;
            if (generation >= recoverAt) {
              writing(habitat).population = privateDistribution(...habitatPopulationWeights) + 1;
              delete habitat.recoverAt;
            } else if (habitat.recoverAt === undefined) {
              writing(habitat).recoverAt = recoverAt;
            }
          }
        } else if (pattern.name === "ilex") {
          const heroEntity = heroForPattern();

          if (!heroEntity || isDead(world, heroEntity)) continue;
          else if (!entity[STATS] || !entity[SPRITE] || !entity[TOOLTIP]) {
            writing(patterns).splice(patterns.indexOf(pattern), 1);
            continue;
          }

          if (pattern.memory.phase === undefined) {
            // set initial phase and hp trigger
            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              { name: "ilex", memory: { phase: 40 } },
              { name: "ilex", memory: { phase: 10 } }
            );
            break;
          }

          const center = combine(size, entity[POSITION], { x: 0, y: 1 });

          const distance = heroEntity
            ? getDistance(center, heroEntity[POSITION], size)
            : Infinity;

          if (distance > 10) break;

          const percentage = (100 * entity[STATS].hp) / entity[STATS].maxHp;

          if (pattern.memory.phase === 10) {
            // color limbs and show rage
            const limbs = getLimbs(world, entity);
            const availableLimbs = limbs.filter(
              (limb) => requireComponent(limb, ORIENTABLE).facing === undefined
            );
            const selectedLimbs = shuffle(availableLimbs).slice(0, 3);
            selectedLimbs.forEach((limb) => {
              writing(requireComponent(limb, ORIENTABLE)).facing = "left";
              rerenderEntity(world, limb);
            });
            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              { name: "dialog", memory: { idle: rage } },
              { name: "wait", memory: { ticks: 2 } },
              { name: "dialog", memory: { idle: undefined } },
              { name: "ilex", memory: { phase: 11 } }
            );
          } else if (pattern.memory.phase === 11) {
            // shoot from limbs
            const limbs = getLimbs(world, entity);
            const triggeredLimbs = limbs.filter(
              (limb) => requireComponent(limb, ORIENTABLE).facing === "left"
            );
            const ilexCircle = [
              { x: -2, y: 3 },
              { x: 2, y: 3 },
              { x: 2, y: -1 },
              { x: -2, y: -1 },
            ];
            triggeredLimbs.forEach((limb) => {
              const limbPosition = requireComponent(limb, POSITION);
              const { index: iterationIndex, iteration } = ilexTurn(world, center, limbPosition);
              const rotatedCircle =
                iterationIndex === -1
                  ? ilexCircle
                  : rotate(ilexCircle, iterationIndex);
              const circlePositions = rotatedCircle.map((position) =>
                combine(size, entity[POSITION], position)
              );
              const intersectingPosition = combine(
                size,
                limbPosition,
                iteration.direction
              );
              shootHoming(world, limb, {
                type: "ironDisc",
                positions: [
                  intersectingPosition,
                  ...circlePositions,
                  intersectingPosition,
                  copy(limbPosition),
                ],
              });
              writing(requireComponent(limb, ORIENTABLE)).facing = undefined;
              rerenderEntity(world, limb);
            });

            // wait and go to next phase
            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              { name: "wait", memory: { ticks: 20 } },
              { name: "ilex", memory: { phase: 20 } }
            );
          } else if (pattern.memory.phase === 20) {
            // color limbs and show rage
            const limbs = getLimbs(world, entity);
            const availableLimbs = limbs.filter(
              (limb) => requireComponent(limb, ORIENTABLE).facing === undefined
            );
            if (availableLimbs.length === 0) {
              // no limbs available, skip
              writing(patterns).splice(patterns.indexOf(pattern), 1, {
                name: "ilex",
                memory: { phase: 10 },
              });
              continue;
            }

            availableLimbs.forEach((limb) => {
              writing(requireComponent(limb, ORIENTABLE)).facing = "right";
              registerEntity(world, limb);
            });

            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              { name: "dialog", memory: { idle: rage2 } },
              { name: "wait", memory: { ticks: 3 } },
              { name: "dialog", memory: { idle: undefined } },
              { name: "ilex", memory: { phase: 21 } }
            );
          } else if (pattern.memory.phase === 21) {
            // show spawn homing and wait
            const selectedLimbs = getLimbs(world, entity).filter(
              (limb) => requireComponent(limb, ORIENTABLE).facing === "right"
            );

            for (const selectedLimb of selectedLimbs) {
              // shoot away from center
              const limbOrientations = relativeOrientations(
                world,
                center,
                requireComponent(selectedLimb, POSITION)
              );

              for (const orientation of limbOrientations) {
                const delta = orientationPoints[orientation];
                shootHoming(world, selectedLimb, {
                  type: "goldDisc",
                  positions: [
                    combine(size, requireComponent(selectedLimb, POSITION), {
                      x: delta.x * 6,
                      y: delta.y * 6,
                    }),
                  ],
                  ttl: Infinity,
                });
              }
              writing(requireComponent(selectedLimb, ORIENTABLE)).facing = undefined;
              rerenderEntity(world, selectedLimb);
            }
            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              { name: "wait", memory: { ticks: 5 } },
              { name: "ilex", memory: { phase: 10 } }
            );
          } else if (pattern.memory.phase === 40) {
            const limbs = getLimbs(world, entity);
            const activeLimbs = limbs.filter(
              (limb) =>
                requireComponent(limb, ORIENTABLE).facing !== "up" &&
                requireComponent(limb, ORIENTABLE).facing !== "down"
            );

            if (percentage < (100 * activeLimbs.length) / (limbs.length + 1)) {
              const selectedLimb = choice(...activeLimbs);
              writing(requireComponent(selectedLimb, ORIENTABLE)).facing = "up";
              rerenderEntity(world, selectedLimb);

              writing(patterns).splice(patterns.indexOf(pattern) + 1, 0, {
                name: "ilex",
                memory: { phase: 41 },
              });
            }
          } else if (pattern.memory.phase === 41) {
            const limbs = getLimbs(world, entity);
            const spawnLimbs = limbs.filter(
              (limb) => requireComponent(limb, ORIENTABLE).facing === "up"
            );
            spawnLimbs.forEach((limb) => {
              const position = requireComponent(limb, POSITION);
              const orientation = choice(
                ...relativeOrientations(world, center, position)
              );
              const delta = orientationPoints[orientation];
              const target = combine(size, position, delta);
              shootHoming(world, limb, {
                type: "ilexTulip",
                positions: [target],
              });
              writing(requireComponent(limb, ORIENTABLE)).facing = "down";
              registerEntity(world, limb);
            });
            writing(patterns).splice(patterns.indexOf(pattern), 1, {
              name: "wait",
              memory: { ticks: 2 },
            });
          }
        } else if (pattern.name === "tulip") {
          const ilex = getIdentifierAndComponents(world, "ilex_elite", [
            POSITION,
          ]);
          if (!ilex) continue;

          const previousHoming = world
            .getEntities([CASTABLE, HOMING])
            .find((homing) => homing[CASTABLE].caster === entityId);
          if (previousHoming) continue;

          if (!pattern.memory.positions) {
            const ilexCenter = combine(size, ilex[POSITION], { x: 0, y: 1 });
            // rotate orbit start based on closest corner
            const ilexOrbit = [
              { x: 2, y: -1 },
              { x: 2, y: 3 },
              { x: -2, y: 3 },
              { x: -2, y: -1 },
            ];
            const limbOrientation = relativeOrientations(
              world,
              ilexCenter,
              entity[POSITION]
            )[0];
            const iterationIndex = iterations.findIndex(
              (iteration) => iteration.orientation === limbOrientation
            );
            const iteration = iterations[iterationIndex] || iterations[0];
            const rotatedOrbit =
              iterationIndex === -1
                ? ilexOrbit
                : rotate(ilexOrbit, iterationIndex);
            const orbitPositions = rotatedOrbit.map((position) =>
              combine(size, ilex[POSITION], position)
            );
            const intersectingPosition = {
              x:
                Math.abs(iteration.direction.x) * orbitPositions[0].x +
                Math.abs(iteration.normal.x) * entity[POSITION].x,
              y:
                Math.abs(iteration.direction.y) * orbitPositions[0].y +
                Math.abs(iteration.normal.y) * entity[POSITION].y,
            };
            writing(pattern.memory).positions = [
              intersectingPosition,
              ...orbitPositions,
            ];
            rerenderEntity(world, entity);
          }

          if (!pattern.memory.rage) {
            writing(pattern.memory).rage = true;
            writing(patterns).splice(
              patterns.indexOf(pattern),
              0,
              { name: "dialog", memory: { idle: rage } },
              { name: "wait", memory: { ticks: 2 } },
              { name: "dialog", memory: { idle: undefined } }
            );
            continue;
          }

          writing(pattern.memory).rage = false;

          shootHoming(world, entity, {
            type: "ironOrbit",
            positions: pattern.memory.positions,
            ttl: 16,
          });
          rerenderEntity(world, entity);
        } else if (pattern.name === "oak_boss") {
          const heroEntity = heroForPattern();
          const castableEntity = getFragment(
            world,
            add(entity[POSITION], { x: 0, y: 1 })
          ) as TypedEntity<"POSITION" | "ORIENTABLE"> | undefined;
          const stemEntity = getFragment(
            world,
            add(entity[POSITION], { x: 0, y: 2 })
          ) as TypedEntity<"POSITION"> | undefined;
          const oakRoom = getIdentifierAndComponents(world, "oakRoom", [
            POSITION,
          ]);
          const oakTriggered = entity[BELONGABLE]?.faction === "wild";
          const roomStep =
            oakRoom && getSequence(world, oakRoom, "npc")?.args.step;

          if (
            !heroEntity ||
            isDead(world, heroEntity) ||
            !oakRoom ||
            (oakTriggered && roomStep !== "fight")
          )
            continue;
          else if (
            !entity[STATS] ||
            !entity[SPRITE] ||
            !entity[TOOLTIP] ||
            !entity[BELONGABLE] ||
            !castableEntity ||
            !stemEntity
          ) {
            writing(patterns).splice(patterns.indexOf(pattern), 1);
            continue;
          }

          const percentage = (100 * entity[STATS].hp) / entity[STATS].maxHp;
          const lowHpPercentage = 25;
          const branchThreshold = 25;
          const lilyWaves = 3;
          const lilyCount = 4;

          if (pattern.memory.phase === undefined) {
            // set initial phase and low hp trigger
            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              { name: "oak_boss", memory: { phase: 40 } },
              { name: "oak_boss", memory: { phase: 0 } }
            );
            break;
          }

          const distance = heroEntity
            ? getDistance(castableEntity[POSITION], heroEntity[POSITION], size)
            : Infinity;

          if (distance > 10) break;

          if (pattern.memory.phase === 0) {
            // sleep until player clicks and wakes up
            writing(entity[TOOLTIP]).idle = [sleep1, sleep2][generation % 2];
            writing(entity[TOOLTIP]).changed = true;

            if (entity[CLICKABLE]?.clicked) {
              writing(entity[BELONGABLE]).faction = "wild";
              writing(entity[TOOLTIP]).override = "hidden";
              writing(entity[TOOLTIP]).changed = true;

              writing(entity[TOOLTIP]).idle = undefined;

              world.removeComponentFromEntity(
                entity as TypedEntity<"CLICKABLE">,
                "CLICKABLE"
              );

              writing(patterns).splice(
                patterns.indexOf(pattern),
                1,
                { name: "dialog", memory: { override: "hidden" } },
                { name: "wait", memory: { ticks: 3 } },
                { name: "oak_boss", memory: { phase: 1 } }
              );
            }
          } else if (pattern.memory.phase === 1) {
            // open eyes
            [-1, 1].forEach((offsetX) => {
              const eyeEntity = getFragment(
                world,
                add(entity[POSITION], { x: offsetX, y: 0 })
              );
              if (!eyeEntity) return;
              writing(requireComponent(eyeEntity, ORIENTABLE)).facing = "up";
              rerenderEntity(world, eyeEntity);
            });

            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              { name: "wait", memory: { ticks: 2 } },
              { name: "oak_boss", memory: { phase: 2 } }
            );
          } else if (pattern.memory.phase === 2) {
            // shout at player
            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              {
                name: "shout",
                memory: {
                  dialogs: [
                    createShout(
                      choice(
                        "Who awakens me?",
                        "Why disturb me?",
                        "I was sleeping..."
                      )
                    ),
                  ],
                },
              },
              { name: "wait", memory: { ticks: 5 } },
              {
                name: "shout",
                memory: {
                  dialogs: [
                    createShout(
                      choice(
                        "You will pay\u0112",
                        "That's your end\u0112",
                        "Prepare to die\u0112"
                      )
                    ),
                  ],
                },
              },
              { name: "wait", memory: { ticks: 7 } },
              { name: "oak_boss", memory: { phase: 3 } }
            );
          } else if (pattern.memory.phase === 3) {
            // hide dialogs
            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              { name: "dialog", memory: { override: "hidden", dialogs: [] } },
              { name: "wait", memory: { ticks: 3 } },
              { name: "dialog", memory: { idle: rage } },
              { name: "wait", memory: { ticks: 2 } },
              { name: "dialog", memory: { idle: undefined } },
              { name: "oak_boss", memory: { phase: 4 } }
            );
          } else if (pattern.memory.phase === 4) {
            // create terrain
            shootHoming(world, castableEntity, {
              type: "oakTower",
              positions: [
                add(castableEntity[POSITION], {
                  x: -8,
                  y: 0,
                }),
              ],
            });
            shootHoming(world, castableEntity, {
              type: "oakTower",
              positions: [
                add(castableEntity[POSITION], {
                  x: 8,
                  y: 0,
                }),
              ],
            });

            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              { name: "wait", memory: { ticks: 3 } },
              { name: "oak_boss", memory: { phase: 5 } }
            );
          } else if (pattern.memory.phase === 5) {
            // become vulnerable and rage before first wave
            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              { name: "vulnerable", memory: {} },
              { name: "wait", memory: { ticks: 4 } },
              { name: "dialog", memory: { idle: rage } },
              { name: "wait", memory: { ticks: 2 } },
              { name: "dialog", memory: { idle: undefined } },
              { name: "oak_boss", memory: { phase: 6 } }
            );
          } else if (pattern.memory.phase === 6) {
            // cast first wave
            castSpell(world, castableEntity, {
              [ITEM]: {
                carrier: -1,
                bound: false,
                amount: 1,
                spell: "wave",
                material: "gold",
              },
            });

            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              { name: "wait", memory: { ticks: 10 } },
              { name: "oak_boss", memory: { phase: 7 } }
            );
          } else if (pattern.memory.phase === 7) {
            // schedule phases and prevent repeating last one
            let phases = shuffle([10, 20]);

            if (pattern.memory.shuffled) {
              phases = shuffle(pattern.memory.shuffled.slice(0, 1));
              writing(phases).splice(random(0, 1), 0, pattern.memory.shuffled[1]);
            }

            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              ...phases.map(
                (phase) => ({ name: "oak_boss", memory: { phase } } as const)
              ),
              { name: "oak_boss", memory: { phase: 7, shuffled: phases } }
            );
          } else if (pattern.memory.phase === 10) {
            // queue homing phase several times
            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              ...Array.from({ length: 2 }).map(
                () => ({ name: "oak_boss", memory: { phase: 11 } } as const)
              )
            );
          } else if (pattern.memory.phase === 11) {
            // rage oak and towers before shooting homing shot
            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              { name: "invincible", memory: {} },
              { name: "dialog", memory: { idle: rage } },
              { name: "wait", memory: { ticks: 2 } },
              { name: "dialog", memory: { idle: undefined } },
              { name: "oak_boss", memory: { phase: 12 } }
            );

            const towerPhase = choice(10, 20);
            const towerFlipped = choice(true, false);
            const availableTowers = getIdentifiersAndComponents(
              world,
              "oak:tower",
              [BEHAVIOUR]
            );
            const selectedTowers =
              towerPhase === 20
                ? availableTowers
                : shuffle(availableTowers).slice(-1);
            selectedTowers.forEach((towerEntity) => {
              writing(towerEntity[BEHAVIOUR]).patterns = [
                {
                  name: "oak_tower",
                  memory: { phase: towerPhase, flipped: towerFlipped },
                },
              ];
            });
          } else if (pattern.memory.phase === 12) {
            // shoot homing shot
            const homingEntity = shootHoming(world, castableEntity, {
              type: "oakHedge",
              target: world.getEntityId(heroEntity),
              positions: [],
              ttl: 25,
            });
            setIdentifier(world, homingEntity, "oak:homing");
            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              { name: "wait", memory: { ticks: 4 } },
              {
                name: "oak_boss",
                memory: { phase: 13 },
              }
            );
          } else if (pattern.memory.phase === 13) {
            // shoot double circular discs
            const discSurround = [
              { x: 3, y: 0 },
              { x: 3, y: 1 },
              { x: 1, y: 1 },
              { x: 1, y: 3 },
              { x: 0, y: 3 },
              { x: -1, y: 3 },
              { x: -1, y: 1 },
              { x: -3, y: 1 },
              { x: -3, y: 0 },
              { x: -3, y: -2 },
              { x: -2, y: -2 },
              { x: -2, y: -3 },
              { x: 0, y: -3 },
              { x: 2, y: -3 },
              { x: 2, y: -2 },
              { x: 3, y: -2 },
            ];
            const discCount = 4;
            const discOffset = 4;

            Array.from({ length: discCount }).forEach((_, index) => {
              const rotatedDiscs = rotate(discSurround, index * discOffset);
              const circularDiscs = [...rotatedDiscs, rotatedDiscs[0]];
              shootHoming(world, castableEntity, {
                type: "goldDisc",
                positions: circularDiscs,
                ttl: 15,
              });
              shootHoming(world, castableEntity, {
                type: "goldDisc",
                positions: [...reversed(circularDiscs)],
                ttl: 15,
              });
            });

            writing(patterns).splice(patterns.indexOf(pattern), 1, {
              name: "oak_boss",
              memory: { phase: 14, generation },
            });
          } else if (pattern.memory.phase === 14) {
            // wait for homing shot to hit
            const homingEntity = getIdentifier(world, "oak:homing");

            if (!homingEntity) {
              // suspend towers
              getIdentifiersAndComponents(world, "oak:tower", [
                BEHAVIOUR,
              ]).forEach((towerEntity) => {
                writing(towerEntity[BEHAVIOUR]).patterns = [];
              });

              writing(patterns).splice(
                patterns.indexOf(pattern),
                1,

                { name: "vulnerable", memory: {} },
                { name: "wait", memory: { ticks: 25 } }
              );
            }
          } else if (pattern.memory.phase === 20) {
            // queue wave phase several times
            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              ...Array.from({ length: 3 }).map(
                () => ({ name: "oak_boss", memory: { phase: 21 } } as const)
              )
            );
          } else if (pattern.memory.phase === 21) {
            // rage before wave and queue towers
            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              { name: "dialog", memory: { idle: rage } },
              { name: "wait", memory: { ticks: 2 } },
              { name: "dialog", memory: { idle: undefined } },
              { name: "oak_boss", memory: { phase: 22 } }
            );

            const availableTowers = getIdentifiersAndComponents(
              world,
              "oak:tower",
              [BEHAVIOUR, EQUIPPABLE]
            );
            availableTowers.forEach((towerEntity) => {
              const spellItem = world.getEntityByIdAndComponents(
                towerEntity[EQUIPPABLE].spell,
                [ITEM]
              );
              if (!spellItem) return;
              writing(spellItem[ITEM]).spell = "wave";
              writing(spellItem[ITEM]).material = "iron";
              writing(spellItem[ITEM]).element = undefined;
              writing(towerEntity[BEHAVIOUR]).patterns = [
                { name: "wait", memory: { ticks: random(5, 13) } },
                { name: "dialog", memory: { idle: rage } },
                { name: "wait", memory: { ticks: 2 } },
                { name: "dialog", memory: { idle: undefined } },
                { name: "action", memory: { spell: true } },
              ];
            });
          } else if (pattern.memory.phase === 22) {
            // cast wave
            castSpell(world, castableEntity, {
              [ITEM]: {
                carrier: -1,
                bound: false,
                amount: 1,
                spell: "wave",
                material: "gold",
              },
            });

            writing(patterns).splice(patterns.indexOf(pattern), 1, {
              name: "wait",
              memory: { ticks: 15 },
            });
          } else if (pattern.memory.phase === 30) {
            // check available spawn points
            const plantSpawns = [
              { x: 6, y: 1 },
              { x: 5, y: 3 },
              { x: 3, y: 4 },
              { x: 0, y: 5 },
              { x: -3, y: 4 },
              { x: -5, y: 3 },
              { x: -6, y: 1 },
              { x: -5, y: -1 },
              { x: -3, y: -2 },
              { x: 0, y: -3 },
              { x: 3, y: -2 },
              { x: 5, y: -1 },
            ];
            const plantShift = random(0, lilyCount - 1);

            const selectedSpawns = [];
            for (let offset = 0; offset < lilyWaves; offset += 1) {
              for (let index = 0; index < lilyCount; index += 1) {
                const shiftedOffset = normalize(offset + plantShift, lilyWaves);
                const position = combine(
                  size,
                  entity[POSITION],
                  plantSpawns[shiftedOffset + index * lilyWaves]
                );
                const cell = getCell(world, position);
                const bushEntity = Object.values(cell).find(
                  (bush) => bush[IDENTIFIABLE]?.name === "oak:bush"
                );

                if (!bushEntity) continue;

                selectedSpawns.push(position);
              }
              if (selectedSpawns.length > 0) break;
            }

            if (selectedSpawns.length === 0) {
              // no plants left, let towers heal only
              writing(patterns).splice(patterns.indexOf(pattern), 1, {
                name: "oak_boss",
                memory: { phase: 33 },
              });
              break;
            } else {
              // mark bushes as spawns
              selectedSpawns.forEach((spawn) => {
                const cell = getCell(world, spawn);
                const bushEntity = Object.values(cell).find(
                  (bush) => bush[IDENTIFIABLE]?.name === "oak:bush"
                );
                if (!bushEntity) return;
                writing(requireComponent(bushEntity, IDENTIFIABLE)).name = "oak:spawn";
              });
            }

            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              { name: "invincible", memory: {} },
              {
                name: "shout",
                memory: {
                  dialogs: [
                    createShout(
                      choice(
                        "Sprout\u0112",
                        "Rise\u0112",
                        "Heal\u0112",
                        "Restore\u0112"
                      )
                    ),
                  ],
                },
              },
              { name: "wait", memory: { ticks: 5 } },
              { name: "dialog", memory: { override: "hidden", dialogs: [] } },
              {
                name: "oak_boss",
                memory: { phase: 31, spawns: selectedSpawns },
              }
            );
          } else if (pattern.memory.phase === 31) {
            // cast spawns and wait
            pattern.memory.spawns.forEach((spawn: Position) => {
              shootHoming(world, castableEntity, {
                type: "oakLily",
                positions: [spawn],
              });
            });
            // don't wait if more spawns are queued
            const currentHealPatterns = patterns.filter(
              (pattern) =>
                pattern.name === "oak_boss" &&
                (pattern.memory.phase === 30 || pattern.memory.phase === 31)
            ).length;
            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              { name: "wait", memory: { ticks: 4 } },
              { name: "vulnerable", memory: {} },
              ...(currentHealPatterns > 1
                ? []
                : [{ name: "oak_boss", memory: { phase: 33 } } as const])
            );
          } else if (pattern.memory.phase === 33) {
            // let towers heal and wait
            const availableTowers = getIdentifiersAndComponents(
              world,
              "oak:tower",
              [BEHAVIOUR, EQUIPPABLE, ORIENTABLE, POSITION]
            );
            availableTowers.forEach((towerEntity, index) => {
              const spellItem = world.getEntityByIdAndComponents(
                towerEntity[EQUIPPABLE].spell,
                [ITEM]
              );
              if (!spellItem) return;
              writing(spellItem[ITEM]).spell = "bolt";
              writing(spellItem[ITEM]).material = undefined;
              writing(spellItem[ITEM]).element = "earth";
              writing(towerEntity[ORIENTABLE]).facing =
                signedDistance(towerEntity[POSITION].x, 0, size) > 0
                  ? "right"
                  : "left";
              writing(towerEntity[BEHAVIOUR]).patterns = [
                { name: "wait", memory: { ticks: index * 2 + 1 } },
                ...Array.from({ length: 5 })
                  .map(
                    () =>
                      [
                        { name: "dialog", memory: { idle: rage } },
                        { name: "wait", memory: { ticks: 2 } },
                        { name: "dialog", memory: { idle: undefined } },
                        { name: "action", memory: { spell: true } },
                        { name: "wait", memory: { ticks: 4 } },
                      ] as const
                  )
                  .flat(),
              ];
            });
            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              {
                name: "wait",
                memory: { ticks: 35 },
              },
              { name: "oak_boss", memory: { phase: 34 } }
            );
          } else if (pattern.memory.phase === 34) {
            // stop towers
            const availableTowers = getIdentifiersAndComponents(
              world,
              "oak:tower",
              [BEHAVIOUR]
            );
            availableTowers.forEach((towerEntity) => {
              writing(towerEntity[BEHAVIOUR]).patterns = [];
            });
            writing(patterns).splice(patterns.indexOf(pattern), 1);
          } else if (pattern.memory.phase === 40) {
            const bushEntities = world
              .getEntities([IDENTIFIABLE])
              .filter((bush) => bush[IDENTIFIABLE].name === "oak:bush");
            const currentHealPatterns = patterns.filter(
              (pattern) =>
                pattern.name === "oak_boss" &&
                (pattern.memory.phase === 30 || pattern.memory.phase === 31)
            ).length;
            const targetHealPatterns =
              1 +
              Math.floor(bushEntities.length / lilyCount) -
              Math.ceil(
                ((percentage - lowHpPercentage) / (100 - lowHpPercentage)) *
                  (lilyWaves + 1)
              ) -
              currentHealPatterns;

            if (percentage <= lowHpPercentage) {
              // advance to final phase and drop remaining phases
              writing(entity[BEHAVIOUR]).patterns = [
                { name: "oak_boss", memory: { phase: 41 } },
              ];

              // stop towers
              const availableTowers = getIdentifiersAndComponents(
                world,
                "oak:tower",
                [BEHAVIOUR]
              );
              availableTowers.forEach((towerEntity) => {
                writing(towerEntity[BEHAVIOUR]).patterns = [
                  { name: "dialog", memory: { idle: undefined } },
                ];
              });
              break;
            } else if (targetHealPatterns > 0) {
              // insert trigger spawning clovers
              const lastHealIndex = patterns.findIndex(
                (pattern) =>
                  pattern.name === "oak_boss" &&
                  (pattern.memory.phase === 30 || pattern.memory.phase === 31)
              );
              writing(patterns).splice(
                lastHealIndex === -1
                  ? patterns.indexOf(pattern) + 1
                  : lastHealIndex + 1,
                0,
                { name: "dialog", memory: { override: "hidden", dialogs: [] } },
                ...Array.from({ length: targetHealPatterns }).map(
                  () =>
                    ({
                      name: "oak_boss",
                      memory: { phase: 30 },
                    } as const)
                )
              );
            }
            continue;
          } else if (pattern.memory.phase === 41) {
            // scream in despair
            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              { name: "invincible", memory: {} },
              {
                name: "shout",
                memory: {
                  dialogs: [
                    createShout(
                      choice(
                        "DIE\u0112",
                        "ENOUGH\u0112",
                        "STOP\u0112",
                        "GRRAAH\u0112"
                      )
                    ),
                  ],
                },
              },
              { name: "wait", memory: { ticks: 5 } },
              { name: "dialog", memory: { override: "hidden", dialogs: [] } },
              { name: "wait", memory: { ticks: 5 } },
              { name: "vulnerable", memory: {} },
              { name: "oak_boss", memory: { phase: 50 } }
            );
          } else if (pattern.memory.phase === 50) {
            // show rage before wave
            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              { name: "dialog", memory: { idle: rage } },
              { name: "wait", memory: { ticks: 2 } },
              { name: "dialog", memory: { idle: undefined } },
              { name: "oak_boss", memory: { phase: 51 } }
            );
          } else if (pattern.memory.phase === 51) {
            // cast wave
            castSpell(world, castableEntity, {
              [ITEM]: {
                carrier: -1,
                bound: false,
                amount: 1,
                spell: "wave",
                material: "gold",
              },
            });
            writing(patterns).splice(patterns.indexOf(pattern), 1, {
              name: "oak_boss",
              memory: { phase: 52 },
            });
          } else if (pattern.memory.phase === 52) {
            // show rage before casting branch
            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              { name: "dialog", memory: { idle: rage } },
              { name: "wait", memory: { ticks: 2 } },
              { name: "dialog", memory: { idle: undefined } },
              { name: "oak_boss", memory: { phase: 53 } }
            );
          } else if (pattern.memory.phase === 53) {
            // extend branch
            createSequence<"branch", BranchSequence>(
              world,
              stemEntity,
              "branch",
              "oakBranch",
              {
                grow: true,
                limbs: [],
                threshold: entity[STATS].hp - branchThreshold,
              }
            );
            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              { name: "wait", memory: { ticks: 3 } },
              { name: "dialog", memory: { idle: rage2 } },
              { name: "wait", memory: { ticks: 3 } },
              { name: "oak_boss", memory: { phase: 54 } }
            );
          } else if (pattern.memory.phase === 54) {
            // set orientation
            writing(castableEntity[ORIENTABLE]).facing = relativeOrientations(
              world,
              castableEntity[POSITION],
              heroEntity[POSITION]
            )[0];

            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              { name: "wait", memory: { ticks: 1 } },
              { name: "dialog", memory: { idle: undefined } },
              { name: "oak_boss", memory: { phase: 55 } }
            );
          } else if (pattern.memory.phase === 55) {
            // cast blast
            castSpell(world, castableEntity, {
              [ITEM]: {
                carrier: -1,
                bound: false,
                amount: 1,
                spell: "blast",
                material: "gold",
              },
            });

            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              { name: "wait", memory: { ticks: 3 } },
              { name: "oak_boss", memory: { phase: 56 } }
            );
          } else if (pattern.memory.phase === 56) {
            // reset orientation
            writing(castableEntity[ORIENTABLE]).facing = undefined;
            writing(patterns).splice(patterns.indexOf(pattern), 1, {
              name: "oak_boss",
              memory: { phase: 57 },
            });
          } else if (pattern.memory.phase === 57) {
            // wait till branch is broken
            if (!getSequence(world, stemEntity, "branch")) {
              writing(patterns).splice(patterns.indexOf(pattern), 1, {
                name: "oak_boss",
                memory: { phase: 50 },
              });
            }
          } else {
            console.error("Unhandled phase: ", pattern.memory.phase);
            writing(patterns).splice(patterns.indexOf(pattern), 1);
          }
          break;
        } else if (pattern.name === "giant_tower") {
          updateGiantTower(world, entity, pattern, generation);
          break;
        } else if (pattern.name === "oak_tower") {
          if (pattern.memory.phase === 10) {
            // show rage before shooting discs
            const discSwirl = [
              { x: 6, y: 0 },
              { x: 6, y: -4 },
              { x: 5, y: -4 },
              { x: 5, y: 4 },
              { x: 4, y: 4 },
              { x: 4, y: -4 },
            ];
            const rightTower = signedDistance(0, entity[POSITION].x, size) > 0;
            const flippedSwirl = discSwirl.map((discPosition) => ({
              x: rightTower ? discPosition.x : -discPosition.x,
              y:
                pattern.memory.flipped !== rightTower
                  ? -discPosition.y
                  : discPosition.y,
            }));
            const discCount = 7;
            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              { name: "dialog", memory: { idle: rage } },
              { name: "wait", memory: { ticks: 2 } },
              { name: "dialog", memory: { idle: undefined } },
              ...Array.from({ length: discCount })
                .map(
                  () =>
                    [
                      {
                        name: "oak_tower",
                        memory: { phase: 30, discs: flippedSwirl },
                      },
                      {
                        name: "wait",
                        memory: { ticks: 3 },
                      },
                    ] as const
                )
                .flat()
            );
          } else if (pattern.memory.phase === 20) {
            // show rage before shooting discs
            const discQuarter = [
              { x: 9, y: 0 },
              { x: 9, y: 1 },
              { x: 8, y: 1 },
              { x: 8, y: 3 },
              { x: 6, y: 3 },
              { x: 6, y: 4 },
              { x: 3, y: 4 },
              { x: 3, y: 5 },
            ];

            const discHalfRing = discQuarter.concat(
              ...reversed(
                discQuarter.map((discPosition) => ({
                  x: -discPosition.x,
                  y: discPosition.y,
                }))
              )
            );
            const rightTower = signedDistance(0, entity[POSITION].x, size) > 0;
            const flippedHalfRing = discHalfRing.map((discPosition) => ({
              x: rightTower ? discPosition.x : -discPosition.x,
              y:
                pattern.memory.flipped !== rightTower
                  ? -discPosition.y
                  : discPosition.y,
            }));
            const discCount = 6;
            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              { name: "dialog", memory: { idle: rage } },
              { name: "wait", memory: { ticks: 2 } },
              { name: "dialog", memory: { idle: undefined } },
              ...Array.from({ length: discCount })
                .map(
                  () =>
                    [
                      {
                        name: "oak_tower",
                        memory: { phase: 30, discs: flippedHalfRing },
                      },
                      {
                        name: "wait",
                        memory: { ticks: 4 },
                      },
                    ] as const
                )
                .flat()
            );
          } else if (pattern.memory.phase === 30) {
            shootHoming(world, entity, {
              type: "ironDisc",
              positions: [...pattern.memory.discs],
              ttl: 35,
            });
            writing(patterns).splice(patterns.indexOf(pattern), 1);
          }
          break;
        } else if (pattern.name === "oak_lily") {
          const oakBoss = getIdentifierAndComponents(world, "oak_boss", [
            POSITION,
          ]);

          if (!oakBoss) {
            disposeEntity(world, entity);
            break;
          }

          const healingOrientations = relativeOrientations(
            world,
            entity[POSITION],
            { x: 0, y: 0 }
          );
          const remainingOrientations = orientations.filter(
            (orientation) => !healingOrientations.includes(orientation)
          );
          const movingOrientations = [
            ...shuffle(healingOrientations),
            ...shuffle(remainingOrientations),
          ];

          // walk every second step
          if (entity[ORIENTABLE]?.facing) {
            writing(entity[ORIENTABLE]).facing = undefined;
          } else if (entity[ORIENTABLE]) {
            writing(entity[MOVABLE]).orientations = movingOrientations;
          }
        } else if (pattern.name === "golem") {
          if (!entity[ORIENTABLE] || !entity[STATS] || !entity[BELONGABLE])
            break;

          const golden = entity[NPC]?.type === "goldGolem";
          const material = golden ? "diamond" : "gold";
          const stone = (sprite: Sprite) => golden
            ? goldGolemParts.get(sprite)! : sprite;

          if (pattern.memory.phase === undefined) {
            // set initial phase
            writing(patterns).splice(patterns.indexOf(pattern), 1, {
              name: "golem",
              memory: { phase: 0, awake: pattern.memory.awake },
            });
            break;
          }
          if (pattern.memory.progress === undefined) {
            writing(pattern.memory).progress = 0;
          }

          writing(pattern.memory).progress += 1;
          const progress = pattern.memory.progress;

          const heroEntity = heroForPattern();
          const limbs = getLimbs(world, entity);
          const armEntities = (["left", "right"] as const)
            .map((orientation) =>
              getFragment(
                world,
                combine(size, entity[POSITION], orientationPoints[orientation])
              )
            )
            .filter(
              (fragment): fragment is NonNullable<typeof fragment> =>
                !!fragment &&
                fragment[FRAGMENT]?.structure === entity[FRAGMENT]?.structure
            );
          const legEntity = getFragment(
            world,
            combine(size, entity[POSITION], { x: 0, y: 1 })
          );
          const canWalk =
            legEntity &&
            legEntity[FRAGMENT]?.structure === entity[FRAGMENT]?.structure;

          // update stats bar position
          if (!canWalk && entity[STATS].offsetY !== 0) {
            writing(entity[STATS]).offsetY = 0;
            rerenderEntity(world, entity);
          } else if (canWalk && entity[STATS].offsetY !== 1) {
            writing(entity[STATS]).offsetY = 1;
            rerenderEntity(world, entity);
          }

          const phase = pattern.memory.phase;
          for (const { limb, sprite, position } of golemPose(world, entity, phase)) {
            if (limb !== entity) moveEntity(world, limb, position);
            writing(limb).SPRITE = sprite;
            if (phase === 2 && limb.SHADOWABLE)
              world.removeComponentFromEntity(world.assertComponents(limb, ["SHADOWABLE"]), "SHADOWABLE", false);
            rerenderEntity(world, limb);
          }

          if (pattern.memory.phase === 0) {
            if (!pattern.memory.awake && entity[STATS].hp === entity[STATS].maxHp) {
              if (entity[BELONGABLE].faction !== "unit") {
                limbs.forEach((limb) => {
                  writing(requireComponent(limb, BELONGABLE)).faction = "unit";
                });
                rerenderEntity(world, entity);
              }
              break;
            }

            // start unfolding sequence
            writing(patterns).splice(patterns.indexOf(pattern), 1, {
              name: "golem",
              memory: { phase: 1 },
            });
            break;
          } else if (pattern.memory.phase === 1) {
            writing(patterns).splice(patterns.indexOf(pattern), 1, {
              name: "golem",
              memory: { phase: 2 },
            });
            break;
          } else if (pattern.memory.phase === 2) {
            writing(entity[STATS]).offsetY = 0;
            rerenderEntity(world, entity);

            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              {
                name: "wait",
                memory: { ticks: 1 },
              },
              {
                name: "golem",
                memory: { phase: 3 },
              }
            );
            break;
          } else if (pattern.memory.phase === 3) {
            limbs.forEach((limb) => {
              writing(requireComponent(limb, BELONGABLE)).faction = "wild";
            });
            rerenderEntity(world, entity);

            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              {
                name: "wait",
                memory: { ticks: 1 },
              },
              {
                name: "golem",
                memory: { phase: 4 },
              }
            );
            break;
          } else if (pattern.memory.phase === 4) {
            writing(entity[STATS]).offsetY = 1;
            rerenderEntity(world, entity);

            // start fighting
            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              {
                name: "wait",
                memory: { ticks: 1 },
              },
              {
                name: "golem",
                memory: { phase: 5 },
              }
            );
            break;
          } else if (pattern.memory.phase === 5) {
            // start fighting
            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              {
                name: "wait",
                memory: { ticks: 1 },
              },
              {
                name: "golem",
                memory: { phase: 10 },
              }
            );
            break;
          } else if (pattern.memory.phase === 10) {
            // pause while out of range
            const distance = heroEntity
              ? getDistance(entity[POSITION], heroEntity[POSITION], size, 0.69)
              : Infinity;

            if (distance > (patterns.find(p => p.name === "chase_slow")?.memory.range ?? 7)) break;

            if (canWalk) {
              // show rage before walking
              writing(patterns).splice(
                patterns.indexOf(pattern),
                1,
                {
                  name: "dialog",
                  memory: {
                    idle: rage,
                  },
                },
                {
                  name: "wait",
                  memory: { ticks: 2 },
                },
                {
                  name: "dialog",
                  memory: {
                    idle: undefined,
                  },
                },
                {
                  name: "golem",
                  memory: {
                    phase: 11,
                  },
                }
              );
              break;
            }

            writing(patterns).splice(patterns.indexOf(pattern), 1, {
              name: "golem",
              memory: {
                phase: 11,
              },
            });
          } else if (pattern.memory.phase === 11) {
            if (canWalk && !pattern.memory.exitAt)
              writing(pattern.memory).exitAt = Math.min(random(7, 14), random(7, 14));

            // attack player
            if (canWalk ? progress >= pattern.memory.exitAt : progress > 2) {
              writing(patterns).splice(patterns.indexOf(pattern), 1, {
                name: "golem",
                memory: {
                  phase: 12,
                },
              });
              break;
            }

            // chase player if legs are not gone
            if (canWalk) continue;
          } else if (pattern.memory.phase === 12) {
            // check available arms
            const closestArm =
              heroEntity &&
              writing(armEntities).sort(
                (first, second) =>
                  getDistance(first[POSITION], heroEntity[POSITION], size) -
                  getDistance(second[POSITION], heroEntity[POSITION], size)
              )[0];

            if (!closestArm) {
              // no arms left, shoot bolt
              writing(patterns).splice(patterns.indexOf(pattern), 1, {
                name: "golem",
                memory: {
                  phase: 40,
                },
              });
              break;
            }

            // check if aligning for strike
            const strikeOrientation = relativeOrientations(
              world,
              entity[POSITION],
              heroEntity[POSITION]
            )[0];
            const strikeDelta = orientationPoints[strikeOrientation];
            const heroDelta = {
              x: signedDistance(
                closestArm[POSITION].x,
                heroEntity[POSITION].x,
                size
              ),
              y: signedDistance(
                closestArm[POSITION].y,
                heroEntity[POSITION].y,
                size
              ),
            };
            const strikeAligned =
              Math.abs(strikeDelta.x * heroDelta.y) <= 1 &&
              Math.abs(strikeDelta.y * heroDelta.x) <= 1;
            const boltAligned = heroDelta.x * heroDelta.y === 0;
            const inReach =
              getDistance(
                closestArm[POSITION],
                heroEntity[POSITION],
                size,
                1
              ) <= 3;

            // sometimes prefer other attacks
            const preferStrike =
              strikeAligned &&
              strikeOrientation !==
                invertOrientation(requireComponent(closestArm, ORIENTABLE).facing!);
            const preferStomp = inReach && distribution(40, 60) === 0;
            const preferBolt =
              !preferStrike && boltAligned && distribution(40, 60) === 0;

            if (preferStrike && !preferStomp) {
              // prepare for strike
              writing(closestArm)[SPRITE] = spriteRef(stone(golemFist));
              rerenderEntity(world, closestArm);
              writing(patterns).splice(patterns.indexOf(pattern), 1, {
                name: "golem",
                memory: {
                  phase: 30,
                  limbId: world.getEntityId(closestArm),
                  orientation: strikeOrientation,
                },
              });
              break;
            } else if (inReach && !preferBolt) {
              // prepare for stomping
              const orientation = requireComponent(closestArm, ORIENTABLE);
              writing(orientation).facing = rotateOrientation(
                orientation.facing!,
                1
              );
              rerenderEntity(world, closestArm);
              writing(patterns).splice(patterns.indexOf(pattern), 1, {
                name: "golem",
                memory: {
                  phase: 20,
                  limbId: world.getEntityId(closestArm),
                },
              });
              break;
            }

            // shoot bolt
            writing(patterns).splice(patterns.indexOf(pattern), 1, {
              name: "golem",
              memory: {
                phase: 40,
              },
            });
          } else if (pattern.memory.phase === 20) {
            // show rage before stomping
            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              {
                name: "dialog",
                memory: {
                  idle: rage,
                },
              },
              {
                name: "wait",
                memory: { ticks: 3 },
              },
              {
                name: "dialog",
                memory: {
                  idle: undefined,
                },
              },
              {
                name: "golem",
                memory: {
                  phase: 21,
                  limbId: pattern.memory.limbId,
                },
              }
            );
          } else if (pattern.memory.phase === 21) {
            const activeArm = world.getEntityByIdAndComponents(
              pattern.memory.limbId,
              [POSITION, ORIENTABLE]
            );

            if (!activeArm || !activeArm[ORIENTABLE].facing) {
              // no arms active, skip phase
              writing(patterns).splice(patterns.indexOf(pattern), 1, {
                name: "golem",
                memory: {
                  phase: 10,
                },
              });
              break;
            }

            // move back arm, stomp and cast wave
            writing(activeArm[ORIENTABLE]).facing = rotateOrientation(
              activeArm[ORIENTABLE].facing,
              -1
            );
            const limbs = getLimbs(world, entity);
            limbs.forEach((limb) => {
              bumpEntity(world, limb, "down", generation);
              rerenderEntity(world, limb);
            });

            castSpell(world, activeArm, {
              [ITEM]: {
                carrier: -1,
                bound: false,
                amount: 1,
                spell: "wave",
                material,
              },
            });
            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              {
                name: "wait",
                memory: { ticks: 1 },
              },
              {
                name: "golem",
                memory: { phase: 10 },
              }
            );
          } else if (pattern.memory.phase === 30) {
            // show rage before striking
            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              {
                name: "dialog",
                memory: {
                  idle: rage2,
                },
              },
              {
                name: "wait",
                memory: { ticks: 3 },
              },
              {
                name: "dialog",
                memory: {
                  idle: undefined,
                },
              },
              {
                name: "golem",
                memory: {
                  phase: 31,
                  limbId: pattern.memory.limbId,
                  orientation: pattern.memory.orientation,
                },
              }
            );
          } else if (pattern.memory.phase === 31) {
            const activeArm = world.getEntityByIdAndComponents(
              pattern.memory.limbId,
              [POSITION, MOVABLE, ORIENTABLE]
            );

            if (!activeArm || !activeArm[ORIENTABLE].facing) {
              // no arms active, skip phase
              writing(patterns).splice(patterns.indexOf(pattern), 1, {
                name: "golem",
                memory: {
                  phase: 10,
                },
              });
              break;
            }

            // activate fist
            const origin = activeArm[POSITION];
            writing(activeArm[ORIENTABLE]).facing = pattern.memory.orientation;
            createSequence<"limb", LimbSequence>(
              world,
              activeArm,
              "limb",
              "unitLimbs",
              {
                type: "golemFist",
                position: copy(origin),
                areas: [],
              }
            );

            writing(patterns).splice(patterns.indexOf(pattern), 1, {
              name: "golem",
              memory: {
                phase: 32,
                origin: copy(origin),
                limbId: pattern.memory.limbId,
                orientation: pattern.memory.orientation,
                generation,
              },
            });
          } else if (pattern.memory.phase === 32) {
            const activeArm = world.getEntityByIdAndComponents(
              pattern.memory.limbId,
              [POSITION, MOVABLE, ORIENTABLE]
            );

            if (!activeArm || !activeArm[ORIENTABLE].facing) {
              // no arms active, skip phase
              writing(patterns).splice(patterns.indexOf(pattern), 1, {
                name: "golem",
                memory: {
                  phase: 10,
                },
              });
              break;
            }

            // move fist
            const next = combine(
              size,
              pattern.memory.origin,
              orientationPoints[pattern.memory.orientation as Orientation]
            );
            if (isWalkable(world, next)) {
              entities.createExtremity(world, {
                [ACTIONABLE]: {
                  spellTriggered: false,
                  skillTriggered: false,
                  interactTriggered: false,
                  toolEquipped: false,
                },
                [BUMPABLE]: { generation: 0 },
                [COLLIDABLE]: {},
                [DROPPABLE]: {
                  decayed: false,
                  evaporate: activeArm[DROPPABLE]?.evaporate,
                },
                [EXERTABLE]: { castable: entityId },
                [FOG]: { visibility: "hidden", type: "object" },
                [FRAGMENT]: { structure: entityId },
                [LAYER]: {},
                [MOVABLE]: {
                  orientations: [],
                  reference: world.getEntityId(world.metadata.gameEntity),
                  spring: entity[MOVABLE].spring,
                  lastInteraction: 0,
                  flying: false,
                  swimming: false,
                },
                [ORIENTABLE]: { facing: pattern.memory.orientation },
                [POSITION]: copy(pattern.memory.origin),
                [RENDERABLE]: { generation: 0 },
                [SEQUENCABLE]: { states: {} },
                [SHOOTABLE]: { shots: 0 },
                [SPRITE]: stone(
                  relativeOrientations(
                    world,
                    entity[POSITION],
                    activeArm[POSITION]
                  )[0] === "right"
                    ? golemShoulderRight
                    : golemShoulderLeft),
              });
            }

            writing(activeArm[MOVABLE]).orientations = [pattern.memory.orientation];
            writing(activeArm[MOVABLE]).spring = { duration: 350 };
            syncMovementSpring(world, activeArm);

            writing(patterns).splice(patterns.indexOf(pattern), 1, {
              name: "golem",
              memory: {
                phase: 33,
                origin: pattern.memory.origin,
                limbId: pattern.memory.limbId,
                orientation: pattern.memory.orientation,
                generation,
              },
            });
          } else if (pattern.memory.phase === 33) {
            // check if fist hit wall or exceeded range
            const progress = generation - pattern.memory.generation;
            const strikeDelta =
              orientationPoints[pattern.memory.orientation as Orientation];
            const fistEntity = world.getEntityByIdAndComponents(
              pattern.memory.limbId,
              [POSITION, ORIENTABLE, MOVABLE]
            );
            const fistRange = 4;
            const length = fistEntity
              ? getDistance(
                  pattern.memory.origin,
                  fistEntity[POSITION],
                  size,
                  1,
                  false
                )
              : Infinity;

            if (length !== progress || length >= fistRange || !fistEntity) {
              // stop fist
              if (fistEntity) {
                writing(fistEntity[MOVABLE]).orientations = [];
                writing(fistEntity[MOVABLE]).spring = { ...entity[MOVABLE].spring };
                syncMovementSpring(world, fistEntity);
                writing(patterns).splice(
                  patterns.indexOf(pattern),
                  1,
                  {
                    name: "wait",
                    memory: { ticks: 1 },
                  },
                  {
                    name: "golem",
                    memory: {
                      phase: 34,
                      origin: pattern.memory.origin,
                      limbId: pattern.memory.limbId,
                      orientation: pattern.memory.orientation,
                    },
                  }
                );
                break;
              }
              writing(patterns).splice(patterns.indexOf(pattern), 1, {
                name: "golem",
                memory: {
                  phase: 35,
                  origin: pattern.memory.origin,
                  orientation: pattern.memory.orientation,
                },
              });
              break;
            }

            // extend arm
            const target = combine(size, pattern.memory.origin, {
              x: strikeDelta.x * length,
              y: strikeDelta.y * length,
            });
            const next = combine(size, target, strikeDelta);
            if (isWalkable(world, next)) {
              entities.createExtremity(world, {
                [ACTIONABLE]: {
                  spellTriggered: false,
                  skillTriggered: false,
                  interactTriggered: false,
                  toolEquipped: false,
                },
                [BUMPABLE]: { generation: 0 },
                [COLLIDABLE]: {},
                [DROPPABLE]: {
                  decayed: false,
                  evaporate: fistEntity[DROPPABLE]?.evaporate,
                },
                [EXERTABLE]: { castable: entityId },
                [FOG]: { visibility: "hidden", type: "object" },
                [FRAGMENT]: { structure: entityId },
                [LAYER]: {},
                [MOVABLE]: {
                  orientations: [],
                  reference: world.getEntityId(world.metadata.gameEntity),
                  spring: entity[MOVABLE].spring,
                  lastInteraction: 0,
                  flying: false,
                  swimming: false,
                },
                [ORIENTABLE]: { facing: pattern.memory.orientation },
                [POSITION]: target,
                [RENDERABLE]: { generation: 0 },
                [SEQUENCABLE]: { states: {} },
                [SHOOTABLE]: { shots: 0 },
                [SPRITE]: stone(golemLimb),
              });
            }
          } else if (pattern.memory.phase === 34) {
            // deactivate strike
            const fistEntity = world.getEntityByIdAndComponents(
              pattern.memory.limbId,
              [POSITION, ORIENTABLE, MOVABLE]
            );
            if (fistEntity) {
              const strikeSequence = getSequence(world, fistEntity, "limb");
              if (strikeSequence) {
                writing(strikeSequence.args).type = undefined;
              }
            }

            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              {
                name: "wait",
                memory: { ticks: 3 },
              },
              {
                name: "golem",
                memory: {
                  phase: 35,
                  origin: pattern.memory.origin,
                  limbId: pattern.memory.limbId,
                  orientation: pattern.memory.orientation,
                },
              }
            );
          } else if (pattern.memory.phase === 35) {
            // clean up arm
            const strikeDelta =
              orientationPoints[pattern.memory.orientation as Orientation];
            const fistEntity = world.getEntityByIdAndComponents(
              pattern.memory.limbId,
              [POSITION, ORIENTABLE, MOVABLE]
            );
            let offset = 0;
            while (true) {
              const limbEntities = getFragments(
                world,
                combine(size, pattern.memory.origin, {
                  x: strikeDelta.x * offset,
                  y: strikeDelta.y * offset,
                })
              ).filter(
                (fragment) =>
                  fragment[FRAGMENT]?.structure === entityId &&
                  fragment !== fistEntity &&
                  fragment !== entity
              );

              if (limbEntities.length === 0) break;

              limbEntities.forEach((armEntity) => {
                dropEntity(world, armEntity, armEntity[POSITION]);
                disposeEntity(world, armEntity, false);
              });
              offset += 1;
            }
            if (fistEntity) {
              writing(fistEntity[ORIENTABLE]).facing = relativeOrientations(
                world,
                entity[POSITION],
                pattern.memory.origin
              )[0];
              writing(fistEntity)[SPRITE] = spriteRef(stone(golemArm));
              moveEntity(world, fistEntity, copy(pattern.memory.origin));
              rerenderEntity(world, fistEntity);
            }
            writing(patterns).splice(patterns.indexOf(pattern), 1, {
              name: "golem",
              memory: {
                phase: 10,
              },
            });
          } else if (pattern.memory.phase === 40) {
            if (!heroEntity) {
              // hero gone, abort phase
              writing(patterns).splice(patterns.indexOf(pattern), 1, {
                name: "golem",
                memory: {
                  phase: 10,
                },
              });
              break;
            }

            // orient and show rage before casting
            writing(entity[ORIENTABLE]).facing = shuffle(
              relativeOrientations(
                world,
                entity[POSITION],
                heroEntity[POSITION]
              )
            )[0];
            rerenderEntity(world, entity);
            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              {
                name: "dialog",
                memory: {
                  idle: rage,
                },
              },
              {
                name: "wait",
                memory: { ticks: 2 },
              },
              {
                name: "dialog",
                memory: {
                  idle: undefined,
                },
              },
              ...repeat(
                {
                  name: "golem",
                  memory: {
                    phase: 41,
                  },
                } as const,
                2
              ),
              {
                name: "golem",
                memory: {
                  phase: 42,
                },
              }
            );
          } else if (pattern.memory.phase === 41) {
            // cast bolt towards hero
            castSpell(world, entity, {
              [ITEM]: {
                carrier: -1,
                bound: false,
                amount: 1,
                spell: "bolt",
                material,
              },
            });
            writing(patterns).splice(patterns.indexOf(pattern), 1, {
              name: "wait",
              memory: { ticks: 1 },
            });
          } else if (pattern.memory.phase === 42) {
            // cast last bolt towards hero and reset orientation
            castSpell(world, entity, {
              [ITEM]: {
                carrier: -1,
                bound: false,
                amount: 1,
                spell: "bolt",
                material,
              },
            });
            writing(entity[ORIENTABLE]).facing = undefined;
            rerenderEntity(world, entity);
            writing(patterns).splice(
              patterns.indexOf(pattern),
              1,
              {
                name: "wait",
                memory: { ticks: 1 },
              },
              {
                name: "golem",
                memory: {
                  phase: 10,
                },
              }
            );
          }
          break;
        } else if (pattern.name === "worm_boss") {
          const heroEntity = heroForPattern();
          const room = getIdentifierAndComponents(world, "wormRoom", [
            POSITION,
            VIEWABLE,
          ]);
          const roomSequence = room && getSequence(world, room, "npc");
          if (
            !heroEntity ||
            isDead(world, heroEntity) ||
            !entity[STATS] ||
            !entity[TOOLTIP] ||
            !entity[ORIENTABLE] ||
            !entity[SPRITE]
          )
            break;
          const memory = pattern.memory;
          if (memory.phase === undefined) {
            writing(memory);
            Object.assign(memory, {
              phase: "surface",
              surfacePhase: "intro",
              hole: copy(entity[POSITION]),
              ticks: 0,
              length: 15,
              segments: 15,
              iteration: 0,
              limbs: [{ id: entityId, waypoints: [], iteration: 1, steps: 0 }],
              waypoints: [],
              center: copy(room?.[POSITION] || entity[POSITION]),
              fires: [],
              detached: [],
            });
            writing(entity[ORIENTABLE]).facing = "up";
            play(world, entity, "talk", {
              variant: 1,
              intensity: 3,
            });
          }
          const center: Position = memory.center;
          const clampPosition = (position: Position) =>
            combine(size, center, {
              x: Math.max(
                -8,
                Math.min(8, signedDistance(center.x, position.x, size))
              ),
              y: Math.max(
                -5,
                Math.min(5, signedDistance(center.y, position.y, size))
              ),
            });
          const nextPhase = (phase: string) => {
            writing(memory);
            memory.phase = phase;
            memory.ticks = 0;
          };
          const dropStuckArrows = (limb: TypedEntity<"POSITION">) => {
            const shootable = limb[SHOOTABLE];
            if (!shootable?.shots) return;
            dropEntity(world, { [SHOOTABLE]: { shots: shootable.shots } }, limb[POSITION]);
            writing(shootable).shots = 0;
          };
          const setExposed = (exposed: boolean) => {
            if (exposed) {
              if (!entity[ATTACKABLE])
                world.addComponentToEntity(entity, ATTACKABLE, {
                  scratchColor: colors.silver,
                });
              if (!entity[AFFECTABLE])
                world.addComponentToEntity(
                  entity,
                  AFFECTABLE,
                  getEmptyAffectable()
                );
              if (!entity[EXERTABLE])
                world.addComponentToEntity(entity, EXERTABLE, {
                  castable: entityId,
                });
            } else {
              dropStuckArrows(entity);
              if (entity[ATTACKABLE])
                world.removeComponentFromEntity(
                  world.assertComponents(entity, [ATTACKABLE]),
                  ATTACKABLE
                );
              if (entity[AFFECTABLE])
                world.removeComponentFromEntity(
                  world.assertComponents(entity, [AFFECTABLE]),
                  AFFECTABLE
                );
              if (entity[EXERTABLE])
                world.removeComponentFromEntity(
                  world.assertComponents(entity, [EXERTABLE]),
                  EXERTABLE
                );
            }
          };
          writing(memory);
          memory.holes ||= [];
          const showHole = (position: Position) => {
            const hole = entities.createGround(world, {
              [FOG]: { visibility: "visible", type: "object", fixed: true },
              [POSITION]: copy(position),
              [RENDERABLE]: { generation: 0 },
              [SPRITE]: shadow,
            });
            registerEntity(world, hole);
            setIdentifier(world, hole, "worm:hole");
            const id = world.getEntityId(hole);
            writing(memory.holes).push({ id });
            return id;
          };
          const closeHole = (id: number) => {
            const hole = memory.holes.find(
              (entry: { id: number }) => entry.id === id
            );
            if (hole) writing(hole).end = generation + 3;
          };
          memory.holes = memory.holes.filter(
            (entry: { id: number; end?: number }) => {
              if (entry.end === undefined || generation < entry.end)
                return true;
              const hole = world.getEntityById(entry.id);
              if (hole) disposeEntity(world, hole);
              return false;
            }
          );
          const sand = pixelCircle(
            { x: 0, y: 0 },
            wormRadius - 2,
            undefined,
            true
          )
            .map((offset) => combine(size, center, offset))
            .filter((position) => {
              const clamped = clampPosition(position);
              return (
                clamped.x === position.x &&
                clamped.y === position.y &&
                !isImmersible(world, position) &&
                !world.metadata.gameEntity[LEVEL].cells[position.x][
                  position.y
                ].startsWith("jetty")
              );
            });
          if (memory.shoutUntil && generation >= memory.shoutUntil) {
            writing(entity[TOOLTIP]).dialogs = [];
            writing(entity[TOOLTIP]).override = undefined;
            writing(entity[TOOLTIP]).changed = true;
            writing(memory);
            delete memory.shoutUntil;
          }
          const shout = (char: "?" | "!") => {
            writing(memory);
            memory.shoutUntil = generation + 7;
            writing(entity[TOOLTIP]!).enemy = true;
            writing(entity[TOOLTIP]!).override = "visible";
            writing(entity[TOOLTIP]!).dialogs = [
              createShout(
                Array.from({ length: random(4, 8) }, () =>
                  choice(char, char === "?" ? "¿" : "¡")
                ).join("")
              ),
            ];
            writing(entity[TOOLTIP]!).changed = true;
          };
          const fireShieldDisc = () => {
            if (
              memory.shotPattern !== 2 ||
              memory.shieldDiscs.length >= Math.max(0, memory.length - 4)
            ) return;
            const waypoints = memory.waypoints as Position[];
            const ground = waypoints[0];
            const end = waypoints[waypoints.length - 1];
            const top = { x: ground.x, y: waypoints[1].y };
            const corner = { x: end.x, y: top.y };
            const rotation = memory.rotation;
            const origin = combine(size, ground, { x: -rotation, y: 0 });
            const disc = shootHoming(world, entity, {
              type: "fireDisc",
              positions: [
                combine(size, top, { x: -rotation, y: -1 }),
                combine(size, corner, { x: rotation, y: -1 }),
                combine(size, end, { x: rotation, y: 0 }),
              ],
              ttl: 40,
            }, origin);
            writing(memory.shieldDiscs).push(world.getEntityId(disc));
          };
          const beginFlight = (intro = false) => {
            const start = copy(memory.hole);
            const rotation =
              signedDistance(center.x, start.x, size) > 0 ? -1 : 1;
            const target = clampPosition(
              combine(size, start, {
                x: rotation * random(8, 14),
                y: random(-1, 1),
              })
            );
            const destinations = sand.filter(
              (position) =>
                Math.abs(signedDistance(start.x, position.x, size)) >= 8
            );
            const finish = writing((destinations.length ? destinations : sand)).sort(
              (left, right) =>
                getDistance(left, target, size) -
                getDistance(right, target, size)
            )[0];
            const top = clampPosition(
              combine(size, start, { x: 0, y: -random(3, 5) })
            );
            writing(memory);
            Object.assign(memory, {
              rotation,
              emerged: memory.limbs.length,
              introJump: intro,
              iteration: memory.iteration + 1,
              waypoints: [start, top, { x: finish.x, y: top.y }, finish].filter(
                (position, index, points) =>
                  index === 0 ||
                  position.x !== points[index - 1].x ||
                  position.y !== points[index - 1].y
              ),
              lastShotPosition: copy(entity[POSITION]),
              flightDistance: 0,
              shotPattern: ((memory.shotPattern ?? -1) + 1) % 3,
              shieldDiscs: [],
            });
            for (const [index, limb] of memory.limbs.entries()) {
              writing(limb).waypoints = memory.waypoints.slice(index === 0 ? 1 : 0);
              writing(limb).steps = 1;
            }
            closeHole(memory.activeHole);
            writing(entity[MOVABLE]).spring = { duration: 350 };
            syncMovementSpring(world, entity);
            if (!intro) writing(entity[MOVABLE]).orientations = ["up"];
            writing(entity);
            entity[SPRITE] = spriteRef(wormMouthBody);
            if (entity[FOG]) writing(entity[FOG]).type = "float";
            setExposed(true);
            nextPhase("flight");
            fireShieldDisc();
          };
          const surface = (phase: string, hole: Position) => {
            writing(memory);
            memory.surfacePhase = phase;
            memory.hole = copy(hole);
            nextPhase("surface");
          };
          const warn = (sprite: typeof rage | undefined) => {
            const tooltip = entity[TOOLTIP]!;
            if (tooltip.idle?.id === sprite?.id) return;
            writing(tooltip);
            tooltip.idle = sprite;
            tooltip.changed = true;
            if (sprite)
              play(world, entity, "danger", {
                intensity: sprite.id === rage2.id ? 2 : 1,
              });
          };
          const clearArtillery = () => {
            const marker = world.getEntityById(memory.marker);
            if (marker) disposeEntity(world, marker);
            writing(memory);
            delete memory.marker;
            if (roomSequence) delete writing(roomSequence.args).artillery;
          };
          const fireWave = (
            large: boolean,
            position = large ? center : entity[POSITION]
          ) => {
            castSpell(
              world,
              { ...entity, [POSITION]: position },
              {
                [ITEM]: {
                  carrier: -1,
                  bound: false,
                  amount: 1,
                  spell: "wave",
                  material: large ? "gold" : "iron",
                  element: "fire",
                },
              }
            );
          };
          const addSegment = (
            position: Position,
            waypoints: Position[] = []
          ) => {
            const bossUnit = generateNpcData("wormBoss");
            const limbEntity = entities.createExtremity(world, {
              [ACTIONABLE]: {
                spellTriggered: false,
                skillTriggered: false,
                interactTriggered: false,
                toolEquipped: false,
              },
              [BUMPABLE]: { generation: 0 },
              [COLLIDABLE]: {},
              [DROPPABLE]: {
                decayed: false,
                evaporate: bossUnit.evaporate,
              },
              [EXERTABLE]: { castable: entityId },
              [FOG]: { visibility: "visible", type: "float", fixed: true },
              [FRAGMENT]: { structure: entityId },
              [LAYER]: {},
              [MOVABLE]: {
                orientations: [],
                reference: world.getEntityId(world.metadata.gameEntity),
                spring: entity[MOVABLE].spring,
                lastInteraction: 0,
                flying: true,
                swimming: false,
              },
              [ORIENTABLE]: { facing: "up" },
              [POSITION]: copy(position),
              [RENDERABLE]: { generation: 0 },
              [SEQUENCABLE]: { states: {} },
              [SHOOTABLE]: { shots: 0 },
              [SPRITE]: wormSide,
            });
            registerEntity(world, limbEntity);
            writing(memory.limbs).push({
              id: world.getEntityId(limbEntity),
              waypoints: [...waypoints],
              iteration: memory.iteration,
              steps: 1,
            });
            return limbEntity;
          };
          const detachTail = () => {
            const growing = memory.emerged < memory.segments;
            if (!growing && memory.limbs.length <= 1) return;
            if (growing) addSegment(memory.waypoints[0]);
            const limb = writing(memory.limbs).pop();
            const tail = world.getEntityByIdAndComponents(limb.id, [
              MOVABLE,
              POSITION,
              EXERTABLE,
              FRAGMENT,
              COLLIDABLE,
            ]);
            if (!tail) return;
            writing(memory);
            memory.segments -= 1;
            if (!growing) memory.emerged -= 1;
            writing(tail[MOVABLE]).orientations = [];
            writing(tail[MOVABLE]).pendingOrientation = undefined;
            world.removeComponentFromEntity(tail, EXERTABLE);
            world.removeComponentFromEntity(tail, FRAGMENT);
            world.removeComponentFromEntity(tail, COLLIDABLE);
            setIdentifier(world, tail, "worm:segment");
            createSequence(world, tail, "decay", "creatureDecay", {
              fast: false,
            });
            writing(memory.detached).push({
              id: world.getEntityId(tail),
              position: copy(tail[POSITION]),
            });
          };
          const retreat = (after: string) => {
            clearArtillery();
            warn(undefined);
            writing(memory);
            memory.afterHidden = after;
            nextPhase("retreat");
          };
          const spawnTower = (position: Position, throughMouth = false) => {
            const rim = pixelCircle({ x: 0, y: 0 }, wormRadius - 3)
              .map((offset) => combine(size, center, offset))
              .filter(
                (position) =>
                  (memory.phase !== "rage" ||
                    signedDistance(center.y, position.y, size) < 0) &&
                  isWalkable(world, position) &&
                  !getCellEntities(world, position).some(
                    (candidate) =>
                      (candidate[NPC]?.type === "wormTower" &&
                        !isDead(world, candidate)) ||
                      candidate[IDENTIFIABLE]?.name === "worm:fire"
                  ) &&
                  !world
                    .getEntities([HOMING])
                    .some(
                      (disc) =>
                        disc[HOMING].type === "wormTower" &&
                        disc[HOMING].positions.some(
                          (target) =>
                            target.x === position.x && target.y === position.y
                        )
                    )
              );
            if (rim.length === 0) return false;
            const separated = rim.filter(
              (target) => getDistance(position, target, size) >= 3
            );
            if (!separated.length) return false;
            const nearby = separated.filter(
              (target) => getDistance(position, target, size) <= 7
            );
            const target = nearby.length
              ? choice(...nearby)
              : writing(separated).sort(
                  (left, right) =>
                    Math.abs(getDistance(position, left, size) - 5) -
                    Math.abs(getDistance(position, right, size) - 5)
                )[0];
            shootHoming(world, entity, {
              type: "wormTower",
              positions:
                throughMouth
                  ? [
                      combine(
                        size,
                        entity[POSITION],
                        orientationPoints[entity[ORIENTABLE]?.facing || "up"]
                      ),
                      target,
                    ]
                  : [target],
              ttl: 50,
            }, position);
            return true;
          };
          const percentage = entity[STATS].hp / entity[STATS].maxHp;
          memory.length = Math.min(
            memory.length,
            3 + Math.ceil(12 * percentage)
          );
          if (memory.phase === "rage") {
            const threshold = Math.max(
              0,
              Math.floor((0.25 - percentage + 1e-9) / 0.03)
            );
            writing(memory);
            memory.rageLowestThreshold = Math.max(
              memory.rageLowestThreshold || 0,
              threshold
            );
            if (
              memory.rageLowestThreshold > (memory.rageThreshold || 0) &&
              spawnTower(memory.hole, true)
            )
              memory.rageThreshold = (memory.rageThreshold || 0) + 1;
          }
          if (memory.segments > memory.length) {
            if (memory.phase === "flight") detachTail();
            else if (["intro", "artillery"].includes(memory.phase)) {
              writing(memory);
              if (spawnTower(memory.hole)) memory.segments -= 1;
            }
          }
          memory.detached = memory.detached.filter(
            (entry: {
              id: number;
              position: Position;
              evaporating?: boolean;
              summoned?: boolean;
            }) => {
              const { id, position } = entry;
              const tail = world.getEntityByIdAndComponents(id, [
                DROPPABLE,
                POSITION,
                SEQUENCABLE,
              ]);
              if (tail && !tail[DROPPABLE].decayed) return true;
              if (!entry.summoned) {
                if (!spawnTower(position)) return true;
                writing(entry).summoned = true;
              }
              if (tail && !entry.evaporating) {
                dropStuckArrows(tail);
                writing(entry).evaporating = true;
                writing(tail)[SPRITE] = spriteRef(none);
                createSequence(world, tail, "evaporate", "creatureEvaporate", {
                  fast: true,
                  sprite: evaporate.default.fire,
                });
                return true;
              }
              if (tail && getSequence(world, tail, "evaporate")) return true;
              if (tail) disposeEntity(world, tail);
              return false;
            }
          );
          if (memory.phase !== "flight") {
            writing(entity[MOVABLE]).orientations = [];
            writing(entity[MOVABLE]).pendingOrientation = undefined;
          }
          if (percentage <= 0.25) memory.enraged = true;
          if (memory.enraged && memory.phase === "artillery") retreat("rage");
          if (memory.enraged && memory.phase === "burrow") {
            writing(entity);
            entity[SPRITE] = spriteRef(none);
            writing(entity[ORIENTABLE]).facing = undefined;
            writing(memory);
            memory.hole = copy(entity[POSITION]);
            memory.afterHidden = "rage";
            nextPhase("hidden");
          }
          memory.fires = memory.fires.filter(
            (entry: { id: number; end: number }) => {
              if (generation < entry.end) return true;
              const fire = world.getEntityById(entry.id);
              if (fire) disposeEntity(world, fire);
              return false;
            }
          );
          memory.ticks += 1;
          if (memory.phase === "surface") {
            if (memory.ticks === 1) {
              writing(entity[MOVABLE]).spring = { duration: 0 };
              syncMovementSpring(world, entity);
              moveEntity(world, entity, memory.hole);
              setExposed(false);
              writing(entity);
              entity[SPRITE] = spriteRef(none);
              writing(memory);
              memory.activeHole = showHole(memory.hole);
              if (entity[FOG]) writing(entity[FOG]).type = "float";
              writing(entity[ORIENTABLE]).facing = undefined;
              warn(rage);
            }
            if (memory.ticks === 4) {
              setExposed(true);
              writing(entity[MOVABLE]).spring = { duration: 350 };
              syncMovementSpring(world, entity);
              writing(entity);
              entity[SPRITE] = spriteRef(wormMouthBody);
              if (entity[FOG]) writing(entity[FOG]).type = "float";
              writing(entity[ORIENTABLE]).facing = "up";
            }
            if (memory.ticks === 5) {
              addSegment(memory.hole);
              if (memory.surfacePhase === "flight") {
                warn(undefined);
                beginFlight();
              } else {
                moveEntity(
                  world,
                  entity,
                  combine(size, memory.hole, { x: 0, y: -1 })
                );
              }
            }
            if (memory.phase === "surface" && memory.ticks === 7) {
              warn(undefined);
              nextPhase(memory.surfacePhase);
              if (memory.surfacePhase === "rage") {
                play(world, entity, "talk", {
                  variant: 1,
                  intensity: 3,
                });
              }
            }
          } else if (memory.phase === "retreat") {
            writing(entity[ORIENTABLE]).facing = "up";
            if (memory.ticks === 1) {
              writing(entity[MOVABLE]).spring = { duration: 350 };
              syncMovementSpring(world, entity);
              moveEntity(world, entity, memory.hole);
            }
            if (memory.ticks === 2) {
              for (const limb of writing(memory.limbs).splice(1)) {
                const segment = world.getEntityById(limb.id);
                if (segment?.[POSITION]) {
                  dropStuckArrows(world.assertComponents(segment, [POSITION]));
                  disposeEntity(world, segment);
                }
              }
            }
            if (memory.ticks === 3) {
              closeHole(memory.activeHole);
              setExposed(false);
              writing(entity);
              entity[SPRITE] = spriteRef(none);
              writing(entity[ORIENTABLE]).facing = undefined;
              nextPhase("hidden");
            }
          } else if (memory.phase === "hidden") {
            if (memory.detached.length === 0) {
              const phase = memory.enraged ? "rage" : memory.afterHidden;
              if (phase === "rage")
                surface("rage", combine(size, center, { x: 0, y: 1 }));
              else nextPhase(phase);
            }
          } else if (memory.phase === "intro") {
            if (memory.ticks === 1) shout("?");
            if (!memory.shoutUntil && !getSequence(world, entity, "dialog")) {
              fireWave(true);
              nextPhase("collapse");
            }
          } else if (memory.phase === "collapse") {
            const wave = world
              .getEntities([CASTABLE, SEQUENCABLE])
              .find(
                (spell) =>
                  spell[CASTABLE].caster === entityId &&
                  getSequence(world, spell, "spell")?.name === "castWave1"
              );
            const radius =
              (wave &&
                getSequence(world, wave, "spell")?.args.memory.innerRadius) ||
              memory.collapseRadius ||
              0;
            writing(memory);
            memory.collapseRadius = radius;
            const wormCells = pixelCircle(
              { x: 0, y: 0 },
              wormRadius,
              undefined,
              true
            );
            const wormCellKeys = new Set(
              wormCells.map(({ x, y }) => `${x},${y}`)
            );
            const nearWave = ({ x, y }: Position) =>
              radius > 0 &&
              Math.max(0, Math.abs(x) - 1) + Math.max(0, Math.abs(y) - 1) <=
                radius;
            // Rubble replaces collapsed walls without mining drops.
            for (const wall of [
              ...world.getEntities([POSITION, HARVESTABLE]),
            ]) {
              if (wall[HARVESTABLE].resource !== "mountain") continue;
              const dx = Math.abs(
                signedDistance(center.x, wall[POSITION].x, size)
              );
              const dy = Math.abs(
                signedDistance(center.y, wall[POSITION].y, size)
              );
              if (
                dx >= wormSize.x ||
                dy >= wormSize.y ||
                !radius ||
                !wormCellKeys.has(`${dx},${dy}`) ||
                !nearWave({ x: dx, y: dy })
              )
                continue;
              const position = copy(wall[POSITION]);
              disposeEntity(world, wall);
              const rubble = createCell(
                world,
                position,
                "rubble",
                "hidden"
              ).cell;
              registerEntity(world, rubble);
            }
            if (!memory.ringLit) {
              const wormFireRing = wormCells.filter(({ x, y }) =>
                Object.values(orientationPoints).some(
                  (delta) => !wormCellKeys.has(`${x + delta.x},${y + delta.y}`)
                )
              );
              writing(memory);
              memory.ringFires ||= {};
              for (const position of wormFireRing) {
                const key = `${position.x},${position.y}`;
                if (memory.ringFires[key] || !nearWave(position)) continue;
                writing(memory.ringFires)[key] = true;
                const fire = createCell(
                  world,
                  combine(size, center, position),
                  "campfire",
                  "visible"
                ).cell;
                writing(fire[BURNABLE]!).smokeless = true;
                writing(fire)[SPRITE] = spriteRef(none);
                registerEntity(world, fire);
                setIdentifier(world, fire, "worm:fire");
              }
              memory.ringLit =
                Object.keys(memory.ringFires).length === wormFireRing.length;
            }
            if (!wave) {
              writing(memory);
              memory.jumps = 1;
              beginFlight(true);
            }
          } else if (memory.phase === "choose") {
            if (memory.enraged) {
              surface("rage", combine(size, center, { x: 0, y: 1 }));
            } else {
              const phase = memory.next || choice("burrow", "artillery");
              writing(memory);
              memory.next = phase === "burrow" ? "artillery" : "burrow";
              memory.jumps = random(3, 4);
              memory.phaseHp = entity[STATS].hp;
              if (phase === "artillery") {
                surface(
                  "artillery",
                  combine(
                    size,
                    center,
                    choice(
                      { x: -8, y: 0 },
                      { x: 8, y: 0 },
                      { x: -5, y: 5 },
                      { x: 5, y: -5 }
                    )
                  )
                );
              } else nextPhase(phase);
            }
          } else if (memory.phase === "rage") {
            if (memory.limbs.length === 1) addSegment(memory.hole);
            if (!memory.rageStarted) {
              if (!memory.rageShouted) {
                shout("!");
                writing(memory);
                memory.rageShouted = true;
              }
              if (memory.shoutUntil || getSequence(world, entity, "dialog")) {
                rerenderEntity(world, entity);
                break;
              }
              writing(memory);
              memory.rageStarted = true;
              memory.ticks = 0;
            }
            if (!memory.rageAttack) {
              writing(memory);
              memory.rageAttack = choice(
                ...["wave", "blasts", "slashes"].filter(
                  (attack) => attack !== memory.previousRageAttack
                )
              );
              memory.previousRageAttack = memory.rageAttack;
              memory.slashes = 3;
            }
            if (memory.rageAttack === "wave") {
              if (memory.ticks === 14) warn(rage);
              if (memory.ticks === 24) {
                warn(undefined);
                fireWave(true);
              }
              if (memory.ticks >= 41) {
                writing(memory);
                memory.ticks = 0;
                delete memory.rageAttack;
              }
            } else if (memory.rageAttack === "blasts") {
              writing(memory);
              memory.blastDirections ||= shuffle([...orientations]);
              if ([3, 7, 11, 15].includes(memory.ticks)) warn(rage);
              if ([6, 10, 14, 18].includes(memory.ticks)) {
                warn(undefined);
                castSpell(
                  world,
                  {
                    ...entity,
                    [POSITION]: copy(entity[POSITION]),
                  },
                  {
                    [ITEM]: {
                      carrier: -1,
                      bound: false,
                      amount: 1,
                      spell: "blast",
                      material: "gold",
                      element: "fire",
                    },
                  },
                  memory.blastDirections[(memory.ticks - 6) / 4]
                );
              }
              if (memory.ticks >= 24) {
                writing(memory);
                memory.ticks = 0;
                delete memory.rageAttack;
                delete memory.blastDirections;
              }
            } else {
              if (memory.ticks % 6 === 1) warn(rage2);
              if (memory.ticks % 6 === 5) {
                warn(undefined);
                const slash = entities.createSpell(world, {
                  [BELONGABLE]: { faction: entity[BELONGABLE]!.faction },
                  [CASTABLE]: {
                    ...getEmptyCastable(world, entity),
                    ...getAbilityStats(
                      { skill: "slash", material: "gold", element: "fire" },
                      "wormBoss"
                    ),
                  },
                  [ORIENTABLE]: {},
                  [POSITION]: copy(memory.hole),
                  [RENDERABLE]: { generation: 0 },
                  [SEQUENCABLE]: { states: {} },
                  [SPRITE]: none,
                });
                createSequence<"slash", SlashSequence>(
                  world,
                  slash,
                  "slash",
                  "chargeSlash",
                  {
                    tick: world.metadata.gameEntity[REFERENCE].tick,
                    material: "gold",
                    element: "fire",
                    castable: world.getEntityId(slash),
                    exertables: [],
                  }
                );
                play(world, entity, "slash");
                writing(memory);
                memory.slashes -= 1;
                if (memory.slashes === 0) {
                  writing(memory);
                  memory.ticks = 0;
                  delete memory.rageAttack;
                }
              }
            }
          } else if (memory.phase === "burrow") {
            if (memory.ticks === 1) {
              const start = choice(
                ...sand.filter(
                  (position) => signedDistance(center.y, position.y, size) >= -2
                )
              );
              surface("flight", start);
            }
          } else if (memory.phase === "flight") {
            if (
              entity[POSITION].x !== memory.lastShotPosition.x ||
              entity[POSITION].y !== memory.lastShotPosition.y
            ) {
              writing(memory);
              memory.flightDistance += 1;
              memory.lastShotPosition = copy(entity[POSITION]);
            }
            const waypoints = [...memory.waypoints] as Position[];
            const rotation = memory.rotation;

            const limbs: {
              id: number;
              waypoints: Position[];
              iteration: number;
              steps: number;
            }[] = [...memory.limbs];
            limbs.forEach((limb) => {
              const limbEntity = world.getEntityByIdAndComponents(limb.id, [
                FOG,
                MOVABLE,
                ORIENTABLE,
                POSITION,
              ]);
              if (!limbEntity) return;
              const isHead = limbEntity === entity;

              // push z-index up
              if (limbEntity[FOG].type === "unit") {
                writing(limbEntity[FOG]).type = "float";
                rerenderEntity(world, limbEntity);
              }

              let nextWaypoint: Position | undefined = limb.waypoints[0];

              if (!nextWaypoint) {
                writing(limbEntity[MOVABLE]).orientations = [];
                writing(limbEntity[MOVABLE]).pendingOrientation = undefined;
                return;
              }

              const distance = getDistance(
                limbEntity[POSITION],
                nextWaypoint,
                size,
                1,
                false
              );
              const beforeWaypoint = distance === 1;
              const reachedWaypoint = distance === 0;
              const lastWaypoint = limb.waypoints.length === 1;

              // target next waypoint
              if (reachedWaypoint) {
                writing(limb.waypoints).shift();
                nextWaypoint = limb.waypoints[0];
              }

              if (!nextWaypoint) {
                writing(limbEntity[ORIENTABLE]).facing = undefined;
                writing(limbEntity[MOVABLE]).orientations = [];
                writing(limbEntity[MOVABLE]).pendingOrientation = undefined;

                dropStuckArrows(limbEntity);
                if (isHead) {
                  writing(memory);
                  memory.entryHole = showHole(limbEntity[POSITION]);
                  writing(limbEntity)[SPRITE] = spriteRef(none);
                  if (entity[EXERTABLE])
                    world.removeComponentFromEntity(
                      world.assertComponents(entity, [EXERTABLE]),
                      EXERTABLE
                    );
                } else {
                  disposeEntity(world, limbEntity);
                  writing(memory.limbs).splice(memory.limbs.indexOf(limb), 1);
                }

                return;
              }

              // move toward next waypoint
              const orientation = relativeOrientations(
                world,
                limbEntity[POSITION],
                nextWaypoint
              )[0];

              writing(limbEntity[MOVABLE]).orientations = [orientation];

              if (beforeWaypoint && !isHead && nextWaypoint && !lastWaypoint) {
                writing(limbEntity)[SPRITE] = spriteRef(wormCorner);
                writing(limbEntity[ORIENTABLE]).facing = rotateOrientation(
                  orientation,
                  rotation - 1
                );
              } else {
                if (!isHead && limbEntity[SPRITE]?.id !== wormSide.id) {
                  writing(limbEntity)[SPRITE] = spriteRef(wormSide);
                }

                writing(limbEntity[ORIENTABLE]).facing = orientation;
              }
              writing(limb).steps += 1;
              rerenderEntity(world, limbEntity);
            });

            const facing = entity[ORIENTABLE].facing || "up";
            const movement = entity[MOVABLE].orientations[0];
            const head = movement
              ? combine(size, entity[POSITION], orientationPoints[movement])
              : entity[POSITION];
            const mouth = combine(size, head, orientationPoints[facing]);
            const fireDisc = (origin: Position, direction: Position) => {
              shootHoming(world, entity, {
                type: "fireDisc",
                positions: [combine(size, origin, ...repeat(direction, 12))],
                ttl: 14,
              }, origin);
            };
            const patternIndex = memory.shotPattern ?? 0;
            const horizontal = facing === "left" || facing === "right";
            if (
              memory.limbs[0].waypoints.length > 0 &&
              movement &&
              ((patternIndex === 0 && memory.flightDistance >= 3) ||
                (patternIndex === 1 && horizontal))
            ) {
              writing(memory);
              memory.flightDistance = 0;
              for (const turn of [-1, 1])
                fireDisc(
                  mouth,
                  orientationPoints[rotateOrientation(facing, turn)]
                );
            }
            if (patternIndex === 2) {
              const shieldCount = Math.max(0, memory.length - 4);
              while (memory.shieldDiscs.length > shieldCount) {
                const disc = world.getEntityByIdAndComponents(
                  writing(memory.shieldDiscs).pop(),
                  [HOMING, MOVABLE, ORIENTABLE, RENDERABLE, CASTABLE, SPRITE]
                );
                if (disc) {
                  decayHoming(world, disc);
                  writing(disc[MOVABLE]).pendingOrientation = undefined;
                  writing(disc[CASTABLE]).magic = 0;
                  writing(disc[CASTABLE]).burn = 0;
                  writing(disc)[SPRITE] = spriteRef(none);
                }
              }
            }
            if (memory.emerged < memory.segments) {
              // attach new limb
              addSegment(memory.waypoints[0], waypoints);
              writing(memory);
              memory.emerged += 1;
              fireShieldDisc();
            }
            if (
              memory.emerged >= memory.segments &&
              memory.limbs.length === 1 &&
              memory.limbs[0].waypoints.length === 0
            ) {
              closeHole(memory.entryHole);
              setExposed(false);
              writing(memory);
              memory.waypoints = [];
              memory.jumps -= 1;
              memory.hole = copy(entity[POSITION]);
              memory.afterHidden = memory.jumps > 0 ? "burrow" : "choose";
              writing(entity);
              entity[SPRITE] = spriteRef(none);
              writing(entity[ORIENTABLE]).facing = undefined;
              nextPhase("hidden");
            }
          } else if (memory.phase === "artillery") {
            const cycle = (memory.ticks - 1) % 7;
            if (cycle === 0) {
              warn(rage);
              const heroPosition = heroEntity[POSITION];
              const toward =
                relativeOrientations(
                  world,
                  heroPosition,
                  entity[POSITION]
                )[0] || "up";
              const walking =
                heroEntity[MOVABLE]?.pendingOrientation ||
                heroEntity[MOVABLE]?.orientations[0] ||
                heroEntity[ORIENTABLE]?.facing ||
                toward;
              const direction = orientationPoints[choice(toward, walking)];
              const lead = random(2, 4);
              const aim = choice(
                combine(size, heroPosition, {
                  x: random(-3, 3),
                  y: random(-2, 2),
                }),
                combine(size, heroPosition, {
                  x: direction.x * lead,
                  y: direction.y * lead,
                })
              );
              const candidates = pixelCircle({ x: 0, y: 0 }, 6, undefined, true)
                .map((offset) => combine(size, center, offset))
                .filter(
                  (position) =>
                    !isImmersible(world, position) &&
                    !world.metadata.gameEntity[LEVEL].cells[position.x][
                      position.y
                    ].startsWith("jetty") &&
                    getDistance(position, entity[POSITION], size) >= 3 &&
                    !getCellEntities(world, position).some(
                      (candidate) =>
                        candidate[NPC]?.type === "wormTower" &&
                        !isDead(world, candidate)
                    )
                );
              candidates.sort(
                (left, right) =>
                  getDistance(left, aim, size) - getDistance(right, aim, size)
              );
              writing(memory);
              memory.target = candidates[0];
              const marker = entities.createGround(world, {
                [FOG]: { visibility: "visible", type: "object" },
                [POSITION]: memory.target,
                [RENDERABLE]: { generation: 0 },
                [SPRITE]: warnOn,
              });
              registerEntity(world, marker);
              memory.marker = world.getEntityId(marker);
              if (roomSequence) writing(roomSequence.args).artillery = {
                marker: memory.marker, started: roomSequence.elapsed,
              };
              setIdentifier(world, marker, "worm:warning");
            }
            if ((cycle === 3 || cycle === 4) && roomSequence?.args.artillery) {
              const rising = cycle === 3;
              const position = rising ? entity[POSITION] : memory.target;
              const offset = {
                x: signedDistance(center.x, position.x, size),
                y: signedDistance(center.y, position.y, size),
              };
              writing(roomSequence.args).artillery = { ...roomSequence.args.artillery, offset, rising };
            }
            if (cycle === 6) {
              clearArtillery();
              if (
                !getCellEntities(world, memory.target).some(
                  (candidate) =>
                    candidate[NPC]?.type === "wormTower" &&
                    !isDead(world, candidate)
                )
              ) {
                fireWave(false, memory.target);
                if (!isImmersible(world, memory.target)) {
                  const fire = createCell(
                    world,
                    memory.target,
                    "campfire",
                    "hidden"
                  ).cell;
                  writing(fire[BURNABLE]!).smokeless = true;
                  writing(fire)[SPRITE] = spriteRef(none);
                  registerEntity(world, fire);
                  setIdentifier(world, fire, "worm:fire");
                  writing(memory.fires).push({
                    id: world.getEntityId(fire),
                    end: generation + random(60, 150),
                  });
                }
              }
              warn(undefined);
              if (
                memory.phaseHp - entity[STATS].hp >= 30 ||
                memory.ticks >= 120
              )
                retreat("choose");
            }
          }
          rerenderEntity(world, entity);
          break;
        } else if (pattern.name === "worm_tower") {
          const boss = getIdentifierAndComponents(world, "worm_boss", [
            STATS,
            BEHAVIOUR,
            POSITION,
          ]);
          if (!boss || isDead(world, boss)) {
            if (entity[STATS]) writing(entity[STATS]).hp = 0;
            break;
          }
          const memory = pattern.memory;
          if (!memory.facing || !memory.shots) {
            const center =
              getIdentifierAndComponents(world, "wormRoom", [POSITION])?.[
                POSITION
              ] || boss[POSITION];
            writing(memory);
            memory.facing =
              relativeOrientations(world, entity[POSITION], center)[0] || "up";
            memory.ticks = 0;
            const floor = new Set(
              pixelCircle({ x: 0, y: 0 }, wormRadius - 1, undefined, true).map(
                ({ x, y }) => `${x},${y}`
              )
            );
            memory.shots = [
              memory.facing,
              invertOrientation(memory.facing),
            ].map((facing, index) => {
              const delta = orientationPoints[facing as Orientation];
              let target = copy(entity[POSITION]);
              let distance = 0;
              for (let step = 0; step < wormSize.x * 2; step += 1) {
                const next = combine(size, target, delta);
                const x = signedDistance(center.x, next.x, size);
                const y = signedDistance(center.y, next.y, size);
                if (!floor.has(`${x},${y}`)) break;
                target = next;
                distance += 1;
              }
              const waypoint = delta.x
                ? { x: center.x, y: entity[POSITION].y }
                : { x: entity[POSITION].x, y: center.y };
              return {
                positions: index === 0 ? [waypoint, target] : [target],
                ttl: distance + 2,
              };
            });
          }
          writing(memory);
          memory.ticks += 1;
          const bossMemory = boss[BEHAVIOUR].patterns.find(
            (pattern) => pattern.name === "worm_boss"
          )?.memory;
          const artillery = bossMemory?.phase === "artillery";
          const healing =
            bossMemory?.phase === "rage" &&
            boss[STATS].hp / boss[STATS].maxHp <= 0.25;
          const setWarning = (sprite: typeof rage | undefined) => {
            if (entity[TOOLTIP]?.idle?.id === sprite?.id) return;
            writing(entity[TOOLTIP]!).idle = sprite;
            writing(entity[TOOLTIP]!).changed = true;
          };
          const stopDisc = (id: number) => {
            const disc = world.getEntityByIdAndComponents(id, [
              HOMING,
              MOVABLE,
              ORIENTABLE,
              RENDERABLE,
              CASTABLE,
              SPRITE,
            ]);
            if (!disc) return;
            decayHoming(world, disc);
            writing(disc[MOVABLE]).pendingOrientation = undefined;
            writing(disc[CASTABLE]).heal = 0;
            writing(disc[CASTABLE]).magic = 0;
            writing(disc[CASTABLE]).burn = 0;
            writing(disc)[SPRITE] = spriteRef(none);
          };
          if (!healing && memory.heal) {
            stopDisc(memory.heal);
            writing(memory);
            delete memory.heal;
          }
          if (!artillery && memory.orbits) {
            for (const id of memory.orbits) {
              stopDisc(id);
            }
            writing(memory);
            delete memory.orbits;
          }

          if (artillery) {
            if (!memory.orbits) {
              const path = iterations.flatMap(({ direction, normal }) => [
                combine(size, entity[POSITION], direction),
                combine(size, entity[POSITION], direction, normal),
              ]);
              writing(memory);
              memory.orbits = [0, 4].map((offset) => {
                const positions = path
                  .slice(offset)
                  .concat(path.slice(0, offset));
                const disc = shootHoming(world, entity, {
                  type: "fireOrbit",
                  positions,
                  ttl: 0,
                }, positions[0]);
                return world.getEntityId(disc);
              });
            }
          }
          if (bossMemory?.phase === "rage") {
            writing(memory);
            delete memory.queuedAttack;
            memory.shotsLeft = 0;
            setWarning(undefined);
            if (healing && !world.getEntityById(memory.heal)) {
              const disc = shootHoming(world, entity, {
                type: "healDisc",
                target: world.getEntityId(boss),
                positions: [copy(boss[POSITION])],
                ttl: 30,
              });
              writing(memory);
              memory.heal = world.getEntityId(disc);
            }
            break;
          }

          // Finish queued actions except when rage disables tower attacks.
          if (memory.queuedAttack) {
            if (memory.ticks < memory.attackAt) break;
            setWarning(undefined);
            if (memory.queuedAttack === "shot") {
              for (const shot of memory.shots)
                shootHoming(world, entity, { type: "fireDisc", ...shot });
              writing(memory);
              memory.shotsLeft -= 1;
              if (memory.shotsLeft > 0) {
                writing(memory);
                memory.shotsSinceSlash += 1;
                memory.attackAt = memory.ticks + 1;
                break;
              }
              memory.nextAttack = memory.ticks + 8;
            } else {
              const slash = entities.createSpell(world, {
                [BELONGABLE]: { faction: entity[BELONGABLE]!.faction },
                [CASTABLE]: {
                  ...getEmptyCastable(world, entity),
                  ...getAbilityStats(
                    { skill: "slash", material: "iron" },
                    "wormTower"
                  ),
                },
                [ORIENTABLE]: {},
                [POSITION]: copy(entity[POSITION]),
                [RENDERABLE]: { generation: 0 },
                [SEQUENCABLE]: { states: {} },
                [SPRITE]: none,
              });
              createSequence<"slash", SlashSequence>(
                world,
                slash,
                "slash",
                "chargeSlash",
                {
                  tick: world.metadata.gameEntity[REFERENCE].tick,
                  material: "iron",
                  castable: world.getEntityId(slash),
                  exertables: [],
                }
              );
              play(world, entity, "slash");
              writing(memory);
              memory.nextAttack = memory.ticks + 2;
            }
            writing(memory);
            delete memory.queuedAttack;
            break;
          }
          if (memory.ticks < (memory.nextAttack || 0)) break;
          const nearby =
            !!localTarget &&
            getDistance(entity[POSITION], localTarget[POSITION], size, 1, false) <=
              1;
          if (artillery && !nearby) {
            setWarning(undefined);
            break;
          }
          const slash =
            nearby && (artillery || (memory.shotsSinceSlash || 0) >= 2);
          memory.queuedAttack = slash ? "slash" : "shot";
          memory.shotsSinceSlash = slash
            ? 0
            : (memory.shotsSinceSlash || 0) + 1;
          memory.shotsLeft = slash ? 0 : 3;
          memory.attackAt = memory.ticks + (slash ? 4 : 3);
          setWarning(slash ? rage2 : rage);
          break;
        } else if (pattern.name === "chest_boss") {
          const chaseTicks = 30;
          const healTicks = 45;
          const confusedTicks = 12;
          const slashTicks = 20;
          const castTicks = 25;
          const wavesTicks = 15;
          const wavesShots = 5;

          const heroEntity = heroForPattern();
          const heroId = heroEntity && world.getEntityId(heroEntity);
          const spellItem = world.getEntityByIdAndComponents(
            entity[INVENTORY]?.items.find(
              (item) =>
                world.assertByIdAndComponents(item, [ITEM])[ITEM].spell ===
                "wave"
            ),
            [ITEM]
          );
          let removeDrops = false;

          if (
            !entity[ACTIONABLE] ||
            !entity[TOOLTIP] ||
            !entity[STATS] ||
            !entity[BELONGABLE] ||
            !spellItem
          ) {
            writing(patterns).splice(patterns.indexOf(pattern), 1);
            break;
          } else if (
            pattern.memory.phase < 5 &&
            entity[STATS].hp / entity[STATS].maxHp <= 2 / 3
          ) {
            removeDrops = true;
            writing(pattern.memory).phase = 5;
            writing(entity[BEHAVIOUR]).patterns = [pattern];
          } else if (
            pattern.memory.phase < 7 &&
            entity[STATS].hp / entity[STATS].maxHp <= 1 / 3
          ) {
            removeDrops = true;
            writing(pattern.memory).phase = 7;
            writing(entity[BEHAVIOUR]).patterns = [pattern];
          }

          const waveTowers = world
            .getEntities([IDENTIFIABLE, SPRITE, POSITION, BEHAVIOUR])
            .filter((tower) => tower[IDENTIFIABLE].name === "chest_tower");
          const pendingPatterns = patterns.slice(-1)[0] !== pattern;
          const adjustedWavesTicks = (wavesTicks / 2) * (4 - waveTowers.length);

          if (pattern.memory.phase === 1) {
            writing(entity);
            entity[SPRITE] = spriteRef(chestBoss);
            writing(entity[BELONGABLE]).faction = "wild";
            writing(patterns).splice(patterns.indexOf(pattern), 1);

            // replace statues with towers
            world
              .getEntities([IDENTIFIABLE, SPRITE, POSITION])
              .filter(
                (statue) => statue[IDENTIFIABLE].name === "chest_tower_statue"
              )
              .forEach((statue) => {
                createCell(
                  world,
                  copy(statue[POSITION]),
                  "chest_tower",
                  "visible"
                );

                disposeEntity(world, statue);
              });
          } else if (pattern.memory.phase === 2 && !pendingPatterns) {
            removeDrops = true;

            // ensure spell is set to damage
            writing(spellItem[ITEM]).element = undefined;

            // let boss cast wave
            writing(entity[BEHAVIOUR]).patterns = [
              {
                name: "chest_boss",
                memory: {
                  phase: 3,
                  position: pattern.memory.position,
                },
              },
              {
                name: "dialog",
                memory: {
                  idle: rage,
                },
              },
              {
                name: "wait",
                memory: { ticks: 3 },
              },
              {
                name: "dialog",
                memory: {
                  idle: undefined,
                },
              },
              {
                name: "action",
                memory: { spell: true },
              },
              {
                name: "wait",
                memory: { ticks: 6 },
              },
            ];
          } else if (pattern.memory.phase === 3) {
            const pendingTowers = waveTowers.filter(
              (tower) => tower[SPRITE].id === waveTower.iron.default.id
            );

            if (!pattern.memory.chase && !pendingPatterns) {
              writing(pattern.memory).chase = generation;

              writing(patterns).push(
                {
                  name: "dialog",
                  memory: {
                    idle: rage,
                  },
                },
                {
                  name: "wait",
                  memory: {
                    ticks: 3,
                  },
                },
                {
                  name: "kill",
                  memory: {
                    target: heroId,
                  },
                }
              );
            } else if (
              pendingTowers.length > 0 &&
              pattern.memory.chase &&
              generation >
                pattern.memory.chase +
                  (chaseTicks / 3) * (3 - pendingTowers.length) -
                  3
            ) {
              const towerEntity =
                pendingTowers[random(0, pendingTowers.length - 1)];
              writing(towerEntity)[SPRITE] = spriteRef(waveTowerCharged);
              writing(towerEntity[BEHAVIOUR]).patterns = [
                {
                  name: "dialog",
                  memory: {
                    idle: rage,
                  },
                },
                {
                  name: "wait",
                  memory: { ticks: 3 },
                },
                {
                  name: "dialog",
                  memory: {
                    idle: undefined,
                  },
                },
                {
                  name: "action",
                  memory: { spell: true },
                },
              ];
            } else if (
              pattern.memory.chase &&
              generation > pattern.memory.chase + chaseTicks
            ) {
              writing(pattern.memory).chase = undefined;
              waveTowers.forEach((tower) => {
                writing(tower)[SPRITE] = spriteRef(waveTower.iron.default);
              });
              writing(entity[BEHAVIOUR]).patterns = [
                {
                  name: "chest_boss",
                  memory: {
                    phase: 4,
                    position: pattern.memory.position,
                  },
                },
                {
                  name: "invincible",
                  memory: {},
                },
                {
                  name: "dialog",
                  memory: {
                    idle: undefined,
                  },
                },
                {
                  name: "move",
                  memory: {
                    targetPosition: pattern.memory.position,
                  },
                },
              ];
            }
          } else if (pattern.memory.phase === 4) {
            if (!pattern.memory.warned && !pendingPatterns) {
              writing(pattern.memory).warned = generation;
              writing(patterns).push(
                {
                  name: "wait",
                  memory: { ticks: 3 },
                },
                {
                  name: "dialog",
                  memory: {
                    idle: rage,
                  },
                },
                {
                  name: "wait",
                  memory: { ticks: 3 },
                },
                {
                  name: "dialog",
                  memory: {
                    idle: undefined,
                  },
                }
              );
            } else if (
              generation > pattern.memory.warned + 6 &&
              !pattern.memory.spawned
            ) {
              writing(pattern.memory).spawned = generation;
              writing(pattern.memory).healed = 0;
              // spawn 6 mobs around
              for (let i = 0; i < 6; i += 1) {
                createCell(
                  world,
                  add(entity[POSITION], {
                    x: (i % 3 === 1 ? 2 : 1) * (i < 3 ? 1 : -1),
                    y: ((i % 3) - 1) * (i < 3 ? 1 : -1),
                  }),
                  "chest_mob",
                  "visible"
                );
              }
            } else if (
              pattern.memory.spawned &&
              generation >
                pattern.memory.spawned + (pattern.memory.healed + 1) * healTicks
            ) {
              writing(pattern.memory).healed += 1;

              // ensure spell is set to healing
              writing(spellItem[ITEM]).element = "earth";

              writing(patterns).push({
                name: "action",
                memory: { spell: true },
              });
            }

            const chestMobs = world
              .getEntities([IDENTIFIABLE])
              .filter((entity) => entity[IDENTIFIABLE].name === "chest_mob");

            if (pattern.memory.spawned && chestMobs.length === 0) {
              writing(pattern.memory).warned = undefined;
              writing(pattern.memory).spawned = undefined;

              writing(entity[BEHAVIOUR]).patterns = [
                {
                  name: "chest_boss",
                  memory: {
                    phase: 2,
                    position: pattern.memory.position,
                  },
                },
                {
                  name: "vulnerable",
                  memory: {},
                },
                {
                  name: "dialog",
                  memory: {
                    idle: confused,
                  },
                },
                {
                  name: "wait",
                  memory: { ticks: confusedTicks },
                },
                {
                  name: "dialog",
                  memory: {
                    idle: undefined,
                  },
                },
              ];
            }
          } else if (pattern.memory.phase === 5 && !pendingPatterns) {
            writing(entity[BEHAVIOUR]).patterns = [
              {
                name: "chest_boss",
                memory: {
                  phase: 6,
                  position: pattern.memory.position,
                },
              },
              {
                name: "invincible",
                memory: {},
              },
              {
                name: "dialog",
                memory: {
                  idle: undefined,
                  override: "visible",
                  dialogs: [createShout(choice("Burn!", "Fire!"))],
                  enemy: true,
                },
              },
              {
                name: "move",
                memory: {
                  targetPosition: pattern.memory.position,
                },
              },
              {
                name: "wait",
                memory: {
                  ticks: 9,
                },
              },
              {
                name: "dialog",
                memory: {
                  override: undefined,
                  dialogs: [],
                },
              },
            ];

            waveTowers.forEach((tower) => {
              // set element to fire
              const towerItem = world.assertByIdAndComponents(
                tower[INVENTORY]?.items.find(
                  (item) =>
                    world.assertByIdAndComponents(item, [ITEM])[ITEM].spell ===
                    "wave"
                ),
                [ITEM]
              );
              writing(towerItem[ITEM]).element = "fire";
              writing(tower)[SPRITE] = spriteRef(waveTower.iron.fire);

              // cast fire waves
              writing(tower[BEHAVIOUR]).patterns = [
                {
                  name: "dialog",
                  memory: {
                    idle: rage,
                  },
                },
                {
                  name: "wait",
                  memory: { ticks: 3 },
                },
                {
                  name: "dialog",
                  memory: {
                    idle: undefined,
                  },
                },
                {
                  name: "action",
                  memory: { spell: true },
                },
              ];
            });
          } else if (pattern.memory.phase === 6) {
            if (!pattern.memory.slashed && !pendingPatterns) {
              writing(pattern.memory).slashed = generation;
              writing(pattern.memory).casted = generation;
              writing(patterns).push(
                {
                  name: "vulnerable",
                  memory: {},
                },
                {
                  name: "dialog",
                  memory: {
                    idle: rage,
                  },
                },
                {
                  name: "wait",
                  memory: { ticks: 3 },
                },
                {
                  name: "dialog",
                  memory: {
                    idle: undefined,
                  },
                },
                {
                  name: "kill",
                  memory: {
                    target: heroId,
                  },
                }
              );
            } else if (
              pattern.memory.slashed &&
              generation > pattern.memory.slashed + slashTicks
            ) {
              writing(pattern.memory).slashed = generation;

              writing(patterns).splice(
                1,
                0,
                {
                  name: "dialog",
                  memory: {
                    idle: rage,
                  },
                },
                {
                  name: "wait",
                  memory: { ticks: 2 },
                },
                {
                  name: "dialog",
                  memory: {
                    idle: undefined,
                  },
                },
                {
                  name: "action",
                  memory: { skill: true },
                },
                {
                  name: "wait",
                  memory: { ticks: 6 },
                },
                {
                  name: "dialog",
                  memory: {
                    idle: rage,
                  },
                },
                {
                  name: "wait",
                  memory: { ticks: 2 },
                },
                {
                  name: "dialog",
                  memory: {
                    idle: undefined,
                  },
                }
              );
            } else if (
              pattern.memory.casted &&
              generation > pattern.memory.casted + castTicks
            ) {
              writing(pattern.memory).casted = generation;

              const towerEntity = choice(...waveTowers);
              if (towerEntity) {
                writing(towerEntity[BEHAVIOUR]).patterns = [
                  {
                    name: "dialog",
                    memory: {
                      idle: rage,
                    },
                  },
                  {
                    name: "wait",
                    memory: { ticks: 3 },
                  },
                  {
                    name: "dialog",
                    memory: {
                      idle: undefined,
                    },
                  },
                  {
                    name: "action",
                    memory: { spell: true },
                  },
                ];
              }
            }
          } else if (pattern.memory.phase === 7 && !pendingPatterns) {
            writing(entity[BEHAVIOUR]).patterns = [
              {
                name: "chest_boss",
                memory: {
                  phase: 8,
                  position: pattern.memory.position,
                },
              },
              {
                name: "invincible",
                memory: {},
              },
              {
                name: "dialog",
                memory: {
                  idle: undefined,
                  override: "visible",
                  dialogs: [createShout(choice("Freeze!", "Ice!"))],
                  enemy: true,
                },
              },
              {
                name: "move",
                memory: {
                  targetPosition: add(pattern.memory.position, { x: 0, y: 2 }),
                },
              },
              {
                name: "wait",
                memory: {
                  ticks: 9,
                },
              },
              {
                name: "dialog",
                memory: {
                  override: undefined,
                  dialogs: [],
                },
              },
              {
                name: "vulnerable",
                memory: {},
              },
            ];

            [...waveTowers, entity].forEach((caster) => {
              // set element to water
              const casterItem = world.assertByIdAndComponents(
                caster[INVENTORY]?.items.find(
                  (item) =>
                    world.assertByIdAndComponents(item, [ITEM])[ITEM].spell ===
                    "wave"
                ),
                [ITEM]
              );
              writing(casterItem[ITEM]).element = "water";
              if (caster !== entity) {
                writing(caster)[SPRITE] = spriteRef(waveTower.iron.water);
              }

              // cast water waves
              writing(caster[BEHAVIOUR].patterns).push(
                {
                  name: "dialog",
                  memory: {
                    idle: rage,
                  },
                },
                {
                  name: "wait",
                  memory: { ticks: 3 },
                },
                {
                  name: "dialog",
                  memory: {
                    idle: undefined,
                  },
                },
                {
                  name: "action",
                  memory: { spell: true },
                }
              );
            });
          } else if (
            pattern.memory.phase === 8 &&
            (!pendingPatterns || pattern.memory.waves)
          ) {
            if (!pattern.memory.waves) {
              world.removeComponentFromEntity(
                entity as TypedEntity<"COLLIDABLE">,
                COLLIDABLE
              );
              writing(pattern.memory).waves = generation;
              writing(pattern.memory).cells = [];
            } else if (
              pattern.memory.waves &&
              generation > pattern.memory.waves + adjustedWavesTicks
            ) {
              writing(pattern.memory).waves = generation;

              const towerEntity = choice(
                ...waveTowers,
                entity as TypedEntity<"BEHAVIOUR">
              );
              writing(towerEntity[BEHAVIOUR].patterns).push(
                {
                  name: "dialog",
                  memory: {
                    idle: rage,
                  },
                },
                {
                  name: "wait",
                  memory: { ticks: 3 },
                },
                {
                  name: "dialog",
                  memory: {
                    idle: undefined,
                  },
                },
                {
                  name: "action",
                  memory: { spell: true },
                }
              );
            }

            if (generation % 2 === 0) {
              for (let i = 0; i < wavesShots; i += 1) {
                if (pattern.memory.cells.length === 0) {
                  writing(pattern.memory).cells = shuffle(range(-10, 10));
                }
                const cellOffset = writing(pattern.memory.cells).pop();
                const position = add(entity[POSITION], {
                  x: cellOffset,
                  y: -4,
                });
                shootArrow(
                  world,
                  entity,
                  {},
                  {
                    [ORIENTABLE]: { facing: "down" },
                    [POSITION]: position,
                  }
                );
              }
            }
          }

          if (removeDrops) {
            // remove any pending mob drops
            world
              .getEntities([IDENTIFIABLE, ITEM])
              .filter((drop) => drop[IDENTIFIABLE].name === "chest_mob:drop")
              .forEach((item) => {
                const carrierEntity = world.assertById(item[ITEM].carrier);
                disposeEntity(world, carrierEntity);
              });
          }
        } else {
          console.error(Date.now(), "Unhandled pattern", pattern);
          writing(patterns).splice(patterns.indexOf(pattern), 1);
        }
      }

      const steps = entity[MOVABLE].orientations;
      if (steps.length && entity[NPC]?.type.startsWith("bandit")) {
        const safe = (direction: Orientation) =>
          !getBurning(
            world,
            add(entity[POSITION], orientationPoints[direction])
          );
        if (steps.length === 1 && !safe(steps[0])) {
          const turn = steps[0];
          writing(entity[MOVABLE]).orientations = [
            rotateOrientation(turn, 1),
            rotateOrientation(turn, -1),
          ].filter(
            (direction) =>
              safe(direction) &&
              isPathable(
                world,
                add(entity[POSITION], orientationPoints[direction])
              )
          );
        } else {
          writing(entity[MOVABLE]).orientations = steps.filter(safe);
        }
      }
    }
  };

  return { onUpdate };
}
