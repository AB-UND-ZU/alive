import { writing } from "../changes";
import { CellType, createCell, populateInventory } from "../../bindings/creation";
import { customSprite, spriteRef } from "../../game/assets/spriteIds";
import { barrierCorner, barrierSide, heart, none } from "../../game/assets/sprites";
import { bolt, waveSide } from "../../game/assets/templates/particles";
import { addBackground, createDialog, getFacingLayers, rage } from "../../game/assets/ui";
import { blastSpeed } from "../../game/balancing/abilities";
import { giantFountainSites, giantRingCells, placeGiantSpawners } from "../../game/levels/glacier/giant";
import { giantRingRadii, giantSize, isInsideGiantArena } from "../../game/levels/glacier/rooms";
import { invertOrientation } from "../../game/math/path";
import { getObstruction } from "../../game/math/tracing";
import { add, clamp, range } from "../../game/math/std";
import { choice, random, distribution, shuffle } from "../decisions";
import { play } from "../../game/sound";
import { particleHeight } from "../../renderers/interface/segments";
import { entities } from "..";
import { getEmptyCastable } from "../components/castable";
import { Orientation, orientations, orientationPoints } from "../components/orientable";
import { Position } from "../components/position";
import { Sequence, SequenceState, SpellSequence, WeatherSequence } from "../components/sequencable";
import { SpriteRef } from "../components/sprite";
import { World } from "../ecs";
import { TypedEntity } from "../entities";
import { getClosestPlayer } from "../players";
import { bumpEntity, getMotion, sampleMotion, setParticleMotion } from "../motion";
import { setIdentifier } from "../utils";
import { shootArrow } from "./ballistics";
import { getLimbs, isDead, knockEntity } from "./damage";
import { findNearbyDroppable } from "./drop";
import { applySnow, isSnowy } from "./freeze";
import { getGiantSpawners, setGiantCharge, switchGiantTowersToHealing } from "./giantTowers";
import { placeTrenchWater } from "./harvest";
import { shootHoming } from "./homing";
import { hasWater, isImmersible } from "./immersion";
import { getWarningStep } from "./magic";
import { disposeEntity, disposeSequence, getCellEntities, moveEntity, registerEntity } from "./map";
import { rerenderEntity } from "./renderer";
import { createSequence, getSequence } from "./sequence";
import { createTornado, disposeTornado, gustShrinkTime } from "./tornado";
import { giantWarningCells, warningHeight, warningWidth } from "./giantCombat";

export const largeGiantWidth = 12;
export const largeGiantHeight = 11;
const edge = { x: (giantSize.x - 1) / 2, y: (giantSize.y - 1) / 2 };
const waveRange = edge.x + edge.y;
const megaWaveWidth = 3;
const megaWaveStep = blastSpeed / 3;
const megaBlastStep = megaWaveStep / 1.5;
const boltHoldTicks = 2;
const boltWindup = 6;
const waveWindup = 15;
const boltRelease = 5;
const waveRelease = Math.floor(waveRange / 2);
const fountain = giantFountainSites({ x: 0, y: 0 })[0];
const fountainCorner = { x: Math.abs(fountain.x) - 1, y: Math.abs(fountain.y) - 1 };
const tornadoMaxRadius = fountainCorner.x - 1;
const tornadoRatio = (fountainCorner.y - 1) / tornadoMaxRadius;
const attackPause = 4;
const roomPause = 4;
const weatherDuration = 24;
const tornadoGrowStep = 2;
const giantGustStep = 18;
const arenaSoundRange = 18;
const tornadoHoldTicks = 7;
const boltRadius = { x: 3, y: 2 };

const offsetKey = ({ x, y }: Position) => `${x},${y}`;
function boltPicture(): PictureCell[] {
  const [rim, core] = getFacingLayers(bolt.ruby.default, undefined, 3);
  return range(-boltRadius.x, boltRadius.x).flatMap(x => range(-boltRadius.y, boltRadius.y).flatMap(y => {
    if (Math.hypot(x / 3.6, y / 2.5) > 1) return [];
    return [{ offset: { x, y }, sprite: fullBlock(Math.hypot(x / 2, y / 1.4) <= 1 ? core.color : rim.color) }];
  }));
}

const solid = new Map<string, SpriteRef>();
const fullBlock = (color: string) => {
  const existing = solid.get(color);
  if (existing) return existing;
  const sprite = spriteRef(customSprite({ layers: [{ char: "█", color }] }));
  solid.set(color, sprite);
  return sprite;
};

const direction = (offset: Position): Orientation =>
  Math.abs(offset.x) >= Math.abs(offset.y)
    ? offset.x < 0 ? "left" : "right"
    : offset.y < 0 ? "up" : "down";

const inside = (offset: Position) => Math.abs(offset.x) <= edge.x && Math.abs(offset.y) <= edge.y;

const roomTiles = (center: Position) =>
  range(-edge.x, edge.x).flatMap(x => range(-edge.y, edge.y).map(y => add(center, { x, y })));

