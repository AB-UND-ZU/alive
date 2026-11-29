import { mapBoat } from "../../assets/sprites";
import { MOVABLE } from "../../../engine/components/movable";
import { STATS } from "../../../engine/components/stats";
import { TAMEABLE } from "../../../engine/components/tameable";
import { createSnapshot, restoreSnapshot } from "../../../engine/snapshot";
import { refreshPetClock } from "../../../engine/systems/petCare";
import { getPetLevelStats } from "../../balancing/pets";
import type { SaveGame } from "..";

export default function upgrade(save: SaveGame): SaveGame {
  if (!save.snapshot.entities.some(([, entity]) => entity[TAMEABLE] || (entity.MOUNTABLE && entity.POI))) return save;
  const world = restoreSnapshot(save.snapshot);
  for (const entity of world.metadata.ecs.entities) {
    if (entity.MOUNTABLE?.medium === "water" && entity.POI) entity.POI.sprite = mapBoat;
    const state = entity[TAMEABLE];
    const stats = entity[STATS];
    if (!state || !stats) continue;
    if (state.owner !== undefined && entity.FOG) entity.FOG.type = "float";
    const next = getPetLevelStats(state, stats.level);
    if (stats.hp > 0 && stats.maxHp !== next.maxHp) {
      stats.hp = Math.max(Math.min(1, stats.hp), stats.hp + next.maxHp - stats.maxHp);
    }
    stats.maxHp = next.maxHp;
    stats.maxXp = next.maxXp;
    stats.armor = next.armor;
    if (stats.haste !== next.haste) {
      stats.haste = next.haste;
      if (entity[MOVABLE]) refreshPetClock(world, entity, stats, state);
    }
  }
  return { ...save, snapshot: createSnapshot(world) };
}
