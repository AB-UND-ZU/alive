import { writing } from "../changes";
import { createCell } from "../../bindings/creation";
import { disc } from "../../game/assets/templates/particles";
import { rage, rage2 } from "../../game/assets/ui";
import { play } from "../../game/sound";
import { spriteRef } from "../../game/assets/spriteIds";
import { giantRatio, giantRingRadii, isInsideGiantArena } from "../../game/levels/glacier/rooms";
import { pixelCircle } from "../../game/math/tracing";
import { Point } from "../../game/math/std";
import { random } from "../decisions";
import { Item } from "../components/item";
import { Pattern } from "../components/behaviour";
import { World } from "../ecs";
import { TypedEntity } from "../entities";
import { getIdentifiersAndComponents, setIdentifier } from "../utils";
import { isDead } from "./damage";
import { getSequence } from "./sequence";
import { getClosestPlayer } from "../players";
import { decayHoming, isHomingActive, shootHoming } from "./homing";
import { getCellEntities, registerEntity } from "./map";
import { getAbilityStats, waveSpeed } from "../../game/balancing/abilities";
import { rerenderEntity } from "./renderer";
import { castSpell } from "./trigger";

export const getGiantSpawners = (world: World) =>
  world.getEntities(["IDENTIFIABLE", "POSITION"]).filter(({ IDENTIFIABLE }) =>
    IDENTIFIABLE.name.startsWith("giant_spawner_") || IDENTIFIABLE.name.startsWith("giant_ring_"));

export const getGiantTowerSpawners = (world: World) =>
  getGiantSpawners(world).filter(({ IDENTIFIABLE }) =>
    IDENTIFIABLE.name.startsWith("giant_ring_2_") ||
    (IDENTIFIABLE.name.startsWith("giant_spawner_") && IDENTIFIABLE.name !== "giant_spawner_center"));

export const giantDrops: Omit<Item, "carrier" | "bound">[] = [
  { consume: "potion", stat: "hp", material: "wood", amount: 1 },
];

export function giantRingPath(center: Point, radius: number, direction: number) {
  const angle = (p: Point) =>
    (Math.atan2((p.x - center.x) * giantRatio, center.y - p.y) + 2 * Math.PI) % (2 * Math.PI);
  return pixelCircle(center, radius, giantRatio).sort((a, b) => direction * (angle(a) - angle(b)));
}

export function giantTowerRoute(center: Point, start: Point, direction = 1) {
  const ring = giantRingPath(center, giantRingRadii[2], direction);
  const from = ring.findIndex(p => p.x === start.x && p.y === start.y);
  return [...ring.slice(from + 1), ...ring.slice(0, from + 1)];
}

export function spawnGiantTowers(world: World, center: Point, group: number, direction: number) {
  for (const spawner of getGiantTowerSpawners(world)) {
    const tower = world.assertComponents(
      createCell(world, spawner.POSITION, "giantTower", "fog", false, { drops: giantDrops }).cell,
      ["POSITION", "BEHAVIOUR", "INVENTORY", "DROPPABLE", "BELONGABLE"]
    );
    writing(tower.BELONGABLE).group = group;
    writing(tower.BEHAVIOUR).patterns = [{
      name: "giant_tower", memory: { path: giantTowerRoute(center, spawner.POSITION, direction) },
    }];
    setIdentifier(world, tower, "giant:tower");
    registerEntity(world, tower);
  }
}

export function readyGiantTowers(world: World) {
  for (const tower of getIdentifiersAndComponents(world, "giant:tower", ["BEHAVIOUR"])) {
    setGiantCharge(world, tower, false);
    writing(tower.BEHAVIOUR).patterns = [];
  }
}

export function switchGiantTowersToHealing(world: World, giant: TypedEntity) {
  const id = world.getEntityId(giant);
  for (const tower of getIdentifiersAndComponents(world, "giant:tower", ["BEHAVIOUR", "BELONGABLE"])) {
    if (isDead(world, tower)) continue;
    setGiantCharge(world, tower, false);
    writing(tower.BELONGABLE).group = id;
    writing(tower.BEHAVIOUR).patterns = [{ name: "giant_tower", memory: {} }];
  }
}

