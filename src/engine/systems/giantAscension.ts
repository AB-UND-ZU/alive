import { writing } from "../changes";
import { createCell, createNpc } from "../../bindings/creation";
import { characterWidth, composeCharacterPixels } from "../../components/Row/characters";
import { previewBounds } from "../../game/assets/halfBlocks";
import { unitDefinitions } from "../../game/balancing/units";
import { colors } from "../../game/assets/colors";
import { customSprite, spriteRef } from "../../game/assets/spriteIds";
import { enemySpawner, none, tombstone2 } from "../../game/assets/sprites";
import { giantFountainSites, giantRingCells, giantRingSites } from "../../game/levels/glacier/giant";
import { giantRingRadii, giantSize } from "../../game/levels/glacier/rooms";
import { add, copy, range } from "../../game/math/std";
import { choice, shuffle } from "../decisions";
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
import { largeGiantWidth, startLargeGiantFight } from "./giantFinal";
import { disposeEntity, getCellEntities, moveEntity, registerEntity } from "./map";
import { rerenderEntity } from "./renderer";
import { Scratches, updateScratches, createSequence, hitScratchDuration } from "./sequence";
import { removeFromInventory } from "./trigger";

const at = (a: Position, b: Position) => a.x === b.x && a.y === b.y;
const redSpawner = spriteRef(enemySpawner);
const pulseSpawner = spriteRef(none);
const block = {
  body: spriteRef(customSprite({ layers: [{ char: "█", color: colors.silver }] })),
  hair: spriteRef(customSprite({ layers: [{ char: "█", color: colors.aqua }] })),
};
type Block = { position: Position; kind: keyof typeof block };
let outline: Block[] | undefined;
function giantOutline() {
  if (outline) return outline;
  const sprite = unitDefinitions.giantBoss.sprite;
  const { left, right, top, bottom } = previewBounds([sprite])!;
  const pixels = composeCharacterPixels(sprite.layers);
  outline = [];
  for (const y of range(top, bottom)) for (const x of range(left, right)) {
    const color = pixels[y * characterWidth + x];
    if (color !== colors.aqua && color !== colors.silver) continue;
    const kind = color === colors.aqua ? "hair" : "body";
    const column = 2 * (x - left) - (right - left + 1);
    const row = y - top - Math.floor((bottom - top) / 2);
    writing(outline).push({ position: { x: column, y: row }, kind },
      { position: { x: column + 1, y: row }, kind });
  }
  return outline;
}
type Debris = { position: Position; kind: "igloo" | "stump" | "fountain" };
type Ring = { steps: Position[][]; tiles: number[] };
type Shot = { id: number; target: Block };
type AscensionMemory = {
  center: Position;
  grave: Position;
  since: number;
  debris: { tiles: Debris[]; applied: number }[];
  vents: number[];
  rings: Ring[];
  ring: number;
  ringStep: number;
  queue: Block[];
  built: number[];
  shots: Shot[];
  lastBeat?: number;
  pulse?: number;
  finishing?: number;
};

export type GiantAscensionSequence = {
  step: "wait" | "quake" | "settle" | "rings" | "build";
  memory: AscensionMemory;
  scratches: Scratches;
};

export const giantBody = (center: Position): Block[] =>
  giantOutline().map(tile => ({ ...tile, position: add(center, tile.position) }));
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
    writing((writing(steps)[step] ??= [])).push(point);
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
  writing(world.metadata.gameEntity.LEVEL.cells[position.x])[position.y] = "air";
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
  writing(anchor.CASTABLE).caster = world.getEntityId(anchor);
  const rubble = iglooFloor(center).filter(point => !at(point, center));
  const rings = [...giantRingRadii].reverse().map(radius =>
    makeRing(center, giantRingCells(center, radius), giantRingSites(center, radius))
  );
  const inner = rubble.filter(point => Math.abs(point.x - center.x) === 2 || point.y !== center.y);
  writing(rings).push(makeRing(center, inner, inner.filter(point => isIglooCorner(center, point))));
  writing(rings).push({ steps: [[center]], tiles: [] });
  createSequence<"npc", GiantAscensionSequence>(world, anchor, "npc", "giantAscension", {
    step: "wait", scratches: {},
    memory: {
      center, grave: copy(grave), since: 0, debris: [], vents: [],
      rings, ring: 0, ringStep: 0, queue: shuffle(giantBody(center).filter(tile => !at(tile.position, grave))),
      built: [], shots: [],
    },
  });
  setIdentifier(world, anchor, "giant_ascension");
  registerEntity(world, anchor);
}

