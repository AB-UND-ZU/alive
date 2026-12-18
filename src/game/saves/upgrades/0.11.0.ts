import { getPortalMapLines, populateInventory } from "../../../bindings/creation";
import { getStackable } from "../../../engine/systems/collect";
import { installGlacierPortal } from "./glacierPortal";
import { MOVABLE } from "../../../engine/components/movable";
import { STATS } from "../../../engine/components/stats";
import { TAMEABLE } from "../../../engine/components/tameable";
import { refreshPetClock } from "../../../engine/systems/petCare";
import { classDefinitions } from "../../balancing/classes";
import { getPetLevelStats } from "../../balancing/pets";
import { entities } from "../../../engine";
import { createSnapshot, restoreSnapshot } from "../../../engine/snapshot";
import {
  disposeEntity,
  getCellEntities,
  registerEntity,
} from "../../../engine/systems/map";
import { removePopup } from "../../../engine/systems/popup";
import { createItemAsDrop } from "../../../engine/systems/drop";
import { placePlot } from "../../../engine/systems/trigger";
import { getIdentifier, getIdentifierAndComponents } from "../../../engine/utils";
import { spirit } from "../../assets/templates/items";
import { book, bench, campfire, mapBoat } from "../../assets/sprites";
import { spriteRef } from "../../assets/spriteIds";
import { unitDefinitions } from "../../balancing/units";
import { npcSequence } from "../../assets/utils";
import { getConstruction } from "../../balancing/building";
import { getHarvestConfig } from "../../balancing/harvesting";
import {
  banditCampLine,
  waterWelcomeLine,
  startWorkshopQuest,
  startGiantQuest,
  waterWorkshops,
} from "../../levels/island/quests";
import { combine, normalize } from "../../math/std";
import { getFragment } from "../../../engine/systems/enter";
import { getHelpTopics } from "../../assets/help";
import { placeHelpSign } from "../../levels/island/helpSign";
import type { SaveGame } from "..";
import { checkUnlocks, type Unlock } from "../../unlocks";

const giantKey = { consume: "key", material: "diamond", amount: 1 } as const;

