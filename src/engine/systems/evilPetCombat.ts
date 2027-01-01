import { writing } from "../changes";
import { colors } from "../../game/assets/colors";
import { swimmingFish } from "../../game/balancing/fishing";
import { getEmptyAffectable } from "../components/affectable";
import { emptyUnitStats } from "../components/stats";
import { spriteRef } from "../../game/assets/spriteIds";
import { warnOn } from "../../game/assets/sprites";
import { groundShadow, SHADOWABLE } from "../components/shadowable";
import { rage, sleep1, sleep2 } from "../../game/assets/ui";
import { getItemBaseSprite } from "../../game/assets/utils";
import { getAbilityStats } from "../../game/balancing/abilities";
import { roomSize } from "../../game/levels/tutorial/areas";
import { findPath, relativeOrientations } from "../../game/math/path";
import { combine, signedDistance } from "../../game/math/std";
import { choice, random, shuffle } from "../decisions";
import { play } from "../../game/sound";
import { entities } from "..";
import { Position } from "../components/position";
import { World } from "../ecs";
import { TypedEntity } from "../entities";
import { collectItem } from "./collect";
import { consumeItem, getItemConsumption } from "./consume";
import { isDead } from "./damage";
import { createItemAsDrop } from "./drop";
import { shootHoming } from "./homing";
import { getActiveSpell } from "./magic";
import { disposeEntity, moveEntity, registerEntity } from "./map";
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
  writing(pet.MOVABLE).orientations = relativeOrientations(world, pet.POSITION, next, 1);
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
    Math.abs(signedDistance(p.y, hero.y, size)) <= 2 && reachable(p)) ?? cells.find(reachable) ?? pet.POSITION;
  const targets = [first];
  for (const clearance of [3, 1]) {
    for (const p of cells) {
      if (targets.every(t => Math.abs(signedDistance(p.x, t.x, size)) +
        Math.abs(signedDistance(p.y, t.y, size)) >= clearance) && reachable(p))
        targets.push(p);
      if (targets.length === 4) return targets;
    }
  }
  // The fight can still fill its volley if a player blocks most of the floor.
  while (targets.length < 4) targets.push(first);
  return targets;
}

export function makePondFish(world: World, pet: number, fish: TypedEntity<"ITEM">) {
  const drop = world.getEntityByIdAndComponents(fish.ITEM.carrier, ["POSITION", "LOOTABLE"]);
  if (!drop || drop.ATTACKABLE) return;
  writing(fish.ITEM).bound = true;
  writing(drop).SPRITE = spriteRef(getItemBaseSprite(fish.ITEM));
  if (!drop.SHADOWABLE) world.addComponentToEntity(drop, SHADOWABLE, groundShadow);
  writing(drop.LOOTABLE).offering = { pet, owner: pet };
  if (drop.HOOKABLE)
    world.removeComponentFromEntity(world.assertComponents(drop, ["HOOKABLE"]), "HOOKABLE");
  world.addComponentToEntity(drop, "BELONGABLE", { faction: "hostile" });
  world.addComponentToEntity(drop, "ATTACKABLE", { scratchColor: colors.silver });
  world.addComponentToEntity(drop, "AFFECTABLE", getEmptyAffectable());
  world.addComponentToEntity(drop, "DROPPABLE", { decayed: false, recoverAmmo: false });
  world.addComponentToEntity(drop, "SHOOTABLE", { shots: 0 });
  world.addComponentToEntity(drop, "STATS", { ...emptyUnitStats, hp: 1, maxHp: 1 });
  registerEntity(world, drop);
}

