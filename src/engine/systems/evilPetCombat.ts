import { warnOn } from "../../game/assets/sprites";
import { rage, sleep1, sleep2 } from "../../game/assets/ui";
import { getItemSprite } from "../../game/assets/utils";
import { getAbilityStats } from "../../game/balancing/abilities";
import { roomSize } from "../../game/levels/tutorial/areas";
import { findPath, relativeOrientations } from "../../game/math/path";
import { choice, combine, random, shuffle, signedDistance } from "../../game/math/std";
import { play } from "../../game/sound";
import { entities } from "..";
import { Position } from "../components/position";
import { World } from "../ecs";
import { TypedEntity } from "../entities";
import { collectItem } from "./collect";
import { consumeItem, getItemConsumption } from "./consume";
import { createItemAsDrop } from "./drop";
import { shootHoming } from "./homing";
import { getActiveSpell } from "./magic";
import { moveEntity, registerEntity } from "./map";
import { isWalkable } from "./movement";
import { createSequence, getSequence } from "./sequence";
import { applyCondition, castSpell } from "./trigger";

const phases = ["fish", "discs", "hunt"] as const;
export type EvilPetCombat = {
  phase?: typeof phases[number];
  previous?: typeof phases[number];
  ticks?: number;
  targets?: Position[];
  fish?: number[];
  meal?: number;
  discs?: number[];
};

type CombatPet = TypedEntity<"POSITION" | "MOVABLE" | "STATS" | "TOOLTIP" | "INVENTORY">;

export function moveEvilPet(
  world: World, pet: TypedEntity<"POSITION" | "MOVABLE">, target: Position,
  hero?: Position, targetOccupied = false
) {
  const level = world.metadata.gameEntity.LEVEL;
  const next = findPath(level.walkable, pet.POSITION, target, targetOccupied, true, undefined,
    hero && ((x, y, terrain) => x % level.size === hero.x && y % level.size === hero.y ? 0 : terrain)
  )[0];
  if (!next || (hero && next.x === hero.x && next.y === hero.y)) return false;
  pet.MOVABLE.orientations = relativeOrientations(world, pet.POSITION, next, 1);
  return true;
}

function fishTargets(world: World, pet: CombatPet, center: Position, hero: Position) {
  const { size } = world.metadata.gameEntity.LEVEL;
  const floor: Position[] = [];
  for (let x = 1 - roomSize.x / 2; x < roomSize.x / 2 - 1; x++) {
    for (let y = 1 - roomSize.y / 2; y < roomSize.y / 2 - 1; y++) {
      const p = combine(size, center, { x, y });
      if (isWalkable(world, p, pet)) floor.push(p);
    }
  }
  const cells = shuffle(floor);
  const reachable = (p: Position) => !!findPath(world.metadata.gameEntity.LEVEL.walkable, pet.POSITION, p, true, true).length;
  const first = cells.find(p => Math.abs(signedDistance(p.x, hero.x, size)) <= 2 &&
    Math.abs(signedDistance(p.y, hero.y, size)) <= 2 && reachable(p)) ?? cells.find(reachable);
  if (!first) return [];
  const targets = [first];
  const count = random(2, 4);
  for (const p of cells) {
    if (targets.every(t => Math.abs(signedDistance(p.x, t.x, size)) +
      Math.abs(signedDistance(p.y, t.y, size)) >= 3) && reachable(p)) targets.push(p);
    if (targets.length === count) break;
  }
  return targets;
}

function fishAttack(world: World, pet: CombatPet, hero: Position, center: Position, state: EvilPetCombat, tick: number) {
  const { size } = world.metadata.gameEntity.LEVEL;
  if (tick === 1) {
    pet.TOOLTIP.idle = rage;
    pet.TOOLTIP.override = "idle";
    pet.TOOLTIP.changed = true;
  }
  if (tick === 4) {
    pet.TOOLTIP.idle = undefined;
    pet.TOOLTIP.override = undefined;
    pet.TOOLTIP.changed = true;
    castSpell(world, pet, { ITEM: { spell: "wave", material: "iron", amount: 1 } });
    state.targets = fishTargets(world, pet, center, hero);
    for (const position of state.targets) {
      const marker = entities.createGround(world, {
        POSITION: position, FOG: { type: "float", visibility: "visible" },
        RENDERABLE: { generation: 0 }, SPRITE: warnOn,
      });
      world.addComponentToEntity(marker, "SEQUENCABLE", { states: {} });
      createSequence(world, marker, "dispose", "artilleryWarning", {});
      registerEntity(world, marker);
    }
  }
  if (tick === 10) {
    state.fish = state.targets!.map(position => {
      const spell = castSpell(world, pet, { ITEM: { spell: "wave", material: "iron", carrier: -1, bound: true, amount: 1 } });
      registerEntity(world, spell);
      moveEntity(world, spell, position, false);
      Object.assign(spell.CASTABLE, { magic: 4, knock: 0, retrigger: 0 });
      const wave = getSequence(world, spell, "spell")!;
      wave.args.range = 2;
      wave.args.duration = 2;
      const item = { stackable: choice("salmon", "tuna") as "salmon" | "tuna", amount: 1, bound: false };
      return world.getEntityId(createItemAsDrop(world, position, entities.createItem, { ITEM: item, SPRITE: getItemSprite(item) }));
    });
  }
  if (tick < 11 || getSequence(world, pet, "collect")) return false;
  if (state.meal) {
    const meal = world.getEntityByIdAndComponents(state.meal, ["ITEM"]);
    const food = meal && getItemConsumption(meal);
    if (food) consumeItem(world, pet, { ...food, amount: food.amount * 4 });
    delete state.meal;
  }
  const steps = (p: Position) => Math.abs(signedDistance(p.x, pet.POSITION.x, size)) +
    Math.abs(signedDistance(p.y, pet.POSITION.y, size));
  const remaining = state.fish!.flatMap(id => {
    const item = world.getEntityByIdAndComponents(id, ["ITEM"]);
    const drop = item && world.getEntityByIdAndComponents(item.ITEM.carrier, ["LOOTABLE", "INVENTORY", "POSITION"]);
    return drop?.INVENTORY.items.includes(id) ? [{ id, drop }] : [];
  }).sort((a, b) => steps(a.drop.POSITION) - steps(b.drop.POSITION));
  for (const { id, drop } of remaining) {
    if (steps(drop.POSITION) <= 1) {
      if (collectItem(world, pet, drop, undefined, id)) state.meal = getSequence(world, pet, "collect")!.args.itemId;
      return false;
    }
    if (moveEvilPet(world, pet, drop.POSITION, undefined, true)) return false;
  }
  return true;
}

