import { writing } from "../changes";
import { getClosestPlayer } from "../players";
import { getIdentifierAndComponents } from "../utils";
import { boardPet } from "./vessel";
import { isUnlockable } from "./action";
import { unlockDoor } from "./trigger";
import { getPrecipitation } from "./water";
import { AFFECTABLE } from "../components/affectable";
import { PLAYER } from "../components/player";
import { getItemSprite } from "../../game/assets/utils";
import { blocked, heart } from "../../game/assets/sprites";
import { createText, sleep1, sleep2 } from "../../game/assets/ui";
import { BEHAVIOUR } from "../components/behaviour";
import {
  findPath,
  invertOrientation,
  relativeOrientations,
  rotateOrientation,
} from "../../game/math/path";
import { combine, getDistance, signedDistance } from "../../game/math/std";
import { choice, random } from "../decisions";
import { BUMPABLE } from "../components/bumpable";
import { traceCircularVisiblity } from "../../game/math/tracing";
import { FRAGMENT } from "../components/fragment";
import { HARVESTABLE } from "../components/harvestable";
import { LAYER } from "../components/layer";
import { LEVEL } from "../components/level";
import { LOCKABLE } from "../components/lockable";
import { MOVABLE } from "../components/movable";
import { NPC } from "../components/npc";
import {
  ORIENTABLE,
  Orientation,
  orientationPoints,
  orientations,
} from "../components/orientable";
import { REFERENCE } from "../components/reference";
import { createSprite } from "../../renderers/interface/segments";
import { maxWorldRows, minWorldColumns } from "../../renderers/interface/dimensions";
import { showStatGain } from "./magic";
import { Position, POSITION } from "../components/position";
import { SOUL } from "../components/soul";
import { SPAWNABLE } from "../components/spawnable";
import { SPRITE, Sprite } from "../components/sprite";
import { STATS } from "../components/stats";
import { TAMEABLE } from "../components/tameable";
import { TOOLTIP } from "../components/tooltip";
import { World } from "../ecs";
import { TypedEntity } from "../entities";
import { bumpEntity } from "../motion";
import { calculateHealing, isDead, isEnemy, isFightable, isFriendlyFire, isNeutral } from "./damage";
import { getEnterable, getFragment } from "./enter";
import { getHarvestable, getRefillElement } from "./harvest";
import { isImmersible, isSubmerged, nearestShallows } from "./immersion";
import { getBurning } from "./burn";
import { getFrozen } from "./freeze";
import { getExertables, isAffectable } from "./magic";
import { CASTABLE } from "../components/castable";
import { SEQUENCABLE } from "../components/sequencable";
import { getCellEntities, moveEntity } from "./map";
import { isFlyable, isPathable, isWalkable } from "./movement";
import { ensurePetWeapon, petRespawnOffset, petSkillSprite, setPetDialog } from "./petCare";
import { runPetForaging, shootPetDisc, startPetAura, providePetSupplies } from "./petSkills";
import { rerenderEntity } from "./renderer";
import { getEntityVision, getSightCells } from "./visibility";

type Pet = TypedEntity<
  "BEHAVIOUR" | "TAMEABLE" | "POSITION" | "MOVABLE" | "STATS" | "TOOLTIP" | "INVENTORY"
>;
type Memory = {
  portal?: Position;
  target?: number;
  opponent?: number;
  attacker?: number;
  hp?: number;
  fleeUntil?: number;
  heal?: number;
  landing?: boolean;
  boarding?: number;
  waitingAshore?: boolean;
  door?: Position;
  structure?: number;
  position?: Position;
  neighbors?: string[];
  idle?: number;
  sleeping?: number;
  nextRecovery?: number;
  circle?: number;
  refuseUntil?: number;
  playSince?: number;
  asks?: number;
  stubbornUntil?: number;
  nextSpeech?: number;
  requested?: number;
  walkSpots?: Position[];
  nextWalk?: number;
};

const plantResources = new Set([
  "plant",
  "tree",
  "glacier_tree",
  "birch",
  "oak",
  "palm",
  "grass",
  "bush",
  "flower",
  "berry",
  "sapling",
  "hedge",
]);

