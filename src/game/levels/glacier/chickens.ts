import { writing } from "../../../engine/changes";
import { createCell } from "../../../bindings/creation";
import { World } from "../../../engine";
import { TypedEntity } from "../../../engine/entities";
import { chickenEmote, growChicken, layEgg } from "../../../engine/systems/ai";
import { consumeChickenFeed } from "../../../engine/systems/collect";
import { dropBagItem, hatchEgg } from "../../../engine/systems/drop";
import { getCellEntities, registerEntity } from "../../../engine/systems/map";
import { isWalkable } from "../../../engine/systems/movement";
import { getIdentifiersAndComponents, setIdentifier } from "../../../engine/utils";
import { growthAlert } from "../../assets/ui";
import { heart } from "../../assets/sprites";
import { findPath } from "../../math/path";
import { add, random, shuffle } from "../../math/std";
import { roomSize } from "../tutorial/areas";
import { GlacierRoom } from "./rooms";

export type ChickenRoomState = {
  family?: number[];
  spawners?: number[];
  peaceful?: { hp: number; hit?: number }[];
  target?: number;
  done?: boolean;
  tick?: number;
  egg?: number;
  at?: number;
  fed?: number[];
};

const familyName = "glacier:miniboss2:chicken";
const waveName = "glacier:miniboss2:roosters";

function startRoosters(world: World, room: GlacierRoom) {
  const positions = [];
  for (let x = 1 - roomSize.x / 2; x < roomSize.x / 2; x++)
    for (let y = 1 - roomSize.y / 2; y < roomSize.y / 2; y++) {
      const p = add(room.center, { x, y });
      if (isWalkable(world, p) && getCellEntities(world, p).every(e => e.FOG?.type === "air"))
        positions.push(p);
    }
  return shuffle(positions).slice(0, 10).map(position => {
    const spawner = world.assertComponents(createCell(world, position, "spawner", "fog", false).cell, ["BEHAVIOUR"]);
    setIdentifier(world, spawner, waveName + ":spawner");
    writing(spawner.BEHAVIOUR).patterns = [{ name: "spawner", memory: { name: waveName, types: ["evilRooster"] } }];
    registerEntity(world, spawner);
    return world.getEntityId(spawner);
  });
}

function wounds(bird: TypedEntity<"STATS">) {
  const marker = bird.SEQUENCABLE?.states.marker;
  return { hp: bird.STATS.hp, hit: marker?.args.type !== "heal" ? marker?.reference : undefined };
}