type PictureCell = { offset: Position; sprite: SpriteRef };
type MegaMemory = {
  kind: "bolt" | "wave" | "warn";
  facing: Orientation;
  center: Position;
  tiles?: Record<string, { area?: number; particle?: number }>;
  moving?: boolean;
  hold?: number;
  picture?: PictureCell[];
  other?: PictureCell[];
};

function moveWaveParticles(
  world: World, state: SequenceState<SpellSequence>, cells: PictureCell[]
) {
  const { center } = state.args.memory as MegaMemory;
  const now = world.metadata.presentation ? world.metadata.renderTime : world.metadata.elapsed;
  const previous = state.particles;
  writing(state);
  state.particles = {};
  for (const { offset, sprite } of cells) {
    const step = orientationPoints[direction(offset)];
    const origin = { x: offset.x - (offset.x ? step.x : 0), y: offset.y - (offset.y ? step.y : 0) };
    const key = offsetKey(origin);
    const particle = world.getEntityByIdAndComponents(previous[key], ["PARTICLE"]);
    if (particle) {
      delete writing(previous)[key];
      const motion = getMotion(particle);
      const from = motion ? sampleMotion(motion, now) : origin;
      writing(particle.PARTICLE).offsetX = offset.x;
      writing(particle.PARTICLE).offsetY = offset.y;
      writing(particle.PARTICLE).animatedOrigin = from;
      setParticleMotion(particle, from.x, from.y, now, megaWaveStep);
      writing(state.particles)[offsetKey(offset)] = world.getEntityId(particle);
    } else {
      writing(state.particles)[offsetKey(offset)] = world.getEntityId(entities.createParticle(world, {
        PARTICLE: {
          offsetX: offset.x, offsetY: offset.y, offsetZ: particleHeight,
          animatedOrigin: waveClear(world, center, origin) ? origin : offset,
          duration: megaWaveStep,
        },
        RENDERABLE: { generation: 1 }, SPRITE: sprite,
      }));
    }
  }
  for (const id of Object.values(previous)) disposeEntity(world, world.assertById(id));
}

function paint(world: World, cast: TypedEntity<"POSITION" | "CASTABLE">, state: SequenceState<SpellSequence>, cells: PictureCell[]) {
  const { kind, facing } = state.args.memory as MegaMemory;
  const old = (state.args.memory as MegaMemory).tiles ?? {};
  const tiles: NonNullable<MegaMemory["tiles"]> = {};
  const id = world.getEntityId(cast);
  if (kind === "wave" && !world.metadata.headless) moveWaveParticles(world, state, cells);
  if (world.metadata.presentation ? kind !== "warn" : world.metadata.headless && kind === "warn") return;
  for (const { offset, sprite } of cells) {
    const key = offsetKey(offset);
    if (old[key]) {
      const particle = kind === "warn" &&
        world.getEntityByIdAndComponents(old[key].particle, ["SPRITE", "RENDERABLE"]);
      if (particle && particle.SPRITE.id !== sprite.id) {
        writing(particle).SPRITE = sprite;
        rerenderEntity(world, particle);
      }
      writing(tiles)[key] = old[key];
      delete writing(old)[key];
      continue;
    }
    if (kind === "warn") {
      const particle = entities.createParticle(world, {
        PARTICLE: { offsetX: offset.x, offsetY: offset.y, offsetZ: particleHeight },
        RENDERABLE: { generation: 1 }, SPRITE: sprite,
      });
      writing(state.particles)[key] = world.getEntityId(particle);
      writing(tiles)[key] = { particle: state.particles[key] };
    } else {
      const area = entities.createEffect(world, {
        POSITION: add(cast.POSITION, offset), EXERTABLE: { castable: id },
        ORIENTABLE: { facing: kind === "bolt" ? facing : direction(offset) },
      });
      registerEntity(world, area);
      writing(tiles)[key] = { area: world.getEntityId(area) };
    }
  }
  if (kind === "warn") for (const [key, { particle }] of Object.entries(old)) {
    if (particle === undefined) continue;
    disposeEntity(world, world.assertById(particle));
    delete writing(state.particles)[key];
  }
  const activeAreas = new Set(Object.values(tiles).flatMap(tile => tile.area ?? []));
  for (const id of state.args.areas) {
    if (activeAreas.has(id)) continue;
    const area = world.getEntityById(id);
    if (area) disposeEntity(world, area);
  }
  writing(state.args.memory).tiles = tiles;
  writing(state.args);
  state.args.areas = [...activeAreas];
}

function moveMegaBlast(world: World, state: SequenceState<SpellSequence>, memory: MegaMemory) {
  const delta = orientationPoints[memory.facing];
  for (const { offset, sprite } of memory.picture!) {
    const key = offsetKey(offset);
    const particle = world.getEntityByIdAndComponents(state.particles[key], ["PARTICLE", "RENDERABLE"]);
    if (!particle) {
      writing(state.particles)[key] = world.getEntityId(entities.createParticle(world, {
        PARTICLE: {
          offsetX: offset.x, offsetY: offset.y, offsetZ: particleHeight,
          animatedOrigin: offset, duration: megaBlastStep * state.args.range,
        },
        RENDERABLE: { generation: 1 }, SPRITE: sprite,
      }));
    } else {
      writing(particle.PARTICLE).offsetX += delta.x * state.args.range;
      writing(particle.PARTICLE).offsetY += delta.y * state.args.range;
      rerenderEntity(world, particle);
    }
  }
}