function fishAttack(world: World, pet: CombatPet, hero: Position, center: Position, state: EvilPetCombat, tick: number) {
  const { size } = world.metadata.gameEntity.LEVEL;
  if (tick === 1) {
    writing(pet.TOOLTIP).idle = rage;
    writing(pet.TOOLTIP).override = "idle";
    writing(pet.TOOLTIP).changed = true;
  }
  if (tick >= 4 && !state.targets) {
    writing(pet.TOOLTIP).idle = undefined;
    writing(pet.TOOLTIP).override = undefined;
    writing(pet.TOOLTIP).changed = true;
    const wave = castSpell(world, pet, { ITEM: { spell: "wave", material: "iron", amount: 1 } });
    registerEntity(world, wave);
    writing(state);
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
    writing(state);
    state.fish = state.targets!.map(position => {
      const spell = castSpell(world, pet, { ITEM: { spell: "wave", material: "iron", carrier: -1, bound: true, amount: 1 } });
      registerEntity(world, spell);
      moveEntity(world, spell, position, false);
      Object.assign(writing(spell.CASTABLE), { magic: 4, knock: 0, retrigger: 0 });
      const wave = getSequence(world, spell, "spell")!;
      writing(wave.args).range = 2;
      writing(wave.args).duration = 2;
      const item = { stackable: choice(...swimmingFish), amount: 1, bound: true };
      const fish = createItemAsDrop(world, position, entities.createItem, {
        ITEM: item, SPRITE: getItemBaseSprite(item),
      });
      makePondFish(world, world.getEntityId(pet), fish);
      return world.getEntityId(fish);
    });
  }
  if (tick < 11 || getSequence(world, pet, "collect")) return false;
  if (state.meal) {
    const meal = world.getEntityByIdAndComponents(state.meal, ["ITEM"]);
    const food = meal && getItemConsumption(meal);
    if (food) consumeItem(world, pet, { ...food, countable: "hp", amount: food.amount * 4 });
    writing(state);
    delete state.meal;
  }
  const steps = (p: Position) => Math.abs(signedDistance(p.x, pet.POSITION.x, size)) +
    Math.abs(signedDistance(p.y, pet.POSITION.y, size));
  const remaining = state.fish!.flatMap(id => {
    const item = world.getEntityByIdAndComponents(id, ["ITEM"]);
    const drop = item && world.getEntityByIdAndComponents(item.ITEM.carrier, ["LOOTABLE", "INVENTORY", "POSITION"]);
    return item && drop?.INVENTORY.items.includes(id) && !isDead(world, drop) ? [{ id, drop, item }] : [];
  }).sort((a, b) => steps(a.drop.POSITION) - steps(b.drop.POSITION));
  for (const { id, drop, item } of remaining) {
    if (steps(drop.POSITION) <= 1) {
      writing(item.ITEM).bound = false;
      if (collectItem(world, pet, drop, undefined, id)) {
        writing(state);
        state.meal = getSequence(world, pet, "collect")!.args.itemId;
        if (!drop.INVENTORY.items.length) disposeEntity(world, drop);
      } else writing(item.ITEM).bound = true;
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
    writing(state);
    state.discs ??= [];
    for (const x of [-1, 1]) for (const y of [-1, 1]) {
      const target = combine(size, center, {
        x: x * random(1, roomSize.x / 2 - 2), y: y * random(1, roomSize.y / 2 - 2),
      });
      const disc = shootHoming(world, pet, { type: "ironDisc", positions: [target] }, pet.POSITION, x === -1 && y === -1);
      writing(state.discs).push(world.getEntityId(disc));
    }
    if (tick === 17 && pet.CONDITIONABLE) delete writing(pet.CONDITIONABLE).block;
  }
  return tick > 17 && !state.discs!.some(id => world.getEntityById(id));
}

function hunt(world: World, pet: CombatPet, hero: Position, tick: number) {
  const cycle = (tick - 1) % 26;
  const idle = cycle < 2 ? rage : cycle >= 14 ? (cycle % 2 ? sleep2 : sleep1) : undefined;
  if (pet.TOOLTIP.idle?.id !== idle?.id) {
    writing(pet.TOOLTIP).idle = idle;
    writing(pet.TOOLTIP).override = idle ? "idle" : undefined;
    writing(pet.TOOLTIP).changed = true;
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
      writing(pet.TOOLTIP).idle = undefined;
      writing(pet.TOOLTIP).override = undefined;
      writing(pet.TOOLTIP).changed = true;
    }
    const { size } = world.metadata.gameEntity.LEVEL;
    const distance = Math.abs(signedDistance(pet.POSITION.x, center.x, size)) +
      Math.abs(signedDistance(pet.POSITION.y, center.y, size));
    if (distance > (isWalkable(world, center, pet) ? 0 : 1)) {
      moveEvilPet(world, pet, center, hero.POSITION, true);
      return;
    }
    writing(state);
    state.phase = choice(...phases.filter(phase => phase !== state.previous));
  }
  writing(state);
  const tick = state.ticks = (state.ticks ?? 0) + 1;
  const finished = state.phase === "fish" ? fishAttack(world, pet, hero.POSITION, center, state, tick) :
    state.phase === "discs" ? discAttack(world, pet, center, state, tick) : hunt(world, pet, hero.POSITION, tick);
  if (finished) {
    writing(state);
    state.previous = state.phase;
    delete state.phase;
    delete state.ticks;
    delete state.targets;
    delete state.discs;
    delete state.fish;
  }
}
