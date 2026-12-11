import { createCell, createNpc } from "../../bindings/creation";
import { customSprite, resolveSprite, spriteRef } from "../../game/assets/spriteIds";
import { colors } from "../../game/assets/colors";
import { previewRows } from "../../game/assets/halfBlocks";
import { fountain, ghost as soul, ice, none, tombstone2 } from "../../game/assets/sprites";
import { createShout, getFacingLayers, recolorSprite } from "../../game/assets/ui";
import { getItemSprite } from "../../game/assets/utils";
import { unitDefinitions } from "../../game/balancing/units";
import { giantFountainSites } from "../../game/levels/glacier/giant";
import { giantRingRadii, giantSize } from "../../game/levels/glacier/rooms";
import { relativeOrientations } from "../../game/math/path";
import { add, choice, copy, getDistance, random, range, repeat, shuffle } from "../../game/math/std";
import { changeSoundLayer } from "../../game/sound/spatial";
import { entities } from "..";
import { Orientation, orientations, orientationPoints } from "../components/orientable";
import { getEmptyCastable } from "../components/castable";
import { Position } from "../components/position";
import { FlashSequence, Sequence } from "../components/sequencable";
import { World } from "../ecs";
import { hasComponent, TypedEntity } from "../entities";
import { getIdentifierAndComponents, getIdentifiersAndComponents, setIdentifier } from "../utils";
import { getLimbs, isDead } from "./damage";
import { setGiantCharge, switchGiantTowersToBeams } from "./giantTowers";
import { rerenderEntity } from "./renderer";
import { disposeEntity, disposeParticles, disposeSequence, getCellEntities, invalidateOcclusion, moveEntity, registerEntity } from "./map";
import { createScratchParticle, createSequence, getSequence, hitScratchDuration, replaceSequence } from "./sequence";
import { castSpell, lockDoor, removeFromInventory } from "./trigger";

type Revival = {
  step: "rise" | "roam" | "summon" | "taunt" | "approach" | "charge" | "blink";
  memory: {
    phaseStarted: number;
    door: number;
    chest?: number;
    nextMove?: number;
    nextRoam?: number;
    roamTarget?: Position;
    zaps?: number[];
    nextZap?: number[];
    zapPause?: number;
    announced?: boolean;
  };
};

const taunts = ["Too bad!", "Nice try!", "Not so fast!"];
const revivals = ["RESURRECT\u0112", "REVIVE\u0112", "ARISE\u0112"];
const triumphs = ["HAHAHA\u0112", "MORE\u0112", "THE ENERGY\u0112"];
const blinkIntervals = (tick: number) => [
  ...range(0, 18).map(index => Math.round(tick + (100 - tick) * index / 18)),
  ...repeat(100, 4),
];
const at = (a: Position, b: Position) => a.x === b.x && a.y === b.y;

export function startGiantRevival(world: World, boss: TypedEntity<"POSITION">) {
  const door = getIdentifierAndComponents(world, "giant_door", ["LOCKABLE"]);
  const chest = getIdentifierAndComponents(world, "giant_chest", ["STATS"]);
  if (!door) return;
  const grave = getCellEntities(world, boss.POSITION).find(entity => entity.SPRITE?.id === tombstone2.id);
  if (grave) setIdentifier(world, grave, "giant:grave");
  const clock = world.metadata.gameEntity;
  const ghost = entities.createSpell(world, {
    BELONGABLE: { faction: boss.BELONGABLE?.faction || "wild" },
    CASTABLE: getEmptyCastable(world, boss),
    ORIENTABLE: {},
    POSITION: copy(boss.POSITION),
    RENDERABLE: { generation: 0 },
    SEQUENCABLE: { states: {} },
    SPRITE: soul,
  });
  ghost.CASTABLE.caster = world.getEntityId(ghost);
  world.addComponentToEntity(ghost, "FOG", { type: "float", visibility: "visible", fixed: true });
  world.addComponentToEntity(ghost, "TOOLTIP", { dialogs: [], enemy: true, persistent: true, nextDialog: -1, override: "hidden" });
  world.addComponentToEntity(ghost, "MOVABLE", {
    orientations: [], reference: world.getEntityId(clock),
    spring: { duration: clock.REFERENCE.tick }, lastInteraction: 0, flying: true, swimming: false,
  });
  createSequence<"npc", Revival>(world, ghost, "npc", "giantRevival", {
    step: "rise",
    memory: { phaseStarted: 0, door: world.getEntityId(door), chest: chest && world.getEntityId(chest) },
  });
  setIdentifier(world, ghost, "giant_ghost");
  registerEntity(world, ghost);
}

