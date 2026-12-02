import type { World } from "../../../engine";
import type { ReviveSequence } from "../../../engine/components/sequencable";
import type { Spawnable } from "../../../engine/components/spawnable";
import { disposeEntity, disposeSequence } from "../../../engine/systems/map";
import { getSequence } from "../../../engine/systems/sequence";
import { removeFromInventory } from "../../../engine/systems/trigger";
import { createSnapshot, restoreSnapshot } from "../../../engine/snapshot";
import { createDiscCast } from "../../levels/glacier/puzzles";
import type { GlacierRoom } from "../../levels/glacier/rooms";
import type { SaveGame } from "..";

type LegacySpawn = Spawnable & { compassId?: number };

function upgradeRevival(world: World) {
  let changed = false;
  for (const player of world.getEntities(["PLAYER", "SPAWNABLE", "INVENTORY", "EQUIPPABLE"])) {
    const spawn: LegacySpawn = player.SPAWNABLE;
    const revive = getSequence(world, player, "revive")?.args as
      (ReviveSequence & { compassId?: number }) | undefined;
    const compassId = spawn.compassId ?? revive?.compassId;
    if (compassId === undefined) continue;
    delete spawn.compassId;
    if (revive) delete revive.compassId;
    changed = true;

    const compass = world.getEntityByIdAndComponents(compassId, ["ITEM"]);
    if (!compass || compass.ITEM.accessory !== "compass") continue;
    const carrier = world.getEntityById(compass.ITEM.carrier);
    if (carrier !== player) {
      if (!carrier?.LOOTABLE || !carrier.INVENTORY) continue;
      const drop = getSequence(world, carrier, "collect")?.args;
      if (drop?.drop && drop.itemId === compassId) disposeSequence(world, carrier, "collect");
      else if (carrier.INVENTORY.items.includes(compassId)) removeFromInventory(world, carrier, compass);
      else continue;
      if (!carrier.INVENTORY.items.length) disposeEntity(world, carrier, false, false);
    }

    if (getSequence(world, player, "collect")?.args.itemId === compassId)
      disposeSequence(world, player, "collect");
    if (!player.INVENTORY.items.includes(compassId)) player.INVENTORY.items.push(compassId);
    compass.ITEM.carrier = world.getEntityId(player);
    if (player.SOUL) {
      player.SOUL.equipment = { ...player.EQUIPPABLE, ...player.SOUL.equipment, compass: compassId };
      player.EQUIPPABLE = {};
    } else player.EQUIPPABLE.compass = compassId;
  }
  return changed;
}

function upgradeDiscRoom(world: World) {
  const controller = [...world.metadata.ecs.entities].find(
    entity => entity.LEVEL_GLACIER && entity.IDENTIFIABLE?.name === "glacier_rooms"
  );
  const rooms: GlacierRoom[] = controller?.SEQUENCABLE?.states.npc?.args.memory.rooms ?? [];
  const room = rooms.find(room => room.discLanes);
  const lanes = room?.discLanes;
  if (!room || !lanes || lanes.castable !== undefined) return false;

  lanes.castable = createDiscCast(world, room.center);
  const cast = world.assertByIdAndComponents(lanes.castable, ["CASTABLE"]);
  const currentLevel = world.metadata.gameEntity.LEVEL.name;
  if (currentLevel !== "LEVEL_GLACIER") {
    world.addComponentToEntity(cast, "LEVEL_GLACIER", {});
    world.removeComponentFromEntity(world.assertComponents(cast, [currentLevel]), currentLevel, false);
  }

  const towers = new Set(lanes.towers.map(({ id }) => id));
  for (const disc of world.metadata.ecs.entities) {
    if (disc.HOMING?.type !== "ironDisc" || !disc.EXERTABLE ||
        !disc.CASTABLE || !towers.has(disc.CASTABLE.caster)) continue;
    disc.EXERTABLE.castable = lanes.castable;
    for (const [target, impact] of Object.entries(disc.CASTABLE.affected)) {
      const earlier = cast.CASTABLE.affected[target];
      if (!earlier || impact.generation > earlier.generation ||
          (impact.generation === earlier.generation && impact.delta > earlier.delta))
        cast.CASTABLE.affected[target] = { generation: impact.generation, delta: impact.delta };
    }
  }
  return true;
}

export default function upgrade(save: SaveGame): SaveGame {
  if (!save.snapshot.entities.some(([, components]) =>
    components.LEVEL_GLACIER ||
    (components.SPAWNABLE as LegacySpawn | undefined)?.compassId !== undefined ||
    components.SOUL
  )) return save;

  const world = restoreSnapshot(save.snapshot);
  const revivalChanged = upgradeRevival(world);
  const discsChanged = upgradeDiscRoom(world);
  return revivalChanged || discsChanged
    ? { ...save, snapshot: createSnapshot(world) }
    : save;
}
