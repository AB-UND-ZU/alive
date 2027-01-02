import type { TypedEntity } from "../entities";
import type { World } from "../ecs";

export type Fog = {
  visibility: "hidden" | "fog" | "visible";
  type: "air" | "terrain" | "object" | "unit" | "float";
  fixed?: boolean;
};

export const FOG = "FOG";

export default function addFog(world: World, entity: TypedEntity, fog: Fog) {
  world.addComponentToEntity(entity, FOG, fog);
}

// Solo worlds and replicas already carry the local view on each entity.
// Hosted worlds keep the authored fog intact, including unrevealed air.
export function seesCell(world: World, index: number, viewer?: TypedEntity) {
  return world.metadata.warpPlayer && !world.metadata.regional && viewer
    ? !!viewer.PLAYER?.sight?.[index]
    : world.metadata.visibleCells.has(index);
}

export function fogVisibility(world: World, entity: TypedEntity, viewer?: TypedEntity): Fog["visibility"] | undefined {
  const fog = entity.FOG;
  if (!fog || world.metadata.regional || !world.metadata.warpPlayer || fog.fixed || !entity.POSITION)
    return fog?.visibility;

  const { size, name } = world.metadata.gameEntity.LEVEL;
  const index = entity.POSITION.x * size + entity.POSITION.y;
  const explored = viewer?.PLAYER?.explored?.[name];
  const cover = entity.IDENTIFIABLE?.name;
  if (cover?.endsWith(":float"))
    return explored?.rooms[cover.slice(0, -6)] ? "hidden" : "fog";
  if (seesCell(world, index, viewer)) return "visible";
  if (exploredCell(explored?.cells, index) || fog.visibility === "fog") return "fog";
  return "hidden";
}

export const explorationPage = (index: number) => Math.floor(index / 256);

export const exploredCell = (
  cells: Record<number, Record<number, true>> | undefined, index: number
) => cells?.[explorationPage(index)]?.[index];
