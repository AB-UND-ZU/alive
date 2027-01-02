import { writing } from "../changes";
import { createShout, rage } from "../../game/assets/ui";
import { createCell } from "../../bindings/creation";
import { giantRatio, giantRingRadii, giantSize, isInsideGiantArena } from "../../game/levels/glacier/rooms";
import { createRoomBarrier } from "../../game/levels/tutorial/barrier";
import { findPath, relativeOrientations } from "../../game/math/path";
import { add, getDistance, range, signedDistance } from "../../game/math/std";
import { choice, random } from "../decisions";
import { beamSpeed, waveSpeed } from "../../game/balancing/abilities";
import { Orientation, orientations, orientationPoints } from "../components/orientable";
import { Pattern } from "../components/behaviour";
import { Position } from "../components/position";
import { World } from "../ecs";
import { TypedEntity } from "../entities";
import { getClosestPlayer } from "../players";
import { getIdentifierAndComponents, getIdentifiers, setIdentifier } from "../utils";
import { getLootable } from "./collect";
import { isDead, knockEntity } from "./damage";
import { findNearbyDroppable } from "./drop";
import { getGiantSpawners, getGiantTowerSpawners, giantDrops, setGiantCharge as setCharge, spawnGiantTowers } from "./giantTowers";
import { clearGiantHazards, GiantHazards, startGiantHazards, updateGiantHazards } from "./giantHazards";
import { castGiantMazeWave, clearGiantMaze, fireGiantMazeDiscs, GiantMaze, startGiantMaze } from "./giantMaze";
import { decayHoming, isHomingActive, shootHoming } from "./homing";
import { disposeEntity, disposeFrame, disposeSequence, getCellEntities, moveEntity, registerEntity } from "./map";
import { chargeSlash, getActiveSpell } from "./magic";
import { isPathable } from "./movement";
import { showSpawnerCountdown, spawnerCountdownTicks } from "./spawner";
import { getSequence } from "./sequence";
import { castSpell, lockDoor, openDoor } from "./trigger";

const mazeDuration = 72_000;
const mazeWaves = 3;
const banditTypes = ["banditMage", "banditRogue", "banditPriest"] as const;