// Stop a piece of the wave at the first solid cell on its path.
function waveClear(world: World, center: Position, delta: Position) {
  // The two outer faces of each fountain shelter the corner behind it.
  if (Math.abs(delta.x) >= fountainCorner.x && Math.abs(delta.y) >= fountainCorner.y &&
      getObstruction(world, add(center, {
        x: Math.sign(delta.x) * fountainCorner.x,
        y: Math.sign(delta.y) * fountainCorner.y,
      })) === "full") return false;

  const steps = Math.max(Math.abs(delta.x), Math.abs(delta.y));
  for (let step = 1; step <= steps; step++) {
    const point = add(center, {
      x: Math.round(delta.x * step / steps), y: Math.round(delta.y * step / steps),
    });
    if (getObstruction(world, point) === "full") return false;
  }
  return true;
}

export const giantMegaSpell: Sequence<SpellSequence, "POSITION" | "CASTABLE"> = (world, cast, state) => {
  const memory = state.args.memory as MegaMemory;
  const { kind, facing, center, picture, other } = memory;
  const flight = state.elapsed - (memory.hold ?? megaBlastStep / 2);
  const progress = kind === "warn" ? Math.floor(state.elapsed / getWarningStep(world))
    : kind === "bolt" ? Math.max(0, Math.round(flight / megaBlastStep))
    : Math.floor(state.elapsed / megaWaveStep);
  const finished = !world.getEntityById(cast.CASTABLE.caster) ||
    isDead(world, world.assertById(cast.CASTABLE.caster)) ||
    (kind === "warn" ? state.elapsed >= state.args.duration : progress > state.args.range);
  if (finished) {
    clearMegaSpell(world, cast, state);
    return { finished: true, updated: true };
  }
  const releasing = kind === "bolt" && !memory.moving && flight >= 0;
  const moved = kind === "bolt" && (state.args.progress === -1 || releasing);
  if (moved) {
    if (!world.metadata.headless) moveMegaBlast(world, state, memory);
    writing(memory);
    memory.moving = releasing;
  }
  if (!releasing && progress === state.args.progress) return { finished: false, updated: moved };
  writing(state.args);
  state.args.progress = progress;
  if (kind === "bolt" && memory.hold !== undefined && flight < 0)
    return { finished: false, updated: moved };
  const delta = orientationPoints[facing];
  let cells: PictureCell[];
  if (kind === "warn") cells = progress % 2 ? other! : picture!;
  else if (kind === "bolt") cells = picture!.map(({ offset, sprite }) => ({
    offset: add(offset, { x: delta.x * progress, y: delta.y * progress }), sprite,
  }));
  else {
    const sprite = fullBlock(waveSide.ruby.default.layers[0].color);
    cells = range(Math.max(0, progress - megaWaveWidth + 1), progress).flatMap(radius => range(-edge.x, edge.x).flatMap(x => {
      const y = radius - Math.abs(x);
      if (y < 0 || y > edge.y) return [];
      return (y ? [-y, y] : [0]).flatMap(dy => {
        const offset = { x, y: dy };
        return waveClear(world, center, offset) ? [{ offset, sprite }] : [];
      });
    }));
  }
  paint(world, cast, state, cells);
  return { finished: false, updated: true };
};

function clearMegaSpell(world: World, cast: TypedEntity<"POSITION" | "CASTABLE">, state: SequenceState<SpellSequence>) {
  paint(world, cast, state, []);
  for (const [key, id] of Object.entries(state.particles)) {
    disposeEntity(world, world.assertById(id));
    delete writing(state.particles)[key];
  }
}