function discAttack(world: World, pet: CombatPet, center: Position, state: EvilPetCombat, tick: number) {
  const { size } = world.metadata.gameEntity.LEVEL;
  if (tick < 17 && pet.CONDITIONABLE && !pet.CONDITIONABLE.block) {
    const block = getAbilityStats({ skill: "block", material: "gold" });
    applyCondition(world, pet, pet, "block", "gold", block.duration, block.absorb);
    play(world, pet, "block", { variant: 1 });
  }
  if (tick <= 17 && (tick - 1) % 4 === 0) {
    state.discs ??= [];
    for (const x of [-1, 1]) for (const y of [-1, 1]) {
      const target = combine(size, center, {
        x: x * random(1, roomSize.x / 2 - 2), y: y * random(1, roomSize.y / 2 - 2),
      });
      const disc = shootHoming(world, pet, { type: "ironDisc", positions: [target] }, pet.POSITION, x === -1 && y === -1);
      state.discs.push(world.getEntityId(disc));
    }
    if (tick === 17 && pet.CONDITIONABLE) delete pet.CONDITIONABLE.block;
  }
  return tick > 17 && !state.discs!.some(id => world.getEntityById(id));
}

function hunt(world: World, pet: CombatPet, hero: Position, tick: number) {
  const cycle = (tick - 1) % 26;
  const idle = cycle < 2 ? rage : cycle >= 14 ? (cycle % 2 ? sleep2 : sleep1) : undefined;
  if (pet.TOOLTIP.idle?.id !== idle?.id) {
    pet.TOOLTIP.idle = idle;
    pet.TOOLTIP.override = idle ? "idle" : undefined;
    pet.TOOLTIP.changed = true;
  }
  if (!idle && !getActiveSpell(world, pet, "castDash")) {
    const { size } = world.metadata.gameEntity.LEVEL;
    const dx = Math.abs(signedDistance(pet.POSITION.x, hero.x, size));
    const dy = Math.abs(signedDistance(pet.POSITION.y, hero.y, size));
    // Give the dash time to land before the pet goes to sleep.
    if (cycle < 10 && dx + dy > 1 && (dx + dy > 4 || !dx || !dy) && random(1, 4) === 1) {
      const toward = relativeOrientations(world, pet.POSITION, hero, 1)[0];
      castSpell(world, pet, { ITEM: { spell: "dash", material: "iron", carrier: -1, bound: true, amount: 1 } }, toward);
    } else moveEvilPet(world, pet, hero, undefined, true);
  }
  return tick === 80;
}

export function updateEvilPetCombat(
  world: World, pet: CombatPet, hero: TypedEntity<"POSITION">, center: Position, state: EvilPetCombat
) {
  if (!state.phase) {
    if (state.previous === "hunt" && pet.TOOLTIP.idle) {
      pet.TOOLTIP.idle = undefined;
      pet.TOOLTIP.override = undefined;
      pet.TOOLTIP.changed = true;
    }
    const { size } = world.metadata.gameEntity.LEVEL;
    const distance = Math.abs(signedDistance(pet.POSITION.x, center.x, size)) +
      Math.abs(signedDistance(pet.POSITION.y, center.y, size));
    if (distance > (isWalkable(world, center, pet) ? 0 : 1)) {
      moveEvilPet(world, pet, center, hero.POSITION, true);
      return;
    }
    state.phase = choice(...phases.filter(phase => phase !== state.previous));
  }
  const tick = state.ticks = (state.ticks ?? 0) + 1;
  const finished = state.phase === "fish" ? fishAttack(world, pet, hero.POSITION, center, state, tick) :
    state.phase === "discs" ? discAttack(world, pet, center, state, tick) : hunt(world, pet, hero.POSITION, tick);
  if (finished) {
    state.previous = state.phase;
    delete state.phase;
    delete state.ticks;
    delete state.targets;
    delete state.discs;
    delete state.fish;
  }
}