type GiantMemory = {
  phase?: "watch" | "freeze" | "leave" | "align" | "strike" | "summon" | "return" | "minions" | "flee_exit" | "flee" | "maze_intro" | "maze_charge" | "maze_wave" | "maze" | "maze_return";
  retry?: "minions" | "flee_exit";
  mazeUntil?: number;
  mazeRounds?: number;
  slashNext?: number;
  released?: number;
  countdown?: number;
  remaining?: number;
  exiting?: number;
  towersSpawned?: boolean;
  direction?: number;
  hazards?: GiantHazards;
  maze?: GiantMaze;
  mazeWave?: number;
  waves?: number;
  beam?: { facing: Orientation; range: number; ready: number; slash?: boolean; freeze?: boolean };
  chase?: "charge" | "shot" | "slap" | "return";
  chargeUntil?: number;
  shot?: number;
  barrier?: number[];
  stance?: Position;
  aimSince?: number;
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

function updateMinions(
  world: World, boss: TypedEntity<"POSITION">, memory: GiantMemory,
  hero: TypedEntity<"POSITION"> | undefined, door: TypedEntity<"POSITION" | "LOCKABLE">, center: Position
) {
  const bandits = getIdentifiers(world, "giant:bandit").filter(unit => !isDead(world, unit));
  const released = memory.released ?? 0;
  const limit = memory.retry ? 5 : 10;
  if (released === limit && memory.remaining === undefined) return !bandits.length;
  if (!hero) return false;

  if (memory.remaining === undefined) {
    if (released && bandits.length >= 3) return false;
    if (!released) {
      const spawner = getIdentifierAndComponents(world, "giant_spawner_center", ["POSITION"]);
      if (!spawner) return false;
      const generation = world.metadata.gameEntity.RENDERABLE.generation;
      writing(memory);
      memory.countdown ??= generation + spawnerCountdownTicks;
      const remaining = Math.max(0, memory.countdown - generation);
      showSpawnerCountdown(world, spawner, remaining);
      if (!memory.towersSpawned)
        for (const tower of getGiantTowerSpawners(world)) showSpawnerCountdown(world, tower, remaining);
      if (remaining) return false;

      delete memory.countdown;
      memory.direction ??= choice(-1, 1);
      if (!memory.towersSpawned) {
        spawnGiantTowers(world, center, world.getEntityId(boss), memory.direction);
        writing(memory);
        memory.towersSpawned = true;
      }
    }
    writing(memory);
    memory.remaining = released ? 1 : 3;
  }

  const outside = add(door.POSITION, { x: 0, y: 1 });
  const rallySites = [
    { x: 1, y: 1 }, { x: -1, y: 1 }, { x: 2, y: 0 }, { x: -2, y: 0 },
    { x: 0, y: 2 }, { x: 2, y: 1 }, { x: -2, y: 1 },
  ].map(offset => add(outside, offset));
  const walkable = world.metadata.gameEntity.LEVEL.walkable;
  const rally = (origin: Position) => rallySites.find(position =>
    isPathable(world, position) && findPath(walkable, origin, position, false, true).length);
  clearGiantPassage(world, center, door.POSITION, outside);
  if (hero.POSITION.x === door.POSITION.x &&
      hero.POSITION.y >= door.POSITION.y && hero.POSITION.y <= outside.y)
    knockEntity(world, hero, "down", 1);
  const exiting = world.getEntityByIdAndComponents(memory.exiting, ["POSITION", "BEHAVIOUR"]);
  const departure = exiting?.BEHAVIOUR.patterns[0];
  if (!door.LOCKABLE.locked && (!exiting || isDead(world, exiting) || exiting.POSITION.y >= outside.y))
    lockDoor(world, door);
  if (exiting && !isDead(world, exiting) && departure?.name === "move") {
    const target = departure.memory.targetPosition as Position;
    if (!at(exiting.POSITION, target) && !departure.memory.path?.length) {
      const available = rally(exiting.POSITION);
      if (available) writing(departure.memory).targetPosition = available;
    }
    return;
  }
  writing(memory);
  delete memory.exiting;
  if (!memory.remaining) {
    writing(memory);
    delete memory.remaining;
    return;
  }

  // An earlier bandit can walk back into the doorway while the next is queued.
  for (const unit of bandits) {
    if (!unit.POSITION || !unit.BEHAVIOUR ||
        ![center, door.POSITION, outside].some(point => at(point, unit.POSITION!))) continue;
    const target = rally(unit.POSITION);
    if (target && unit.BEHAVIOUR.patterns[0]?.name !== "move") writing(unit.BEHAVIOUR.patterns).unshift(move(target));
    return;
  }
  if (!isPathable(world, center)) return;
  const target = rally(outside);
  if (!target) return;
  const type = released === limit - 1 ? "banditKnight" : banditTypes[released % banditTypes.length];
  const archer = type === "banditRogue";
  const unit = world.assertComponents(createCell(world, center, type, "fog", false, {
    drops: giantDrops, weapon: archer ? false : undefined,
  }).cell, ["POSITION", "BELONGABLE", "BEHAVIOUR"]);
  writing(unit.BELONGABLE).group = world.getEntityId(boss);
  writing(unit.BEHAVIOUR).patterns = [
    move(target),
    { name: archer ? "archer" : type === "banditMage" ? "bandit_mage" :
        type === "banditPriest" ? "bandit_priest" : "bandit_knight",
      memory: { range: giantSize.x + giantSize.y, giant: true } },
  ];
  setIdentifier(world, unit, "giant:bandit");
  registerEntity(world, unit);
  openDoor(world, door);
  memory.exiting = world.getEntityId(unit);
  memory.remaining--;
  memory.released = released + 1;
}

const at = (left: Position, right: Position) => left.x === right.x && left.y === right.y;
function clearGiantPassage(world: World, center: Position, door: Position, outside: Position) {
  const passage = [center, door, outside, ...[-1, 1].map(x => add(outside, { x, y: 0 })),
    add(outside, { x: 0, y: 1 })];
  for (const point of passage) {
    const loot = getLootable(world, point);
    if (!loot?.LOOTABLE.disposable) continue;
    const destination = findNearbyDroppable(world, add(outside, { x: 4, y: 1 }));
    if (destination && !passage.some(p => at(p, destination)))
      moveEntity(world, loot, destination);
  }
}

type Giant = TypedEntity<"POSITION" | "BEHAVIOUR" | "MOVABLE">;

function clearGiantShot(world: World, memory: GiantMemory) {
  const shot = world.getEntityByIdAndComponents(memory.shot, ["HOMING"]);
  if (shot && isHomingActive(world, shot)) decayHoming(world, shot);
  writing(memory);
  delete memory.shot;
}

function updateGiantPursuit(world: World, boss: Giant, hero: TypedEntity<"POSITION">, center: Position, memory: GiantMemory) {
  const level = world.metadata.gameEntity.LEVEL;
  const generation = world.metadata.gameEntity.RENDERABLE.generation;
  const distance = (p: Position) => getDistance(p, hero.POSITION, level.size);
  const walk = (target: Position, occupied = false) => {
    const next = findPath(level.walkable, boss.POSITION, target, occupied, true)[0];
    if (!next) return false;
    writing(boss.MOVABLE).orientations = relativeOrientations(world, boss.POSITION, next, 1);
    return true;
  };
  const takeStance = (adjacent = false) => {
    const walls = [
      ...range(-2, 2).flatMap(x => [{ x, y: -2 }, { x, y: 2 }]),
      ...range(-1, 1).flatMap(y => [{ x: -3, y }, { x: 3, y }]),
    ].map(offset => add(center, offset)).sort((left, right) => distance(left) - distance(right));
    for (const stance of walls) {
      const arrived = at(boss.POSITION, stance) ||
        (adjacent && getDistance(stance, boss.POSITION, level.size, 1, false) <= 1);
      if (!arrived && !(isPathable(world, stance) && walk(stance))) continue;
      writing(memory);
      memory.stance = stance;
      return arrived;
    }
    return false;
  };
  switch (memory.chase) {
    case "charge": {
      if (generation < memory.chargeUntil!) return;
      setCharge(world, boss, false);
      if (hero.AFFECTABLE?.freeze) {
        writing(memory);
        delete memory.chase;
        return;
      }
      const shot = shootHoming(world, boss, { type: "giantFreeze", target: world.getEntityId(hero), positions: [], ttl: 240 });
      writing(memory);
      memory.shot = world.getEntityId(shot);
      memory.chase = "shot";
      return;
    }
    case "shot": {
      const shot = world.getEntityByIdAndComponents(memory.shot, ["HOMING", "CASTABLE"]);
      if (shot?.CASTABLE.affected[world.getEntityId(hero)] && hero.AFFECTABLE?.freeze) {
        writing(memory);
        memory.hits = boss.MELEE!.hits;
        memory.chase = "slap";
        walk(hero.POSITION, true);
      } else if (!shot || !isHomingActive(world, shot)) {
        writing(memory);
        delete memory.chase;
      } else takeStance();
      return;
    }
    case "slap":
      if (boss.MELEE!.hits < (memory.hits ?? 0) + 3 && hero.AFFECTABLE?.freeze) {
        walk(hero.POSITION, true);
        return;
      }
      writing(memory);
      memory.chase = "return";
      if (takeStance()) delete memory.chase;
      return;
    case "return":
      writing(memory);
      if (takeStance()) delete memory.chase;
      return;
    default:
      if (hero.AFFECTABLE?.freeze) return;
      writing(memory);
      memory.aimSince ??= generation;
      if (generation - memory.aimSince < 10 && !takeStance(true)) return;
      delete memory.aimSince;
      memory.chargeUntil = generation + 3;
      memory.chase = "charge";
      setCharge(world, boss, true);
  }
}

function updateGiantBeam(world: World, boss: Giant, hero: TypedEntity<"POSITION">, center: Position, memory: GiantMemory) {
  const game = world.metadata.gameEntity;
  const tick = game.RENDERABLE.generation;
  const size = game.LEVEL.size;
  const x = signedDistance(boss.POSITION.x, hero.POSITION.x, size);
  const y = signedDistance(boss.POSITION.y, hero.POSITION.y, size);
  const nearby = Math.max(Math.abs(x), Math.abs(y)) <= 4;
  const active = getActiveSpell(world, boss);
  if (active?.name === "castBeam1" && nearby) {
    const beam = world.getEntities(["CASTABLE", "SEQUENCABLE"])
      .find(entity => getSequence(world, entity, "spell") === active);
    if (beam) disposeGiantCast(world, beam);
  }
  if (nearby && memory.beam && !memory.beam.slash) {
    writing(memory);
    delete memory.beam;
    setCharge(world, boss, false, rage);
  }
  const windup = 2;
  const slashWindup = 3;
  const carrier = world.getEntityId(boss);
  if (memory.beam) {
    if (tick < memory.beam.ready) return;
    const { facing, range, slash, freeze } = memory.beam;
    if (slash) {
      chargeSlash(world, boss, { ITEM: { carrier, bound: true, amount: 1, skill: "slash", material: "iron" } }, false);
      writing(memory);
      memory.slashNext = tick + random(7, 12) - slashWindup;
    } else if (freeze) {
      castSpell(world, boss, { ITEM: { carrier, bound: true, amount: 1, spell: "wave", material: "iron", element: "water" } }, undefined, { volume: 0.65 });
    } else {
      const beam = castSpell(world, boss, { ITEM: { carrier, bound: true, amount: 1, spell: "beam", material: "diamond" } }, facing);
      writing(getSequence(world, beam, "spell")!.args).range = range;
    }
    writing(memory);
    delete memory.beam;
    setCharge(world, boss, false, rage);
    return;
  }
  if (nearby) {
    if (tick < (memory.slashNext ?? 0)) return;
    writing(memory);
    memory.beam = { facing: "down", range: 0, ready: tick + slashWindup, slash: true };
    setCharge(world, boss, true, rage);
    return;
  }
  if (active) return;
  if (Math.abs(x) + Math.abs(y) <= 6 && random(1, 3) === 1) {
    writing(memory);
    memory.beam = { facing: "up", range: 0, ready: tick + windup, freeze: true };
    setCharge(world, boss, true, rage);
    return;
  }

  const offsetX = signedDistance(center.x, boss.POSITION.x, size);
  const offsetY = signedDistance(center.y, boss.POSITION.y, size);
  const heading = hero.MOVABLE?.orientations[0] ?? hero.MOVABLE?.pendingOrientation;
  const step = heading && orientationPoints[heading];
  const heroClock = world.getEntityByIdAndComponents(hero.MOVABLE?.reference, ["REFERENCE"]);
  const heroTick = heroClock?.REFERENCE.tick || game.REFERENCE.tick;
  for (const facing of orientations) {
    const axis = orientationPoints[facing];
    const along = x * axis.x + y * axis.y;
    const across = x * axis.y - y * axis.x;
    const wall = axis.x ? halfX + 1 - offsetX * axis.x : halfY + 1 - offsetY * axis.y;
    const range = Math.round(wall * 0.75);
    if (along <= 0 || along > range) continue;
    const lead = Math.ceil((windup * game.REFERENCE.tick + along * beamSpeed) / heroTick);
    if (across && (!step || across * (step.x * axis.y - step.y * axis.x) >= 0 || Math.abs(across) > lead)) continue;
    if (boss.ORIENTABLE) writing(boss.ORIENTABLE).facing = facing;
    writing(memory);
    memory.beam = { facing, range, ready: tick + windup };
    setCharge(world, boss, true, rage);
    break;
  }
}

function disposeGiantCast(world: World, cast: TypedEntity<"CASTABLE">) {
  for (const id of [
    ...(getSequence(world, cast, "spell")?.args.areas ?? []),
    ...(getSequence(world, cast, "aura")?.args.areas ?? []),
    ...(getSequence(world, cast, "slash")?.args.exertables ?? []),
  ]) {
    const area = world.getEntityById(id);
    if (area) disposeEntity(world, area, false);
  }
  for (const { frame } of Object.values(cast.CASTABLE.affected)) {
    const reference = world.getEntityByIdAndComponents(frame, ["RENDERABLE"]);
    if (reference) disposeFrame(world, reference, true);
  }
  disposeEntity(world, cast, false);
}

function endGiantMaze(world: World, boss: Giant, memory: GiantMemory, letDiscsFinish = false) {
  clearGiantMaze(world, memory.maze, letDiscsFinish);
  const caster = world.getEntityId(boss);
  for (const cast of [...world.getEntities(["CASTABLE"])])
    if (cast.CASTABLE.caster === caster && world.getEntityId(cast) !== caster) disposeGiantCast(world, cast);
  setCharge(world, boss, false);
  writing(memory);
  delete memory.beam;
  delete memory.maze;
  delete memory.mazeWave;
  delete memory.mazeUntil;
  delete memory.slashNext;
  delete memory.waves;
}

export function finishGiantFight(world: World, boss: Giant) {
  const memory: GiantMemory | undefined = boss.BEHAVIOUR.patterns.find(p => p.name === "giant_boss")?.memory;
  if (!memory) return;
  endGiantMaze(world, boss, memory, true);
}

export function resetGiantAfterHaloLeaves(world: World, boss: Giant, hero?: TypedEntity<"PLAYER" | "POSITION">) {
  if ((!world.metadata.warpPlayer && !hero?.PLAYER.ghost) || isDead(world, boss)) return false;
  const door = getIdentifierAndComponents(world, "giant_door", ["POSITION", "LOCKABLE"]);
  const memory: GiantMemory | undefined = boss.BEHAVIOUR.patterns.find(p => p.name === "giant_boss")?.memory;
  if (!door || !memory?.phase) return false;
  const center = add(door.POSITION, { x: 0, y: -1 });
  if (world.metadata.warpPlayer
    ? world.getEntities(["PLAYER", "POSITION"]).some(player =>
        player.PLAYER.connected !== false && isInsideGiantArena(center, player.POSITION))
    : hero && isInsideGiantArena(center, hero.POSITION)) return false;

  clearGiantHazards(world, memory.hazards);
  clearGiantMaze(world, memory.maze);
  const mobs = ["giant:tower", "giant:bandit", "giant:prism"].flatMap(name => getIdentifiers(world, name));
  const casters = new Set([world.getEntityId(boss) as number, ...mobs.map(world.getEntityId)]);
  for (const cast of [...world.getEntities(["CASTABLE"])])
    if (casters.has(cast.CASTABLE.caster)) disposeGiantCast(world, cast);
  for (const mob of mobs) {
    for (const id of mob.INVENTORY?.items ?? []) {
      const item = world.getEntityById(id);
      if (item) world.removeEntity(item, false);
    }
    disposeEntity(world, mob, false, false);
  }
  for (const id of memory.barrier ?? []) {
    const blocker = world.getEntityById(id);
    if (blocker) disposeEntity(world, blocker, false);
  }
  for (const spawner of getGiantSpawners(world)) disposeSequence(world, spawner, "message");

  writing(boss.BEHAVIOUR).patterns = [{ name: "invincible", memory: {} }, { name: "giant_boss", memory: {} }];
  writing(boss.MOVABLE).orientations = [];
  delete writing(boss.MOVABLE).pendingOrientation;
  if (boss.STATS) writing(boss.STATS).hp = boss.STATS.maxHp;
  if (boss.AFFECTABLE) {
    writing(boss.AFFECTABLE).freeze = 0;
    writing(boss.AFFECTABLE).burn = 0;
  }
  if (boss.TOOLTIP) {
    writing(boss.TOOLTIP).dialogs = [];
    writing(boss.TOOLTIP).enemy = false;
    setCharge(world, boss, false);
  }
  moveEntity(world, boss, add(center, { x: 1, y: 0 }), false);
  if (!door.LOCKABLE.locked) lockDoor(world, door);
  return true;
}

export function updateGiant(
  world: World, boss: TypedEntity<"POSITION" | "BEHAVIOUR" | "MOVABLE">, memory: GiantMemory
) {
  const level = world.metadata.gameEntity.LEVEL;
  const door = getIdentifierAndComponents(world, "giant_door", ["POSITION", "LOCKABLE"]);
  if (!door) return;
  const center = add(door.POSITION, { x: 0, y: -1 });
  const inRoom = (p: Position) => isInsideGiantArena(center, p);
  const hero = world.metadata.warpPlayer
    ? getClosestPlayer(world, center, [], inRoom)
    : world.getEntity(["PLAYER", "POSITION"]);
  const inside = hero && !isDead(world, hero) && inRoom(hero.POSITION);
  const queue = boss.BEHAVIOUR.patterns;
  const outside = add(center, { x: 0, y: 2 });
  const clearExit = () => {
    const occupants = world.metadata.warpPlayer
      ? getCellEntities(world, outside)
      : hero && at(hero.POSITION, outside) ? [hero] : [];
    for (const player of occupants)
      if (player.PLAYER && player.PLAYER.connected !== false)
        knockEntity(world, player, "down", 1);
  };
  const walk = (target: Position) => {
    const next = findPath(level.walkable, boss.POSITION, target, false, true)[0];
    if (next) writing(boss.MOVABLE).orientations = relativeOrientations(world, boss.POSITION, next, 1);
  };
  const lock: Pattern = { name: "lock", memory: { target: world.getEntityId(door) } };
  const passDoor = (leaving: boolean) => {
    const near = leaving ? center : outside;
    if (!at(boss.POSITION, near)) {
      walk(near);
      return false;
    }
    const across = leaving ? outside : center;
    openDoor(world, door);
    queue.unshift(move(across), lock);
    return true;
  };
  const distance = (p: Position, target: Position) => getDistance(p, target, level.size, 1);
  const waking = inside && memory.phase === "watch" &&
    getDistance(center, hero.POSITION, level.size, giantRatio) <= giantRingRadii[0];
  if (inside && (waking || (memory.phase && memory.phase !== "watch")) && !memory.barrier) {
    writing(memory);
    memory.barrier = createRoomBarrier(world, center, {
      x: giantSize.x + 1, y: giantSize.y + 1,
    }).map(world.getEntityId);
  } else if (!inside && memory.barrier) {
    for (const id of memory.barrier) {
      const barrier = world.getEntityById(id);
      if (barrier) disposeEntity(world, barrier);
    }
    writing(memory);
    delete memory.barrier;
  }
  // A vacant beat keeps the outer lap passable where a lane meets the wall.
  if (inside && memory.maze && world.metadata.gameEntity.RENDERABLE.generation % 4 !== 0)
    fireGiantMazeDiscs(world, boss, memory.maze);
  switch (memory.phase) {
    case undefined: {
      if (!inside) return;
      writing(memory);
      memory.phase = "watch";
      return;
    }
    case "watch":
      if (!waking) return;
      queue.unshift(...shout(choice("Intruder\u0112", "Go away\u0112", "Leave me alone\u0112", "An enemy\u0112")), move(center));
      writing(memory);
      memory.phase = "freeze";
      return;
    case "freeze": {
      const wave = castSpell(world, boss, { ITEM: {
        carrier: world.getEntityId(boss), bound: true, amount: 1, spell: "wave", element: "water",
      } });
      const spell = getSequence(world, wave, "spell")!;
      writing(spell.args.memory).double = true;
      queue.unshift(wait(3));
      writing(memory);
      memory.phase = "leave";
      return;
    }
    case "leave":
      clearExit();
      writing(memory);
      if (passDoor(true)) memory.phase = "align";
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
          writing(memory);
          memory.stance = stance;
          memory.hits = boss.MELEE!.hits;
          queue.unshift(...shout(choice("You have no chance.", "I will crush you.", "Say goodbye.")));
          memory.phase = "strike";
          return;
        }
        if (!isPathable(world, stance)) continue;
        const path = findPath(level.walkable, boss.POSITION, stance, false, true);
        if (path.length) {
          writing(boss.MOVABLE).orientations = relativeOrientations(world, boss.POSITION, path[0], 1);
          return;
        }
      }
      return;
    }
    case "strike": {
      if (boss.MELEE!.hits !== memory.hits) {
        queue.unshift(move(memory.stance!));
        writing(memory);
        memory.phase = "summon";
        return;
      }
      if (!inside) return;
      const next = findPath(level.walkable, boss.POSITION, hero.POSITION, true, true)[0];
      if (next) writing(boss.MOVABLE).orientations = relativeOrientations(world, boss.POSITION, next, 1);
      return;
    }
    case "summon":
      queue.unshift(...shout("Minions, fight\u0112"));
      writing(memory);
      memory.phase = "return";
      return;
    case "return":
    case "maze_return":
      clearGiantPassage(world, center, door.POSITION, outside);
      clearExit();
      if (passDoor(false)) {
        queue.splice(2, 0, move(add(center, { x: 1, y: 0 })));
        writing(memory);
        memory.phase = memory.phase === "return" ? "minions" : memory.retry;
      }
      return;
    case "minions":
      if (inside && updateMinions(world, boss, memory, hero, door, center)) {
        if (!memory.retry) queue.unshift(...shout(choice("Hmm?", "Huh?", "What?")));
        writing(memory);
        memory.phase = memory.retry ? "maze_intro" : "flee_exit";
      }
      return;
    case "flee_exit":
      if (!inside) return;
      clearGiantPassage(world, center, door.POSITION, outside);
      clearExit();
      writing(memory);
      if (passDoor(true)) memory.phase = "flee";
      return;
    case "flee":
      if (!memory.hazards) {
        if (!inside) return;
        writing(memory);
        memory.hazards = startGiantHazards(world, !!memory.retry);
      }
      if (updateGiantHazards(world, boss, center, memory.hazards, memory.direction ?? 1)) {
        clearGiantHazards(world, memory.hazards);
        clearGiantShot(world, memory);
        setCharge(world, boss, false);
        writing(memory);
        delete memory.chase;
        delete memory.aimSince;
        memory.phase = "maze_intro";
        delete memory.chargeUntil;
      } else if (inside) updateGiantPursuit(world, boss, hero, center, memory);
      return;
    case "maze_intro": {
      if (!inside) return;
      if (boss.POSITION.y === center.y && Math.abs(boss.POSITION.x - center.x) <= 1) {
        clearGiantPassage(world, center, door.POSITION, outside);
        clearExit();
        passDoor(true);
        return;
      }
      const stance = add(door.POSITION, { x: 0, y: 2 });
      if (at(boss.POSITION, stance)) {
        queue.unshift(...shout(choice("Still here?", "Come on...", "I'll show you!")));
        writing(memory);
        memory.phase = "maze_charge";
        return;
      }
      clearGiantPassage(world, center, door.POSITION, outside);
      for (const entity of getCellEntities(world, stance))
        if (entity.PLAYER || entity.NPC) knockEntity(world, entity, "down", 1);
      walk(stance);
      return;
    }
    case "maze_charge": {
      if (!inside) return;
      const tick = world.metadata.gameEntity.RENDERABLE.generation;
      if (memory.chargeUntil === undefined) {
        writing(memory);
        memory.chargeUntil = tick + 3;
        setCharge(world, boss, true);
        return;
      }
      if (tick < memory.chargeUntil) return;
      writing(memory);
      delete memory.chargeUntil;
      setCharge(world, boss, false);
      if (!memory.maze) {
        const duration = mazeDuration * 1.1 ** (memory.mazeRounds ?? 0);
        writing(memory);
        memory.mazeUntil = tick + Math.ceil(duration / world.metadata.gameEntity.REFERENCE.tick);
        memory.mazeRounds = (memory.mazeRounds ?? 0) + 1;
        queue.unshift({ name: "vulnerable", memory: {} });
        const towers = new Set<number>(getIdentifiers(world, "giant:tower").map(world.getEntityId));
        for (const disc of [...world.getEntities(["CASTABLE", "HOMING"])])
          if (towers.has(disc.CASTABLE.caster)) disposeGiantCast(world, disc);
      }
      memory.mazeWave = castGiantMazeWave(world, boss);
      memory.maze ??= startGiantMaze(world, world.assertComponents(boss, ["BELONGABLE"]), center, memory.direction ?? 1);
      memory.waves = (memory.waves ?? 0) + 1;
      memory.phase = "maze_wave";
      return;
    }
    case "maze_wave": {
      const cast = world.getEntityById(memory.mazeWave);
      const wave = cast && getSequence(world, cast, "spell");
      writing(memory);
      if ((memory.waves ?? 0) < mazeWaves) {
        writing(memory);
        if (!wave || wave.elapsed >= (wave.args.duration - 2) * waveSpeed)
          memory.phase = "maze_charge";
      } else if (!wave) memory.phase = "maze";
      return;
    }
    case "maze":
      if (world.metadata.gameEntity.RENDERABLE.generation >= (memory.mazeUntil ?? Infinity)) {
        endGiantMaze(world, boss, memory);
        queue.unshift({ name: "invincible", memory: {} });
        writing(memory);
        memory.retry = !memory.retry ? choice("minions", "flee_exit") :
          memory.retry === "minions" ? "flee_exit" : "minions";
        delete memory.released;
        delete memory.remaining;
        delete memory.countdown;
        delete memory.exiting;
        delete memory.hazards;
        memory.phase = "maze_return";
      } else if (inside) updateGiantBeam(world, boss, hero, center, memory);
      return;
  }
}