function launch(
  world: World, giant: TypedEntity<"POSITION" | "BELONGABLE">, center: Position,
  kind: MegaMemory["kind"], facing: Orientation = "up", offset: Position = { x: 0, y: 0 }
) {
  const delta = orientationPoints[facing];
  const cast = entities.createSpell(world, {
    BELONGABLE: { faction: giant.BELONGABLE.faction },
    CASTABLE: getEmptyCastable(world, giant), ORIENTABLE: { facing },
    POSITION: add(center, offset), RENDERABLE: { generation: 0 }, SEQUENCABLE: { states: {} }, SPRITE: none,
  });
  const memory: MegaMemory = { kind, facing, center };
  if (kind === "warn") {
    const sideX = largeGiantWidth / 2;
    const sideY = Math.floor(largeGiantHeight / 2);
    const origin = {
      x: delta.x < 0 ? -sideX - warningWidth - 1 : delta.x > 0 ? sideX + 1 : -Math.ceil(warningWidth / 2),
      y: delta.y < 0 ? -sideY - warningHeight - 1 : delta.y > 0 ? sideY + 2 : -Math.floor(warningHeight / 2),
    };
    const cells = giantWarningCells({
      x: clamp(origin.x, -edge.x - offset.x, edge.x - offset.x - warningWidth + 1),
      y: clamp(origin.y, -edge.y - offset.y, edge.y - offset.y - warningHeight + 1),
    });
    writing(memory);
    memory.picture = cells.map(({ offset, sprites }) => ({ offset, sprite: sprites[0] }));
    memory.other = cells.map(({ offset, sprites }) => ({ offset, sprite: sprites[1] }));
  } else if (kind === "bolt") {
    writing(memory);
    memory.picture = boltPicture();
    memory.hold = boltHoldTicks * world.metadata.gameEntity.REFERENCE.tick;
    Object.assign(writing(cast.CASTABLE), { true: 3, knock: 2, retrigger: 1, reproc: 1 });
  } else {
    Object.assign(writing(cast.CASTABLE), { magic: 2, knock: 2, retrigger: 2, reproc: 2, outwardKnock: true });
  }
  const flight = delta.x ? edge.x + boltRadius.x : edge.y + boltRadius.y;
  const range = kind === "wave" ? waveRange + megaWaveWidth - 1 :
    flight + 2 - (offset.x * delta.x + offset.y * delta.y);
  createSequence<"spell", SpellSequence>(world, cast, "spell", "giantMegaSpell", {
    memory, material: "ruby", progress: -1, duration: boltWindup * world.metadata.gameEntity.REFERENCE.tick,
    range, areas: [],
  });
  registerEntity(world, cast);
  if (kind === "bolt") play(world, cast, "blast", { range: arenaSoundRange, volume: 1.4 });
  if (kind === "wave") play(world, cast, "wave", { range: arenaSoundRange, intensity: 1.25, volume: 1.25 });
  return world.getEntityId(cast);
}

const phaseWeight = (duration: number) => Math.max(1, Math.round(1200 / duration));
const attacks = ["bolt", "wave", "tornado", "stomp"] as const;
const hazards = ["arrows", "snow", "quiet", "rain", "discs"] as const;
const discFiringTicks = 20;
const discDuration = discFiringTicks + 2 * Math.max(edge.x, edge.y) + 4;
const quietDuration = 12;
const arrowDuration = (flight: number) => Math.round(2.5 * (2 * Math.floor((flight - 1) / 2) + flight));
// All four starting walls have an equal chance.
const averageArrowDuration = (arrowDuration(edge.x) + arrowDuration(edge.y)) / 2;

export type LargeGiantFight = {
  center: Position;
  weather?: number[];
  flood?: Record<string, { point: Position; cell: CellType; snow?: boolean }>;
  interrupted?: boolean;
  resetFlood?: boolean;
  fires: { id: number; end: number }[];
  nextAttack: number;
  nextHazard: number;
  last?: number;
  tactic?: { type: typeof attacks[number]; start: number; facing?: Orientation; offset?: Position; id?: number; radiusAt?: number; lightAt?: number };
  room?: { type: typeof hazards[number]; start: number; facing?: Orientation; lanes?: number[]; weather?: number; flight?: number; discSides?: Orientation[]; discLines?: { facing: Orientation; lane: number; last: number }[] };
};

export function startLargeGiantFight(world: World, giant: TypedEntity<"POSITION">, center: Position) {
  const generation = world.metadata.gameEntity.RENDERABLE.generation;
  for (const hero of world.getEntities(["PLAYER", "POSITION"])) {
    if (hero.PLAYER.connected === false || isDead(world, hero) ||
        hero.POSITION.x < center.x - 2 || hero.POSITION.x > center.x + 1 ||
        hero.POSITION.y < center.y - 3 || hero.POSITION.y > center.y) continue;
    // The eye opening is enclosed once the last body cells arrive.
    moveEntity(world, hero, findNearbyDroppable(world, { x: hero.POSITION.x, y: center.y - 6 }));
  }
  switchGiantTowersToHealing(world, giant);
  createSequence<"npc", { step: "fight"; memory: LargeGiantFight }>(world, giant, "npc", "largeGiantFight", {
    step: "fight",
    memory: { center, fires: [], nextAttack: generation + attackPause, nextHazard: generation + roomPause },
  });
}

function lightGiantRing(
  world: World, giant: TypedEntity<"BELONGABLE">, memory: LargeGiantFight, radius: number, generation: number
) {
  for (const point of giantRingCells(memory.center, radius)) {
    if (isImmersible(world, point) || getCellEntities(world, point).some(tile => tile.BURNABLE)) continue;
    const fire = createCell(world, point, "campfire", "visible", false).cell;
    writing(fire.BURNABLE!).smokeless = true;
    writing(fire).SPRITE = none;
    world.addComponentToEntity(fire, "BELONGABLE", { ...giant.BELONGABLE });
    setIdentifier(world, fire, "giant:ringFire");
    registerEntity(world, fire);
    writing(memory.fires).push({ id: world.getEntityId(fire), end: generation + random(60, 150) });
  }
}

