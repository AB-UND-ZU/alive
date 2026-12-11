import { createCell, createNpc } from "../../bindings/creation";
import { colors } from "../../game/assets/colors";
import { customSprite, spriteRef } from "../../game/assets/spriteIds";
import { enemySpawner, none, tombstone2 } from "../../game/assets/sprites";
import { recolorSprite } from "../../game/assets/ui";
import { giantFountainSites, giantRingCells, giantRingSites } from "../../game/levels/glacier/giant";
import { giantRingRadii, giantSize } from "../../game/levels/glacier/rooms";
import { relativeOrientations } from "../../game/math/path";
import { add, choice, copy, range, shuffle } from "../../game/math/std";
import { entities } from "..";
import { getEmptyCastable } from "../components/castable";
import { orientations, orientationPoints } from "../components/orientable";
import { Position } from "../components/position";
import { Sequence } from "../components/sequencable";
import { World } from "../ecs";
import { TypedEntity } from "../entities";
import { getIdentifierAndComponents, setIdentifier } from "../utils";
import { findNearbyDroppable } from "./drop";
import { shootHoming } from "./homing";
import { disposeEntity, getCellEntities, moveEntity, registerEntity } from "./map";
import { rerenderEntity } from "./renderer";
import { createScratchParticle, createSequence, hitScratchDuration } from "./sequence";
import { removeFromInventory } from "./trigger";

const at = (a: Position, b: Position) => a.x === b.x && a.y === b.y;
const redSpawner = spriteRef(enemySpawner);
const pulseSpawner = spriteRef(recolorSprite(enemySpawner, { [colors.red]: colors.fuchsia }));
const block = {
  body: spriteRef(customSprite({ layers: [{ char: "█", color: colors.silver }] })),
  hair: spriteRef(customSprite({ layers: [{ char: "█", color: colors.aqua }] })),
};
const silhouette = [
  "    @@      ",
  "  ##@@####  ",
  "###@@   ####",
  "##@@    ####",
  "####    ####",
  "####    ####",
  "  ########  ",
  "    ####    ",
  "############",
  "    ####    ",
  "    ####    ",
];

type Block = { position: Position; kind: keyof typeof block };
type Debris = { position: Position; kind: "igloo" | "stump" | "fountain" };
type Ring = { steps: Position[][]; tiles: number[] };
type Shot = { id: number; target: Block };
type AscensionMemory = {
  center: Position;
  grave: Position;
  since: number;
  debris: { tiles: Debris[]; applied: number }[];
  vents: number[];
  scratches: Record<string, number>;
  rings: Ring[];
  ring: number;
  ringStep: number;
  queue: Block[];
  built: number[];
  shots: Shot[];
  lastBeat?: number;
  pulse?: number;
  overlap?: number;
  finishing?: number;
};

export type GiantAscensionSequence = {
  step: "wait" | "quake" | "settle" | "rings" | "build";
  memory: AscensionMemory;
};

const giantBody = (center: Position) => silhouette.flatMap((row, y) =>
  [...row].flatMap((symbol, x): Block[] => symbol === " " ? [] : [{
    position: add(center, { x: x - 6, y: y - 5 }),
    kind: symbol === "@" ? "hair" : "body",
  }])
);
const iglooFloor = (center: Position) => range(-2, 2).flatMap(x =>
  range(-1, 1).map(y => add(center, { x, y }))
);
const isIglooCorner = (center: Position, point: Position) =>
  Math.abs(point.x - center.x) === 2 && Math.abs(point.y - center.y) === 1;

function makeRing(center: Position, cells: Position[], spawners: Position[]): Ring {
  const angle = (p: Position) => Math.atan2(p.x - center.x, center.y - p.y);
  const circle = [...cells].sort((a, b) => angle(a) - angle(b));
  const starts = spawners.map(site => circle.findIndex(point => at(point, site)));
  const steps: Position[][] = [];
  circle.forEach((point, index) => {
    const step = Math.min(...starts.map(start => {
      const gap = Math.abs(index - start);
      return Math.min(gap, circle.length - gap);
    }));
    (steps[step] ??= []).push(point);
  });
  return { steps, tiles: [] };
}

function laySpawner(world: World, position: Position) {
  for (const entity of getCellEntities(world, position)) {
    const name = entity.IDENTIFIABLE?.name;
    if (entity.SPRITE?.id === enemySpawner.id || name?.startsWith("giant_spawner_") || name?.startsWith("giant_ring_")) {
      if (!entity.BEHAVIOUR) return world.getEntityId(entity);
      disposeEntity(world, entity);
    } else if (entity.HARVESTABLE?.resource === "rubble" || entity.HARVESTABLE?.resource === "stump" ||
      entity.SPRITE?.id.startsWith("fossil_tree")) disposeEntity(world, entity);
  }
  world.metadata.gameEntity.LEVEL.cells[position.x][position.y] = "air";
  const floor = entities.createGround(world, {
    POSITION: copy(position), FOG: { type: "terrain", visibility: "visible" },
    RENDERABLE: { generation: 0 }, SPRITE: enemySpawner,
  });
  registerEntity(world, floor);
  return world.getEntityId(floor);
}

