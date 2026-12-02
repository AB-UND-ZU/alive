import { createSnapshot, restoreSnapshot } from "../../../engine/snapshot";
import { createDiscCast } from "../../levels/glacier/puzzles";
import type { GlacierRoom } from "../../levels/glacier/rooms";
import type { SaveGame } from "..";

export default function upgrade(save: SaveGame): SaveGame {
  if (!save.snapshot.entities.some(([, components]) => components.LEVEL_GLACIER))
    return save;

  const world = restoreSnapshot(save.snapshot);
  const controller = [...world.metadata.ecs.entities].find(
    entity => entity.LEVEL_GLACIER && entity.IDENTIFIABLE?.name === "glacier_rooms"
  );
  const rooms: GlacierRoom[] = controller?.SEQUENCABLE?.states.npc?.args.memory.rooms ?? [];
  const room = rooms.find(room => room.discLanes);
  const lanes = room?.discLanes;
  if (!room || !lanes || lanes.castable !== undefined) return save;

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
  return { ...save, snapshot: createSnapshot(world) };
}