function revivedGiantLayout(point: Position) {
  const rows = previewRows(unitDefinitions.giantBoss.sprite);
  const width = rows[0].length;
  const position = (x: number, y: number) =>
    add(point, { x: x - Math.floor(width / 2), y: y - rows.length + 1 });
  return { rows, width, position };
}

function createRevivedGiant(world: World, point: Position) {
  const { rows, width, position } = revivedGiantLayout(point);
  const rootX = 3;
  const rootY = rows.length - 3;
  const root = createNpc(world, "giantBoss", position(rootX, rootY), "giant_revived");
  root.BEHAVIOUR.patterns = [];
  const weapon = world.assertByIdAndComponents(root.EQUIPPABLE.weapon, ["ITEM", "SPRITE"]);
  weapon.ITEM.material = "diamond";
  weapon.SPRITE = spriteRef(getItemSprite(weapon.ITEM));
  root.SPRITE = spriteRef(customSprite({ ...rows[rootY][rootX], name: "" }));
  root.BELONGABLE.faction = "wild";
  root.FOG = { type: "float", visibility: "visible", fixed: true };
  const scale = width + 2;
  Object.assign(root.STATS, { hp: 500, maxHp: 500, armor: 2, scale, offsetX: (scale - 1) / 2 - rootX, offsetY: rows.length - 1 - rootY });
  const id = world.getEntityId(root);
  world.addComponentToEntity(root, "FRAGMENT", { structure: id });
  world.addComponentToEntity(root, "STRUCTURABLE", {});
  world.removeComponentFromEntity(root, "DROPPABLE", false);
  world.removeComponentFromEntity(root, "REMAINABLE", false);
  for (const itemId of [...root.INVENTORY.items]) {
    const item = world.assertByIdAndComponents(itemId, ["ITEM"]);
    if (item.ITEM.bound) continue;
    removeFromInventory(world, root, item);
    disposeEntity(world, item);
  }
  registerEntity(world, root);

  for (const [y, row] of rows.entries()) for (const [x, sprite] of row.entries()) {
    if (y === rootY && x === rootX) continue;
    const colored = (part: typeof sprite) => part.layers.some(layer => layer.color !== colors.black);
    if (x < row.findIndex(colored) || x > row.findLastIndex(colored)) continue;
    const limb = entities.createLimb(world, {
      ACTIONABLE: { spellTriggered: false, skillTriggered: false, interactTriggered: false, toolEquipped: false },
      BUMPABLE: { generation: 0 },
      COLLIDABLE: {},
      DROPPABLE: { decayed: false },
      FOG: { ...root.FOG },
      FRAGMENT: { structure: id },
      LAYER: {},
      MOVABLE: { ...root.MOVABLE, orientations: [] },
      ORIENTABLE: {},
      POSITION: position(x, y),
      REMAINABLE: {},
      RENDERABLE: { generation: 0 },
      SEQUENCABLE: { states: {} },
      SHOOTABLE: { shots: 0 },
      SPRITE: sprite,
    });
    registerEntity(world, limb);
  }
  return root;
}

function awakenGiantFountains(world: World) {
  return getIdentifiersAndComponents(world, "giant:frozenFountain", ["POSITION", "SPRITE", "STRUCTURABLE"])
    .map(source => {
      const fountain = world.assertComponents(
        createCell(world, source.POSITION, "giantTower", "visible", false).cell,
        ["POSITION", "SPRITE", "BEHAVIOUR", "FOG"]
      );
      fountain.SPRITE = source.SPRITE;
      fountain.FOG = { type: "float", visibility: "visible", fixed: true };
      fountain.BEHAVIOUR.patterns = [];
      if (hasComponent(fountain, "NPC")) world.removeComponentFromEntity(fountain, "NPC", false);
      if (hasComponent(fountain, "MOVABLE")) world.removeComponentFromEntity(fountain, "MOVABLE", false);
      for (const tile of getLimbs(world, source))
        if (tile !== source && hasComponent(tile, "FRAGMENT"))
          world.removeComponentFromEntity(tile, "FRAGMENT", false);
      disposeEntity(world, source);
      setIdentifier(world, fountain, "giant:healingFountain");
      registerEntity(world, fountain);
      return world.getEntityId(fountain);
    });
}