export function startGiantAscension(world: World, giant: TypedEntity<"POSITION">) {
  const center: Position | undefined = giant.BEHAVIOUR?.patterns[0]?.memory.center;
  if (!center) return;
  const grave = getIdentifierAndComponents(world, "giant:grave", ["POSITION"])?.POSITION ??
    add(center, { x: 0, y: 3 });
  const anchor = entities.createSpell(world, {
    BELONGABLE: { faction: "wild" }, CASTABLE: getEmptyCastable(world, giant), ORIENTABLE: {},
    POSITION: copy(center), RENDERABLE: { generation: 0 }, SEQUENCABLE: { states: {} }, SPRITE: none,
  });
  anchor.CASTABLE.caster = world.getEntityId(anchor);
  const rubble = iglooFloor(center).filter(point => !at(point, center));
  const rings = [...giantRingRadii].reverse().map(radius =>
    makeRing(center, giantRingCells(center, radius), giantRingSites(center, radius))
  );
  const inner = rubble.filter(point => Math.abs(point.x - center.x) === 2 || point.y !== center.y);
  rings.push(makeRing(center, inner, inner.filter(point => isIglooCorner(center, point))));
  rings.push({ steps: [[center]], tiles: [] });
  createSequence<"npc", GiantAscensionSequence>(world, anchor, "npc", "giantAscension", {
    step: "wait",
    memory: {
      center, grave: copy(grave), since: 0, debris: [], vents: [], scratches: {},
      rings, ring: 0, ringStep: 0, queue: shuffle(giantBody(center).filter(tile => !at(tile.position, grave))),
      built: [], shots: [],
    },
  });
  setIdentifier(world, anchor, "giant_ascension");
  registerEntity(world, anchor);
}

function startGiantQuake(world: World, anchor: TypedEntity<"CASTABLE">, memory: AscensionMemory) {
  const { center } = memory;
  const clock = world.metadata.gameEntity;
  for (const view of world.getEntities(["VIEWABLE", "RENDERABLE"])) {
    if (!view.VIEWABLE.active) continue;
    view.VIEWABLE.quake = clock.RENDERABLE.generation + 16;
    rerenderEntity(world, view);
  }
  Object.assign(anchor.CASTABLE, { knock: 1, retrigger: 1, reproc: 1, outwardKnock: true });
  const fountains = giantFountainSites(center).map(site => {
    const vent = entities.createAoe(world, { POSITION: site, EXERTABLE: { castable: world.getEntityId(anchor) } });
    registerEntity(world, vent);
    memory.vents.push(world.getEntityId(vent));
    const outward = orientationPoints[relativeOrientations(world, center, site)[0]];
    const exit = add(site, outward);
    const points = range(-1, 1).flatMap(x => range(-1, 1).map(y => add(site, { x, y })));
    // Keep an outward step clear until the basin has emptied.
    return [...shuffle(points.filter(point => !at(point, exit))), exit]
      .map((position): Debris => ({ position, kind: "fountain" }));
  });
  const stumps = world.getEntities(["POSITION", "HARVESTABLE"])
    .filter(({ POSITION, HARVESTABLE }) => HARVESTABLE.resource === "stump" &&
      Math.abs(POSITION.x - center.x) < giantSize.x / 2 && Math.abs(POSITION.y - center.y) < giantSize.y / 2)
    .map(({ POSITION }): Debris => ({ position: copy(POSITION), kind: "stump" }));
  memory.debris = [
    shuffle(iglooFloor(center).filter(point => !at(point, center))
      .map((position): Debris => ({ position, kind: "igloo" }))),
    shuffle(stumps), ...fountains,
  ].map(tiles => ({ tiles, applied: 0 }));
}

function replaceDebris(world: World, memory: AscensionMemory, { position, kind }: Debris) {
  for (const tile of getCellEntities(world, position)) {
    const name = tile.IDENTIFIABLE?.name;
    const replace = kind === "igloo" ? name === "giant:iglooWall" || tile.HARVESTABLE?.resource === "rubble" :
      kind === "stump" ? tile.HARVESTABLE?.resource === "stump" :
      !!tile.REFILLABLE || name === "giant:healingFountain" || name === "giant:frozenFountain";
    if (replace) disposeEntity(world, tile);
  }
  if (kind === "igloo" && isIglooCorner(memory.center, position)) {
    laySpawner(world, position);
    return;
  }
  const cell = kind === "fountain" ? "granite" : "rubble";
  const level = world.metadata.gameEntity.LEVEL;
  level.cells[position.x][position.y] = cell;
  if (kind === "fountain") level.objects[position.x][position.y] =
    level.objects[position.x][position.y]?.filter(object => object !== "fountain");
  const ground = createCell(world, position, cell, "visible", false).cell;
  registerEntity(world, ground);
  if (kind === "fountain") moveOffBlock(world, position);
}

