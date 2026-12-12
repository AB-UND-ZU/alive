import type { World } from "../../../engine";
import { createSnapshot, restoreSnapshot } from "../../../engine/snapshot";
import { getCellEntities, moveEntity } from "../../../engine/systems/map";
import { getSequence } from "../../../engine/systems/sequence";
import { openDoor } from "../../../engine/systems/trigger";
import { getIdentifierAndComponents } from "../../../engine/utils";
import { none } from "../../assets/sprites";
import { customSprite, spriteRef } from "../../assets/spriteIds";
import { unitDefinitions } from "../../balancing/units";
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
  actor.MOVABLE.flying = false;

  if (door && ["rise", "roam", "summon"].includes(step)) {
    moveEntity(world, actor, add(door.POSITION, { x: -1, y: -1 }), false);
    world.addComponentToEntity(actor, "LAYER", { structure: door.FRAGMENT?.structure });
    if (step === "summon" && door.LOCKABLE.locked) openDoor(world, door);
    actor.SPRITE = none;
    sequence.args = { step: "wait", memory: { door: memory.door, chest: memory.chest, phaseStarted: sequence.elapsed } };
  } else if (step === "blink") {
    actor.SPRITE = none;
    for (const id of memory.zaps ?? []) {
      const anchor = world.getEntityById(id);
      const blink = anchor && getSequence(world, anchor, "flash")?.args.blink;
      if (blink) blink.intervals.push(...Array(20).fill(100));
    }
  } else {
    actor.SPRITE = spriteRef(customSprite({ ...unitDefinitions.giantBoss.sprite, name: "" }));
  }
  return true;
}

export default function upgrade(save: SaveGame): SaveGame {
  const world = restoreSnapshot(save.snapshot);
  const active = world.metadata.gameEntity;
  let changed = false;

  for (const [name, portalId, doorId] of [
    ["LEVEL_ISLAND", "glacier_portal", "glacier_port"],
    ["LEVEL_GLACIER", "island_portal", "glacier_start_port"],
  ] as const) {
    const level = world.getEntity(["LEVEL", "REFERENCE", "RENDERABLE"], name);
    if (!level) continue;
    world.metadata.gameEntity = level;
    if (name === "LEVEL_GLACIER") {
      if (upgradeGiantRevival(world)) changed = true;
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
