import type { World } from "../../../engine";
import type { TypedEntity } from "../../../engine/entities";
import addBurnable from "../../../engine/components/burnable";
import { createSnapshot, restoreSnapshot } from "../../../engine/snapshot";
import { convertPlantBurn, isBurnable } from "../../../engine/systems/burn";
import { disposeEntity, getCellEntities, moveEntity } from "../../../engine/systems/map";
import { giantBody, GiantAscensionSequence } from "../../../engine/systems/giantAscension";
import { sealGiantIgloo } from "../../../engine/systems/giantRevival";
import { getSequence } from "../../../engine/systems/sequence";
import { getIdentifierAndComponents } from "../../../engine/utils";
import { eggCrack, ghost, none, shadow, spikes } from "../../assets/sprites";
import { customSprite, namedSprites, resolveSprite, spriteDefinition, spriteRef } from "../../assets/spriteIds";
import { slotShadow } from "../../assets/ui";
import { shot } from "../../assets/templates/particles";
import { graveChest } from "../../assets/templates/units";
import { getUnitShadow, groundShadow, objectShadow, SHADOWABLE } from "../../../engine/components/shadowable";
import type { Shadowable } from "../../../engine/components/shadowable";
import type { Layer, Sprite, SpriteLayers } from "../../../engine/components/sprite";
import { unitDefinitions } from "../../balancing/units";
import { getClassData } from "../../balancing/classes";
import { getItemBaseSprite, getItemSprite } from "../../assets/utils";
import { placeGlacierChest } from "../../levels/island/giant";
import { add } from "../../math/std";
import type { SaveGame } from "..";

function upgradeGiantRevival(world: World) {
  const actor = getIdentifierAndComponents(world, "giant_ghost", ["IDENTIFIABLE", "POSITION", "SPRITE", "MOVABLE"]);
  const sequence = actor && getSequence(world, actor, "npc");
  if (!actor || sequence?.name !== "giantRevival") return false;

  const { step, memory } = sequence.args;
  const door = world.getEntityByIdAndComponents(memory.door, ["LOCKABLE", "POSITION"]);
  actor.IDENTIFIABLE.name = "giant_revival";

  if (door && ["rise", "roam", "summon"].includes(step)) {
    actor.MOVABLE.flying = false;
    moveEntity(world, actor, add(door.POSITION, { x: -1, y: -1 }), false);
    world.addComponentToEntity(actor, "LAYER", { structure: door.FRAGMENT?.structure });
    actor.SPRITE = none;
    sequence.args = { step: "wait", memory: { door: memory.door, chest: memory.chest, phaseStarted: sequence.elapsed } };
  } else {
    if (door) sealGiantIgloo(world, door);
    actor.MOVABLE.flying = true;
    actor.SPRITE = ghost;
    if (step === "blink") {
      for (const id of memory.zaps ?? []) {
        const anchor = world.getEntityById(id);
        const blink = anchor && getSequence(world, anchor, "flash")?.args.blink;
        if (blink) blink.intervals.push(...Array(20).fill(100));
      }
    }
  }
  return true;
}

function upgradeGiantAssembly(world: World) {
  const anchor = getIdentifierAndComponents(world, "giant_ascension", ["SEQUENCABLE"]);
  const sequence = anchor && getSequence(world, anchor, "npc");
  if (sequence?.name !== "giantAscension") return false;

  const { step, memory } = sequence.args as GiantAscensionSequence;
  if (!memory.vents.length) return false;
  const body = step === "build" ? giantBody(memory.center) : [];
  const remaining = memory.vents.filter(id => {
    const vent = world.getEntityByIdAndComponents(id, ["POSITION"]);
    if (!vent) return false;
    const { x, y } = vent.POSITION;
    if (body.some(tile => tile.position.x === x && tile.position.y === y)) return true;
    disposeEntity(world, vent);
    return false;
  });
  if (remaining.length === memory.vents.length) return false;
  memory.vents = remaining;
  return true;
}

const startsWithLayers = (layers: Layer[], prefix: Layer[]) =>
  prefix.every((layer, i) => layer.char === layers[i]?.char && layer.color === layers[i]?.color);

// Older sprite composition materialized fallback views that the base sprite omits.
function canonicalDefinition(sprite: Sprite) {
  const normalize = (view: SpriteLayers) => {
    const distinct = <Key extends string>(variants?: Partial<Record<Key, Layer[]>>) => {
      const entries = Object.entries<Layer[] | undefined>(variants ?? {}).filter(
        ([, layers]) => layers && (layers.length !== view.layers.length || !startsWithLayers(layers, view.layers))
      );
      return entries.length ? Object.fromEntries(entries) : undefined;
    };
    return { layers: view.layers, facing: distinct(view.facing), amounts: distinct(view.amounts) };
  };
  return spriteDefinition({
    ...normalize(sprite),
    name: sprite.name || undefined,
    terminal: sprite.terminal && normalize(sprite.terminal),
  });
}

