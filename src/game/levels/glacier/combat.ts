import { writing } from "../../../engine/changes";
import { createCell } from "../../../bindings/creation";
import { entities, World } from "../../../engine";
import { Position } from "../../../engine/components/position";
import { createItemAsDrop, findAdjacentDroppable } from "../../../engine/systems/drop";
import { getItemBaseSprite } from "../../assets/utils";
import { isDead } from "../../../engine/systems/damage";
import { shootHoming } from "../../../engine/systems/homing";
import {
  disposeEntity,
  getCellEntities,
  registerEntity,
} from "../../../engine/systems/map";
import { castSpell } from "../../../engine/systems/trigger";
import {
  getIdentifiersAndComponents,
  setIdentifier,
} from "../../../engine/utils";
import { roomSize } from "../tutorial/areas";
import { createRoomBarrier } from "../tutorial/barrier";
import { rage2 } from "../../assets/ui";
import { add, choice, range, shuffle } from "../../math/std";
import { iterations } from "../../math/tracing";
import { play } from "../../sound";
import { ChickenRoomState, updateChickenRoom } from "./chickens";
import { placeChickenYard } from "./chickenYard";
import { combatKinds, GlacierRoom } from "./rooms";

type Combat = {
  foes: number[];
  chickens?: ChickenRoomState;
  blockers: number[];
  cleared?: boolean;
  tick?: number;
  tower?: number;
  previous?: number;
  castAt?: number;
  spell?: number;
  restUntil?: number;
  discPaths?: Record<number, Position[]>;
};

// The terrain generator leaves these footprints clear before it paints the room.
export function combatSites(room: GlacierRoom): Position[] {
  const corners = (x: number, y: number) => [
    { x: -x, y: -y }, { x, y: -y }, { x, y }, { x: -x, y },
  ];
  switch (room.kind) {
    case "flowers":
      return room.goldObjective === "lake"
        ? [...corners(6, 1), { x: -6, y: 0 }, { x: 6, y: 0 }]
        : [...corners(6, 3), { x: -2, y: 0 }, { x: 2, y: 0 }];
    case "diamonds":
      return corners(5, 3);
    case "knock":
      return room.goldObjective === "mountain" ? corners(5, 3) : corners(7, 4);
    case "golems":
      return corners(7, 4);
    case "miniboss":
    case "bandits":
      return [{ x: 0, y: 0 }];
    default:
      return [];
  }
}

function place(world: World, position: Position, type: string) {
  const result = createCell(world, position, type, "fog", false);
  for (const entity of result.all)
    if (entity.POSITION) registerEntity(world, entity);
  return result;
}

export function spawnGoldenGolem(world: World, position: Position) {
  return place(world, position, "goldGolem").cell;
}

export function placeGlacierCombat(world: World, room: GlacierRoom) {
  const name = `glacier:${room.kind}`;
  const sites = combatSites(room);
  const spawn = (offset: Position, type: string) => {
    const pos = add(room.center, offset);
    const result = place(world, pos, type);
    if (room.kind === "golems" || room.kind === "flowers") {
      setIdentifier(
        world,
        place(world, pos, "spawner").cell,
        `${name}:spawner`
      );
    }
    if (room.kind === "golems") {
      const chase = result.cell.BEHAVIOUR?.patterns.find(pattern => pattern.name === "chase_slow");
      if (chase) writing(chase.memory).range = roomSize.x;
    }
    if (type === "full_bandit_camp") {
      for (const member of result.all)
        if (member.BELONGABLE?.group === world.getEntityId(result.cell))
          setIdentifier(world, member, `${name}:mob`);
    } else {
      setIdentifier(
        world,
        result.cell,
        `${name}:${type === "spawner" ? "spawner" : "mob"}`
      );
    }
    return result.cell;
  };
  switch (room.kind) {
    case "diamonds":
      sites.forEach(offset => spawn(offset, "spawner"));
      break;
    case "flowers": {
      const colors = [
        "glacierTulip",
        "glacierViolet",
        "glacierClover",
        "glacierLily",
      ];
      shuffle([...colors, ...shuffle(colors).slice(0, 2)]).forEach(
        (type, i) => {
          const plant = spawn(sites[i], type);
          // The room's countdown wakes these plants instead of a player bump.
          world.removeComponentFromEntity(
            world.assertComponents(plant, ["CLICKABLE"]),
            "CLICKABLE"
          );
          for (const pattern of plant.BEHAVIOUR!.patterns) {
            if (["clover", "chase_slow", "violet"].includes(pattern.name))
              writing(pattern.memory).range = roomSize.x;
          }
        }
      );
      break;
    }
    case "miniboss":
      spawn(sites[0], "evilPet");
      break;
    case "miniboss2":
      placeChickenYard(world, room);
      break;
    case "knock":
      sites.forEach((offset) => spawn(offset, "spawner"));
      break;
    case "golems":
      sites.forEach((offset) => spawn(offset, "golem"));
      break;
    case "bandits":
      spawn(sites[0], "full_bandit_camp");
      break;
  }
}