export function petTargets(
  world: World, pet: TypedEntity<"POSITION" | "TAMEABLE">,
  hero: TypedEntity<"POSITION"> | undefined, memory: Memory
) {
  const size = world.metadata.gameEntity[LEVEL].size;
  const tame = pet[TAMEABLE];
  const position = pet[POSITION];
  const distance = (a: Position, b: Position) => getDistance(a, b, size, 1, false);
  const vision = getEntityVision(world, pet).visibility;
  const visible = traceCircularVisiblity(world, position, vision);
  const inSight = visible.flatMap((cell) => getCellEntities(world, cell));
  const enemies = inSight
    .filter(
      (unit) =>
        unit[NPC] &&
        unit !== pet &&
        isEnemy(world, unit) &&
        !isNeutral(world, unit) &&
        unit[LAYER]?.structure === pet[LAYER]?.structure &&
        isFightable(world, unit)
    )
    .sort(
      (a, b) =>
        distance(position, a[POSITION]) - distance(position, b[POSITION])
    );
  const nearest = enemies[0];
  const canFocus = (unit: TypedEntity<"POSITION">) =>
    isAffectable(world, unit) && (!hero || distance(hero[POSITION], unit[POSITION]) <= 5);
  const fairy = enemies.find(unit => unit[NPC]?.type === "fairy" && canFocus(unit));
  const disc = tame.skills.includes("disc");
  let target = fairy;
  if (hero && (tame.skills.includes("attack") || disc)) {
    const opponent = (id?: number) => {
      const unit = world.getEntityByIdAndComponents(id, [POSITION]);
      return unit && canFocus(unit) && unit[LAYER]?.structure === pet[LAYER]?.structure &&
        isFightable(world, unit) && !isFriendlyFire(world, hero, unit) &&
        (disc || inSight.includes(unit) || getSightCells(hero).some(({ x, y }) =>
          x === unit[POSITION].x && y === unit[POSITION].y))
        ? unit : undefined;
    };
    target = opponent(memory.opponent) ?? opponent(memory.target) ?? fairy ??
      (tame.attributes.aggression === true ? enemies.find(canFocus) : undefined);
  }
  const retreatAt = tame.attributes.survival === true
    ? 0
    : tame.attributes.survival === false
    ? 0.5
    : 0.25;
  return { target, nearest, fairy, canFocus, inSight, visible, disc, retreatAt };
}