type Demolition = {
  step: "shout" | "wait" | "charge" | "blast";
  memory: {
    door: number;
    building?: number;
    doorway: Position;
    shot: number;
    next: number;
    blast?: number;
    hit?: boolean;
    scratchUntil?: number;
  };
};

function collapseIgloo(world: World, structure: number | undefined, scratch: (position: Position, color: string, sides: Orientation[]) => void) {
  const building = world.getEntityByIdAndComponents(structure, ["STRUCTURABLE", "VIEWABLE"]);
  if (!building) return;
  for (const actor of world.getEntities(["LAYER", "RENDERABLE"])) {
    if (actor.LAYER.structure !== structure) continue;
    delete actor.LAYER.structure;
    changeSoundLayer(world, actor);
    rerenderEntity(world, actor);
  }
  const parts = getLimbs(world, building).flatMap(part =>
    hasComponent(part, "FRAGMENT") && hasComponent(part, "ENTERABLE") && hasComponent(part, "POSITION") ? [part] : []);
  const left = Math.min(...parts.map(part => part.POSITION.x));
  const right = Math.max(...parts.map(part => part.POSITION.x));
  const top = Math.min(...parts.map(part => part.POSITION.y));
  for (const part of parts) {
    const { x, y } = part.POSITION;
    const outward: Orientation[] = [];
    if (x === left) outward.push("left");
    if (y === top) outward.push("up");
    if (x === right) outward.push("right");
    if (outward.length) scratch(part.POSITION, colors.aqua, outward);
    const sprite = part.ENTERABLE.sprite;
    if (sprite.id === none.id) {
      const { x, y } = part.POSITION;
      world.metadata.gameEntity.LEVEL.cells[x][y] = "air";
      disposeEntity(world, part);
      continue;
    }
    part.SPRITE = sprite;
    setIdentifier(world, part, "giant:iglooWall");
    world.removeComponentFromEntity(part, "ENTERABLE", false);
    world.removeComponentFromEntity(part, "FRAGMENT", false);
    if (hasComponent(part, "LIGHT")) world.removeComponentFromEntity(part, "LIGHT", false);
    rerenderEntity(world, part);
  }
  building.VIEWABLE.active = false;
  disposeEntity(world, building);
  invalidateOcclusion(world);
}