const legacySpikeFrames = (["single", "double", "multiple"] as const).map(
  amount => customSprite({ layers: spikes.amounts![amount]! }).id
);

function upgradeSprite(world: World, entity: TypedEntity, canonical: Map<string, Sprite>, footprints: Map<string, Shadowable>) {
  const ref = entity.SPRITE;
  if (!ref) return false;

  let changed = false;
  const set = (sprite: Sprite) => {
    if (entity.SPRITE?.id === sprite.id) return;
    entity.SPRITE = spriteRef(sprite);
    changed = true;
  };

  if (ref.custom) {
    const spikeFrame = legacySpikeFrames.indexOf(ref.id);
    if (spikeFrame >= 0) {
      entity.SPRITE = { id: spikes.id, amount: spikeFrame + 1 };
      return true;
    }
  }

  if (entity.ITEM?.element2) {
    set(getItemBaseSprite(entity.ITEM));
  } else if (ref.custom && entity.ITEM?.stackable) {
    const crack = entity.ITEM.stackable === "egg" && world.getEntityById(entity.ITEM.carrier)?.LOOTABLE?.crack;
    if (crack) {
      entity.SPRITE = { id: eggCrack.id, amount: crack };
      return true;
    }
    for (const variant of [undefined, "resource"] as const) {
      if (getItemSprite(entity.ITEM, variant).id === ref.id) {
        set(getItemBaseSprite(entity.ITEM, variant));
        break;
      }
    }
  }

  if (ref.custom && entity.PLAYER && !entity.PLAYER.ghost && entity.SPAWNABLE) {
    const { classKey, hairColor } = entity.SPAWNABLE;
    const { sprite, swimming } = getClassData(classKey, hairColor);
    set(entity.SWIMMABLE?.swimming && swimming ? swimming : sprite);
    if (entity.SWIMMABLE && swimming)
      entity.SWIMMABLE.sprite = entity.SWIMMABLE.swimming ? sprite : swimming;
  }

  let footprint = footprints.get(ref.id) ??
    (entity.SWIMMABLE?.sprite && footprints.get(entity.SWIMMABLE.sprite.id));
  const stripShadow = (sprite: Sprite) => {
    const stripLayers = (source: Layer[]) => {
      let layers = source;
      for (const [mask, shape] of [[shadow, groundShadow], [slotShadow, objectShadow]] as const) {
        while (startsWithLayers(layers, mask.layers)) {
          layers = layers.slice(mask.layers.length);
          if (!footprint || footprint === groundShadow) footprint = shape;
        }
      }
      return layers;
    };
    const layers = stripLayers(sprite.layers);
    if (layers === sprite.layers) return sprite;

    const stripView = (view: SpriteLayers): SpriteLayers => {
      const stripVariants = <Key extends string>(variants?: Partial<Record<Key, Layer[]>>) =>
        variants && Object.fromEntries(Object.entries<Layer[] | undefined>(variants).map(
          ([key, value]) => [key, value && stripLayers(value)]
        ));
      return { layers: stripLayers(view.layers), facing: stripVariants(view.facing), amounts: stripVariants(view.amounts) };
    };
    const artwork = { ...sprite, ...stripView(sprite), terminal: sprite.terminal && stripView(sprite.terminal) };
    return canonical.get(canonicalDefinition(artwork)) ?? customSprite(artwork);
  };

  if (entity.PROJECTILE) {
    set(shot[entity.PROJECTILE.material].default);
    footprint = groundShadow;
  } else if (ref.id === shadow.id && entity.LOOTABLE) {
    set(none);
    footprint = groundShadow;
  } else if (ref.custom && entity.FOG && entity.POSITION && !entity.ITEM) {
    const body = stripShadow(resolveSprite(entity.SPRITE!));
    const named = canonical.get(canonicalDefinition(body));
    if (body.id !== ref.id) set(body);
    else if (named && /^(glacier_tree|gold_golem_|golem_awake|worm_mouth_body|unit_.*_swimming|giant_frozen_fountain)/.test(named.id))
      set(named);
  }

  if (entity.LOCKABLE?.type === "gate" && entity.LOCKABLE.sprite) {
    const sprite = stripShadow(entity.LOCKABLE.sprite);
    if (sprite !== entity.LOCKABLE.sprite) {
      entity.LOCKABLE.sprite = sprite;
      changed = true;
    }
    if (!entity.LOCKABLE.locked) footprint = groundShadow;
  }

  const shadowable = footprint ?? getUnitShadow(entity);
  if (shadowable && !entity[SHADOWABLE]) {
    world.addComponentToEntity(entity, SHADOWABLE, shadowable);
    changed = true;
  }
  return changed;
}