export default function upgrade(save: SaveGame, earned?: Set<Unlock>): SaveGame {
  const world = restoreSnapshot(save.snapshot);
  const oakDefeated = getIdentifier(world, "oakRoom") && !getIdentifier(world, "oak_boss");
  for (const entity of [...world.metadata.ecs.entities]) {
    if (oakDefeated && entity.IDENTIFIABLE?.name === "oak:tower") {
      disposeEntity(world, entity);
      continue;
    }
    if (entity.HARVESTABLE?.resource === "rubble" && entity.FOG)
      entity.FOG.type = "terrain";
    if (entity.MOUNTABLE?.medium === "water" && entity.POI)
      entity.POI.sprite = mapBoat;
    const state = entity[TAMEABLE];
    const stats = entity[STATS];
    if (state && stats) {
      if (state.owner !== undefined && entity.FOG) entity.FOG.type = "float";
      const ownerClass = world.getEntityById(state.owner)?.SPAWNABLE?.classKey;
      const next = getPetLevelStats(state, stats.level, ownerClass && classDefinitions[ownerClass].stats);
      const hasteChanged = stats.haste !== next.haste;
      if (stats.hp > 0 && stats.maxHp !== next.maxHp) {
        stats.hp = Math.max(
          Math.min(1, stats.hp),
          stats.hp + next.maxHp - stats.maxHp
        );
      }
      Object.assign(stats, next);
      if (hasteChanged && entity[MOVABLE]) refreshPetClock(world, entity, stats, state);
    }
    const popup = entity.POPUP;
    if (entity.WARPABLE) {
      if (!entity.LAYER) world.addComponentToEntity(entity, "LAYER", {});
      if (popup?.tabs.includes("warp"))
        popup.lines[popup.tabs.indexOf("warp")] = getPortalMapLines();
    }
    if (entity.NPC?.type === "waterChief" && popup?.tabs.includes("quest")) {
      const prices = popup.deals[0]?.prices ?? [];
      const lines = popup.lines[popup.tabs.indexOf("quest")];
      for (const [index, line] of lines.entries()) {
        if (
          prices[0]?.stackable === "letter" &&
          line.some((sprite) => sprite.id === spirit.wood.water.id)
        )
          lines[index] = waterWelcomeLine();
        if (
          prices[0]?.stackable === "book" &&
          line.some((sprite) => sprite.id === campfire.id)
        )
          lines[index] = banditCampLine();
      }
      const ground = prices.find(
        (price) => price.stackable === "sand" || price.stackable === "gravel"
      );
      if (ground) {
        ground.amount = 30;
        if (!popup.deals.some(deal => deal.item.consume === "key" && deal.item.material === "diamond"))
          popup.deals.push({ item: giantKey, stock: 1, prices: [] });
        if (!popup.choices.some((item) => item.offhand === "shield"))
          popup.choices.push({
            offhand: "shield",
            material: "wood",
            amount: 1,
          });
      }
    }
    const resource = entity.FORGABLE
      ? "anvil"
      : entity.BREWABLE
      ? "kettle"
      : entity.SPRITE?.id === bench.id && entity.COLLIDABLE
      ? "bench"
      : undefined;
    if (!resource) continue;
    if (resource === "bench" && !entity.CRAFTABLE)
      world.addComponentToEntity(entity, "CRAFTABLE", {});
    if (!entity.HARVESTABLE)
      world.addComponentToEntity(
        entity,
        "HARVESTABLE",
        getHarvestConfig(resource).harvestable
      );
    if (!entity.DROPPABLE)
      world.addComponentToEntity(entity, "DROPPABLE", { decayed: false });
  }

  const level = world.metadata.gameEntity.LEVEL;
  const oldSigns = level.cellPositions.trader_sign;
  if (oldSigns) {
    const sign = getIdentifierAndComponents(world, "trader_sign", ["POPUP"]);
    if (sign) {
      sign.POPUP.tabs = ["dialog"];
      sign.POPUP.dialogs = getHelpTopics();
      sign.POPUP.lines = [];
      sign.POPUP.verticalIndezes = [0];
      world.removeComponentFromEntity(sign, "IDENTIFIABLE");
    }
    level.cellPositions.help_sign = oldSigns;
    delete level.cellPositions.trader_sign;
    for (const { x, y } of oldSigns) {
      if (String(level.cells[x][y]) === "trader_sign") level.cells[x][y] = "help_sign";
    }

    // The old bench locates the igloo even if its trader has moved.
    const trader = getIdentifierAndComponents(world, "waterTrader", ["POSITION"]);
    const igloo = (level.cellPositions.bench || []).find(p =>
      level.cells[p.x][p.y] === "igloo" && level.objects[p.x][p.y]?.includes("bench")
    ) ?? trader?.POSITION;
    const shops = [...(level.cellPositions.fortress_trader || []), ...(igloo ? [igloo] : [])];
    const doors = world.getEntities(["FRAGMENT", "LOCKABLE", "POSITION"]);
    for (const shop of shops) {
      const structure = getFragment(world, shop)?.FRAGMENT.structure;
      const door = doors.find(d => d.FRAGMENT.structure === structure);
      if (door) placeHelpSign(world, door.POSITION);
    }
  }
  const chief = getIdentifierAndComponents(world, "waterChief", [
    "SEQUENCABLE",
  ]);
  let legacyVillage = false;
  for (const npc of ["waterTrader", "waterSmith", "waterDruid"] as const) {
    const resident = getIdentifierAndComponents(world, npc, ["POSITION"]);
    if (!resident) continue;
    const { cell, component } = waterWorkshops[npc];
    // Only the old generator authored a workstation on an igloo floor.
    for (let x = 0; x < level.size; x++) {
      const y = level.objects[x].findIndex(
        (objects, y) => objects?.includes(cell) && level.cells[x][y] === "igloo"
      );
      if (y < 0) continue;
      legacyVillage = true;
      const station = { x, y };
      let left = x,
        right = x,
        bottom = y;
      while (level.cells[normalize(left - 1, level.size)][y] === "igloo")
        left--;
      while (level.cells[normalize(right + 1, level.size)][y] === "igloo")
        right++;
      while (level.cells[x][normalize(bottom + 1, level.size)] === "igloo")
        bottom++;
      const existing = getCellEntities(world, station).find(
        (e) => e[component]
      );
      const inUse =
        existing?.POPUP?.active ||
        existing?.INVENTORY?.items.length ||
        existing?.BREWABLE?.queue.length ||
        existing?.FORGABLE?.steps.length ||
        existing?.FORGABLE?.completed;
      if (existing && !inUse) disposeEntity(world, existing, false, false);
      level.objects[x][y] = level.objects[x][y]?.filter(
        (object) => object !== cell
      );
      if (npc === "waterTrader" && !inUse)
        placePlot(world, getConstruction("bench"), station);
      const stock = resident.POPUP?.deals;
      removePopup(world, resident);
      startWorkshopQuest(
        world,
        resident,
        npc,
        station,
        {
          topLeft: { x: normalize(left, level.size), y },
          bottomRight: { x: normalize(right, level.size), y: normalize(bottom, level.size) },
        },
        stock
      );
      break;
    }
  }
  if (legacyVillage && chief) {
    npcSequence(world, chief, "waterChiefNpc", {});
    // Cleared camps still need a recoverable book. Leave carried letters alone.
    for (let x = 0; x < level.size; x++) {
      level.objects[x].forEach((objects, y) => {
        if (!objects?.includes("bandit_camp") || !level.initialized[x][y])
          return;
        for (const dx of [-1, 1])
          for (const dy of [-1, 1]) {
            const corner = combine(level.size, { x, y }, { x: dx, y: dy });
            const chest = getCellEntities(world, corner).find(
              (e) => e.SPRITE?.id === unitDefinitions.goldChest.sprite.id
            );
            const letter = chest?.INVENTORY?.items
              .map((id) => world.getEntityById(id))
              .find((e) => e?.ITEM?.stackable === "letter");
            if (letter?.ITEM) {
              letter.ITEM.stackable = "book";
              letter.SPRITE = spriteRef(book);
              return;
            }
          }
        const item = createItemAsDrop(
          world,
          combine(level.size, { x, y }, { x: 1, y: 1 }),
          entities.createItem,
          { ITEM: { stackable: "book", amount: 1, bound: false }, SPRITE: book }
        );
        registerEntity(
          world,
          world.assertByIdAndComponents(item.ITEM.carrier, ["POSITION"])
        );
      });
    }
  }
  if (installGlacierPortal(world) && chief) {
    const quest = chief.SEQUENCABLE.states.npc;
    // Closing the last reward screen removes both the popup and the NPC sequence.
    const wallsClaimed = !legacyVillage && ((!quest && !chief.POPUP) ||
      (quest?.args.step === "walls" && !chief.POPUP?.deals.length));
    const hero = world.getEntity(["PLAYER", "INVENTORY", "POSITION"]);
    if (wallsClaimed && !quest) startGiantQuest(world, chief);
    if (wallsClaimed && hero && !getStackable(world, hero, giantKey))
      populateInventory(world, hero, [giantKey]);
  }
  if (earned) checkUnlocks(world, key => earned.add(key));
  return { ...save, snapshot: createSnapshot(world) };
}