export function setGiantCharge(world: World, unit: TypedEntity, charging: boolean, warning = rage2) {
  if (!unit.TOOLTIP) return;
  writing(unit.TOOLTIP).idle = charging ? warning : undefined;
  writing(unit.TOOLTIP).override = charging ? "idle" : undefined;
  writing(unit.TOOLTIP).changed = true;
  rerenderEntity(world, unit);
  if (charging) play(world, unit, "danger", { intensity: warning === rage2 ? 2 : 1 });
}

export function updateGiantTower(
  world: World, tower: TypedEntity<"POSITION">, pattern: Pattern, generation: number
) {
  const memory = pattern.memory;
  const giant = world.getEntityById(tower.BELONGABLE?.group);
  if (!giant || isDead(world, giant)) {
    if (tower.TOOLTIP?.idle) setGiantCharge(world, tower, false);
    return;
  }
  if (giant.IDENTIFIABLE?.name === "giant_large") {
    const center = getSequence(world, giant, "npc")?.args.memory?.center;
    const hero = world.metadata.warpPlayer && center && giant.POSITION
      ? getClosestPlayer(world, giant.POSITION, [], position => isInsideGiantArena(center, position))
      : world.getEntity(["PLAYER"]);
    if (!hero || isDead(world, hero)) {
      const shot = world.getEntityByIdAndComponents(memory.heal, ["HOMING", "CASTABLE"]);
      if (shot && isHomingActive(world, shot)) {
        writing(shot.CASTABLE).heal = 0;
        decayHoming(world, shot);
      }
      return;
    }
    if (!giant.STATS || !giant.POSITION || giant.STATS.hp >= giant.STATS.maxHp ||
        world.getEntityById(memory.heal)) return;
    const disc = shootHoming(world, tower, {
      type: "healDisc", target: world.getEntityId(giant), positions: [giant.POSITION], ttl: 60,
    });
    writing(disc.CASTABLE).heal = 10;
    writing(memory);
    memory.heal = world.getEntityId(disc);
    return;
  }
  const phase = giant.BEHAVIOUR?.patterns.find(p => p.name === "giant_boss")?.memory.phase;
  if (phase === "maze") {
    const item = { spell: "wave", material: "iron", element: "water" } as const;
    const cooldown = Math.ceil(getAbilityStats(item).duration * waveSpeed / world.metadata.gameEntity.REFERENCE.tick);
    writing(memory);
    memory.waveNext ??= generation + random(2, 4) * cooldown;
    if (generation < memory.waveNext - 3) return;
    if (!tower.TOOLTIP?.idle) {
      setGiantCharge(world, tower, true, rage);
      writing(memory);
      memory.waveNext = generation + 3;
      return;
    }
    if (generation < memory.waveNext) return;
    setGiantCharge(world, tower, false);
    memory.waveNext = generation + random(2, 4) * cooldown;
    const wave = castSpell(world, tower, { ITEM: {
      ...item, carrier: world.getEntityId(tower), bound: true, amount: 1,
    } }, undefined, { volume: 0.65 });
    Object.assign(writing(wave.CASTABLE), { magic: 2, knock: 0, freeze: 5 });
    return;
  }
  if (memory.waveNext !== undefined) {
    writing(memory);
    delete memory.waveNext;
    if (tower.TOOLTIP?.idle) setGiantCharge(world, tower, false);
  }
  if (phase === "maze_charge" || phase === "maze_wave") return;
  if (!memory.path?.length || generation < (memory.next ?? 0)) return;
  writing(memory);
  memory.next = generation + 5;
  const path: Point[] = memory.path;
  const nextTower = path.findIndex(position => getCellEntities(world, position).some(entity =>
    entity.NPC?.type === "giantTower" && !isDead(world, entity)));
  const positions = nextTower === -1 ? path : path.slice(0, nextTower + 1);
  if (!positions.length) return;
  memory.shots = (memory.shots ?? 0) + 1;
  const shot = shootHoming(world, tower, {
    type: "ironDisc", positions, ttl: positions.length + 1,
  });
  writing(shot.CASTABLE).magic = 2;
  if (memory.shots % 3 === 0) {
    writing(shot.CASTABLE).freeze = 6;
    writing(shot.CASTABLE).reproc = shot.CASTABLE.freeze + 2;
    writing(shot.CASTABLE).cascade = tower.BELONGABLE?.group;
    writing(shot).SPRITE = spriteRef(disc.diamond.default);
  }
}