export default function upgrade(save: SaveGame): SaveGame {
  const world = restoreSnapshot(save.snapshot);
  const active = world.metadata.gameEntity;
  let changed = false;
  const canonical = new Map([...namedSprites.values()].map(sprite => [canonicalDefinition(sprite), sprite]));
  const footprints = new Map(Object.values(unitDefinitions).flatMap(({ sprite, shadow }) =>
    shadow ? [[sprite.id, shadow] as const] : []
  ));
  footprints.set(graveChest.id, objectShadow);

  for (const rawEntity of world.metadata.ecs.entities) {
    const entity = rawEntity as TypedEntity;
    const trap = entity.CASTABLE;
    if (
      (trap?.freeze === 5 || trap?.freeze === 10) &&
      getSequence(world, entity, "aura")?.name === "trapAura"
    ) {
      trap.freeze = (trap.freeze / 5) * 4;
      changed = true;
    }

    const sprite = entity.SPRITE?.id;
    if (!entity.BURNABLE && (sprite === "unit_cactus1" || sprite === "unit_cactus2" || sprite === "tumbleweed")) {
      addBurnable(world, entity);
      changed = true;
    } else if (
      isBurnable(world, entity) && !entity.BURNABLE.combusted && entity.BELONGABLE?.faction === "wild" &&
      ["rose", "violet", "clover"].includes(entity.NPC?.type ?? "")
    ) {
      convertPlantBurn(world, entity);
      changed = true;
    }

    if (upgradeSprite(world, entity, canonical, footprints)) changed = true;
  }

  for (const [name, portalId, doorId] of [
    ["LEVEL_ISLAND", "glacier_portal", "glacier_port"],
    ["LEVEL_GLACIER", "island_portal", "glacier_start_port"],
  ] as const) {
    const level = world.getEntity(["LEVEL", "REFERENCE", "RENDERABLE"], name);
    if (!level) continue;
    world.metadata.gameEntity = level;
    if (name === "LEVEL_GLACIER") {
      if (upgradeGiantRevival(world)) changed = true;
      if (upgradeGiantAssembly(world)) changed = true;
      const midGiant = getIdentifierAndComponents(world, "giant_revived", ["BEHAVIOUR"]);
      const slashId = midGiant?.BEHAVIOUR.patterns.find(pattern => pattern.name === "giant_revived")?.memory.slash;
      const slash = world.getEntityByIdAndComponents(slashId, ["CASTABLE"]);
      if (slash?.CASTABLE.melee === 5 && getSequence(world, slash, "slash")?.args.sweep) {
        Object.assign(slash.CASTABLE, { melee: 3, knock: 2, retrigger: 3 });
        changed = true;
      }
      const giant = getIdentifierAndComponents(world, "giant_large", ["STATS"]);
      if (giant?.STATS.scale === 12) {
        giant.STATS.scale = 14;
        giant.STATS.offsetX = (giant.STATS.offsetX ?? 0) + 1;
        changed = true;
      }
    }
    const portal = getIdentifierAndComponents(world, portalId, ["POSITION"]);
    const door = getIdentifierAndComponents(world, doorId, ["POSITION", "FRAGMENT"]);
    if (!portal || !door) continue;
    const west = { ...door.POSITION };
    const center = add(portal.POSITION, { x: -1, y: 1 });
    if (west.x !== center.x - 1 || west.y !== center.y) continue;
    const structure = door.FRAGMENT.structure;
    const wall = getCellEntities(world, center).find(
      entity => entity.COLLIDABLE && entity.FRAGMENT?.structure === structure
    );
    if (!wall) continue;

    const { cells, cellPositions } = level.LEVEL;
    const frame = cells[west.x][west.y], panel = cells[center.x][center.y];
    cells[west.x][west.y] = panel;
    cells[center.x][center.y] = frame;
    for (const [cell, from, to] of [[frame, west, center], [panel, center, west]] as const) {
      const position = cellPositions[cell]?.find(p => p.x === from.x && p.y === from.y);
      if (position) position.x = to.x;
    }
    moveEntity(world, wall, west, false);
    moveEntity(world, door, center, false);

    const reward = add(portal.POSITION, { x: -2, y: 0 });
    if (name === "LEVEL_ISLAND" && getCellEntities(world, reward).every(
      entity => entity.FRAGMENT?.structure === structure || entity.FOG?.type === "air"
    )) placeGlacierChest(world, reward);
    changed = true;
  }

  world.metadata.gameEntity = active;
  return changed ? { ...save, snapshot: createSnapshot(world) } : save;
}