function advanceAttack(world: World, giant: TypedEntity<"POSITION" | "BELONGABLE">, hero: TypedEntity<"POSITION"> | undefined, memory: LargeGiantFight, generation: number) {
  const tick = world.metadata.gameEntity.REFERENCE.tick;
  const stompLength = 16;
  if (!memory.tactic) {
    if (generation < memory.nextAttack) return;
    const boltLength = boltWindup + boltHoldTicks + Math.ceil((boltRelease - 0.5) * megaBlastStep / tick);
    const waveLength = waveWindup + Math.ceil(waveRelease * megaWaveStep / tick);
    const tornadoLength = tornadoMaxRadius * tornadoGrowStep + tornadoHoldTicks +
      Math.ceil((tornadoMaxRadius * 2 + 1) ** 2 * giantGustStep / tick);
    const type = attacks[distribution(...[boltLength, waveLength, tornadoLength, stompLength].map(phaseWeight))];
    writing(memory);
    memory.tactic = { type, start: generation };
    if (type === "bolt") {
      const target = hero?.POSITION ?? memory.center;
      const x = target.x - memory.center.x;
      const y = target.y - memory.center.y;
      const facing = x || y ? direction({ x, y }) : "up";
      const offset = { x: clamp(x, -3, 3), y: clamp(y, -3, 3) };
      Object.assign(writing(memory.tactic), { facing, offset });
      launch(world, giant, memory.center, "warn", facing, offset);
    } else if (type === "wave") setGiantCharge(world, giant, true);
    else if (type === "tornado") {
      const tornado = createTornado(world, memory.center, { ratio: tornadoRatio, gustStep: giantGustStep, soundRange: arenaSoundRange });
      writing(tornado.BELONGABLE).faction = giant.BELONGABLE.faction;
      registerEntity(world, tornado);
      writing(memory.tactic).id = world.getEntityId(tornado);
      writing(memory.tactic).radiusAt = generation + 1;
      const ring = giantRingRadii[1];
      const ringRadius = Math.max(...giantRingCells(memory.center, ring).map(point =>
        Math.max(Math.abs(point.x - memory.center.x), Math.ceil(Math.abs(point.y - memory.center.y) / tornadoRatio))));
      writing(memory.tactic).lightAt = Math.min(tornadoMaxRadius, ringRadius + 1);
    }
  }
  const tactic = memory.tactic;
  const { type, id, start, facing } = tactic;
  const elapsed = generation - start;
  let finished: boolean;
  if (type === "bolt" || type === "wave") {
    if (elapsed === (type === "bolt" ? boltWindup : waveWindup)) {
      setGiantCharge(world, giant, false);
      writing(memory.tactic).id = launch(world, giant, memory.center, type, facing, tactic.offset);
    }
    return;
  } else if (type === "tornado") {
    const tornado = world.assertById(id);
    const sequence = getSequence(world, tornado, "tornado")!;
    if (generation < tactic.radiusAt!) return;
    if (sequence.args.radius < tornadoMaxRadius && !sequence.args.inward!.fading) {
      const radius = ++writing(sequence.args).radius;
      if (radius === tactic.lightAt) lightGiantRing(world, giant, memory, giantRingRadii[1], generation);
      writing(tactic).radiusAt = generation + (radius === tornadoMaxRadius ? tornadoHoldTicks : tornadoGrowStep);
      return;
    }
    writing(sequence.args.inward!).fading = true;
    const remaining = gustShrinkTime(sequence, sequence.args.radius - 1);
    if (remaining > 0) {
      writing(tactic).radiusAt = generation + Math.max(1, Math.ceil(remaining / tick));
      return;
    }
    writing(sequence.args).radius -= 1;
    writing(tactic).radiusAt = generation + 1;
    finished = sequence.args.radius === 0;
    if (finished) disposeTornado(world, tornado);
  } else {
    if (elapsed % 6 === 0 && elapsed < 18) setGiantCharge(world, giant, true, rage);
    if (elapsed % 6 === 3) {
      setGiantCharge(world, giant, false);
      for (const limb of getLimbs(world, giant)) {
        if (!limb.BUMPABLE) world.addComponentToEntity(limb, "BUMPABLE", { generation: -1 });
        bumpEntity(world, limb, "down", generation);
        rerenderEntity(world, limb);
      }
      for (const view of world.getEntities(["VIEWABLE", "RENDERABLE"])) {
        if (!view.VIEWABLE.active) continue;
        writing(view.VIEWABLE).quake = generation + 1;
        rerenderEntity(world, view);
      }
      if (hero && !isDead(world, hero) && inside({
        x: hero.POSITION.x - memory.center.x, y: hero.POSITION.y - memory.center.y,
      })) knockEntity(world, hero, choice(...orientations), 2, giant);
    }
    finished = elapsed >= stompLength;
  }
  if (finished) {
    writing(memory);
    delete memory.tactic;
    memory.nextAttack = generation + attackPause;
  }
}

