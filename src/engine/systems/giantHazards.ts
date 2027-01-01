import { writing } from "../changes";
import { createCell } from "../../bindings/creation";
import { warnOn } from "../../game/assets/sprites";
import { giantRatio, giantRingRadii, giantSize } from "../../game/levels/glacier/rooms";
import { add } from "../../game/math/std";
import { random, shuffle } from "../decisions";
import { entities } from "..";
import { Position } from "../components/position";
import { World } from "../ecs";
import { TypedEntity } from "../entities";
import { getIdentifiers, setIdentifier } from "../utils";
import { isDead } from "./damage";
import { getEnterable } from "./enter";
import { getGiantSpawners, giantRingPath, giantDrops } from "./giantTowers";
import { disposeEntity, disposeSequence, getCellEntities, moveEntity, registerEntity } from "./map";
import { createSequence, getSequence } from "./sequence";
import { showSpawnerCountdown, spawnerCountdownTicks } from "./spawner";
import { createTornado, disposeTornado } from "./tornado";

const giantFleeDuration = 90_000;
const giantRetryDuration = 60_000;
const hazardPace = 4 / 3;
const iceRainInterval = 10_000;
const tornadoInterval = 20_000;

export type GiantHazards = {
  started: number;
  short?: boolean;
  sites: number[];
  pending?: number;
  countdown?: number;
  tornadoes: { id: number; index: number; started: number }[];
  windPath?: Position[];
};

function spawnPrisms(world: World, state: GiantHazards, tick: number) {
  const occupied = (position: Position) => !!getEnterable(world, position) ||
    getCellEntities(world, position).some(entity => (entity.NPC || entity.PLAYER) && !isDead(world, entity));
  if (state.pending === undefined) {
    writing(state);
    state.pending = state.sites.find(id => {
      const spawner = world.getEntityByIdAndComponents(id, ["POSITION"]);
      return spawner && !occupied(spawner.POSITION);
    });
    state.countdown = tick + spawnerCountdownTicks * 2;
  }
  const spawner = world.getEntityByIdAndComponents(state.pending, ["POSITION"]);
  if (!spawner) return;

  const remaining = state.countdown! - tick;
  if (remaining > 0) {
    if (remaining % 2 === 0) showSpawnerCountdown(world, spawner, remaining / 2);
    return;
  }
  const id = state.pending;
  writing(state);
  delete state.pending;
  if (occupied(spawner.POSITION)) return;
  showSpawnerCountdown(world, spawner, 0);
  const prism = world.assertComponents(
    createCell(world, spawner.POSITION, "diamondPrism", "fog", false, { drops: giantDrops, weapon: "wood" }).cell,
    ["POSITION"]
  );
  setIdentifier(world, prism, "giant:prism");
  registerEntity(world, prism);
  state.sites = state.sites.filter(site => site !== id);
}

function addRain(world: World, boss: TypedEntity, center: Position, elapsed: number, tick: number, short: boolean) {
  const interval = short ? iceRainInterval / 2 : iceRainInterval / hazardPace;
  const duration = short ? giantRetryDuration : giantFleeDuration;
  const step = Math.min(
    Math.floor(elapsed / interval),
    Math.ceil((duration - elapsed) / interval)
  );
  if (!step) return;
  const count = short ? step : Math.floor((step + tick % 2) / 2);
  for (let i = 0; i < count; i++) {
    const position = add(center, {
      x: random(-(giantSize.x - 1) / 2, (giantSize.x - 1) / 2),
      y: random(-(giantSize.y - 1) / 2, (giantSize.y - 1) / 2),
    });
    if (getCellEntities(world, position).some(e => e.IDENTIFIABLE?.name === "giant:warning")) continue;
    const marker = entities.createGround(world, {
      POSITION: position, FOG: { type: "float", visibility: "visible" },
      RENDERABLE: { generation: 0 }, SPRITE: warnOn,
    });
    world.addComponentToEntity(marker, "SEQUENCABLE", { states: {} });
    createSequence(world, marker, "dispose", "artilleryWarning", { iceCaster: world.getEntityId(boss) });
    setIdentifier(world, marker, "giant:warning");
    registerEntity(world, marker);
  }
}