export const giantDemolition: Sequence<Demolition, "POSITION" | "TOOLTIP"> = (world, giant, state) => {
  const { memory, step } = state.args;
  const clock = world.metadata.gameEntity;
  const tick = clock.RENDERABLE.generation;
  if (memory.scratchUntil !== undefined && state.elapsed >= memory.scratchUntil) {
    disposeParticles(world, state);
    delete memory.scratchUntil;
  }
  const origin = add(giant.POSITION, { x: 0, y: -1 });
  const doorDistance = origin.y - memory.doorway.y;
  if (step === "blast") {
    const cast = world.getEntityById(memory.blast);
    const spell = cast && getSequence(world, cast, "spell");
    if (memory.shot < 2 && !memory.hit && (!spell || spell.args.progress >= doorDistance - 1)) {
      const scratch = (position: Position, color: string, sides: Orientation[]) => {
        const offset = { x: position.x - giant.POSITION.x, y: position.y - giant.POSITION.y };
        for (const side of sides) {
          const particle = createScratchParticle(world, offset, orientationPoints[side], color, hitScratchDuration);
          state.particles[`scratch-${position.x}-${position.y}-${side}`] = world.getEntityId(particle);
        }
      };
      memory.scratchUntil = state.elapsed + hitScratchDuration;
      if (memory.shot === 0) {
        scratch(memory.doorway, colors.teal, ["left", "up", "right"]);
        const door = world.getEntityById(memory.door);
        if (door) disposeEntity(world, door);
        const { x, y } = memory.doorway;
        world.metadata.gameEntity.LEVEL.cells[x][y] = "rubble";
        const rubble = createCell(world, memory.doorway, "rubble", "visible", false).cell;
        registerEntity(world, rubble);
      } else collapseIgloo(world, memory.building, scratch);
      for (const view of world.getEntities(["VIEWABLE", "RENDERABLE"])) {
        if (!view.VIEWABLE.active) continue;
        view.VIEWABLE.quake = tick + 2;
        rerenderEntity(world, view);
      }
      memory.hit = true;
    }
    if (spell) return { finished: false, updated: false };
    if (++memory.shot === 3) {
      giant.STRUCTURABLE!.rigid = true;
      world.addComponentToEntity(giant, "VANISHABLE", {
        type: "plant", color: colors.aqua, cells: [], decayed: false,
      });
      giant.BEHAVIOUR!.patterns = [{
        name: "giant_revived",
        memory: {
          center: add(memory.doorway, { x: 0, y: -1 }),
          fountains: awakenGiantFountains(world), heals: {},
          nextBlast: tick + 12, nextSlash: tick + 50, nextSpikes: tick + random(12, 18),
        },
      }];
      return { finished: true, updated: true };
    }
    state.args.step = "wait";
    memory.next = tick + 2;
    return { finished: false, updated: false };
  }

  if (tick < memory.next) return { finished: false, updated: false };
  if (step !== "charge") {
    giant.TOOLTIP.dialogs = [];
    setGiantCharge(world, giant, true);
    state.args.step = "charge";
    memory.next = tick + 4;
    return { finished: false, updated: true };
  }

  setGiantCharge(world, giant, false);
  const cast = castSpell(world, giant, { ITEM: {
    carrier: world.getEntityId(giant), bound: true, amount: 1, spell: "blast", material: "diamond",
  } }, "up", { origin });
  const { args } = getSequence(world, cast, "spell")!;
  if (memory.shot < 2) args.range = args.duration = doorDistance - 1;
  state.args.step = "blast";
  memory.blast = world.getEntityId(cast);
  memory.hit = false;
  return { finished: false, updated: true };
};