function startWeather(world: World, center: Position, type: "rain" | "snow", start: number, duration: number) {
  const targets = shuffle(roomTiles(center).filter(point => getObstruction(world, point) !== "full"));
  const anchor = entities.createAnchor(world, {
    POSITION: { ...center }, RENDERABLE: { generation: 0 }, SEQUENCABLE: { states: {} }, SPRITE: none,
  });
  const limited = type === "snow" ? targets.slice(0, Math.floor(targets.length * 3 / 16)) : targets;
  createSequence<"weather", WeatherSequence>(world, anchor, "weather", "weatherStorm", {
    local: { targets: limited, perTick: 0 },
    position: center, generation: -1, intensity: 1, drops: [], type, start, end: start + duration,
  });
  createSequence(world, anchor, "dispose", "entityDispose", {
    delay: duration * world.metadata.gameEntity.REFERENCE.tick + 7500,
  });
  registerEntity(world, anchor);
  return world.getEntityId(anchor);
}

function floodEdge(world: World, memory: LargeGiantFight) {
  const center = memory.center;
  const level = world.metadata.gameEntity.LEVEL;
  const frontier = roomTiles(center).flatMap(point => {
    const x = Math.abs(point.x - center.x);
    const y = Math.abs(point.y - center.y);
    if (x <= 1 || y <= 1 || (x <= 6 && y <= 5)) return [];
    if (level.cells[point.x][point.y] === "ice" || hasWater(world, point) ||
        getCellEntities(world, point).some(tile =>
          tile.COLLIDABLE || tile.ATTACKABLE || tile.ENTERABLE || tile.FREEZABLE?.frozen ||
          tile.HARVESTABLE?.resource === "rock")) return [];
    const wallDistance = Math.min(edge.x - x, edge.y - y);
    if (wallDistance > 0 && !orientations.some(side => {
      const neighbor = add(point, orientationPoints[side]);
      return level.cells[neighbor.x][neighbor.y] === "ice" || hasWater(world, neighbor);
    })) return [];
    return [{ point, weight: Math.max(1, 5 - wallDistance) }];
  });

  for (let count = 0; count < 3 && frontier.length; count++) {
    const index = distribution(...frontier.map(cell => cell.weight));
    const [{ point }] = writing(frontier).splice(index, 1);
    writing(memory);
    const flood = memory.flood ??= {};
    for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) {
      const target = add(point, { x: dx, y: dy });
      flood[offsetKey(target)] ??= { point: target, cell: level.cells[target.x][target.y] };
    }
    let snowy = false;
    for (const tile of getCellEntities(world, point)) {
      if (tile.COVERABLE?.type === "snow") {
        snowy = true;
        disposeEntity(world, tile);
      } else if (["beach", "sand", "rubble"].includes(tile.HARVESTABLE?.resource ?? "")) disposeEntity(world, tile);
    }
    placeTrenchWater(world, point);
    if (snowy) {
      const flooded = flood[offsetKey(point)];
      if (flooded.cell !== "snow") writing(flooded).snow = true;
      applySnow(world, point);
    }
  }
}

function fireDisc(world: World, giant: TypedEntity<"BELONGABLE">, center: Position, facing: Orientation, lane: number, audible: boolean) {
  const side = orientationPoints[facing];
  const flight = side.x ? edge.x : edge.y;
  const middle = add(center, side.x ? { x: 0, y: lane } : { x: lane, y: 0 });
  const origin = add(middle, { x: side.x * flight, y: side.y * flight });
  const target = add(middle, { x: -side.x * flight, y: -side.y * flight });
  // A midpoint keeps the wide room's horizontal shots traveling through the arena.
  const disc = shootHoming(world, giant, { type: "rubyDisc", positions: [middle, target], ttl: 2 * flight + 1 }, origin, audible);
  writing(disc.BELONGABLE).faction = giant.BELONGABLE.faction;
  writing(disc.ORIENTABLE).facing = invertOrientation(facing);
}