function spinTornadoes(world: World, center: Position, state: GiantHazards, direction: number, tick: number, elapsed: number) {
  writing(state);
  const path = state.windPath ??= giantRingPath(center, giantRingRadii[1], -direction);
  const previous = state.tornadoes.at(-1);
  const interval = state.short ? tornadoInterval : tornadoInterval / hazardPace;
  if (state.tornadoes.length < (state.short ? 1 : 2) && elapsed >= (state.tornadoes.length + 1) * interval) {
    let index = random(0, path.length - 1);
    if (previous) {
      const point = path[previous.index];
      const angle = Math.atan2((point.x - center.x) * giantRatio, center.y - point.y) -
        direction * 2 * Math.PI / 3;
      const radius = giantRingRadii[1];
      const target = add(center, { x: Math.sin(angle) * radius / giantRatio, y: -Math.cos(angle) * radius });
      const distance = (p: Position) => Math.hypot((p.x - target.x) * giantRatio, p.y - target.y);
      index = path.reduce((best, p, i) => distance(p) < distance(path[best]) ? i : best, 0);
    }
    const tornado = createTornado(world, path[index]);
    registerEntity(world, tornado);
    writing(state.tornadoes).push({ id: world.getEntityId(tornado), index, started: tick });
  }
  for (const [index, wind] of state.tornadoes.entries()) {
    const tornado = world.getEntityByIdAndComponents(wind.id, ["POSITION"]);
    const sequence = tornado && getSequence(world, tornado, "tornado");
    if (!tornado || !sequence) continue;
    const remaining = (state.short ? giantRetryDuration : giantFleeDuration - (1 - index) * interval) - elapsed;
    if (remaining <= 0) {
      disposeTornado(world, tornado);
      continue;
    }
    const age = tick - wind.started;
    const growth = age * (state.short ? 1 : hazardPace);
    writing(sequence.args).radius = Math.min(2, 1 + Math.floor(growth / 22), Math.ceil(remaining / (interval / 2)));
    if (age > 0 && age % 6 === 0) {
      writing(wind).index = (wind.index + 1) % path.length;
      moveEntity(world, tornado, path[wind.index]);
    }
  }
}

export function startGiantHazards(world: World, short = false): GiantHazards {
  return {
    started: world.metadata.gameEntity.RENDERABLE.generation,
    short,
    sites: shuffle(getGiantSpawners(world)
      .filter(spawner => spawner.IDENTIFIABLE.name !== "giant_spawner_center" && !getEnterable(world, spawner.POSITION))
      .map(world.getEntityId)),
    tornadoes: [],
  };
}

export function updateGiantHazards(world: World, boss: TypedEntity, center: Position, state: GiantHazards, direction: number) {
  const tick = world.metadata.gameEntity.RENDERABLE.generation;
  const elapsed = (tick - state.started) * world.metadata.gameEntity.REFERENCE.tick;
  const duration = state.short ? giantRetryDuration : giantFleeDuration;
  if (elapsed >= duration) return true;
  spawnPrisms(world, state, tick);
  addRain(world, boss, center, elapsed, tick, !!state.short);
  spinTornadoes(world, center, state, direction, tick, elapsed);
  return false;
}

export function clearGiantHazards(world: World, state: GiantHazards | undefined) {
  for (const { id } of state?.tornadoes ?? []) {
    const tornado = world.getEntityById(id);
    if (tornado) disposeTornado(world, tornado);
  }
  for (const warning of getIdentifiers(world, "giant:warning")) disposeEntity(world, warning, false);
  const spawner = world.getEntityById(state?.pending);
  if (spawner) disposeSequence(world, spawner, "message");
}