export function updatePet(
  world: World,
  pet: Pet,
  memory: Memory,
  tick: number
) {
  const tame = pet[TAMEABLE];
  if (!tame.ghost && tame.skills.includes("aura")) startPetAura(world, pet);
  const hero = world.getEntityByIdAndComponents(tame.owner, [POSITION, STATS]);
  const position = pet[POSITION];
  const { walkable, size } = world.metadata.gameEntity[LEVEL];
  const around = (point: Position, side: Orientation, steps = 1) => {
    const delta = orientationPoints[side];
    return combine(size, point, { x: delta.x * steps, y: delta.y * steps });
  };
  const distance = (a: Position, b: Position) =>
    getDistance(a, b, size, 1, false);
  const stats = pet[STATS];
  const near = orientations.map((side) => around(position, side));
  const waterShy = tame.attributes.water === false;
  const inside = hero?.[LAYER]?.structure;
  const rain = inside && getIdentifierAndComponents(world, "storm", ["SEQUENCABLE"])?.SEQUENCABLE.states.weather?.args;
  const shelter = hero && rain && rain.type === "rain" && getPrecipitation(world, rain, hero[POSITION]) > 0;
  const allowedLayer = (p: Position) => {
    const interior = getEnterable(world, p);
    if (!interior) return true;
    const structure = interior[FRAGMENT]?.structure;
    // A standalone room frame does not belong to a building.
    return !structure || structure === pet[LAYER]?.structure || (!!shelter && structure === inside);
  };
  const dry = (p: Position) => getRefillElement(world, p) !== "water";
  const harmful = (spell: TypedEntity<"CASTABLE">) => {
    const { melee, magic, true: damage, burn, freeze, knock } = spell[CASTABLE];
    return (melee || magic || damage || burn || freeze || knock) && !isFriendlyFire(world, spell, pet);
  };
  // A beam or wave can reach the next step before its effect cells appear.
  const incoming = tame.ghost ? [] : world.getEntities([CASTABLE, SEQUENCABLE, POSITION]).filter(spell => {
    const cast = spell[SEQUENCABLE].states.spell;
    return (cast?.name === "castWave1" || cast?.name === "castBeam1") &&
      distance(position, spell[POSITION]) <= cast.args.range + 1 && harmful(spell);
  });
  const predicted = (p: Position) => incoming.reduce((risk, spell) => {
    const cast = spell[SEQUENCABLE].states.spell!;
    const dx = signedDistance(spell[POSITION].x, p.x, size);
    const dy = signedDistance(spell[POSITION].y, p.y, size);
    if (cast.name === "castBeam1") {
      const direction = orientationPoints[spell[ORIENTABLE]?.facing ?? "up"];
      const ahead = dx * direction.x + dy * direction.y;
      return risk + Number(dx * direction.y === dy * direction.x && ahead > 0 && ahead <= cast.args.range);
    }
    // Wave corners extend one cell beyond the diamond's sides.
    const radius = Math.abs(dx) + Math.abs(dy) - Number(!!dx && !!dy);
    return risk + Math.max(0, cast.args.range - radius);
  }, 0);
  const exposure = (p: Position) => {
    if (tame.ghost) return 0;
    const active = getExertables(world, p).some(cell => {
      const spell = world.getEntityByIdAndComponents(cell.EXERTABLE.castable, [CASTABLE]);
      return spell && harmful(spell);
    });
    return Number(active) + predicted(p);
  };
  const riskHere = exposure(position);
  const safe = (p: Position) => !getBurning(world, p) && allowedLayer(p) && exposure(p) <= riskHere;
  const canTraverse = (p: Position, walkable: boolean) =>
    tame.ghost ? isFlyable(world, p) : walkable;
  const canStep = (p: Position) => safe(p) && canTraverse(p, isPathable(world, p));
  const stepsBetween = (a: Position, b: Position) =>
    Math.abs(signedDistance(a.x, b.x, size)) + Math.abs(signedDistance(a.y, b.y, size));
  const wake = () => {
    if (memory.sleeping === undefined) return;
    writing(memory);
    delete memory.sleeping;
    delete memory.nextRecovery;
    memory.idle = 0;
    if (pet[TOOLTIP].idle?.id === sleep1.id || pet[TOOLTIP].idle?.id === sleep2.id)
      setPetDialog(world, pet);
  };
  const steer = (direction: Orientation) => {
    wake();
    writing(pet[MOVABLE]).orientations = [direction];
  };
  const moveTo = (target: Position, following = false, mustReach = false, stopAt = 0) => {
    if (distance(position, target) === 0) return false;
    const directions = relativeOrientations(world, position, target, 1);
    const direct = directions.find((side) => {
      const next = around(position, side);
      return (
        distance(next, target) === 0 &&
        safe(next) &&
        (!waterShy || dry(next) || following) &&
        (!following || canStep(next))
      );
    });
    const path = direct ? [target] : findPath(
      walkable,
      position,
      target,
      true,
      mustReach,
      undefined,
      (x, y, terrain) => {
        const p = { x, y };
        if (!canTraverse(p, !!terrain) || !safe(p)) return 0;
        if (tame.ghost && hero && !distance(p, hero[POSITION])) return 0;
        if (!tame.ghost && waterShy && !dry(p))
          return following ? size * size : 0;
        return 1;
      }
    );
    const end = path[path.length - 1];
    if (end && distance(end, target) === 0 && path.length <= stopAt) return false;
    const next = path[0];
    if (
      next &&
      (canStep(next) ||
        (!following && distance(next, target) === 0 && safe(next)))
    ) {
      const heading = direct ?? relativeOrientations(world, position, next, 1)[0];
      let side = heading;
      if (!pet[MOVABLE].flying && !pet[MOVABLE].momentum && getFrozen(world, next).length &&
        isWalkable(world, next)) {
        // Movement keeps its heading until the first clear tile or obstacle.
        const landing = (direction: Orientation) => {
          let end = around(position, direction);
          for (let i = 1; i < size && getFrozen(world, end).length; i++) {
            const step = around(end, direction);
            if (step.x === position.x && step.y === position.y) return;
            if (!isWalkable(world, step)) break;
            if (!safe(step) || (waterShy && !following && !dry(step))) return;
            end = step;
          }
          return end;
        };
        const end = landing(side);
        if (!end || !path.some(p => p.x === end.x && p.y === end.y)) {
          const here = stepsBetween(position, target);
          let best = end ? stepsBetween(end, target) : Infinity;
          for (const other of orientations) {
            const step = around(position, other);
            if (other === heading || !canStep(step) || (waterShy && !following && !dry(step))) continue;
            const alternative = landing(other);
            const gap = alternative ? stepsBetween(alternative, target) : Infinity;
            if (gap < best) {
              best = gap;
              side = other;
            }
          }
          if (best >= here) return false;
        }
      }
      steer(side);
      return true;
    }
    return false;
  };
  if (tame.ghost && !hero) {
    const soul = world.getEntityByIdAndComponents(tame.owner, [SOUL, POSITION, SPAWNABLE]);
    if (soul) {
      const offset = petRespawnOffset(size, soul[POSITION], soul[SPAWNABLE].position);
      if (offset.x || offset.y) moveTo(combine(size, soul[POSITION], offset), true);
      return;
    }
  }
  if (memory.portal) {
    if (!distance(position, memory.portal)) {
      const exit = near.find(canStep);
      if (exit) moveTo(exit, true);
      return;
    }
    writing(memory);
    delete memory.portal;
  }
  const preference = Number(!!tame.ghost) + (tame.attributes.distance === true
    ? 2
    : tame.attributes.distance === false
    ? 4
    : 3);
  const follow = (target?: Position) => {
    if (!hero || (!target && stepsBetween(position, hero[POSITION]) <= preference &&
      getSightCells(hero).some(p => p.x === position.x && p.y === position.y))) return;
    const destination = target ?? hero[POSITION];
    const stopAt = target ? 0 : preference;
    const room = pet[LAYER]?.structure;
    const destinationRoom = target ? getFragment(world, target)?.[FRAGMENT].structure : inside;
    const leavingRoom = !!room && room !== destinationRoom;
    if (moveTo(destination, true, leavingRoom, stopAt) || !leavingRoom) return;
    const exit = world.getEntities([LOCKABLE, POSITION]).find(door =>
      door[LOCKABLE].material === "wood" && isUnlockable(world, door) &&
      getFragment(world, door[POSITION])?.[FRAGMENT].structure === room
    );
    if (!exit) {
      moveTo(destination, true, false, stopAt);
      return;
    }
    if (stepsBetween(position, exit[POSITION]) === 1) unlockDoor(world, pet, exit);
    else moveTo(exit[POSITION], true, true);
  };
  const openStep = (side: Orientation) => {
    const next = around(position, side);
    return safe(next) && (tame.ghost ? isFlyable(world, next) : isWalkable(world, next)) &&
      (!waterShy || dry(next));
  };
  const sidestepOwner = () => {
    if (!hero) return false;
    const crossing = pet[MOVABLE].pendingOrientation;
    if (crossing) {
      delete writing(pet[MOVABLE]).pendingOrientation;
      if (openStep(crossing)) {
        steer(crossing);
        return true;
      }
    }
    if (distance(position, hero[POSITION]) !== 0) return false;
    const heading = crossing ? invertOrientation(crossing) : hero[ORIENTABLE]?.facing ?? "down";
    const step = [1, -1, 2, 0].map(turn => rotateOrientation(heading, turn)).find(openStep);
    if (step) steer(step);
    return !!step;
  };
  const rest = (showIdle: boolean) => {
    if (memory.sleeping === undefined) {
      writing(memory);
      memory.sleeping = tick;
      memory.nextRecovery = tick + 3;
    }
    const idle = (tick - memory.sleeping) % 2 ? sleep2 : sleep1;
    if (showIdle && pet[TOOLTIP].idle !== idle) {
      writing(pet[TOOLTIP]).idle = idle;
      writing(pet[TOOLTIP]).override = "idle";
      writing(pet[TOOLTIP]).changed = true;
    }
    if (tick >= (memory.nextRecovery ?? tick + 3)) {
      writing(memory);
      memory.nextRecovery = tick + 3;
      if (stats.hp < stats.maxHp) {
        const { hp, healing } = calculateHealing(stats, 4);
        writing(stats);
        stats.hp = hp;
        showStatGain(world, pet, "hp", healing);
        rerenderEntity(world, pet);
      }
    }
  };
  if (tame.expressionUntil !== undefined && tick >= tame.expressionUntil)
    setPetDialog(world, pet);

  const neighbors = near.flatMap(p => getCellEntities(world, p)
    .filter(unit => unit[MOVABLE] && (unit[NPC] || unit[PLAYER]))
    .map(unit => `${world.getEntityId(unit)}@${p.x},${p.y}`));
  const stirred = neighbors.some(key => !memory.neighbors?.includes(key));
  const moved = memory.position && distance(position, memory.position) > 0;
  writing(memory);
  memory.position = { ...position };
  memory.neighbors = neighbors;
  memory.idle = moved || stirred ? 0 : (memory.idle ?? 0) + 1;
  if (memory.sleeping !== undefined && !memory.waitingAshore && !tame.ghost) {
    if (!stirred && (!hero || distance(position, hero[POSITION]) < 10)) {
      rest(tame.expressionUntil === undefined);
      return;
    }
    wake();
  }

  const mount = hero?.[PLAYER]?.mount;
  const boat = world.getEntityByIdAndComponents(mount, ["MOUNTABLE", POSITION]);
  if (memory.waitingAshore && hero && (!boat ||
    stepsBetween(position, boat[POSITION]) <= 1)) {
    writing(memory);
    delete memory.waitingAshore;
    wake();
    setPetDialog(world, pet);
  }
  // A thaw can strand a walker offshore. Use the same escape direction as movement.
  if (!tame.ghost && isSubmerged(world, position) && !memory.boarding) {
    const edge = nearestShallows(world, position);
    const heading = edge && relativeOrientations(world, position, edge, 1)[0];
    if (heading) steer(heading);
    return;
  }
  if (!tame.ghost && (pet[AFFECTABLE]?.burn ?? 0) > 0 && !isImmersible(world, position)) {
    const water = traceCircularVisiblity(world, position, 3)
      .filter(p => isImmersible(world, p) && canStep(p))
      .sort((a, b) => stepsBetween(position, a) - stepsBetween(position, b));
    if (water.some(p => moveTo(p, true, true))) return;
  }
  if (boat?.MOUNTABLE.medium === "water" && !memory.waitingAshore) {
    const berth = boat[POSITION];
    const gap = distance(position, berth);
    if (!gap || memory.boarding === mount) {
      wake();
      boardPet(world, pet);
      return;
    }
    if (gap >= 5 && (boat[MOVABLE]?.orientations.length ||
      (boat.MOUNTABLE.boardedAt && distance(berth, boat.MOUNTABLE.boardedAt)))) {
      writing(memory);
      memory.waitingAshore = true;
      wake();
      setPetDialog(world, pet, ":(", 8);
    } else {
      if (stepsBetween(position, berth) === 1 && !isSubmerged(world, berth) && safe(berth)) {
        // The owner and the boat occupy this last step. Keep the pet visible during it.
        wake();
        moveEntity(world, pet, berth);
        writing(memory);
        memory.boarding = mount;
      } else {
        moveTo(berth, true);
      }
      return;
    }
  }
  delete memory.boarding;
  if (memory.waitingAshore) {
    if (isImmersible(world, position)) {
      // Search only connected shallows, stopping at the nearest reachable dry cell.
      const visited = new Set([position.x * size + position.y]);
      const water: { point: Position; first?: Orientation }[] = [{ point: position }];
      for (const { point, first } of water) {
        for (const side of orientations) {
          const next = around(point, side);
          const key = next.x * size + next.y;
          if (visited.has(key) || !canStep(next)) continue;
          const direction = first ?? side;
          if (!isImmersible(world, next)) {
            steer(direction);
            return;
          }
          visited.add(key);
          writing(water).push({ point: next, first: direction });
        }
      }
    } else {
      rest(tame.expressionUntil === undefined);
    }
    return;
  }
  if (hero && memory.landing) {
    if (isImmersible(world, position)) {
      const shore = [hero[POSITION], ...orientations.map(side => around(hero[POSITION], side))]
        .filter(p => !isImmersible(world, p) && canStep(p))
        .sort((a, b) => distance(position, a) - distance(position, b));
      if (shore.some(p => moveTo(p, true, true))) return;
    } else {
      writing(memory);
      delete memory.landing;
    }
  }
  const beside = (point: Position) => distance(position, point) <= 1;
  const observer = hero ?? getClosestPlayer(world, position, [], beside)
    ?? getClosestPlayer(world, position, []);
  const besideHero = observer && beside(observer[POSITION]);
  if ((tame.owner === undefined || tame.ghost) && tame.expressionUntil === undefined) {
    if (!besideHero) {
      writing(memory);
      delete memory.requested;
      delete memory.nextSpeech;
      setPetDialog(world, pet);
    } else if (tame.ghost) {
      if (memory.requested === undefined || tick >= (memory.nextSpeech ?? 0)) {
        setPetDialog(world, pet, tame.favourites.map(({ item }) => getItemSprite(item)), 9);
        writing(memory);
        memory.requested = 0;
        memory.nextSpeech = tick + random(12, 16);
      }
    } else {
      const favourite = tame.favourites[0];
      const remaining = Math.ceil((stats.maxXp - stats.xp) / favourite.xp);
      if (memory.requested !== remaining || !pet[TOOLTIP].dialogs.length) {
        setPetDialog(world, pet, [
          ...createText(String(remaining)),
          getItemSprite(favourite.item),
        ]);
        writing(pet[TOOLTIP]).override = "visible";
        writing(memory);
        memory.requested = remaining;
      }
    }
  }
  const showingExpression = tame.expressionUntil !== undefined ||
    (tame.owner === undefined && besideHero);
  const waitOutside = () => {
    const structure = hero?.[LAYER]?.structure;
    if (structure) {
      if (shelter) {
        if (pet[LAYER]?.structure !== structure) {
          follow(hero[POSITION]);
          return true;
        }
        return false;
      }
      if (structure !== memory.structure) {
        writing(memory);
        memory.structure = structure;
        memory.door = world
          .getEntities([LOCKABLE, POSITION])
          .find(
            (door) =>
              getFragment(world, door[POSITION])?.[FRAGMENT].structure ===
              structure
          )?.[POSITION];
      }
      if (memory.door) {
        const door = memory.door;
        const waiting = [-1, 1]
          .map((x) => combine(size, door, { x, y: 1 }))
          .concat(orientations.map((side) => around(door, side)))
          .filter(
            (p) => !getEnterable(world, p) && (canStep(p) || !distance(p, position))
          )[0];
        if (waiting) follow(waiting);
      }
      return true;
    }
    writing(memory);
    memory.structure = undefined;
    return false;
  };
  const offscreen = hero && (
    Math.abs(signedDistance(position.x, hero[POSITION].x, size)) > Math.floor(minWorldColumns / 2) ||
    Math.abs(signedDistance(position.y, hero[POSITION].y, size)) > Math.floor(maxWorldRows / 2)
  );
  if (offscreen && tick >= (memory.stubbornUntil ?? 0) && tick >= (memory.refuseUntil ?? 0)) {
    wake();
    writing(memory);
    memory.idle = 0;
    memory.circle = undefined;
    if (!showingExpression) setPetDialog(world, pet);
    if (!waitOutside()) follow();
    return;
  }
  if (tame.ghost) {
    if (sidestepOwner()) return;
    if (observer && runPetForaging(world, pet, observer, moveTo, "resting")) return;
    if (!waitOutside()) follow();
    return;
  }

  const needsHealing = hero && tame.healingHits && hero[STATS].hp < hero[STATS].maxHp;
  const farFromOwner = hero && (!inside || shelter) &&
    stepsBetween(position, hero[POSITION]) > preference + 2;
  const napAfter =
    (tame.attributes.movement === false ? 12 : 36) *
    (tame.attributes.moody === false ? 2 : 1);
  const { target, nearest, fairy, canFocus, inSight, visible, disc, retreatAt } = petTargets(world, pet, hero, memory);
  if (hero && (tame.skills.includes("attack") || disc)) delete memory.opponent;
  memory.target = target && world.getEntityId(target);
  const hit = stats.hp < (memory.hp ?? stats.hp);
  memory.hp = stats.hp;
  if (stats.hp >= stats.maxHp) delete memory.attacker;
  const attacker = world.getEntityByIdAndComponents(memory.attacker, [POSITION]);
  if (tame.owner !== undefined) delete memory.attacker;
  const threat = attacker ?? target ?? nearest;
  const burning = !!getBurning(world, position);
  const dodge = riskHere || burning || hit;
  const danger =
    dodge || attacker || target || (nearest && distance(position, nearest[POSITION]) <= 3);
  if (memory.asks && ((!tame.thirsty && memory.playSince === undefined) ||
    (memory.stubbornUntil !== undefined && tick >= memory.stubbornUntil))) {
    writing(memory);
    delete memory.playSince;
    delete memory.asks;
    delete memory.stubbornUntil;
    writing(tame);
    tame.thirsty = false;
    memory.idle = 0;
    memory.nextSpeech = tick + random(15, 45);
  } else if (hero && !danger && memory.stubbornUntil !== undefined) {
    // An offering within reach can end the wait without the pet moving.
    runPetForaging(world, pet, hero, () => false, "resting");
    return;
  }
  if (target && disc) shootPetDisc(world, pet, target);
  const supporting = !dodge && hero && inside === pet[LAYER]?.structure && !isDead(world, hero) &&
    (!danger || stats.hp > stats.maxHp * retreatAt) &&
    ((needsHealing && moveTo(hero[POSITION])) || providePetSupplies(world, pet, hero, moveTo));
  if (supporting) return;
  if (!farFromOwner && !danger && !needsHealing && !memory.asks && memory.idle >= napAfter) {
    rest(!showingExpression);
    return;
  }
  if (sidestepOwner()) return;
  if (dodge) {
    const avoid = (p: Position) => attacker && hit ? getDistance(p, attacker[POSITION], size, 1) : 0;
    const safer = [position, ...orientations.filter(openStep).map(side => around(position, side))]
      .sort((a, b) => exposure(a) - exposure(b) || avoid(b) - avoid(a) ||
        (burning || hit ? Number(a === position) - Number(b === position) : 0))[0];
    if (safer !== position && moveTo(safer)) return;
  }
  if (!dodge && danger && hero && !isDead(world, hero) && inside === pet[LAYER]?.structure) {
    const sight = stats.hp <= stats.maxHp * retreatAt ? [position, ...near] : getSightCells(hero);
    if (runPetForaging(world, pet, hero, moveTo, "combat", sight)) return;
  }
  // Attack pets wait for the first world turn to engage. Give the owner
  // that same window to name an opponent before retreating at level entry.
  if (tick < 0 && hero && nearest && !target && !attacker && tame.skills.includes("attack")) return;
  if (threat && threat !== fairy && (!target || stats.hp <= stats.maxHp * retreatAt)) {
    if (distance(position, threat[POSITION]) <= 3 || (attacker && tick < (memory.fleeUntil ?? 0))) {
      const steps = orientations.filter(openStep);
      if (hero) {
        // Get out of melee and straight attack lanes, then regroup with the owner.
        const dangerAt = (p: Position) => distance(p, threat[POSITION]) <= 1 ? 2 :
          Number(p.x === threat[POSITION].x || p.y === threat[POSITION].y);
        const gap = (p: Position) => Math.max(0, stepsBetween(p, hero[POSITION]) - preference);
        const safest = [position, ...steps.map(side => around(position, side))]
          .sort((a, b) => dangerAt(a) - dangerAt(b) || gap(a) - gap(b))[0];
        if (safest !== position) moveTo(safest);
      } else {
        writing(steps).sort((a, b) => getDistance(around(position, b), threat[POSITION], size, 1) -
          getDistance(around(position, a), threat[POSITION], size, 1));
        if (steps[0]) steer(steps[0]);
      }
      return;
    }
    if (target || attacker) { follow(); return; }
  } else if (target) {
    writing(memory);
    memory.idle = 0;
    if (target === fairy) {
      ensurePetWeapon(world, pet);
      moveTo(fairy[POSITION]);
      return;
    }
    if (
      tick >= (memory.refuseUntil ?? 0) &&
      tame.attributes.moody === true &&
      random(1, 32) === 1
    ) {
      if (!showingExpression) setPetDialog(world, pet, blocked, 6);
      writing(memory);
      memory.refuseUntil = tick + 3;
    }
    if (tick < (memory.refuseUntil ?? 0)) return;
    if (tame.skills.includes("attack")) moveTo(target[POSITION]);
    return;
  }

  if (stats.hp < stats.maxHp && !hero?.[LAYER]?.structure) {
    const fountain = inSight.find(unit => unit[SEQUENCABLE]?.states.fountain);
    if (fountain) {
      if (distance(position, fountain[POSITION]) <= 1) return;
      if (moveTo(fountain[POSITION], true, true)) return;
    }
  }

  // A pet will occasionally scratch a chick beside it, even before taming.
  if (random(1, 750) === 1) {
    const chick = inSight.find(unit => unit[NPC]?.type === "chick" &&
      unit[LAYER]?.structure === pet[LAYER]?.structure &&
      stepsBetween(position, unit[POSITION]) === 1 && canFocus(unit) && isFightable(world, unit));
    if (chick && moveTo(chick[POSITION])) {
      ensurePetWeapon(world, pet);
      writing(memory);
      memory.target = world.getEntityId(chick);
      return;
    }
  }

  if (!hero) {
    if (observer && runPetForaging(world, pet, observer, moveTo)) return;
    if (tame.owner !== undefined || besideHero) return;
    const patterns = pet[BEHAVIOUR].patterns;
    writing(memory);
    memory.walkSpots ??= visible.filter(p => distance(position, p) <= 5 && canStep(p));
    if (tick >= (memory.nextWalk ?? 0)) {
      const walk = patterns.findIndex(pattern => pattern.name === "move");
      if (walk !== -1) writing(patterns).splice(walk, 1);
      const spots = memory.walkSpots.filter(p => distance(position, p) > 1 && canStep(p) &&
        (!waterShy || dry(p)));
      if (spots.length) writing(patterns).push({ name: "move", memory: { targetPosition: choice(...spots) } });
      writing(memory);
      memory.nextWalk = tick + random(9, 20);
      return;
    }
    return true;
  }
  if (waitOutside()) return;

  if (runPetForaging(world, pet, hero, moveTo)) return;
  if (memory.refuseUntil !== undefined && tick < memory.refuseUntil) return;
  memory.nextSpeech ??= tick + random(15, 45);
  if (!showingExpression && tick >= memory.nextSpeech) {
    const quiet = tame.attributes.vocal === false;
    const chatty = tame.attributes.vocal === true;
    writing(memory);
    memory.nextSpeech =
      tick +
      random(quiet ? 90 : chatty ? 28 : 55, quiet ? 180 : chatty ? 75 : 140);
    if (!tame.thirsty && memory.playSince === undefined) {
      if (tame.favourites.length && (stats.hp < stats.maxHp * (quiet ? 0.25 : 0.5) ||
        (!quiet && random(1, 5) === 1))) {
        const thirst = tame.attributes.thirst === true ? 2 : tame.attributes.thirst === false ? 9 : 5;
        writing(tame);
        tame.thirsty = random(1, thirst) === 1;
        if (!tame.thirsty) {
          const { item } = choice(...tame.favourites);
          setPetDialog(world, pet, getItemSprite(item), 9);
          writing(tame);
          tame.requestedFood = item;
        }
      } else if (random(1, 8) === 1) {
        writing(memory);
        memory.playSince = tick;
      } else if (!quiet && random(1, chatty ? 2 : 5) === 1) {
        const skills = tame.skills.map(petSkillSprite);
        const portrait = hero[SPRITE] && createSprite(world, world.getEntityId(hero));
        const message = choice<string | Sprite | Sprite[]>(
          heart, ...(portrait ? [portrait] : []),
          "...", "!", "?", ...(skills.length ? [skills] : [])
        );
        setPetDialog(world, pet, message, 8, message === portrait);
      } else {
        setPetDialog(world, pet);
      }
    }
    if (tame.thirsty || memory.playSince !== undefined) {
      writing(tame);
      delete tame.requestedFood;
      if (memory.asks === 3) {
        const duration = Math.ceil(8000 / world.metadata.gameEntity[REFERENCE].tick);
        writing(memory);
        memory.stubbornUntil = tick + duration;
        setPetDialog(world, pet, blocked, duration);
        return;
      }
      writing(memory);
      memory.asks = (memory.asks ?? 0) + 1;
      setPetDialog(world, pet, getItemSprite(tame.thirsty
        ? { consume: "bucket", material: "iron", element: "water" }
        : { stackable: "stick" }), 9);
    }
  }
  const gap = stepsBetween(position, hero[POSITION]);
  if (gap > preference + Number(!!memory.circle)) {
    writing(memory);
    memory.circle = undefined;
    follow();
    return;
  }
  const plants = (p: Position) =>
    orientations
      .map((side) => getHarvestable(world, around(p, side)))
      .filter(
        (plant) => plant && plantResources.has(plant[HARVESTABLE].resource)
      );
  if (
    tame.attributes.aggression === true &&
    tame.attributes.plants !== true &&
    random(1, 14) === 1
  ) {
    const plant = plants(position)[0];
    if (plant?.[POSITION] && pet[BUMPABLE]) {
      const side = relativeOrientations(world, position, plant[POSITION], 1)[0];
      bumpEntity(world, pet, side);
      return;
    }
  }
  const surroundings = (p: Position) =>
    Number(tame.attributes.water === true && !dry(p)) +
    (tame.attributes.plants === true
      ? 1
      : tame.attributes.plants === false
      ? -1
      : 0) *
      Number(plants(p).length > 0);
  if (
    tame.attributes.water === true ||
    tame.attributes.plants === true ||
    tame.attributes.plants === false
  ) {
    const best = near
      .filter(
        (p) =>
          canStep(p) &&
          (!waterShy || dry(p)) &&
          Math.abs(stepsBetween(p, hero[POSITION]) - preference) <= 1
      )
      .sort((a, b) => surroundings(b) - surroundings(a))[0];
    const score = surroundings(position);
    if (best && surroundings(best) > score) {
      moveTo(best);
      return;
    }
    if (score > 0) return;
  }
  if (
    tame.attributes.movement === true &&
    (memory.circle || random(1, 24) === 1)
  ) {
    const index = memory.circle ?? 0;
    const side = orientations[index];
    if (
      canStep(around(position, side)) &&
      (!waterShy || dry(around(position, side)))
    ) {
      steer(side);
      writing(memory);
      memory.circle = index === 3 ? undefined : index + 1;
      return;
    }
    writing(memory);
    memory.circle = undefined;
  }
  follow();
}