function advanceRoom(world: World, giant: TypedEntity<"POSITION" | "BELONGABLE">, memory: LargeGiantFight, generation: number) {
  if (!memory.room) {
    if (generation < memory.nextHazard) return;
    const type = hazards[distribution(
      ...[averageArrowDuration, weatherDuration, quietDuration, weatherDuration, discDuration].map(phaseWeight)
    )];
    writing(memory);
    memory.room = { type, start: generation };
    if (type === "arrows") {
      const facing = choice(...orientations);
      const across = orientationPoints[facing].x ? edge.y : edge.x;
      writing(memory.room);
      Object.assign(memory.room, {
        facing, lanes: shuffle(range(-across, across)),
        flight: orientationPoints[facing].x ? edge.x : edge.y,
      });
    } else if (type === "snow" || type === "rain") {
      writing(memory.room);
      memory.room.weather = startWeather(world, memory.center, type, generation, weatherDuration);
      writing(memory);
      writing((memory.weather ??= [])).push(memory.room.weather);
    }
  }
  const room = memory.room;
  const { type, start, facing, weather, flight } = room;
  const elapsed = generation - start;
  let duration = type === "quiet" ? quietDuration : weatherDuration;
  if (type === "arrows") {
    const side = orientationPoints[facing!];
    duration = arrowDuration(flight!);
    if (elapsed + flight! <= duration && elapsed % 2 === 0) {
      const position = add(memory.center, { x: side.x * edge.x, y: side.y * edge.y });
      const across = side.x ? edge.y : edge.x;
      for (let shot = 0; shot < 7; shot++) {
        writing(room);
        if (!room.lanes?.length) room.lanes = shuffle(range(-across, across));
        const lane = writing(room.lanes).pop()!;
        shootArrow(world, giant, { ITEM: {
          skill: "bow", material: "ruby", amount: 1, carrier: world.getEntityId(giant), bound: true,
        } }, {
          ORIENTABLE: { facing: invertOrientation(facing!) },
          POSITION: add(position, side.x ? { x: 0, y: lane } : { x: lane, y: 0 }),
        }, { range: 2 * flight!, spend: false, damage: 2 });
      }
    }
  } else if (type === "discs") {
    duration = discDuration;
    const lines = room.discLines ?? [];
    for (const { facing, lane } of lines)
      fireDisc(world, giant, memory.center, facing, lane, false);
    writing(room);
    room.discLines = lines.filter(line => elapsed < line.last);

    if (elapsed >= 0 && elapsed < discFiringTicks) {
      writing(room);
      const sides = room.discSides ??= shuffle([...orientations]);
      const pair = elapsed % 2;
      for (let index = 0; index < 2; index++) {
        const facing = sides[pair * 2 + index];
        const across = orientationPoints[facing].x ? edge.y : edge.x;
        const parallel = random(0, 1) === 1;
        const previous = lines.find(line => line.facing === facing);
        const lane = choice(...range(1 - across, across - 1).filter(candidate =>
          !previous || Math.abs(candidate - previous.lane) > Number(parallel)
        ));
        if (parallel) {
          for (const offset of [-1, 0, 1])
            fireDisc(world, giant, memory.center, facing, lane + offset, index === 0 && offset === 0);
        } else {
          fireDisc(world, giant, memory.center, facing, lane, index === 0);
          writing(room.discLines).push({ facing, lane, last: elapsed + 2 });
        }
      }
    }
  } else if ((type === "snow" || type === "rain") && elapsed < duration) {
    const rain = type === "rain";
    const anchor = world.assertById(weather);
    const local = getSequence(world, anchor, "weather")!.args.local!;
    const intensity = (age: number) => Math.max(0, Math.min(age / 6, (duration - age) / 8, 1));
    if (rain) {
      writing(local).perTick = Math.floor(32 * intensity(elapsed));
      if (elapsed % 2 === 0 && intensity(elapsed) >= 1 / 3) floodEdge(world, memory);
    } else {
      const remainingWeight = range(elapsed, duration - 1).reduce((sum, age) => sum + intensity(age), 0);
      writing(local).perTick = Math.ceil(local.targets.length * intensity(elapsed) / remainingWeight);
    }
  }
  if (elapsed >= duration) {
    writing(memory);
    delete memory.room;
    memory.nextHazard = generation + roomPause;
  }
}

function restoreArenaFloor(world: World, memory: LargeGiantFight) {
  const level = world.metadata.gameEntity.LEVEL;
  for (const { point, cell, snow } of Object.values(memory.flood ?? {})) {
    const { x, y } = point;
    if (level.cells[x][y] === cell) continue;
    for (const tile of getCellEntities(world, point)) {
      if (tile.FREEZABLE || tile.IMMERSIBLE ||
          ["beach", "sand", "rubble"].includes(tile.HARVESTABLE?.resource ?? "")) disposeEntity(world, tile);
    }
    writing(level.cells[x])[y] = cell;
    if (cell !== "air") registerEntity(world, createCell(world, point, cell, "visible", false).cell);
    if (snow && !isSnowy(world, point)) registerEntity(world, applySnow(world, point));
  }
  writing(memory);
  memory.flood = {};
  const spawners = getGiantSpawners(world);
  if (!spawners.length) writing(spawners).push(...placeGiantSpawners(world, memory.center));
  const sites = new Set(spawners.map(spawner => offsetKey(spawner.POSITION)));
  for (const radius of giantRingRadii) for (const point of giantRingCells(memory.center, radius)) {
    if (sites.has(offsetKey(point))) continue;
    const cells = getCellEntities(world, point);
    if (cells.some(tile => tile.HARVESTABLE?.resource === "rubble" || (tile.COLLIDABLE && !tile.FRAGMENT))) continue;
    writing(level.cells[point.x])[point.y] = "rubble";
    registerEntity(world, createCell(world, point, "rubble", "visible", false).cell);
  }
}

