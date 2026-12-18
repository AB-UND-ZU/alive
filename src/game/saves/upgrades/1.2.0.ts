import { frameWidth, getItemBaseSprite } from "../../assets/utils";
import { spriteRef } from "../../assets/spriteIds";
import type { World } from "../../../engine";
import { createSnapshot, restoreSnapshot } from "../../../engine/snapshot";
import { getIdentifier } from "../../../engine/utils";
import { placeTownSpawn } from "../../levels/island";
import { nomadSchemaRequest } from "../../levels/island/quests";
import { iglooRadius } from "../../levels/island/igloos";
import { iterateMatrixFromCenter } from "../../math/matrix";
import type { SaveGame } from "..";

export default function upgrade(save: SaveGame): SaveGame {
  const world = restoreSnapshot(save.snapshot);
  // Older tool and boat animations hid hand gear by zeroing its inventory count.
  const hero = world.getEntity(["PLAYER", "INVENTORY"]);
  for (const id of hero?.INVENTORY.items ?? []) {
    const item = world.getEntityById(id)?.ITEM;
    if (item?.amount === 0 && (item.weapon || item.offhand)) item.amount = 1;
  }
  const active = world.metadata.gameEntity;
  upgradeIsland(world);
  world.metadata.gameEntity = active;
  return { ...save, snapshot: createSnapshot(world) };
}

function upgradeIsland(world: World) {
  const island = world.getEntity(["LEVEL", "REFERENCE", "RENDERABLE"], "LEVEL_ISLAND");
  if (!island) return;
  world.metadata.gameEntity = island;
  for (const chest of world.getEntities(["SPRITE", "INVENTORY"])) {
    if (chest.SPRITE.id !== "unit_ilex_chest") continue;
    for (const id of chest.INVENTORY.items) {
      const coins = world.getEntityByIdAndComponents(id, ["ITEM", "SPRITE"]);
      if (coins?.ITEM.stackable !== "coin" || coins.ITEM.amount !== 5) continue;
      coins.ITEM.stackable = "nugget";
      coins.ITEM.amount = 2;
      coins.SPRITE = spriteRef(getItemBaseSprite(coins.ITEM));
    }
  }
  for (const name of ["waterTrader", "waterSmith", "waterDruid"]) {
    const quest = getIdentifier(world, name)?.POPUP;
    if (quest?.builds) quest.focuses = [];
  }
  const offer = getIdentifier(world, "fireNomad")?.POPUP;
  const lines = offer?.lines[offer.tabs.indexOf("quest")];
  if (offer?.deals[0]?.item.stackable === "schema" && lines?.length &&
      lines[lines.length - 1].length > frameWidth - 2) {
    lines.splice(-1, 1, ...nomadSchemaRequest());
  }
  if (getIdentifier(world, "water_town")) return;

  // Find a jetty near the village center, or near the chief if both guards died.
  const guard = getIdentifier(world, "waterGuardNorth") || getIdentifier(world, "waterGuardSouth");
  const center = guard?.BEHAVIOUR?.patterns.find(pattern => pattern.name === "watch")?.memory.center;
  const origin = center || getIdentifier(world, "waterChief")?.POSITION;
  if (!origin) return;
  const spawn = iterateMatrixFromCenter(
    island.LEVEL.cells,
    origin,
    (x, y, cell) => cell === "jetty_horizontal" || cell === "jetty_vertical",
    iglooRadius
  );
  if (!spawn) return;
  placeTownSpawn(world, "water_town", center || spawn, spawn, iglooRadius);
}