function moveOffBlock(world: World, position: Position) {
  const hero = world.getEntity(["PLAYER", "POSITION"]);
  if (hero && at(hero.POSITION, position)) {
    const step = findNearbyDroppable(world, position);
    if (!at(step, position)) moveEntity(world, hero, step);
  }
}

function placeGiantBlock(world: World, tile: Block) {
  const piece = entities.createGround(world, {
    POSITION: copy(tile.position), FOG: { type: "float", visibility: "visible", fixed: true },
    SPRITE: block[tile.kind], RENDERABLE: { generation: 0 },
  });
  world.addComponentToEntity(piece, "COLLIDABLE", {});
  registerEntity(world, piece);
  moveOffBlock(world, tile.position);
  return world.getEntityId(piece);
}

function awakenLargeGiant(world: World, memory: AscensionMemory) {
  const lastTile = giantBody(memory.center).find(tile => at(tile.position, memory.grave));
  const root = createNpc(world, "giantBoss", lastTile?.position ?? add(memory.center, { x: 0, y: 2 }), "giant_large");
  root.BEHAVIOUR.patterns = [];
  root.SPRITE = block[lastTile?.kind ?? "body"];
  root.FOG = { type: "float", visibility: "visible", fixed: true };
  Object.assign(root.STATS, {
    hp: 1000, maxHp: 1000, armor: 2, resist: -2, scale: 12,
    offsetX: memory.center.x - 0.5 - root.POSITION.x, offsetY: memory.center.y + 6 - root.POSITION.y,
  });
  for (const id of [...root.INVENTORY.items]) {
    const item = world.assertByIdAndComponents(id, ["ITEM"]);
    if (item.ITEM.bound) continue;
    removeFromInventory(world, root, item);
    disposeEntity(world, item);
  }
  world.removeComponentFromEntity(root, "REMAINABLE", false);
  const rootId = world.getEntityId(root);
  world.addComponentToEntity(root, "STRUCTURABLE", {});
  world.addComponentToEntity(root, "FRAGMENT", { structure: rootId });
  for (const id of memory.built) {
    const tile = world.assertByIdAndComponents(id, ["POSITION", "RENDERABLE"]);
    if (at(tile.POSITION, root.POSITION)) disposeEntity(world, tile);
    else {
      world.addComponentToEntity(tile, "FRAGMENT", { structure: rootId });
      world.addComponentToEntity(tile, "SEQUENCABLE", { states: {} });
      world.addComponentToEntity(tile, "SHOOTABLE", { shots: 0 });
    }
  }
  const grave = getCellEntities(world, memory.grave).find(tile => tile.SPRITE?.id === tombstone2.id);
  if (grave) disposeEntity(world, grave);
  registerEntity(world, root);
  moveOffBlock(world, root.POSITION);
  const hero = world.getEntity(["PLAYER", "POSITION"]);
  if (hero && hero.POSITION.x >= memory.center.x - 2 && hero.POSITION.x <= memory.center.x + 1 &&
      hero.POSITION.y >= memory.center.y - 3 && hero.POSITION.y <= memory.center.y) {
    const exit = findNearbyDroppable(world, { x: hero.POSITION.x, y: memory.center.y - 6 });
    moveEntity(world, hero, exit);
  }
}