function startGiantQuake(world: World, memory: AscensionMemory) {
  const { center } = memory;
  const clock = world.metadata.gameEntity;
  for (const view of world.getEntities(["VIEWABLE", "RENDERABLE"])) {
    if (!view.VIEWABLE.active) continue;
    writing(view.VIEWABLE).quake = clock.RENDERABLE.generation + 16;
    rerenderEntity(world, view);
  }
  const fountains = giantFountainSites(center).map(site => {
    const points = range(-1, 1).flatMap(x => range(-1, 1).map(y => add(site, { x, y })));
    return shuffle(points).map((position): Debris => ({ position, kind: "fountain" }));
  });
  const stumps = world.getEntities(["POSITION", "HARVESTABLE"])
    .filter(({ POSITION, HARVESTABLE }) => HARVESTABLE.resource === "stump" &&
      Math.abs(POSITION.x - center.x) < giantSize.x / 2 && Math.abs(POSITION.y - center.y) < giantSize.y / 2)
    .map(({ POSITION }): Debris => ({ position: copy(POSITION), kind: "stump" }));
  writing(memory);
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
  writing(level.cells[position.x])[position.y] = cell;
  if (kind === "fountain") writing(level.objects[position.x])[position.y] =
    level.objects[position.x][position.y]?.filter(object => object !== "fountain");
  const ground = createCell(world, position, cell, "visible", false).cell;
  registerEntity(world, ground);
  if (kind === "fountain") moveOffBlock(world, position);
}

