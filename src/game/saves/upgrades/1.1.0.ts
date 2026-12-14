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
import { ghost, none } from "../../assets/sprites";
import { spriteRef } from "../../assets/spriteIds";
import { getItemSprite } from "../../assets/utils";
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

export default function upgrade(save: SaveGame): SaveGame {
  const world = restoreSnapshot(save.snapshot);
  const active = world.metadata.gameEntity;
  let changed = false;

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

    const item = entity.ITEM;
    if (item?.weapon === "wand" && item.material === "iron" &&
        item.element && item.element2 && !item.element3 && entity.SPRITE) {
      const sprite = getItemSprite(item);
      if (entity.SPRITE.id !== sprite.id) {
        entity.SPRITE = spriteRef(sprite);
        changed = true;
      }
    }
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