function stopLargePhases(world: World, giant: TypedEntity<"POSITION">, memory: LargeGiantFight) {
  const tornado = world.getEntityById(memory.tactic?.type === "tornado" ? memory.tactic.id : undefined);
  if (tornado) disposeTornado(world, tornado);
  for (const id of [...memory.fires.map(({ id }) => id), ...(memory.weather ?? [])]) {
    const entity = world.getEntityById(id);
    if (entity) disposeEntity(world, entity);
  }
  writing(memory);
  memory.fires = [];
  memory.weather = [];
  delete memory.tactic;
  delete memory.room;
  const owner = world.getEntityId(giant);
  for (const cast of world.getEntities(["CASTABLE", "POSITION"])) {
    if (cast.CASTABLE.caster !== owner || cast === giant) continue;
    const sequence = getSequence(world, cast, "spell");
    if (sequence?.name !== "giantMegaSpell") continue;
    clearMegaSpell(world, cast, sequence);
    disposeSequence(world, cast, "spell");
  }
  for (const arrow of world.getEntities(["PROJECTILE"])) {
    if (getSequence(world, arrow, "arrow")?.args.caster === owner) disposeEntity(world, arrow);
  }
  for (const disc of world.getEntities(["HOMING", "CASTABLE"])) {
    if (disc.HOMING.type === "rubyDisc" && disc.CASTABLE.caster === owner) disposeEntity(world, disc);
  }
  setGiantCharge(world, giant, false);
}

export const largeGiantFight: Sequence<{ step: "fight"; memory: LargeGiantFight }, "POSITION" | "BELONGABLE"> = (world, giant, state) => {
  const { memory } = state.args;
  const inRoom = (position: Position) => isInsideGiantArena(memory.center, position);
  const hero = world.metadata.warpPlayer
    ? getClosestPlayer(world, giant.POSITION, [], inRoom)
    : world.getEntity(["PLAYER", "POSITION"]);
  const generation = world.metadata.gameEntity.RENDERABLE.generation;
  if (isDead(world, giant)) {
    stopLargePhases(world, giant, memory);
    return { finished: true, updated: true };
  }
  if (!hero || isDead(world, hero)) {
    if (!memory.interrupted) {
      stopLargePhases(world, giant, memory);
      writing(memory);
      memory.interrupted = true;
    }
    if (!memory.resetFlood && (world.metadata.warpPlayer
      ? !world.getEntities(["PLAYER", "POSITION"]).some(player =>
          player.PLAYER.connected !== false && inRoom(player.POSITION))
      : hero?.PLAYER.ghost && !inRoom(hero.POSITION))) {
      restoreArenaFloor(world, memory);
      writing(memory);
      memory.resetFlood = true;
    }
    return { finished: false, updated: false };
  }
  if (memory.interrupted) {
    if (!inRoom(hero.POSITION)) {
      return { finished: false, updated: false };
    }
    writing(memory);
    delete memory.interrupted;
    delete memory.resetFlood;
    memory.nextAttack = generation + attackPause;
    memory.nextHazard = generation + roomPause;
  }
  const tactic = memory.tactic;
  if (tactic?.id && (tactic.type === "bolt" || tactic.type === "wave")) {
    const cast = world.getEntityById(tactic.id);
    const progress = cast && getSequence(world, cast, "spell")?.args.progress;
    if (progress === undefined || progress >= (tactic.type === "bolt" ? boltRelease : waveRelease)) {
      writing(memory);
      delete memory.tactic;
      memory.nextAttack = generation + attackPause;
    }
  }
  if (memory.last === generation) return { finished: false, updated: false };
  writing(memory);
  memory.last = generation;
  if (memory.weather) memory.weather = memory.weather.filter(id => world.getEntityById(id));
  memory.fires = memory.fires.filter(({ id, end }) => {
    const fire = world.getEntityById(id);
    if (fire && end > generation) return true;
    if (fire) disposeEntity(world, fire);
    return false;
  });
  advanceRoom(world, giant, memory, generation);
  advanceAttack(world, giant, hero, memory, generation);
  return { finished: false, updated: false };
};

export function finishLargeGiant(world: World, giant: TypedEntity<"POSITION">) {
  const center = add(giant.POSITION, { x: 1, y: -1 });
  const chest = world.assertComponents(createCell(world, center, "rubyChest", "visible", false).cell,
    ["POSITION", "INVENTORY"]);
  populateInventory(world, chest, [
    ...Array.from({ length: 99 }, () => ({ stat: "hp" as const, amount: 1 })),
    { stackable: "ingot", amount: 1 },
  ]);
  Object.assign(writing(chest.TOOLTIP!), {
    dialogs: ["You won!!!", "TY for playing", "Hope you like it", "Tell your friends", addBackground([heart])]
      .map(line => createDialog(line)),
    nextDialog: 0, persistent: true, changed: true,
  });
  setIdentifier(world, chest, "giant:reward");
  registerEntity(world, chest);
  const bounds = { x: edge.x + 1, y: edge.y + 1 };
  for (const x of range(-bounds.x, bounds.x)) for (const y of range(-bounds.y, bounds.y)) {
    if (Math.abs(x) !== bounds.x && Math.abs(y) !== bounds.y) continue;
    for (const tile of getCellEntities(world, add(center, { x, y }))) {
      if (tile.SPRITE?.id === barrierSide.id || tile.SPRITE?.id === barrierCorner.id)
        disposeEntity(world, tile);
    }
  }
}
