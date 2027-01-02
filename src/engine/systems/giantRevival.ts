import { writing } from "../changes";
import { createCell, createNpc } from "../../bindings/creation";
import { namedSprite, customSprite, resolveSprite, spriteRef } from "../../game/assets/spriteIds";
import { colors } from "../../game/assets/colors";
import { previewRows } from "../../game/assets/halfBlocks";
import { fountain, ghost, ice, none, tombstone2 } from "../../game/assets/sprites";
import { createShout, getFacingLayers, recolorSprite } from "../../game/assets/ui";
import { getItemBaseSprite } from "../../game/assets/utils";
import { unitDefinitions } from "../../game/balancing/units";
import { giantFountainSites } from "../../game/levels/glacier/giant";
import { giantRingRadii } from "../../game/levels/glacier/rooms";
import { relativeOrientations } from "../../game/math/path";
import { add, copy, range, repeat } from "../../game/math/std";
import { choice, random, shuffle } from "../decisions";
import { changeSoundLayer } from "../../game/sound/spatial";
import { entities } from "..";
import { Orientation, orientationPoints } from "../components/orientable";
import { getEmptyCastable } from "../components/castable";
import { Position } from "../components/position";
import { FlashSequence, Sequence } from "../components/sequencable";
import { World } from "../ecs";
import { hasComponent, TypedEntity } from "../entities";
import { getIdentifierAndComponents, getIdentifiersAndComponents, setIdentifier } from "../utils";
import { getLimbs, isDead } from "./damage";
import { setGiantCharge, readyGiantTowers } from "./giantTowers";
import { rerenderEntity } from "./renderer";
import { disposeEntity, disposeSequence, getCellEntities, invalidateOcclusion, moveEntity, registerEntity } from "./map";
import { Scratches, updateScratches, createSequence, getSequence, hitScratchDuration, replaceSequence } from "./sequence";
import { castSpell, lockDoor, removeFromInventory } from "./trigger";

type Revival = {
  step: "wait" | "summon" | "taunt" | "approach" | "charge" | "blink";
  memory: {
    phaseStarted: number;
    door: number;
    chest?: number;
    nextMove?: number;
    path?: Position[];
    zaps?: number[];
    nextZap?: number[];
    zapPause?: number;
    announced?: boolean;
  };
};

const taunts = ["Too bad!", "Nice try!", "Not so fast!"];
const revivals = ["RESURRECT\u0112", "REVIVE\u0112", "ARISE\u0112"];
const triumphs = ["HAHAHA\u0112", "MORE\u0112", "THE ENERGY\u0112"];
const fastBlinkMs = 100;
const extraFastBlinks = 2000 / fastBlinkMs;
const blinkRampSteps = 18;
const fastBlinks = 4;
const blinkIntervals = (tick: number) => [
  ...range(0, blinkRampSteps).map(index =>
    Math.round(tick + (fastBlinkMs - tick) * index / blinkRampSteps)
  ),
  ...repeat(fastBlinkMs, fastBlinks + extraFastBlinks),
];
const at = (a: Position, b: Position) => a.x === b.x && a.y === b.y;

export function sealGiantIgloo(world: World, door: TypedEntity<"LOCKABLE" | "POSITION">) {
  disposeSequence(world, door, "unlock");
  if (!door.LOCKABLE.locked) lockDoor(world, door);
  if (!door.BLOCKABLE) world.addComponentToEntity(door, "BLOCKABLE", {});
}