export const giantRevival: Sequence<Revival, "CASTABLE" | "POSITION" | "SPRITE"> = (world, ghost, state) => {
  const { memory, step } = state.args;
  const door = world.getEntityByIdAndComponents(memory.door, ["POSITION", "LOCKABLE"]);
  if (!door) return { finished: true, updated: false };
  const center = add(door.POSITION, { x: 0, y: -1 });
  const site = add(center, { x: 0, y: giantRingRadii[1] });
  const age = state.elapsed - memory.phaseStarted;
  const tick = world.metadata.gameEntity.REFERENCE.tick;
  const advance = (next: Revival["step"]) => {
    state.args.step = next;
    memory.phaseStarted = state.elapsed;
    return { finished: false, updated: true };
  };
  const say = (text?: string) => {
    const tooltip = ghost.TOOLTIP!;
    tooltip.dialogs = text ? [createShout(text)] : [];
    tooltip.override = text ? "visible" : "hidden";
    tooltip.changed = true;
  };
  const stepToward = (target: Position) => {
    if (state.elapsed < (memory.nextMove ?? 0)) return false;
    const facing = relativeOrientations(world, ghost.POSITION, target, 1)[0];
    if (!facing) return false;
    memory.nextMove = state.elapsed + tick;
    moveEntity(world, ghost, add(ghost.POSITION, orientationPoints[facing]));
    return true;
  };

  const roof = add(center, { x: 0, y: -4 });
  const innerSpawner = add(center, { x: 0, y: giantRingRadii[0] });
  const clearIgloo = (point: Position) =>
    Math.abs(point.x - center.x) > 3 || Math.abs(point.y - center.y) > 2;
  const aroundIgloo = (target: Position) => {
    const { x, y } = ghost.POSITION;
    if (clearIgloo({ x: center.x, y }) && (y - center.y) * (target.y - center.y) > 0)
      return target;
    const offset = x - center.x;
    if (Math.abs(offset) < 4) return { x: center.x + (offset < 0 ? -4 : 4), y };
    return { x, y: target.y };
  };
  if (step === "rise") {
    if (!at(ghost.POSITION, roof)) return { finished: false, updated: stepToward(roof) };
    memory.nextRoam = state.elapsed + tick * 6;
    return advance("roam");
  }

  if (step === "roam") {
    const chest = world.getEntityByIdAndComponents(memory.chest, ["STATS"]);
    if (!door.LOCKABLE.locked && (!chest || isDead(world, chest))) {
      lockDoor(world, door);
      switchGiantTowersToBeams(world);
      return advance("summon");
    }
    const hero = world.getEntity(["PLAYER", "POSITION"]);
    if (!hero || state.elapsed < (memory.nextMove ?? 0)) return { finished: false, updated: false };
    const size = world.metadata.gameEntity.LEVEL.size;
    const distance = (a: Position, b: Position) => getDistance(a, b, size, 1);
    const gap = distance(ghost.POSITION, hero.POSITION);
    const fleeing = gap < 4;
    if (memory.roamTarget && at(ghost.POSITION, memory.roamTarget)) {
      delete memory.roamTarget;
      memory.nextRoam = state.elapsed + random(6, 12) * tick;
    }
    if (memory.roamTarget) {
      const facing = relativeOrientations(world, ghost.POSITION, memory.roamTarget, 1)[0];
      const next = add(ghost.POSITION, orientationPoints[facing]);
      if (distance(next, hero.POSITION) >= Math.min(4, gap))
        return { finished: false, updated: stepToward(memory.roamTarget) };
      delete memory.roamTarget;
    }
    if (!fleeing && state.elapsed < (memory.nextRoam ?? 0))
      return { finished: false, updated: false };
    const waypoint = aroundIgloo(site);
    const siteGap = distance(ghost.POSITION, site);
    const limit = Math.max(5, siteGap + 1.5);
    const candidates = orientations.flatMap(facing => {
      const direction = orientationPoints[facing];
      const line = range(1, random(3, 5)).map(step => add(ghost.POSITION, {
        x: direction.x * step, y: direction.y * step,
      }));
      const blocked = line.findIndex(point => !clearIgloo(point) ||
        Math.abs(point.x - center.x) > (giantSize.x - 1) / 2 ||
        Math.abs(point.y - center.y) > (giantSize.y - 1) / 2 ||
        distance(point, site) > limit || distance(point, hero.POSITION) < Math.min(4, gap));
      const length = blocked === -1 ? line.length : blocked;
      const end = line[length - 1];
      return length >= 3 && (!fleeing || distance(end, hero.POSITION) > gap) ? [end] : [];
    });
    if (!candidates.length) return { finished: false, updated: false };
    const closer = candidates.filter(point => distance(point, waypoint) < distance(ghost.POSITION, waypoint));
    memory.roamTarget = choice(...(siteGap > 4 && closer.length ? closer : candidates));
    return { finished: false, updated: stepToward(memory.roamTarget!) };
  }
  if (step === "summon") {
    if (!at(ghost.POSITION, innerSpawner))
      return { finished: false, updated: stepToward(aroundIgloo(innerSpawner)) };
    say(choice(...taunts));
    return advance("taunt");
  }
  if (step === "taunt") {
    if (age < 1500) return { finished: false, updated: false };
    say();
    const igloo = world.getEntityByIdAndComponents(door.FRAGMENT?.structure, ["VIEWABLE", "RENDERABLE"]);
    if (igloo) {
      igloo.VIEWABLE.fraction = { x: igloo.VIEWABLE.fraction?.x ?? 0, y: 4 };
      rerenderEntity(world, igloo);
    }
    return advance("approach");
  }
  if (step === "approach") {
    if (!at(ghost.POSITION, site)) return { finished: false, updated: stepToward(aroundIgloo(site)) };
    for (const position of giantFountainSites(center)) {
      const source = getCellEntities(world, position).find(entity => entity.SPRITE?.id === fountain.id);
      if (!source) continue;
      disposeSequence(world, source, "fountain");
      const frozen = recolorSprite(fountain, { [colors.lime]: colors.red, [colors.green]: colors.maroon });
      source.SPRITE = spriteRef(customSprite({
        ...frozen, terminal: { layers: frozen.terminal!.layers.slice(1) },
      }));
      source.FOG = { type: "float", visibility: "visible", fixed: true };
      setIdentifier(world, source, "giant:frozenFountain");
      for (const tile of getLimbs(world, source)) {
        if (tile === source) continue;
        const sprite = resolveSprite(tile.SPRITE!);
        const facing = tile.ORIENTABLE?.facing;
        tile.SPRITE = spriteRef(customSprite({
          ...sprite,
          facing: undefined,
          layers: [...ice.layers, ...getFacingLayers(sprite, facing).slice(1)],
          terminal: { layers: [...ice.layers, ...getFacingLayers(sprite.terminal!, facing).slice(1)] },
        }));
        tile.FOG = { type: "object", visibility: "visible", fixed: true };
        rerenderEntity(world, tile);
      }
      rerenderEntity(world, source);
    }
    say(choice(...revivals));
    memory.nextZap = [0, 1000, 2000, 3000];
    return advance("charge");
  }

  if (step === "blink" && memory.zaps?.some(id => {
    const anchor = world.getEntityById(id);
    return anchor && getSequence(world, anchor, "flash");
  })) {
    const intervals = blinkIntervals(tick);
    let remaining = age - tick;
    const index = intervals.findIndex(interval => {
      remaining -= interval;
      return remaining < 0;
    });
    if (age < tick || index < 0 || index % 2 !== 0 || memory.zapPause === index)
      return { finished: false, updated: false };
    memory.zapPause = index;
    const jumps = 1 + Math.floor(5 * index / intervals.length);
    const { rows, position } = revivedGiantLayout(add(site, { x: 0, y: 1 }));
    const body = rows.flatMap((row, y) => row.flatMap((sprite, x) =>
      sprite.layers.some(layer => layer.color !== colors.black) ? [position(x, y)] : []
    ));
    replaceSequence<"flash", FlashSequence>(world, ghost, "flash", "lightningFlash", {
      targets: shuffle(body).slice(0, jumps), color: colors.fuchsia, duration: -remaining, sound: true,
    });
    return { finished: false, updated: true };
  }
  const fountains = giantFountainSites(center);
  const zaps = memory.zaps ??= [];
  const zap = (index: number, duration: number, synchronized = false) => {
    let anchor = world.getEntityByIdAndComponents(zaps[index], ["SEQUENCABLE"]);
    if (!anchor) {
      const spell = entities.createSpell(world, {
        BELONGABLE: { faction: "unit" },
        CASTABLE: getEmptyCastable(world, ghost),
        ORIENTABLE: {},
        POSITION: copy(site),
        RENDERABLE: { generation: 0 },
        SEQUENCABLE: { states: {} },
        SPRITE: none,
      });
      registerEntity(world, spell);
      zaps[index] = world.getEntityId(spell);
      anchor = spell;
    }
    replaceSequence<"flash", FlashSequence>(world, anchor, "flash", "lightningFlash", {
      targets: [fountains[index]], color: colors.red, duration, sound: true,
      blink: synchronized ? { intervals: blinkIntervals(tick) } : undefined,
    });
  };
  if (step === "charge") {
    if (age >= 8000) {
      say();
      for (const index of fountains.keys()) zap(index, tick, true);
      return advance("blink");
    }
    let updated = false;
    if (age >= 5000 && !memory.announced) {
      memory.announced = true;
      updated = true;
      say(choice(...triumphs));
    }
    for (const index of fountains.keys()) {
      if (age < memory.nextZap![index]) continue;
      zap(index, 200);
      updated = true;
      memory.nextZap![index] = age + random(1, 3) * tick;
    }
    return { finished: false, updated };
  }
  const giant = createRevivedGiant(world, add(site, { x: 0, y: 1 }));
  Object.assign(giant.TOOLTIP!, {
    dialogs: [createShout(choice("DESTROY\u0112", "CRUSH\u0112"))],
    enemy: true, override: "visible", changed: true,
  });
  createSequence<"npc", Demolition>(world, giant, "npc", "giantDemolition", {
    step: "shout",
    memory: {
      door: memory.door, building: door.FRAGMENT?.structure, doorway: copy(door.POSITION),
      shot: 0, next: world.metadata.gameEntity.RENDERABLE.generation + 5,
    },
  });
  say();
  ghost.SPRITE = none;
  ghost.CASTABLE.caster = -1;
  return { finished: true, updated: true };
};
