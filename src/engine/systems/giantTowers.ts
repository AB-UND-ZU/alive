import { createCell, populateInventory } from "../../bindings/creation";
import { disc } from "../../game/assets/templates/particles";
import { rage, rage2 } from "../../game/assets/ui";
import { play } from "../../game/sound";
import { spriteRef } from "../../game/assets/spriteIds";
import { giantRatio, giantRingRadii } from "../../game/levels/glacier/rooms";
import { pixelCircle } from "../../game/math/tracing";
import { Point, random } from "../../game/math/std";
import { Item } from "../components/item";
import { Pattern } from "../components/behaviour";
import { World } from "../ecs";
import { TypedEntity } from "../entities";
import { getIdentifiersAndComponents, setIdentifier } from "../utils";
import { isDead } from "./damage";
import { shootHoming } from "./homing";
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
    tower.BELONGABLE.group = group;
    tower.BEHAVIOUR.patterns = [{
      name: "giant_tower", memory: { path: giantTowerRoute(center, spawner.POSITION, direction) },
    }];
    setIdentifier(world, tower, "giant:tower");
    registerEntity(world, tower);
  }
}

export function switchGiantTowersToBeams(world: World) {
  const towers = getIdentifiersAndComponents(world, "giant:tower", ["POSITION", "INVENTORY", "BEHAVIOUR"]);
  for (const tower of towers) {
    if (isDead(world, tower)) continue;
    setGiantCharge(world, tower, false);
    populateInventory(world, tower, [], [{ spell: "beam", material: "diamond", amount: 1, bound: true }]);
    tower.BEHAVIOUR.patterns = [{ name: "orb", memory: { stationary: true } }];
  }
}

export function setGiantCharge(world: World, unit: TypedEntity, charging: boolean, warning = rage2) {
  if (!unit.TOOLTIP) return;
  unit.TOOLTIP.idle = charging ? warning : undefined;
  unit.TOOLTIP.override = charging ? "idle" : undefined;
  unit.TOOLTIP.changed = true;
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
  const phase = giant.BEHAVIOUR?.patterns.find(p => p.name === "giant_boss")?.memory.phase;
  if (phase === "maze") {
    const item = { spell: "wave", material: "iron", element: "water" } as const;
    const cooldown = Math.ceil(getAbilityStats(item).duration * waveSpeed / world.metadata.gameEntity.REFERENCE.tick);
    memory.waveNext ??= generation + random(2, 4) * cooldown;
    if (generation < memory.waveNext - 3) return;
    if (!tower.TOOLTIP?.idle) {
      setGiantCharge(world, tower, true, rage);
      memory.waveNext = generation + 3;
      return;
    }
    if (generation < memory.waveNext) return;
    setGiantCharge(world, tower, false);
    memory.waveNext = generation + random(2, 4) * cooldown;
    const wave = castSpell(world, tower, { ITEM: {
      ...item, carrier: world.getEntityId(tower), bound: true, amount: 1,
    } }, undefined, { volume: 0.65 });
    Object.assign(wave.CASTABLE, { magic: 0, knock: 0, freeze: 5 });
    return;
  }
  if (memory.waveNext !== undefined) {
    delete memory.waveNext;
    if (tower.TOOLTIP?.idle) setGiantCharge(world, tower, false);
  }
  if (phase === "maze_charge" || phase === "maze_wave") return;
  if (!memory.path?.length || generation < (memory.next ?? 0)) return;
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
  shot.CASTABLE.magic = 2;
  if (memory.shots % 3 === 0) {
    shot.CASTABLE.freeze = 6;
    shot.CASTABLE.reproc = shot.CASTABLE.freeze + 2;
    shot.CASTABLE.cascade = tower.BELONGABLE?.group;
    shot.SPRITE = spriteRef(disc.diamond.default);
  }
}