export function updateChickenRoom(world: World, room: GlacierRoom, state: ChickenRoomState, target: number): boolean {
  if (state.done) return true;
  const clock = world.metadata.gameEntity;
  const tick = clock.RENDERABLE.generation;
  if (state.spawners) {
    if (state.tick !== tick) {
      writing(state);
      state.tick = tick;
      if (state.target !== target) {
        const flock = getIdentifiersAndComponents(world, waveName + ":mob", ["BEHAVIOUR"]);
        if (flock.length) {
          for (const rooster of flock) {
            const patterns = rooster.BEHAVIOUR.patterns;
            const attack = patterns.find(p => p.name === "kill" && p.memory.target === state.target);
            const chase = patterns.findIndex(p => p.name === "chase");
            if (attack) writing(attack.memory).target = target;
            else if (chase >= 0) writing(patterns).splice(chase, 0, { name: "kill", memory: { target } });
          }
          writing(state);
          state.target = target;
        }
      }
      state.done = state.spawners.every(id => !world.getEntityById(id));
    }
    return !!state.done;
  }

  writing(state);
  state.family ??= getIdentifiersAndComponents(world, familyName, ["NPC"]).map(world.getEntityId);
  const family = state.family.flatMap(id => {
    const bird = world.getEntityByIdAndComponents(id, ["NPC", "STATS", "BEHAVIOUR", "TOOLTIP", "POSITION", "INVENTORY"]);
    return bird ? [bird] : [];
  });
  const injured = state.peaceful && family.some((bird, i) => {
    const previous = state.peaceful![i];
    const current = wounds(bird);
    writing(state.peaceful!)[i] = current;
    return current.hp < previous.hp || (current.hit !== undefined && current.hit !== previous.hit);
  });
  const nest = world.getEntityByIdAndComponents(state.egg, ["LOOTABLE", "POSITION", "INVENTORY"]);
  if (family.length < 2 || family.length !== state.family.length || family.some(b => b.STATS.hp <= 0) || injured) {
    if (nest) {
      const item = world.getEntityByIdAndComponents(nest.INVENTORY.items[0] ?? nest.SEQUENCABLE?.states.collect?.args.itemId, ["ITEM"]);
      if (item) writing(item.ITEM).bound = false;
      world.addComponentToEntity(nest, "HOOKABLE", { escaping: false });
    }
    writing(state);
    delete state.peaceful;
    state.spawners = startRoosters(world, room);
    return false;
  }
  if (state.peaceful) return true;

  const { delta, tick: tickMs } = clock.REFERENCE;
  const waitTicks = () => random(Math.ceil((3000 + delta) / tickMs), Math.floor((5000 + delta) / tickMs));
  if (nest) {
    if (tick !== state.tick && tick >= state.at! && nest.INVENTORY.items.length) {
      const chick = hatchEgg(world, nest, true);
      if (chick) {
        setIdentifier(world, chick, familyName);
        // Use the same keys the parents would drop on death.
        for (const parent of family) {
          const key = parent.INVENTORY.items
            .map(id => world.getEntityByIdAndComponents(id, ["ITEM", "SPRITE"]))
            .find(item => item?.ITEM.consume === "key");
          if (key) dropBagItem(world, parent, key);
        }
        writing(state.family).push(world.getEntityId(chick));
        writing(state);
        state.peaceful = [...family, world.assertComponents(chick, ["STATS"])].map(wounds);
      }
    }
    writing(state);
    state.tick = tick;
    return !!state.peaceful;
  }

  const fed = state.fed ??= [];
  for (const bird of family) {
    const id = world.getEntityId(bird);
    if (consumeChickenFeed(world, bird) && !fed.includes(id)) writing(fed).push(id);
  }
  if (fed.length < 2) return false;
  const growing = family[0].NPC.type === "chick";
  if (!state.at) {
    const ticks = waitTicks();
    writing(state);
    state.at = tick + ticks;
    for (const bird of family) {
      writing(bird.BEHAVIOUR.patterns).unshift({ name: "wait", memory: { ticks } });
      Object.assign(writing(bird.TOOLTIP), { idle: undefined, override: undefined, changed: true });
    }
    if (!growing) {
      const hen = family.find(b => b.NPC.type === "hen")!;
      const mate = family.find(b => b !== hen)!;
      const approach = findPath(clock.LEVEL.walkable, mate.POSITION, hen.POSITION, true, true).at(-2);
      if (approach) writing(mate.BEHAVIOUR.patterns).unshift({ name: "move", memory: { targetPosition: approach } });
    }
  }
  if (tick < state.at) return false;
  delete state.fed;
  delete state.at;
  for (const bird of family) {
    writing(bird.BEHAVIOUR).patterns = bird.BEHAVIOUR.patterns.filter(p => p.name !== "wait" && p.name !== "move");
    const chicken = bird.BEHAVIOUR.patterns.find(p => p.name === "chick");
    if (chicken) chickenEmote(bird, chicken.memory, tick + 1, growing ? growthAlert : heart);
  }
  if (growing) {
    family.forEach(bird => growChicken(world, bird));
  } else {
    const { egg, nest } = layEgg(world, family.find(b => b.NPC.type === "hen")!);
    // The hen broods this egg until its three crack frames finish.
    writing(egg.ITEM).bound = true;
    if (nest.HOOKABLE) world.removeComponentFromEntity(world.assertComponents(nest, ["HOOKABLE"]), "HOOKABLE", false);
    writing(state);
    state.egg = world.getEntityId(nest);
    state.at = tick + waitTicks() - 3;
  }
  return false;
}