function startWave(world: World, name: string, types?: string[]) {
  const spawners = getIdentifiersAndComponents(world, `${name}:spawner`, [
    "BEHAVIOUR",
    "POSITION",
  ]);
  for (const spawner of spawners) {
    const dormant =
      !types &&
      getCellEntities(world, spawner.POSITION).find(
        (e) => e.IDENTIFIABLE?.name === `${name}:mob`
      );
    const wave = types
      ? [...types]
      : dormant
      ? [world.getEntityId(dormant)]
      : [];
    writing(spawner.BEHAVIOUR).patterns = [
      { name: "spawner", memory: { name, types: wave } },
    ];
  }
  return spawners.map(world.getEntityId);
}

function unblock(world: World, state: Combat) {
  for (const id of state.blockers) {
    const blocker = world.getEntityById(id);
    if (blocker) disposeEntity(world, blocker);
  }
  state.blockers = [];
}

export function updateGlacierCombat(
  world: World,
  room: GlacierRoom,
  memory: { combat?: Combat }
) {
  if (!combatKinds.some((kind) => room.kind === kind)) return false;
  const name = `glacier:${room.kind}`;
  if (memory.combat?.cleared) return true;
  const hero = world.getEntity(["PLAYER", "POSITION"]);
  if (
    !hero ||
    isDead(world, hero) ||
    Math.abs(hero.POSITION.x - room.center.x) >= 10 ||
    Math.abs(hero.POSITION.y - room.center.y) >= 6
  ) {
    if (memory.combat?.blockers.length) unblock(world, memory.combat);
    return false;
  }

  if (!memory.combat) {
    const occupants = getIdentifiersAndComponents(world, `${name}:mob`, [
      "BEHAVIOUR",
    ]);
    let foes = occupants.map(world.getEntityId);
    if (room.kind === "golems" || room.kind === "flowers") {
      foes = startWave(world, name);
    } else if (room.kind === "diamonds") {
      foes = startWave(world, name, shuffle(["diamondEye", "diamondPrism", "diamondOrb"]));
    } else if (room.kind === "knock") {
      foes = startWave(world, name, ["glacierTower"]);
    }
    memory.combat = { foes, blockers: [] };
  }
  const state = memory.combat;
  if (room.kind === "miniboss2") {
    const chickens = state.chickens ??= {};
    if (updateChickenRoom(world, room, chickens)) {
      if (!chickens.rewarded) {
        const key = { consume: "key", element: "water", amount: 1 } as const;
        const spot = findAdjacentDroppable(world, hero.POSITION, 2, false);
        createItemAsDrop(world, spot, entities.createItem, { ITEM: key, SPRITE: getItemBaseSprite(key) });
        chickens.rewarded = true;
      }
      if (state.blockers.length) unblock(world, state);
      return true;
    }
  } else {
    state.foes = state.foes.filter(id => {
      const entity = world.getEntityById(id);
      return entity && !isDead(world, entity);
    });
    if (!state.foes.length) {
      unblock(world, state);
      state.cleared = true;
      return true;
    }
    if (room.kind === "miniboss") {
      const pet = world.getEntityById(state.foes[0]);
      if (pet?.BEHAVIOUR?.patterns.find(p => p.name === "evil_pet")?.memory.peaceful) {
        if (state.blockers.length) unblock(world, state);
        return true;
      }
    }
  }
  if (!state.blockers.length)
    state.blockers = createRoomBarrier(world, room.center).map(world.getEntityId);

  const tick = world.metadata.gameEntity.RENDERABLE.generation;
  if (state.tick === tick) return false;
  state.tick = tick;
  if (room.kind === "flowers") {
    const flowers = getIdentifiersAndComponents(world, `${name}:mob`, [
      "NPC",
      "STATS",
      "BEHAVIOUR",
      "ATTACKABLE",
      "POSITION",
    ]).filter((plant) => !isDead(world, plant));
    for (const plant of flowers) {
      if (plant.NPC.type === "glacierTulip" && tick % 10 === 0) {
        const caster = world.getEntityId(plant);
        if (world.getEntities(["HOMING", "CASTABLE"]).some(disc => disc.CASTABLE.caster === caster)) continue;
        const positions = [];
        let corner = plant.POSITION;
        for (let i = 0; i < 10; i++) {
          const { direction } = iterations[i % 4];
          const length = Math.max(1, i);
          corner = add(corner, {
            x: direction.x * length,
            y: direction.y * length,
          });
          positions.push(corner);
        }
        shootHoming(world, plant, { type: "goldDisc", positions, ttl: 46 });
      }
      if (plant.NPC.type !== "glacierLily") continue;
      if (plant.BEHAVIOUR.patterns.some((p) => p.name === "heal")) continue;
      const wounded = flowers
        .filter(
          (other) => other !== plant && other.STATS.hp < other.STATS.maxHp
        )
        .sort(
          (a, b) => a.STATS.hp / a.STATS.maxHp - b.STATS.hp / b.STATS.maxHp
        )[0];
      if (wounded)
        writing(plant.BEHAVIOUR.patterns).unshift({
          name: "heal",
          memory: { target: world.getEntityId(wounded), halfStep: true },
        });
    }
  } else if (room.kind === "knock") {
    const living = getIdentifiersAndComponents(world, `${name}:mob`, ["NPC", "STATS", "POSITION"])
      .filter(tower => !isDead(world, tower));
    const paths = state.discPaths ??= {};
    const aim = (tower: { POSITION: Position }, previous?: Position) => {
      const origin = tower.POSITION;
      const targets = combatSites(room).map(site => add(room.center, site)).filter(({ x, y }) =>
        (x !== origin.x || y !== origin.y) && (x !== previous?.x || y !== previous?.y));
      const target = choice(...targets);
      const dx = target.x - origin.x;
      const dy = target.y - origin.y;
      const distance = Math.abs(dx) + Math.abs(dy);
      return range(1, distance).map(step => {
        const horizontal = Math.round(step * Math.abs(dx) / distance);
        return add(origin, { x: horizontal * Math.sign(dx), y: (step - horizontal) * Math.sign(dy) });
      });
    };
    if (tick % 8 < 3) {
      for (const tower of living) {
        const positions = writing(paths)[world.getEntityId(tower)] ??= aim(tower);
        const disc = shootHoming(world, tower, { type: "ironDisc", positions: [...positions], ttl: positions.length + 1 });
        writing(disc.CASTABLE).magic = 2;
      }
    }
    if (state.spell) {
      if (world.getEntityById(state.spell)) return false;
      // A lone tower skips the turn a second tower would have taken.
      state.restUntil = tick + (tick - state.castAt!) + 3;
      delete state.spell;
    }
    const pending = world.getEntityByIdAndComponents(state.tower, [
      "POSITION",
      "TOOLTIP",
    ]);
    if (pending && !isDead(world, pending)) {
      if (tick >= state.castAt!) {
        writing(pending.TOOLTIP).idle = undefined;
        writing(pending.TOOLTIP).changed = true;
        const spell = castSpell(world, pending, {
          ITEM: {
            spell: "wave",
            material: "iron",
            amount: 1,
            carrier: -1,
            bound: true,
          },
        });
        state.spell = spell && world.getEntityId(spell);
        state.previous = state.tower;
        state.tower = undefined;
      }
    } else {
      const candidates = living.filter(tower =>
        world.getEntityId(tower) !== state.previous ||
        (living.length === 1 && tick >= (state.restUntil ?? 0))
      );
      if (candidates.length) {
        const tower = world.assertComponents(choice(...candidates), ["TOOLTIP"]);
        state.tower = world.getEntityId(tower);
        writing(paths)[state.tower] = aim(tower, paths[state.tower]?.at(-1));
        state.castAt = tick + 3;
        writing(tower.TOOLTIP).idle = rage2;
        writing(tower.TOOLTIP).changed = true;
        play(world, tower, "danger", { intensity: 2 });
      }
    }
  }
  return false;
}