export function startGiantRevival(world: World, boss: TypedEntity<"POSITION">) {
  const door = getIdentifierAndComponents(world, "giant_door", ["LOCKABLE", "POSITION"]);
  const chest = getIdentifierAndComponents(world, "giant_chest", ["STATS", "POSITION"]);
  if (!door) return;
  const grave = getCellEntities(world, boss.POSITION).find(entity => entity.SPRITE?.id === tombstone2.id);
  if (grave) setIdentifier(world, grave, "giant:grave");
  const clock = world.metadata.gameEntity;
  const actor = entities.createSpell(world, {
    BELONGABLE: { faction: boss.BELONGABLE?.faction || "wild" },
    CASTABLE: getEmptyCastable(world, boss),
    ORIENTABLE: {},
    POSITION: copy(chest?.POSITION ?? add(door.POSITION, { x: -1, y: -1 })),
    RENDERABLE: { generation: 0 },
    SEQUENCABLE: { states: {} },
    SPRITE: none,
  });
  writing(actor.CASTABLE).caster = world.getEntityId(actor);
  world.addComponentToEntity(actor, "FOG", { type: "float", visibility: "visible", fixed: true });
  world.addComponentToEntity(actor, "LAYER", { structure: door.FRAGMENT?.structure });
  world.addComponentToEntity(actor, "TOOLTIP", { dialogs: [], enemy: true, persistent: true, nextDialog: -1, override: "hidden" });
  world.addComponentToEntity(actor, "MOVABLE", {
    orientations: [], reference: world.getEntityId(clock),
    spring: { duration: clock.REFERENCE.tick }, lastInteraction: 0, flying: false, swimming: false,
  });
  createSequence<"npc", Revival>(world, actor, "npc", "giantRevival", {
    step: "wait",
    memory: { phaseStarted: 0, door: world.getEntityId(door), chest: chest && world.getEntityId(chest) },
  });
  setIdentifier(world, actor, "giant_revival");
  registerEntity(world, actor);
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
  writing(root.BEHAVIOUR).patterns = [];
  const weapon = world.assertByIdAndComponents(root.EQUIPPABLE.weapon, ["ITEM", "SPRITE"]);
  writing(weapon.ITEM).material = "diamond";
  writing(weapon).SPRITE = spriteRef(getItemBaseSprite(weapon.ITEM));
  writing(root).SPRITE = spriteRef(customSprite({ ...rows[rootY][rootX], name: "" }));
  writing(root.BELONGABLE).faction = "wild";
  writing(root).FOG = { type: "float", visibility: "visible", fixed: true };
  const scale = width + 2;
  Object.assign(writing(root.STATS), { hp: 500, maxHp: 500, armor: 2, scale, offsetX: (scale - 1) / 2 - rootX, offsetY: rows.length - 1 - rootY });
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

const frozenFountainArt = recolorSprite(fountain, {
  [colors.lime]: colors.red,
  [colors.green]: colors.maroon,
});
const frozenFountain = namedSprite("giant_frozen_fountain", {
  ...frozenFountainArt,
  terminal: { layers: frozenFountainArt.terminal!.layers.slice(1) },
});

function awakenGiantFountains(world: World) {
  return getIdentifiersAndComponents(world, "giant:frozenFountain", ["POSITION", "SPRITE", "STRUCTURABLE"])
    .map(source => {
      const fountain = world.assertComponents(
        createCell(world, source.POSITION, "giantTower", "visible", false).cell,
        ["POSITION", "SPRITE", "BEHAVIOUR", "FOG"]
      );
      writing(fountain).SPRITE = source.SPRITE;
      writing(fountain).FOG = { type: "float", visibility: "visible", fixed: true };
      writing(fountain.BEHAVIOUR).patterns = [];
      if (hasComponent(fountain, "NPC")) world.removeComponentFromEntity(fountain, "NPC", false);
      if (hasComponent(fountain, "SHADOWABLE")) world.removeComponentFromEntity(fountain, "SHADOWABLE", false);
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
  };
  scratches: Scratches;
};

function collapseIgloo(world: World, structure: number | undefined, scratch: (position: Position, color: string, sides: Orientation[]) => void) {
  const building = world.getEntityByIdAndComponents(structure, ["STRUCTURABLE", "VIEWABLE"]);
  if (!building) return;
  for (const actor of world.getEntities(["LAYER", "RENDERABLE"])) {
    if (actor.LAYER.structure !== structure) continue;
    delete writing(actor.LAYER).structure;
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
      writing(world.metadata.gameEntity.LEVEL.cells[x])[y] = "air";
      disposeEntity(world, part);
      continue;
    }
    writing(part).SPRITE = sprite;
    setIdentifier(world, part, "giant:iglooWall");
    world.removeComponentFromEntity(part, "ENTERABLE", false);
    world.removeComponentFromEntity(part, "FRAGMENT", false);
    if (hasComponent(part, "LIGHT")) world.removeComponentFromEntity(part, "LIGHT", false);
    rerenderEntity(world, part);
  }
  writing(building.VIEWABLE).active = false;
  disposeEntity(world, building);
  invalidateOcclusion(world);
}

export const giantDemolition: Sequence<Demolition, "POSITION" | "TOOLTIP"> = (world, giant, state) => {
  const { memory, step } = state.args;
  const clock = world.metadata.gameEntity;
  const tick = clock.RENDERABLE.generation;
  const updated = updateScratches(world, state);
  if (world.metadata.presentation) return { finished: false, updated };
  const origin = add(giant.POSITION, { x: 0, y: -1 });
  const doorDistance = origin.y - memory.doorway.y;
  if (step === "blast") {
    const cast = world.getEntityById(memory.blast);
    const spell = cast && getSequence(world, cast, "spell");
    if (memory.shot < 2 && !memory.hit && (!spell || spell.args.progress >= doorDistance - 1)) {
      const scratch = (position: Position, color: string, sides: Orientation[]) => {
        const offset = { x: position.x - giant.POSITION.x, y: position.y - giant.POSITION.y };
        for (const side of sides) {
          writing(state.args.scratches)[`scratch-${position.x}-${position.y}-${side}`] = {
            offset, side, color, end: state.elapsed + hitScratchDuration,
          };
        }
      };
      if (memory.shot === 0) {
        scratch(memory.doorway, colors.teal, ["left", "up", "right"]);
        const door = world.getEntityById(memory.door);
        if (door) disposeEntity(world, door);
        const { x, y } = memory.doorway;
        writing(world.metadata.gameEntity.LEVEL.cells[x])[y] = "rubble";
        const rubble = createCell(world, memory.doorway, "rubble", "visible", false).cell;
        registerEntity(world, rubble);
      } else collapseIgloo(world, memory.building, scratch);
      if (!world.metadata.headless) updateScratches(world, state);
      for (const view of world.getEntities(["VIEWABLE", "RENDERABLE"])) {
        if (!view.VIEWABLE.active) continue;
        writing(view.VIEWABLE).quake = tick + 2;
        rerenderEntity(world, view);
      }
      writing(memory);
      memory.hit = true;
    }
    if (spell) return { finished: false, updated: false };
    writing(memory);
    if (++memory.shot === 3) {
      writing(giant.STRUCTURABLE!).rigid = true;
      world.addComponentToEntity(giant, "VANISHABLE", {
        type: "plant", color: colors.aqua, cells: [], decayed: false,
      });
      writing(giant.BEHAVIOUR!).patterns = [{
        name: "giant_revived",
        memory: {
          center: add(memory.doorway, { x: 0, y: -1 }),
          fountains: awakenGiantFountains(world), heals: {},
          nextBlast: tick + 12, nextSlash: tick + 50, nextSpikes: tick + random(12, 18),
        },
      }];
      return { finished: true, updated: true };
    }
    writing(state.args);
    state.args.step = "wait";
    memory.next = tick + 2;
    return { finished: false, updated: false };
  }

  if (tick < memory.next) return { finished: false, updated: false };
  if (step !== "charge") {
    writing(giant.TOOLTIP).dialogs = [];
    setGiantCharge(world, giant, true);
    writing(state.args);
    state.args.step = "charge";
    writing(memory);
    memory.next = tick + 4;
    return { finished: false, updated: true };
  }

  setGiantCharge(world, giant, false);
  const cast = castSpell(world, giant, { ITEM: {
    carrier: world.getEntityId(giant), bound: true, amount: 1, spell: "blast", material: "diamond",
  } }, "up", { origin });
  const { args } = getSequence(world, cast, "spell")!;
  writing(args);
  if (memory.shot < 2) args.range = args.duration = doorDistance - 1;
  writing(state.args);
  state.args.step = "blast";
  writing(memory);
  memory.blast = world.getEntityId(cast);
  memory.hit = false;
  return { finished: false, updated: true };
};

export const giantRevival: Sequence<Revival, "CASTABLE" | "POSITION" | "SPRITE"> = (world, actor, state) => {
  const { memory, step } = state.args;
  const door = world.getEntityByIdAndComponents(memory.door, ["POSITION", "LOCKABLE"]);
  if (!door) return { finished: true, updated: false };
  const center = add(door.POSITION, { x: 0, y: -1 });
  const site = add(center, { x: 0, y: giantRingRadii[1] });
  const age = state.elapsed - memory.phaseStarted;
  const tick = world.metadata.gameEntity.REFERENCE.tick;
  const advance = (next: Revival["step"]) => {
    writing(state.args);
    state.args.step = next;
    writing(memory);
    memory.phaseStarted = state.elapsed;
    return { finished: false, updated: true };
  };
  const say = (text?: string) => {
    const tooltip = actor.TOOLTIP!;
    writing(tooltip);
    tooltip.dialogs = text ? [createShout(text)] : [];
    tooltip.override = text ? "visible" : "hidden";
    tooltip.changed = true;
  };
  const stepToward = (target: Position) => {
    if (state.elapsed < (memory.nextMove ?? 0)) return false;
    const facing = relativeOrientations(world, actor.POSITION, target, 1)[0];
    if (!facing) return false;
    writing(memory);
    memory.nextMove = state.elapsed + tick;
    moveEntity(world, actor, add(actor.POSITION, orientationPoints[facing]));
    return true;
  };

  if (step === "wait") {
    const chest = world.getEntityByIdAndComponents(memory.chest, ["STATS"]);
    if (chest && !isDead(world, chest)) return { finished: false, updated: false };
    sealGiantIgloo(world, door);
    writing(actor);
    actor.SPRITE = ghost;
    readyGiantTowers(world);
    return advance("summon");
  }
  if (step === "summon") {
    if (age < tick * 2) return { finished: false, updated: false };
    say(choice(...taunts));
    return advance("taunt");
  }
  if (step === "taunt") {
    if (age < 1500) return { finished: false, updated: false };
    say();
    const igloo = world.getEntityByIdAndComponents(door.FRAGMENT?.structure, ["VIEWABLE", "RENDERABLE"]);
    if (igloo) {
      if (actor.LAYER?.structure === world.getEntityId(igloo)) {
        const north = center.y - 2;
        const west = center.x - 3;
        writing(memory);
        memory.path = [
          { x: actor.POSITION.x, y: north }, { x: west, y: north },
          { x: west, y: center.y + 2 }, { x: center.x, y: center.y + 2 },
        ];
      }
      writing(igloo.VIEWABLE).fraction = { x: igloo.VIEWABLE.fraction?.x ?? 0, y: 4 };
      rerenderEntity(world, igloo);
    }
    writing(actor.MOVABLE!).flying = true;
    return advance("approach");
  }
  if (step === "approach") {
    if (memory.path?.[0] && at(actor.POSITION, memory.path[0])) writing(memory.path).shift();
    if (!at(actor.POSITION, site))
      return { finished: false, updated: stepToward(memory.path?.[0] ?? site) };
    for (const position of giantFountainSites(center)) {
      const source = getCellEntities(world, position).find(entity => entity.SPRITE?.id === fountain.id);
      if (!source) continue;
      disposeSequence(world, source, "fountain");
      writing(source).SPRITE = spriteRef(frozenFountain);
      writing(source).FOG = { type: "float", visibility: "visible", fixed: true };
      setIdentifier(world, source, "giant:frozenFountain");
      for (const tile of getLimbs(world, source)) {
        if (tile === source) continue;
        const sprite = resolveSprite(tile.SPRITE!);
        const facing = tile.ORIENTABLE?.facing;
        writing(tile).SPRITE = spriteRef(customSprite({
          ...sprite,
          facing: undefined,
          layers: [...ice.layers, ...getFacingLayers(sprite, facing).slice(1)],
          terminal: { layers: [...ice.layers, ...getFacingLayers(sprite.terminal!, facing).slice(1)] },
        }));
        writing(tile).FOG = { type: "object", visibility: "visible", fixed: true };
        rerenderEntity(world, tile);
      }
      rerenderEntity(world, source);
    }
    say(choice(...revivals));
    writing(memory);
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
    writing(memory);
    memory.zapPause = index;
    const jumps = Math.min(5, 1 + Math.floor(5 * index / (intervals.length - extraFastBlinks)));
    const { rows, position } = revivedGiantLayout(add(site, { x: 0, y: 1 }));
    const body = rows.flatMap((row, y) => row.flatMap((sprite, x) => {
      const target = position(x, y);
      return sprite.layers.some(layer => layer.color !== colors.black) && !at(target, actor.POSITION) ? [target] : [];
    }));
    replaceSequence<"flash", FlashSequence>(world, actor, "flash", "lightningFlash", {
      targets: [...shuffle(body).slice(0, jumps), copy(actor.POSITION)],
      color: colors.fuchsia, duration: -remaining, sound: true,
    });
    return { finished: false, updated: true };
  }
  const fountains = giantFountainSites(center);
  writing(memory);
  const zaps = memory.zaps ??= [];
  const zap = (index: number, duration: number, synchronized = false) => {
    let anchor = world.getEntityByIdAndComponents(zaps[index], ["SEQUENCABLE"]);
    if (!anchor) {
      const spell = entities.createSpell(world, {
        BELONGABLE: { faction: "unit" },
        CASTABLE: getEmptyCastable(world, actor),
        ORIENTABLE: {},
        POSITION: copy(site),
        RENDERABLE: { generation: 0 },
        SEQUENCABLE: { states: {} },
        SPRITE: none,
      });
      registerEntity(world, spell);
      writing(zaps)[index] = world.getEntityId(spell);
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
      writing(memory);
      memory.announced = true;
      updated = true;
      say(choice(...triumphs));
    }
    for (const index of fountains.keys()) {
      if (age < memory.nextZap![index]) continue;
      zap(index, 200);
      updated = true;
      writing(memory.nextZap!)[index] = age + random(1, 3) * tick;
    }
    return { finished: false, updated };
  }
  const giant = createRevivedGiant(world, add(site, { x: 0, y: 1 }));
  Object.assign(writing(giant.TOOLTIP!), {
    dialogs: [createShout(choice("DESTROY\u0112", "CRUSH\u0112"))],
    enemy: true, override: "visible", changed: true,
  });
  createSequence<"npc", Demolition>(world, giant, "npc", "giantDemolition", {
    step: "shout", scratches: {},
    memory: {
      door: memory.door, building: door.FRAGMENT?.structure, doorway: copy(door.POSITION),
      shot: 0, next: world.metadata.gameEntity.RENDERABLE.generation + 5,
    },
  });
  say();
  writing(actor);
  actor.SPRITE = none;
  writing(actor.CASTABLE).caster = -1;
  return { finished: true, updated: true };
};