function moveOffBlock(world: World, position: Position) {
  for (const hero of getCellEntities(world, position)) {
    if (!hero.PLAYER || !hero.POSITION || hero.PLAYER.connected === false) continue;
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
  const root = createNpc(world, "giantBoss", add(memory.center, { x: -1, y: 1 }), "giant_large");
  writing(root.BEHAVIOUR).patterns = [];
  writing(root).SPRITE = block.body;
  writing(root).FOG = { type: "float", visibility: "visible", fixed: true };
  Object.assign(writing(root.STATS), {
    hp: 2000, maxHp: 2000, armor: 0, resist: -4, scale: largeGiantWidth + 2,
    offsetX: memory.center.x + 0.5 - root.POSITION.x, offsetY: memory.center.y + 6 - root.POSITION.y,
  });
  for (const id of [...root.INVENTORY.items]) {
    const item = world.assertByIdAndComponents(id, ["ITEM"]);
    if (item.ITEM.bound) continue;
    removeFromInventory(world, root, item);
    disposeEntity(world, item);
  }
  world.removeComponentFromEntity(root, "DROPPABLE", false);
  world.removeComponentFromEntity(root, "REMAINABLE", false);
  world.addComponentToEntity(root, "VANISHABLE", {
    type: "plant", color: colors.fuchsia, decayed: false,
    cells: [],
  });
  const rootId = world.getEntityId(root);
  world.addComponentToEntity(root, "STRUCTURABLE", {});
  world.addComponentToEntity(root, "FRAGMENT", { structure: rootId });
  const pieces = [...memory.built];
  const last = giantBody(memory.center).find(tile => at(tile.position, memory.grave));
  if (last && !at(root.POSITION, memory.grave)) writing(pieces).push(placeGiantBlock(world, last));
  for (const id of pieces) {
    const tile = world.assertByIdAndComponents(id, ["POSITION", "RENDERABLE"]);
    if (at(tile.POSITION, root.POSITION)) disposeEntity(world, tile);
    else {
      world.addComponentToEntity(tile, "FRAGMENT", { structure: rootId });
      world.addComponentToEntity(tile, "SEQUENCABLE", { states: {} });
      world.addComponentToEntity(tile, "SHOOTABLE", { shots: 0 });
      world.addComponentToEntity(tile, "DROPPABLE", { decayed: false });
    }
  }
  const grave = getCellEntities(world, memory.grave).find(tile => tile.SPRITE?.id === tombstone2.id);
  if (grave) disposeEntity(world, grave);
  registerEntity(world, root);
  moveOffBlock(world, root.POSITION);
  startLargeGiantFight(world, root, memory.center);
}

export const giantAscension: Sequence<GiantAscensionSequence, "POSITION" | "CASTABLE"> = (world, anchor, state) => {
  const { memory, step } = state.args;
  const tick = world.metadata.gameEntity.REFERENCE.tick;
  const age = state.elapsed - memory.since;
  const advance = (next: GiantAscensionSequence["step"]) => {
    writing(state.args);
    state.args.step = next;
    writing(memory);
    memory.since = state.elapsed;
    return { finished: false, updated: true };
  };
  const idle = { finished: false, updated: updateScratches(world, state) };
  if (world.metadata.presentation) return idle;
  if (step === "wait") {
    if (age < 3 * tick) return idle;
    startGiantQuake(world, memory);
    return advance("quake");
  }
  if (step === "quake") {
    const duration = 16 * tick;
    let updated = idle.updated;
    for (const batch of memory.debris) {
      const index = Math.min(batch.tiles.length, Math.floor(age / duration * batch.tiles.length));
      for (const debris of batch.tiles.slice(batch.applied, index)) {
        replaceDebris(world, memory, debris);
        const offset = { x: debris.position.x - anchor.POSITION.x, y: debris.position.y - anchor.POSITION.y };
        if (debris.kind === "igloo") for (const side of orientations) {
          const name = `rubble-${offset.x}-${offset.y}-${side}`;
          writing(state.args.scratches)[name] = { offset, side, color: colors.aqua, end: state.elapsed + hitScratchDuration };
        }
        updated = true;
      }
      writing(batch).applied = index;
    }
    if (updated && !world.metadata.headless) updateScratches(world, state);
    if (age < duration) return { finished: false, updated };
    return advance("settle");
  }
  if (step === "settle") {
    if (age < 2 * tick) return idle;
    return advance("rings");
  }
  if (step === "rings") {
    if (age < tick / 5) return idle;
    writing(memory);
    memory.since += tick / 5;
    const ring = memory.rings[memory.ring];
    writing(ring.tiles).push(...ring.steps[memory.ringStep].map(point => laySpawner(world, point)));
    memory.ringStep += 1;
    if (memory.ringStep >= ring.steps.length) {
      writing(memory);
      memory.ring += 1;
      memory.ringStep = 0;
      if (memory.ring >= memory.rings.length) {
        // The construction footprint pushes prisms as well as the hero.
        writing(anchor.BELONGABLE!).faction = "hostile";
        Object.assign(writing(anchor.CASTABLE), { knock: 1, retrigger: 1, reproc: 1, outwardKnock: true });
        for (const { position } of giantBody(memory.center)) {
          const vent = entities.createAoe(world, {
            POSITION: position, EXERTABLE: { castable: world.getEntityId(anchor) },
          });
          registerEntity(world, vent);
          writing(memory.vents).push(world.getEntityId(vent));
        }
        return advance("build");
      }
    }
    return { finished: false, updated: true };
  }

  // Show one ring at a time, then let the whole arena go dark between pulses.
  const pulseLength = tick * 2;
  const frames = memory.rings.length + 1;
  const pulse = Math.floor((age % pulseLength) / (pulseLength / frames)) - 1;
  if (pulse !== memory.pulse) {
    memory.rings.forEach((ring, index) => {
      if (memory.pulse !== undefined && index !== memory.pulse && index !== pulse) return;
      for (const id of ring.tiles) {
        const tile = world.getEntityByIdAndComponents(id, ["SPRITE", "RENDERABLE"]);
        if (!tile) continue;
        writing(tile).SPRITE = index === pulse ? redSpawner : pulseSpawner;
        rerenderEntity(world, tile);
      }
    });
    writing(memory);
    memory.pulse = pulse;
    writing(idle).updated = true;
  }

  writing(memory);
  memory.shots = memory.shots.filter(shot => {
    const disc = world.getEntityByIdAndComponents(shot.id, ["POSITION"]);
    if (disc && at(disc.POSITION, shot.target.position)) {
      writing(memory.built).push(placeGiantBlock(world, shot.target));
      return false;
    }
    if (disc) return true;
    writing(memory.queue).push(shot.target);
    return false;
  });
  const finalShot = world.getEntityByIdAndComponents(memory.finishing, ["HOMING", "POSITION"]);
  if (memory.finishing !== undefined &&
      (!finalShot || (finalShot.HOMING.positions.length === 1 && at(finalShot.POSITION, memory.grave)))) {
    for (const vent of memory.vents) disposeEntity(world, world.assertById(vent));
    writing(memory);
    memory.vents = [];
    awakenLargeGiant(world, memory);
    const caster = world.getEntityId(anchor);
    for (const disc of world.getEntities(["HOMING", "CASTABLE"]))
      if (disc.HOMING.type === "giantBlock" && disc.CASTABLE.caster === caster) disposeEntity(world, disc);
    for (const ring of memory.rings) for (const id of ring.tiles) {
      const tile = world.getEntityById(id);
      if (tile) disposeEntity(world, tile);
    }
    writing(anchor.CASTABLE).caster = -1;
    return { finished: true, updated: true };
  }
  const beat = Math.floor(age / pulseLength);
  if (beat === 0 || pulse !== memory.rings.length - 1 ||
      beat === memory.lastBeat || memory.finishing !== undefined) return idle;
  memory.lastBeat = beat;
  const body = giantBody(memory.center).filter(tile => !at(tile.position, memory.grave));
  const last = memory.queue.length === 0 && memory.shots.length === 0;
  for (const side of ["left", "down", "right"] as const) {
    const target = writing(memory.queue).pop();
    const destination = last ? memory.grave : (target ?? choice(...body)).position;
    const positions = last ? [add(memory.grave, orientationPoints[side]), destination] : [destination];
    const disc = shootHoming(world, anchor, { type: "giantBlock", positions, ttl: 40 }, memory.grave, side === "left");
    const id = world.getEntityId(disc);
    if (target) writing(memory.shots).push({ id, target });
    writing(memory);
    if (last && side === "right") memory.finishing = id;
  }
  return { finished: false, updated: true };
};