export const giantAscension: Sequence<GiantAscensionSequence, "POSITION" | "CASTABLE"> = (world, anchor, state) => {
  const { memory, step } = state.args;
  const tick = world.metadata.gameEntity.REFERENCE.tick;
  const age = state.elapsed - memory.since;
  const advance = (next: GiantAscensionSequence["step"]) => {
    state.args.step = next;
    memory.since = state.elapsed;
    return { finished: false, updated: true };
  };
  const idle = { finished: false, updated: false };
  if (step === "wait") {
    if (age < 3 * tick) return idle;
    startGiantQuake(world, anchor, memory);
    return advance("quake");
  }
  if (step === "quake") {
    const duration = 16 * tick;
    let updated = false;
    for (const [name, end] of Object.entries(memory.scratches)) {
      if (state.elapsed < end) continue;
      disposeEntity(world, world.assertById(state.particles[name]));
      delete state.particles[name];
      delete memory.scratches[name];
      updated = true;
    }
    for (const batch of memory.debris) {
      const index = Math.min(batch.tiles.length, Math.floor(age / duration * batch.tiles.length));
      for (const debris of batch.tiles.slice(batch.applied, index)) {
        replaceDebris(world, memory, debris);
        const offset = { x: debris.position.x - anchor.POSITION.x, y: debris.position.y - anchor.POSITION.y };
        if (debris.kind === "igloo") for (const side of orientations) {
          const name = `rubble-${offset.x}-${offset.y}-${side}`;
          const particle = createScratchParticle(world, offset, orientationPoints[side], colors.aqua, hitScratchDuration);
          state.particles[name] = world.getEntityId(particle);
          memory.scratches[name] = state.elapsed + hitScratchDuration;
        }
        updated = true;
      }
      batch.applied = index;
    }
    if (age < duration) return { finished: false, updated };
    for (const vent of memory.vents) disposeEntity(world, world.assertById(vent));
    memory.vents = [];
    return advance("settle");
  }
  if (step === "settle") {
    if (age < 2 * tick) return idle;
    return advance("rings");
  }
  if (step === "rings") {
    const elapsedStep = Math.floor(age / (tick / 5));
    if (elapsedStep <= memory.ringStep) return idle;
    const ring = memory.rings[memory.ring];
    ring.tiles.push(...ring.steps[memory.ringStep].map(point => laySpawner(world, point)));
    memory.ringStep += 1;
    if (memory.ringStep >= ring.steps.length) {
      memory.ring += 1;
      memory.ringStep = 0;
      if (memory.ring >= memory.rings.length) return advance("build");
      memory.since = state.elapsed;
    }
    return { finished: false, updated: true };
  }

  const phase = age % tick / tick * memory.rings.length;
  const pulse = Math.floor(phase);
  const overlap = phase - pulse < 0.2 && (pulse > 0 || age >= tick)
    ? (pulse + memory.rings.length - 1) % memory.rings.length : -1;
  if (pulse !== memory.pulse || overlap !== memory.overlap) {
    for (const index of new Set([memory.pulse ?? -1, memory.overlap ?? -1, pulse, overlap])) {
      if (index < 0) continue;
      const sprite = index === pulse || index === overlap ? pulseSpawner : redSpawner;
      for (const id of memory.rings[index].tiles) {
        const tile = world.assertByIdAndComponents(id, ["SPRITE", "RENDERABLE"]);
        tile.SPRITE = sprite;
        rerenderEntity(world, tile);
      }
    }
    memory.pulse = pulse;
    memory.overlap = overlap;
  }

  memory.shots = memory.shots.filter(shot => {
    const disc = world.getEntityByIdAndComponents(shot.id, ["POSITION"]);
    if (disc && at(disc.POSITION, shot.target.position)) {
      memory.built.push(placeGiantBlock(world, shot.target));
      return false;
    }
    if (disc) return true;
    memory.queue.push(shot.target);
    return false;
  });
  const finalShot = world.getEntityByIdAndComponents(memory.finishing, ["HOMING", "POSITION"]);
  if (memory.finishing !== undefined &&
      (!finalShot || (finalShot.HOMING.positions.length === 1 && at(finalShot.POSITION, memory.grave)))) {
    awakenLargeGiant(world, memory);
    const caster = world.getEntityId(anchor);
    for (const disc of world.getEntities(["HOMING", "CASTABLE"]))
      if (disc.HOMING.type === "giantBlock" && disc.CASTABLE.caster === caster) disposeEntity(world, disc);
    for (const ring of memory.rings) for (const id of ring.tiles) {
      const tile = world.assertByIdAndComponents(id, ["SPRITE", "RENDERABLE"]);
      tile.SPRITE = redSpawner;
      rerenderEntity(world, tile);
    }
    anchor.CASTABLE.caster = -1;
    return { finished: true, updated: true };
  }
  // Start one full tick after the first pulse reaches the center.
  const beat = Math.floor(age / tick + 1 / memory.rings.length);
  if (beat < 2 || beat === memory.lastBeat || memory.finishing !== undefined) return idle;
  memory.lastBeat = beat;
  const body = giantBody(memory.center).filter(tile => !at(tile.position, memory.grave));
  const last = memory.queue.length === 0 && memory.shots.length === 0;
  for (const side of ["left", "down", "right"] as const) {
    const target = memory.queue.pop();
    const destination = last ? memory.grave : (target ?? choice(...body)).position;
    const positions = last ? [add(memory.grave, orientationPoints[side]), destination] : [destination];
    const disc = shootHoming(world, anchor, { type: "giantBlock", positions, ttl: 40 }, memory.grave, side === "left");
    const id = world.getEntityId(disc);
    if (target) memory.shots.push({ id, target });
    if (last && side === "right") memory.finishing = id;
  }
  return { finished: false, updated: true };
};
