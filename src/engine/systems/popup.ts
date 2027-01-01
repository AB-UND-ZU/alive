import { writing } from "../changes";
import { playerPopup } from "./cooperation";
import type { InputAction } from "../network/input";
import { spriteRef } from "../../game/assets/spriteIds";
import { withSoundSource, soundSource } from "../../game/sound/events";
import { serverUrl } from "../network/url";
import { isUsername } from "../protocol";
import { reportNativeVerb, orderNativeAttempts, reportNativeMotion } from "../nativeOrder";
import { SEQUENCABLE } from "../components/sequencable";
import { BREWABLE } from "../components/brewable";
import { WARPABLE } from "../components/warpable";
import { isMultiplayer, isTestMode } from "../mode";
import { getPopupPlayer } from "../players";
import addRestorable, { RESTORABLE } from "../components/restorable";
import { updateSpriteBuilder } from "../../game/assets/spriteBuilder";
import { World } from "../ecs";
import { RENDERABLE } from "../components/renderable";
import { MOVABLE } from "../components/movable";
import { Orientation } from "../components/orientable";
import { Player, PLAYER } from "../components/player";
import { IDENTIFIABLE } from "../components/identifiable";
import addPopup, { Deal, isPrivatePopup, Popup, POPUP, Target } from "../components/popup";
import { TOOLTIP } from "../components/tooltip";
import {
  berry,
  dialogEnd,
  dialogStart,
  farming,
  flower,
  grain,
  mapDiscovery,
  none,
  shoutEnd,
  shoutStart,
} from "../../game/assets/sprites";
import {
  disposeEntity,
  disposeSequence,
  getCellEntities,
  moveEntity,
  registerEntity,
} from "./map";
import { POSITION, Position } from "../components/position";
import { replaceSequence, getSequence } from "./sequence";
import { DiscoverySequence, PopupSequence } from "../components/sequencable";
import { VIEWABLE } from "../components/viewable";
import { UnitStats, STATS } from "../components/stats";
import { Inventory, INVENTORY } from "../components/inventory";
import { Equipment, EQUIPPABLE, gear, slots } from "../components/equippable";
import { Item, ITEM } from "../components/item";
import { rerenderEntity } from "./renderer";
import { entities } from "..";
import { add, clamp, combine, getDistance, normalize, within } from "../../game/math/std";
import { requireComponent, hasComponent, TypedEntity } from "../entities";
import { isDead, isEnemy, isNeutral } from "./damage";
import {
  createItemName,
  getItemBaseSprite,
  frameHeight,
  frameWidth,
  popupDelay,
  questSequence,
  queueMessage,
} from "../../game/assets/utils";
import { getItemSellPrice } from "../../game/balancing/trading";
import {
  chooseForgeTarget,
  forgeHitIndex,
  forgingCompleted,
  forgingFailed,
  getForgeStatus,
  getForgingSteps,
} from "../../game/balancing/forging";
import { getCraftingDeal } from "../../game/balancing/crafting";
import {
  getIdentifierAndComponents,
  setHighlight,
  getPlayerFocus,
} from "../utils";
import { FOCUSABLE } from "../components/focusable";
import { checkUnlocks, hasUnlock, loadUnlocks } from "../../game/unlocks";
import { displayedClasses, hairColors } from "../../game/assets/pixels";
import { credits } from "../../game/assets/credits";
import {
  getSaveSummaries,
  isLoadable,
  removeSaveSummary,
} from "../../game/saves";
import { ACTIONABLE } from "../components/actionable";
import {
  canWarp,
  completeQuest,
  resetConditionables,
  initiateLoad,
  initiateWarp,
  performTrade,
  spendItem,
  castConditionable,
} from "./trigger";
import { colors } from "../../game/assets/colors";
import { consumeItem, getConsumption, getItemConsumption, displayedAmount } from "./consume";
import { getSelectedLevel } from "../../game/levels";
import { LEVEL } from "../components/level";
import { REFERENCE } from "../components/reference";
import {
  getKeyFromIndex,
  getIndexFromKey,
  keyboardColumns,
  keyboardSize,
} from "../../game/assets/keyboard";
import { completeChatCommand, getCheatCommands } from "../../game/assets/cheatCommands";
import {
  addBackground,
  brew,
  craft,
  createText,
  forge,
  info,
  parseSprite,
  quest,
  recolorSprite,
  shop,
} from "../../game/assets/ui";
import { updateMovementInterval } from "./movement";
import { loadChatHistory, saveChatHistory } from "../../game/chatHistory";
import { isPlantable, plantSeed, queueBrew } from "./harvest";
import { getBrewingDeal } from "../../game/balancing/brewing";
import { FORGABLE } from "../components/forgable";
import { equipItem, stashItem } from "./collect";
import { getSkillSlot } from "./action";
import { buildConstructions } from "../../game/balancing/building";
import { canBuild, canConstruct, getBuildingDeal } from "./build";
import { FOG, fogVisibility } from "../components/fog";
import { SPRITE } from "../components/sprite";
import { createItemAsDrop, dropBagItem } from "./drop";
import { play } from "../../game/sound";

export const isInPopup = (world: World, entity: TypedEntity) =>
  entity[PLAYER]?.popup && !isDead(world, entity);

export const isShowingPopup = (world: World, entity: TypedEntity) =>
  entity[POPUP]?.active;

export const isInTab = (
  world: World,
  entity: TypedEntity,
  tab: Popup["tabs"][number]
) => {
  if (!isInPopup(world, entity)) return false;

  const popupEntity = world.getEntityByIdAndComponents(entity[PLAYER]?.popup, [
    POPUP,
  ]);

  if (!popupEntity) return false;

  return getTab(world, popupEntity) === tab;
};

export const isPopupAvailable = (world: World, entity: TypedEntity, player?: TypedEntity) =>
  hasComponent(entity, POPUP) &&
  entity[IDENTIFIABLE]?.name !== "use" &&
  !isPrivatePopup(entity) &&
  (!player || !world.metadata.warpPlayer || !!playerPopup(entity[POPUP], player)) &&
  !isDead(world, entity) &&
  (!isEnemy(world, entity) || isNeutral(world, entity));

export const getPopup = (world: World, position: Position) =>
  getCellEntities(world, position).find((entity) =>
    isPopupAvailable(world, entity)
  ) as TypedEntity<"POSITION" | "POPUP"> | undefined;

export const getTab = (
  world: World,
  popupEntity: TypedEntity<"POPUP">
): Popup["tabs"][number] =>
  popupEntity[POPUP].tabs[popupEntity[POPUP].horizontalIndex];

export const getDiscoveryTab = (world: World, popupEntity: TypedEntity, player?: TypedEntity) => {
  const popup = requireComponent(popupEntity, POPUP);
  return (player && world.metadata.warpPlayer ? playerPopup(popup, player) || popup : popup).tabs.slice(-1)[0];
};

export const getVerticalIndex = (world: World, popupEntity: TypedEntity<"POPUP">): number =>
  popupEntity[POPUP].verticalIndezes[popupEntity[POPUP].horizontalIndex];

export const setVerticalIndex = (
  world: World,
  popupEntity: TypedEntity<"POPUP">,
  value: number
) => {
  writing(popupEntity[POPUP].verticalIndezes)[popupEntity[POPUP].horizontalIndex] =
    value;
  rerenderEntity(world, popupEntity);
};

export const getTabSelections = (world: World, popupEntity: TypedEntity<"POPUP">): number[] =>
  popupEntity[POPUP].selections[popupEntity[POPUP].horizontalIndex] || [];

export const getPickedClass = (popupEntity: TypedEntity<"POPUP">, player?: TypedEntity) => {
  const popup = popupEntity[POPUP];
  const tab = popup.tabs.indexOf("class");
  if (tab === -1) return;
  const key = displayedClasses[popup.selections[tab][0] ?? 0];
  return hasUnlock(key, player) ? key : "rogue";
};

export const pickAppearance = (world: World, entity: TypedEntity<"POPUP">) => {
  const popup = entity[POPUP];
  writing(popup.selections)[popup.horizontalIndex] = [getVerticalIndex(world, entity)];
  writing(popup);
  popup.horizontalIndex++;
  rerenderEntity(world, entity);
  play(world, undefined, "confirm");
};

export const pushTabSelection = (
  world: World,
  popupEntity: TypedEntity<"POPUP">,
  value?: number
) => {
  const verticalIndex = getVerticalIndex(world, popupEntity);
  writing(popupEntity[POPUP].selections[popupEntity[POPUP].horizontalIndex]).push(
    value ?? verticalIndex
  );
  rerenderEntity(world, popupEntity);
};

export const popTabSelection = (world: World, popupEntity: TypedEntity<"POPUP">) => {
  const value =
    writing(popupEntity[POPUP].selections[popupEntity[POPUP].horizontalIndex]).pop();
  rerenderEntity(world, popupEntity);
  return value;
};

const cancelServerJoin = (world: World) => {
  world.metadata.cancelServerJoin();
  world.metadata.serverError = "";
};

const resetChatCursor = (world: World, popup: TypedEntity<"POPUP">) => {
  if (getTab(world, popup) === "server") cancelServerJoin(world);
  writing(popup[POPUP]).chatSuggestion = 0;
  setVerticalIndex(world, popup, 0);
};

export const clearChat = (world: World, popupEntity: TypedEntity<"POPUP">) => {
  writing(popupEntity[POPUP].selections)[popupEntity[POPUP].horizontalIndex] = [];
  resetChatCursor(world, popupEntity);
};

export const isChatInput = (world: World, popup: TypedEntity<"POPUP">) =>
  getTab(world, popup) === "chat" ||
  (getTab(world, popup) === "server" &&
    !isMultiplayer(world) &&
    !!popup[POPUP].server?.adding);

export const hasPopupBackButton = (world: World, popup: TypedEntity<"POPUP">) => {
  const naming = getPopupPlayer(world, popup, [PLAYER])?.[PLAYER].naming;
  if (
    (getTab(world, popup) === "server" && isChatInput(world, popup)) ||
    naming
  )
    return getTabSelections(world, popup).length === 0;
  return !!getSequence(world, popup, "popup")?.args.backButton;
};

export const typeChat = (
  world: World,
  heroEntity: TypedEntity,
  keyIndex?: number | number[]
) => {
  const popup = world.getEntityByIdAndComponents(heroEntity[PLAYER]?.popup, [
    POPUP,
  ]);
  if (!popup || !isChatInput(world, popup)) return;

  const remaining = (heroEntity[PLAYER]?.naming ? 16 : 128) -
    getTabSelections(world, popup).length;
  if (keyIndex !== undefined && remaining <= 0) return;

  resetChatCursor(world, popup);

  if (!world.metadata.network) {
    const reference = world.assertByIdAndComponents(
      requireComponent(heroEntity, MOVABLE).reference,
      [REFERENCE]
    )[REFERENCE];
    writing(reference);
    reference.suspensionCounter =
      reference.suspensionCounter === -1 ? -1 : reference.suspensionCounter + 1;
    reference.suspended = false;
  }

  if (keyIndex !== undefined) {
    const indices = Array.isArray(keyIndex) ? keyIndex : [keyIndex];
    writing(getTabSelections(world, popup)).push(...indices.slice(0, remaining));
    rerenderEntity(world, popup);
    play(world, undefined, "type", { notes: 2, spacing: 16 });
  } else {
    popTabSelection(world, popup);
    play(world, undefined, "type", { notes: 2, spacing: 20, intensity: 2 });
  }
};

export const navigateChat = (
  world: World,
  heroEntity: TypedEntity<"PLAYER">,
  direction: -1 | 1
) => {
  const popup = world.getEntityByIdAndComponents(heroEntity[PLAYER]?.popup, [
    POPUP,
  ]);
  if (!popup || getTab(world, popup) !== "chat") return;
  const input = getTabSelections(world, popup).map(getKeyFromIndex).join("");
  const historyIndex = getVerticalIndex(world, popup);
  if (input.trim() && historyIndex === 0) {
    if (isTestMode(world, heroEntity) && completeChatCommand(world, input)) {
      writing(popup[POPUP]).chatSuggestion =
        (popup[POPUP].chatSuggestion || 0) + direction;
      rerenderEntity(world, popup);
      play(world, undefined, "select", { variant: direction === -1 ? 2 : 1 });
    }
    return;
  }
  const history = isMultiplayer(world)
    ? heroEntity[PLAYER].chatHistory
    : loadChatHistory(heroEntity[PLAYER].chatHistory);
  writing(heroEntity[PLAYER]).chatHistory = history;
  const next = clamp(historyIndex - direction, 0, history.length);
  setVerticalIndex(world, popup, next);
  writing(popup[POPUP].selections)[popup[POPUP].horizontalIndex] = next
    ? [...history[next - 1]]
    : [];
  writing(popup[POPUP]).chatSuggestion = 0;
  if (next !== historyIndex)
    play(world, undefined, "select", { variant: direction === -1 ? 2 : 1 });
};

export const completeChat = (world: World, heroEntity: TypedEntity) => {
  if (!isTestMode(world, heroEntity)) return;
  const popup = world.getEntityByIdAndComponents(heroEntity[PLAYER]?.popup, [
    POPUP,
  ]);
  if (!popup || getTab(world, popup) !== "chat") return;
  const input = getTabSelections(world, popup).map(getKeyFromIndex).join("");
  const completion = completeChatCommand(world, input, popup[POPUP].chatSuggestion);
  if (!completion) return;
  const indices = [...completion].flatMap((key) => {
    const index = getIndexFromKey(key);
    return index
      ? [
          index.tab * keyboardSize +
            index.offset * keyboardColumns +
            index.content,
        ]
      : [];
  });
  if (indices.length !== [...completion].length) return;
  typeChat(world, heroEntity, indices);
};

export const submitChat = (
  world: World,
  heroEntity: TypedEntity<"PLAYER">,
  line: string | string[] = ""
) => {
  const serverPopup = world.getEntityByIdAndComponents(
    heroEntity[PLAYER]?.popup,
    [POPUP]
  );
  if (serverPopup && getTab(world, serverPopup) === "server") {
    if (isMultiplayer(world)) return;
    const input = [...line].join("").trim();
    const config = (writing(serverPopup[POPUP]).server ||= {});
    cancelServerJoin(world);
    if (!config.adding) {
      const address =
        world.metadata.listServers()[getVerticalIndex(world, serverPopup)];
      if (address) world.metadata.connectServer?.(address);
      else {
        writing(config).adding = true;
        setVerticalIndex(world, serverPopup, 0);
      }
      rerenderEntity(world, serverPopup);
      return;
    }
    // The local view owns the draft. A submitted name must not turn BACK into CLEAR.
    writing(serverPopup[POPUP].selections)[serverPopup[POPUP].horizontalIndex] = [];
    try {
      if (!config.address) {
        const address = serverUrl(input);
        if (world.metadata.hasServerPlayer(address))
          world.metadata.connectServer?.(address);
        else writing(config).address = address;
      } else if (isUsername(input)) {
        world.metadata.connectServer?.(config.address, input);
      } else {
        world.metadata.serverError = input
          ? "Invalid username!"
          : "Enter a username!";
      }
    } catch {
      world.metadata.serverError = "Invalid URL!";
    }
    rerenderEntity(world, serverPopup);
    return;
  }
  if (heroEntity[PLAYER]?.naming) {
    const error = world.metadata.chooseUsername?.(
      heroEntity[PLAYER].accountId!,
      [...line].join("").trim()
    );
    writing(heroEntity[PLAYER]).nameError = error;
    rerenderEntity(world, heroEntity);
    return error;
  }
  const keys = [...line];
  while (keys.length && !keys[0].trim()) keys.shift();
  while (keys.length && !keys[keys.length - 1].trim()) keys.pop();
  const popup = world.getEntityByIdAndComponents(heroEntity[PLAYER]?.popup, [
    POPUP,
  ]);
  if (popup && getTab(world, popup) === "chat") {
    setVerticalIndex(world, popup, 0);
    closePopup(world, heroEntity, popup);
  }
  if (!keys.length) {
    const tooltip = requireComponent(heroEntity, TOOLTIP);
    writing(tooltip);
    tooltip.dialogs = [];
    tooltip.changed = true;
    tooltip.override = undefined;
    tooltip.enemy = false;
    return;
  }

  const selections = keys.flatMap((key) => {
    const index = getIndexFromKey(key);
    return index
      ? [
          index.tab * keyboardSize +
            index.offset * keyboardColumns +
            index.content,
        ]
      : [];
  });
  if (!world.metadata.warpPlayer)
    writing(heroEntity[PLAYER]).chatHistory = loadChatHistory(
      heroEntity[PLAYER].chatHistory
    );
  writing(heroEntity[PLAYER].chatHistory).unshift(selections);
  if (world.metadata.warpPlayer)
    writing(heroEntity[PLAYER].chatHistory).length = Math.min(
      32,
      heroEntity[PLAYER].chatHistory.length
    );
  if (!world.metadata.warpPlayer)
    saveChatHistory(heroEntity[PLAYER].chatHistory);
  play(world, undefined, "confirm", { actor: heroEntity });

  const cheats = getCheatCommands();
  const command = isTestMode(world, heroEntity)
    ? cheats?.parseCommand(keys.join(""))
    : undefined;
  const error = command
    ? cheats?.executeCommand(world, heroEntity, command)
    : undefined;
  const dialog = command
    ? error
      ? Array.isArray(error)
        ? addBackground(
            error.map((char) =>
              recolorSprite(char, {
                [colors.white]: colors.black,
                [colors.black]: colors.red,
              })
            ),
            colors.red
          )
        : createText(error, colors.black, colors.red)
      : []
    : keys.map((char) =>
        recolorSprite(parseSprite(`\x0f█\x00${char}`), colors.white)
      );

  if (getSequence(world, heroEntity, "dialog"))
    disposeSequence(world, heroEntity, "dialog");
  const tooltip = requireComponent(heroEntity, TOOLTIP);
  writing(tooltip);
  tooltip.lastTooltip = undefined;
  tooltip.enemy = !!command;
  tooltip.dialogs = dialog.length
    ? [
        [
          command ? shoutStart : dialogStart,
          ...dialog,
          command ? shoutEnd : dialogEnd,
        ],
      ]
    : [];
  tooltip.changed = true;
  tooltip.override = dialog.length ? "visible" : undefined;
  return error;
};

export const getDeal = (
  world: World,
  entity: TypedEntity,
  popupEntity: TypedEntity<"POPUP">
): Deal | undefined => {
  const tab = getTab(world, popupEntity);
  const verticalIndex = getVerticalIndex(world, popupEntity);
  const selections = getTabSelections(world, popupEntity);

  if (tab === "buy") {
    return popupEntity[POPUP].deals[verticalIndex];
  } else if (tab === "sell") {
    const soldItem = world.getEntityByIdAndComponents(
      requireComponent(entity, INVENTORY).items[verticalIndex],
      [ITEM]
    );

    if (soldItem) {
      return {
        stock: 1,
        prices: [{ ...soldItem[ITEM], amount: 1 }],
        item: getItemSellPrice(soldItem[ITEM])[0],
      };
    }
  } else if (tab === "forge" && selections.length >= 2) {
    const { forgeable, baseItem, addItem, resultItem } = getForgeStatus(
      world,
      entity,
      selections[0],
      selections[1]
    );

    if (forgeable && baseItem && addItem && resultItem) {
      return {
        stock: 1,
        prices: [baseItem, addItem],
        item: resultItem,
      };
    }
  } else if (tab === "craft") {
    const ingredients = popupEntity[POPUP].ingredients[verticalIndex];
    return getCraftingDeal(ingredients);
  } else if (tab === "brew" && selections.length === 2) {
    const recipe = popupEntity[POPUP].recipes[selections[1]];
    return getBrewingDeal(recipe, verticalIndex);
  } else if (tab === "quest") {
    return popupEntity[POPUP].deals[verticalIndex];
  }
};

export const getDefeated = (world: World, heroEntity: TypedEntity, target: Target) =>
  requireComponent(heroEntity, PLAYER).defeatedUnits[target.unit] ||
  (world.metadata.gameEntity[LEVEL].defeatedBosses?.[target.unit] ? 1 : 0);

export const hasCompletedTargets = (
  world: World,
  heroEntity: TypedEntity,
  target: Target
) => {
  if (target.identifier) {
    const targetEntity = getIdentifierAndComponents(world, target.identifier, [
      FOG,
    ]);

    return !targetEntity || fogVisibility(world, targetEntity, heroEntity) !== "hidden";
  }

  if (getDefeated(world, heroEntity, target) >= target.amount) return true;
};

// Only the shop display uses pending transactions. Stock and ownership stay
// authoritative, including when another shopper takes the last item.
export const pendingTrades = new WeakMap<TypedEntity, Map<number, {
  shop: TypedEntity;
  row?: number;
  deal: Deal;
}>>();

export const shopAmount = (world: World, hero: TypedEntity, item: TypedEntity<"ITEM">) => {
  let amount = displayedAmount(item, hero);
  for (const { deal } of pendingTrades.get(hero)?.values() ?? []) {
    if (matchesItem(world, item.ITEM, deal.item)) amount += deal.item.amount;
    for (const price of deal.prices)
      if (matchesItem(world, item.ITEM, price)) amount -= price.amount;
  }
  return Math.max(0, amount);
};

export const shopDeals = (hero: TypedEntity, shop: TypedEntity<"POPUP">) => {
  const pending = pendingTrades.get(hero);
  if (!pending) return shop.POPUP.deals;
  const deals = shop.POPUP.deals.slice();
  for (const { shop: view, row } of pending.values())
    if (view === shop && row !== undefined && deals[row])
      writing(deals)[row] = { ...deals[row], stock: Math.max(0, deals[row].stock - 1) };
  return deals;
};

export const canTrade = (
  world: World,
  heroEntity: TypedEntity,
  target: TypedEntity
) => {
  const shopEntity = world.assertComponents(target, [POPUP]);
  const tab = getTab(world, shopEntity);

  if (tab === "quest") return isQuestCompleted(world, heroEntity, shopEntity);

  const deal = getDeal(world, heroEntity, shopEntity);

  if (!deal) return false;

  const selections = getTabSelections(world, shopEntity);

  if (tab === "buy") {
    const row = getVerticalIndex(world, shopEntity);
    return canShop(world, heroEntity, shopDeals(heroEntity, shopEntity)[row]);
  }
  if (tab === "sell") return canSell(world, deal.prices[0]);
  if (tab === "forge")
    return selections.length === 4 && canShop(world, heroEntity, deal);
  if (tab === "craft")
    return selections.length === 1 && canShop(world, heroEntity, deal);

  return false;
};

export const canShop = (world: World, heroEntity: TypedEntity, deal: Deal) =>
  deal && deal.stock > 0 && canRedeem(world, heroEntity, deal);

export const canSell = (world: World, item: Omit<Item, "carrier" | "bound">) =>
  getItemSellPrice(item)[0].amount > 0;

export const matchesItem = (
  world: World,
  first: Omit<Item, "carrier" | "bound" | "amount">,
  second: Omit<Item, "carrier" | "bound" | "amount">
) =>
  first.material === second.material &&
  first.element === second.element &&
  first.element2 === second.element2 &&
  first.element3 === second.element3 &&
  first.consume === second.consume &&
  first.stackable === second.stackable &&
  first.stat === second.stat &&
  slots.every((slot) => first[slot] === second[slot]);

export const missingFunds = (world: World, heroEntity: TypedEntity, deal: Deal) =>
  deal.prices.filter((priceItem) => {
    if (priceItem.stat && !priceItem.material) {
      // check if entity has sufficient of stat
      return requireComponent(heroEntity, STATS)[priceItem.stat] < priceItem.amount;
    }

    // or if item is contained in inventory
    return !(heroEntity[INVENTORY] as Inventory).items.some((itemId) => {
      const itemEntity = world.assertByIdAndComponents(itemId, [ITEM]);
      const found = matchesItem(world, itemEntity[ITEM], priceItem);
      return found && (world.metadata.presentation
        ? shopAmount(world, heroEntity, itemEntity) : itemEntity[ITEM].amount) >= priceItem.amount;
    });
  });

export const existingItem = (
  world: World,
  heroEntity: TypedEntity,
  item: Omit<Item, "carrier" | "bound" | "amount">
) => {
  for (const id of requireComponent(heroEntity, INVENTORY).items) {
    const entry = world.assertByIdAndComponents(id, [ITEM]);
    if (matchesItem(world, entry[ITEM], item)) return entry;
  }
};

export const existingFund = (
  world: World,
  heroEntity: TypedEntity,
  item: Omit<Item, "carrier" | "bound" | "amount">
) => existingItem(world, heroEntity, item)?.[ITEM].amount || 0;

export const canRedeem = (world: World, heroEntity: TypedEntity, deal: Deal) =>
  missingFunds(world, heroEntity, deal).length === 0;

export const canForge = (
  world: World,
  heroEntity: TypedEntity,
  popupEntity: TypedEntity<"POPUP">
) => {
  const [firstIndex, secondIndex] = getTabSelections(world, popupEntity);
  const verticalIndex = getVerticalIndex(world, popupEntity);

  const { forgeable } = getForgeStatus(
    world,
    heroEntity,
    firstIndex,
    secondIndex,
    verticalIndex
  );
  return forgeable;
};

export const hasQuestBuilding = (world: World, builds: Popup["builds"]) =>
  !builds ||
  world
    .getEntities([builds.component, POSITION])
    .some(
      (entity) =>
        (entity.HARVESTABLE?.amount ?? 1) > 0 &&
        within(
          builds.topLeft,
          builds.bottomRight,
          entity[POSITION],
          world.metadata.gameEntity[LEVEL].size
        )
    );

export const isQuestCompleted = (
  world: World,
  hero: TypedEntity,
  entity: TypedEntity
) => {
  const source = requireComponent(entity, POPUP);
  const popup = world.metadata.warpPlayer && !source.source ? playerPopup(source, hero) : source;
  return (
    !!popup && popup.tabs.includes("quest") &&
    hasQuestBuilding(world, popup.builds) &&
    popup.deals.every((deal) => canShop(world, hero, deal)) &&
    popup.targets.every((target) => hasCompletedTargets(world, hero, target))
  );
};

export const popupIdles = {
  craft,
  forge,
  brew,
  info,
  talk: info,
  plant: farming,
  quest,
  buy: shop,
  sell: shop,
  inspect: info,
  stats: info,
  warp: mapDiscovery,
  gear: info,
  class: mapDiscovery,
  style: mapDiscovery,
  map: undefined,
  use: undefined,
  equip: undefined,
  chat: undefined,
  server: mapDiscovery,
  build: undefined,
  credits: info,
  dialog: info,
  load: mapDiscovery,
  pack: undefined,
  sprite: undefined,
  layer: undefined,
};

export const popupActions = {
  server: "LIST",
  craft: "CRAFT",
  forge: "FORGE",
  brew: "BREW",
  info: "READ",
  talk: "TALK",
  plant: "SEEDS",
  build: "BUILD",
  warp: "WARP",
  quest: "QUEST",
  buy: "SHOP",
  sell: "SHOP",
  inspect: "BAG",
  use: "USE",
  equip: "EQUIP",
  map: "MAP",
  stats: "STATS",
  gear: "GEAR",
  class: "CLASS",
  style: "STYLE",
  chat: "CHAT",
  credits: "READ",
  dialog: "READ",
  load: "LOAD",
  pack: "LIST",
  sprite: "VIEW",
  layer: "LAYER",
};

export const popupTitles = {
  ...popupActions,
  buy: "BUY",
  sell: "SELL",
  info: "TIP",
  talk: "INFO",
  class: "CLASS",
  style: "STYLE",
  warp: "LEVEL",
  use: "USE",
  credits: "TY <3",
  dialog: "INFO",
  load: "SAVES",
};

export const getPopupAction = (world: World, entity: TypedEntity, player?: TypedEntity) => {
  const tab = getDiscoveryTab(world, entity, player);
  return tab === "server" && isMultiplayer(world) ? "INFO" : popupActions[tab];
};

export const getPopupTitle = (
  world: World,
  entity: TypedEntity<"POPUP">,
  tab = getTab(world, entity)
) => {
  if (tab === "server")
    return isMultiplayer(world)
      ? "INFO"
      : !entity[POPUP].server?.adding
      ? "LIST"
      : entity[POPUP].server?.address
      ? "NAME"
      : "URL";
  if (
    tab === "chat" &&
    getPopupPlayer(world, entity, [PLAYER])?.[PLAYER].naming
  )
    return "NAME";
  return popupTitles[tab];
};

export const visibleStats: (keyof UnitStats)[] = [
  "level",
  "maxHp",
  "maxMp",
  "power",
  "armor",
  "wisdom",
  "resist",
  "bless",
  "vision",
  "haste",
  "damp",
  "thaw",
  "spike",
];

export const gearSlots: Equipment[] = [
  "weapon",
  "skill",
  "spell",
  "offhand",
  "tool",
  "ring",
  "amulet",
  "boots",
  "compass",
  "map",
  "torch",
];
export const gearTitles: Record<Equipment, string> = {
  weapon: "Weapon",
  offhand: "Offhand",
  boots: "Boots",
  spell: "Spell",
  skill: "Skill",
  tool: "Tool",
  ring: "Ring",
  amulet: "Amulet",
  compass: "Compass",
  torch: "Torch",
  map: "Map",
};

export const mapScroll = 4;

const popupRevisions = new WeakMap<TypedEntity, number>();

export const createPopup = <E extends TypedEntity>(
  world: World,
  entity: E,
  popup: Pick<Popup, "tabs"> & Partial<Popup>
) => {
  const revision =
    Math.max(popupRevisions.get(entity) || 0, entity[POPUP]?.revision || 0) + 1;
  popupRevisions.set(entity, revision);
  if (popup.tabs.includes("load")) addRestorable(world, entity, {});
  const idle = popup.owner === undefined && !popup.source && popupIdles[popup.tabs[popup.tabs.length - 1]];

  if (idle) {
    replaceSequence<"discovery", DiscoverySequence>(
      world,
      entity,
      "discovery",
      "discoveryIdle",
      {
        idle,
        hidden: false,
        timestamp: 0,
      }
    );
  }

  if (!idle && getSequence(world, entity, "discovery"))
    disposeSequence(world, entity, "discovery");
  if (entity[POPUP]) {
    const previousViewpoint = world.assertById(entity[POPUP].viewpoint);
    disposeEntity(world, previousViewpoint);
  }

  const viewpointEntity = entities.createViewpoint(world, {
    [POSITION]: add(requireComponent(entity, POSITION), { x: 0, y: (frameHeight + 1) / -2 }),
    [RENDERABLE]: { generation: 0 },
    [VIEWABLE]: { active: false, priority: 90 },
  });
  registerEntity(world, viewpointEntity);
  const component = {
    active: false,
    revision,
    verticalIndezes: Array.from({ length: popup.tabs.length }, () => 0),
    horizontalIndex: 0,
    selections: Array.from({ length: popup.tabs.length }, () => []),
    viewpoint: world.getEntityId(viewpointEntity),
    ...popup,
  };

  if (entity[POPUP]) {
    if (entity[POPUP].questId) {
      Object.assign(writing(entity[POPUP]), {
        questId: undefined, lines: [], deals: [], targets: [], focuses: [],
        choices: [], builds: undefined,
      });
    }
    Object.assign(writing(entity[POPUP]), component);
  } else {
    addPopup(world, entity, {
      lines: [],
      deals: [],
      ingredients: [],
      recipes: [],
      targets: [],
      focuses: [],
      choices: [],
      ...component,
    });
  }
  return entity as E & TypedEntity<"POPUP">;
};

export const removePopup = (world: World, entity: TypedEntity) => {
  if (!hasComponent(entity, POPUP)) return;
  // close active popup
  const entityId = world.getEntityId(entity);
  const heroEntity = getPopupPlayer(world, entity, [PLAYER]);
  if (heroEntity && heroEntity[PLAYER].popup === entityId) {
    closePopup(world, heroEntity, entity);
    // Closing a completed quest may already remove its popup.
    if (!hasComponent(entity, POPUP)) return;
  }

  const { source, owner } = entity[POPUP];
  if (source !== undefined && owner !== undefined) {
    const viewers = world.getEntityById(source)?.[POPUP]?.viewers;
    if (viewers?.[owner] === entityId) delete writing(viewers)[owner];
  }

  // remove viewpoint
  const viewpointEntity = world.assertByIdAndComponents(
    entity[POPUP].viewpoint,
    [VIEWABLE]
  );
  disposeEntity(world, viewpointEntity);

  // remove popup
  popupRevisions.set(entity, entity[POPUP].revision || 0);
  world.removeComponentFromEntity(entity as TypedEntity<"POPUP">, POPUP, false);
  if (getSequence(world, entity, "discovery")) {
    disposeSequence(world, entity, "discovery");
  }

  // abort popup sequence
  if (getSequence(world, entity, "popup")) {
    disposeSequence(world, entity, "popup");
  }
};

const sharedPopupFields = [
  "dialogs",
  "builds",
  "deals",
  "ingredients",
  "recipes",
  "lines",
  "targets",
  "focuses",
  "choices",
  "tabs",
] as const;

const bindPopupView = (view: TypedEntity<"POPUP">, source: TypedEntity<"POPUP">) => {
  const original = source[POPUP];
  for (const key of sharedPopupFields)
    Object.defineProperty(view[POPUP], key, {
      configurable: true,
      enumerable: true,
      get: () => (source[POPUP] || original)[key],
      set: (value) => {
        writing((source[POPUP] || original))[key] = value;
      },
    });
  writing(view[POPUP]).sourceRevision = original.revision;
};

export const createPopupView = (world: World, position: Position, owner: number) => {
  const view = entities.createViewpoint(world, {
    POSITION: { ...position },
    RENDERABLE: { generation: 0 },
    VIEWABLE: { active: false, priority: 90, owner },
  });
  world.addComponentToEntity(view, SEQUENCABLE, { states: {} });
  world.addComponentToEntity(view, SPRITE, none);
  world.addComponentToEntity(view, FOG, { visibility: "visible", type: "float", fixed: true });
  registerEntity(world, view);
  return view;
};

const getPopupView = (world: World, player: TypedEntity, source: TypedEntity<"POPUP">) => {
  const owner = world.getEntityId(player),
    sourceId = world.getEntityId(source);
  const offer = playerPopup(source[POPUP], player);
  if (!offer) return;
  const viewers = (writing(source[POPUP]).viewers ||= {});
  let view = world.getEntityByIdAndComponents(viewers[owner], [POPUP]);
  if (view && view.POPUP.questId !== offer.questId) {
    disposeEntity(world, view, false, false);
    view = undefined;
  }
  if (!view) {
    const reader = createPopupView(world, requireComponent(source, POSITION), owner);
    view = createPopup(world, reader, {
      tabs: offer.tabs,
      verticalIndezes: [...offer.verticalIndezes],
      ...(offer.questId && {
        questId: offer.questId,
        sourceRevision: offer.revision,
        lines: offer.lines,
        builds: offer.builds,
        deals: offer.deals.map(deal => ({ ...deal })),
        targets: offer.targets,
        focuses: offer.focuses,
        choices: offer.choices,
      }),
      source: sourceId,
      owner,
    });
    for (const key of [INVENTORY, BREWABLE, WARPABLE] as const)
      if (source[key])
        world.addComponentToEntity(view, key, source[key] as never);
    if (source[FORGABLE])
      world.addComponentToEntity(view, FORGABLE, {
        ...source[FORGABLE],
        steps: [...source[FORGABLE].steps],
      });
    if (source[RESTORABLE]) world.addComponentToEntity(view, RESTORABLE, {});
    writing(viewers)[owner] = world.getEntityId(view);
  }
  if (source.NPC?.type === "guide") {
    // The only finite stock here is the key for the dungeon door.
    writing(view.POPUP).lines = offer.lines;
    writing(view.POPUP).deals = offer.deals.map(deal => deal.item.consume === "key"
      ? { ...deal, stock: player.PLAYER?.completedQuests?.guideKey ? 0 : deal.stock }
      : deal);
    writing(view.POPUP).sourceRevision = offer.revision;
  } else if (!offer.questId) bindPopupView(view, source);
  return view;
};

export const popupArgs = (transaction: PopupSequence["transaction"], instant: boolean): PopupSequence => ({
  windowHeight: 0,
  contentIndex: 0,
  contentHeight: 0,
  contentClickable: false,
  detailsPadding: 0,
  verticalIndex: 0,
  horizontalIndex: 0,
  transaction,
  instant,
});

export function playOpen(world: World, actor: TypedEntity, instant: boolean) {
  play(world, undefined, "open", {
    actor, intensity: instant ? 120 : (frameHeight - 1) * popupDelay,
  });
}

export const openPopup = (
  world: World,
  heroEntity: TypedEntity,
  target: TypedEntity,
  instant = false
): false | undefined => {
  const popupEntity = world.assertComponents(target, [POPUP]);
  if (
    world.metadata.warpPlayer &&
    !popupEntity[POPUP].source &&
    (popupEntity[POPUP].owner === undefined || popupEntity[POPUP].viewers)
  ) {
    const view = getPopupView(world, heroEntity, popupEntity);
    if (!view) return false;
    writing(popupEntity[POPUP]).active = true;
    writing(popupEntity[POPUP]).owner ??= world.getEntityId(heroEntity);
    return openPopup(world, heroEntity, view, instant);
  }
  const owner = world.getEntityId(heroEntity);
  if (
    popupEntity[POPUP].owner !== undefined &&
    popupEntity[POPUP].owner !== owner
  ) {
    if (popupEntity[POPUP].active || isPrivatePopup(popupEntity)) return false;
    const popup = popupEntity[POPUP];
    writing(popup);
    popup.selections = popup.tabs.map(() => []);
    popup.verticalIndezes = popup.tabs.map((tab, index) =>
      tab === "warp" ? popup.verticalIndezes[index] : 0
    );
    popup.horizontalIndex = 0;
  }
  writing(popupEntity[POPUP]).owner = owner;
  if (popupEntity[POPUP].tabs.includes("class")) {
    if (!world.metadata.warpPlayer) loadUnlocks();
    checkUnlocks(world, undefined, heroEntity);
  }
  const popupId = world.getEntityId(popupEntity);
  const transaction = getDiscoveryTab(world, popupEntity);
  if (
    transaction === "server" &&
    !world.metadata.warpPlayer &&
    !world.metadata.network
  ) {
    writing(popupEntity[POPUP]).server = {};
    writing(popupEntity[POPUP].selections)[popupEntity[POPUP].tabs.indexOf("server")] =
      [];
    setVerticalIndex(world, popupEntity, 0);
    world.metadata.serverError = "";
  }
  writing(requireComponent(heroEntity, PLAYER)).popup = popupId;
  updateMovementInterval(world, heroEntity);
  writing(popupEntity[POPUP]).active = true;
  rerenderEntity(world, heroEntity);

  // reset pending movements
  const movement = requireComponent(heroEntity, MOVABLE);
  writing(movement);
  movement.orientations = [];
  movement.pendingOrientation = undefined;
  resetConditionables(world, heroEntity);

  if (popupEntity[TOOLTIP]) {
    writing(popupEntity[TOOLTIP]).override = "hidden";
    writing(popupEntity[TOOLTIP]).changed = true;
  }

  const viewpointEntity = world.assertByIdAndComponents(
    popupEntity[POPUP].viewpoint,
    [VIEWABLE, POSITION]
  );
  writing(viewpointEntity[VIEWABLE]).active = true;
  writing(viewpointEntity[VIEWABLE]).owner = world.getEntityId(heroEntity);
  rerenderEntity(world, popupEntity);

  // ensure viewpoint is placed correctly if entity moved
  const size = world.metadata.gameEntity[LEVEL].size;
  const targetViewpoint = combine(size, requireComponent(popupEntity, POSITION), {
    x: 0,
    y: (frameHeight + 1) / -2,
  });
  if (
    !instant &&
    getDistance(viewpointEntity[POSITION], targetViewpoint, size) !== 0
  ) {
    moveEntity(world, viewpointEntity, targetViewpoint);
  }

  // mark sign as read
  const source = world.getEntityById(popupEntity[POPUP].source);
  const discovery = getSequence(world, source || popupEntity, "discovery");
  if ((transaction === "info" || transaction === "talk") && discovery) {
    const ui = heroEntity[PLAYER]?.interface;
    if (!source) writing(discovery.args).idle = none;
    else if (ui) {
      const read = (writing(ui).readSigns ||= []);
      if (!read.includes(discovery.reference)) writing(read).push(discovery.reference);
    }
  }

  // hum while window unrolls, short if shown instantly
  playOpen(world, heroEntity, instant);

  replaceSequence<"popup", PopupSequence>(
    world,
    popupEntity,
    "popup",
    "displayPopup",
    popupArgs(getTab(world, popupEntity), instant)
  );

  // unmark highlight
  const focusEntity = getPlayerFocus(world, heroEntity);
  if (focusEntity?.[FOCUSABLE].target === (popupEntity[POPUP].source ?? popupId)) {
    setHighlight(world, undefined, undefined, undefined, heroEntity);
  }
};

export const hasReadSign = (world: World, player: TypedEntity, sign: TypedEntity) => {
  const discovery = getSequence(world, sign, "discovery");
  return !discovery || player[PLAYER]?.interface?.readSigns?.includes(discovery.reference);
};

export const getActivePopup = (world: World, entity: TypedEntity) =>
  isInPopup(world, entity)
    ? world.getEntityById(entity[PLAYER]?.popup)
    : undefined;

export const closePopup = (
  world: World,
  heroEntity: TypedEntity,
  target: TypedEntity
) => {
  const popupEntity = world.assertComponents(target, [POPUP]);
  if (
    popupEntity[POPUP].owner !== undefined &&
    popupEntity[POPUP].owner !== world.getEntityId(heroEntity)
  )
    return;
  const tab = getTab(world, popupEntity);
  const selections = getTabSelections(world, popupEntity);
  if (tab === "server") cancelServerJoin(world);
  if (popupEntity[RESTORABLE]) writing(popupEntity[RESTORABLE]).saveId = undefined;

  writing(requireComponent(heroEntity, PLAYER)).popup = undefined;
  updateMovementInterval(world, heroEntity);
  writing(popupEntity[POPUP]).active = false;
  const source = world.getEntityByIdAndComponents(popupEntity[POPUP].source, [
    POPUP,
  ]);
  if (source) {
    const active = Object.values(source[POPUP].viewers || {})
      .map((id) => world.getEntityByIdAndComponents(id, [POPUP]))
      .find((view) => view?.[POPUP].active);
    writing(source[POPUP]).active = !!active;
    writing(source[POPUP]).owner = active?.[POPUP].owner;
  }
  writing(popupEntity[POPUP]).chatSuggestion = 0;
  writing(popupEntity[POPUP]).selections = Array.from(
    { length: popupEntity[POPUP].tabs.length },
    () => []
  );

  if (popupEntity[TOOLTIP]) {
    writing(popupEntity[TOOLTIP]).override = undefined;
    writing(popupEntity[TOOLTIP]).changed = true;
  }

  const viewpointEntity = world.assertByIdAndComponents(
    popupEntity[POPUP].viewpoint,
    [VIEWABLE]
  );
  writing(viewpointEntity[VIEWABLE]).active = false;
  rerenderEntity(world, popupEntity);

  // clear quest after closing completed screen
  if (
    tab === "quest" &&
    isQuestCompleted(world, heroEntity, popupEntity) &&
    selections.length === 2
  ) {
    if (!popupEntity.POPUP.source || !popupEntity.POPUP.questId) removePopup(world, source || popupEntity);
  }
};

const equippedId = (hero: TypedEntity, item: Partial<Item>) => {
  const slot = item.accessory || gear.find(slot => item[slot]);
  return slot && hero[EQUIPPABLE]?.[slot];
};

const isSelected = (hero: TypedEntity, item: Partial<Item>) =>
  (!item.skill && !item.tool) || !!item[getSkillSlot(hero)];

export const isItemEquipped = (
  world: World,
  hero: TypedEntity,
  item: TypedEntity<"ITEM">
) => equippedId(hero, item[ITEM]) === world.getEntityId(item) && isSelected(hero, item[ITEM]);

export const canOpenMap = (world: World, hero: TypedEntity) => {
  if (hero[EQUIPPABLE]?.map) return true;
  if (isInTab(world, hero, "use")) {
    play(world, undefined, "deny", { actor: hero });
    queueMessage(world, hero, {
      line: addBackground([
        ...createText("Need ", colors.silver),
        ...createItemName({ accessory: "map", material: "gold" }),
        ...createText("!", colors.silver),
      ], colors.black),
      orientation: "up",
      fast: false,
      delay: 0,
    });
  }
  return false;
};

export const quickMenuAction = (
  world: World,
  hero: TypedEntity,
  row?: number,
  column?: number
) => {
  if (row === undefined || column === undefined ||
      row < 0 || row >= frameHeight - 2 || column < 0 || column >= frameWidth - 2) return;
  if (row % 2) {
    if (isTestMode(world, hero) || isMultiplayer(world)) return { kind: "chat" } as const;
    return;
  }
  if (column >= 10)
    return { kind: (["inspect", "equip", "gear", "stats", "map"] as const)[row / 2] };
  return { kind: "use" as const, index: (row + Math.floor(column / 5) + 1) % 10 };
};

export const navigateQuickMenu = (
  world: World, hero: TypedEntity, view: TypedEntity<"POPUP">, action: InputAction
) => {
  const path = getTabSelections(world, view);
  if (action.kind === "right" && !path.length) {
    pushTabSelection(world, view, 0);
  } else if (action.kind === "left" && path.length) {
    popTabSelection(world, view);
    setVerticalIndex(world, view, 0);
    play(world, undefined, "back", { actor: hero });
    return true;
  } else if (action.kind === "use" && action.index !== undefined && path.length === 1 &&
      !getQuickItems(hero)?.[action.index]) {
    pushTabSelection(world, view, action.index);
  } else return false;
  play(world, undefined, "confirm", { actor: hero });
  return true;
};

export const pendingQuickItems = new WeakMap<TypedEntity, Player["quickItems"]>();
export const getQuickItems = (hero: TypedEntity) =>
  pendingQuickItems.get(hero) ?? hero[PLAYER]?.quickItems;

export const getQuickSlot = (world: World, hero: TypedEntity, key: number) => {
  const item = getQuickItems(hero)?.[key];
  // Shortcuts identify a kind of item, so prefer the worn copy over a spare.
  const worn = item && world.getEntityByIdAndComponents(equippedId(hero, item), [ITEM]);
  const matches = !!worn && matchesItem(world, worn[ITEM], item);
  const owned = matches ? worn : item && existingItem(world, hero, item);
  const amount = owned ? displayedAmount(owned, hero) : 0;
  const selected = matches && isSelected(hero, item);
  const available = amount ? owned : undefined;
  // A spear or wand still attacks on contact while its shortcut can restore the skill.
  const equipped = selected || (matches && !!item.weapon);
  return { item, amount, available, equipped, selected };
};

const isPassiveGear = (item: Partial<Item>) => item.accessory || item.offhand;

export const getQuickOptions = (world: World, hero: TypedEntity) => {
  const use = [];
  const drops = [];
  for (const id of requireComponent(hero, INVENTORY).items) {
    const item = world.assertByIdAndComponents(id, [ITEM]);
    if (isPassiveGear(item[ITEM])) continue;
    const equipment = slots.some((slot) => item[ITEM][slot]);
    if (equipment || getItemConsumption(item)) use.push({ item, drop: false });
    if (!equipment) drops.push({ item, drop: true });
  }
  return [...use, ...drops];
};

export const setQuickItem = (
  world: World,
  items: Player["quickItems"],
  item: Partial<Item> & { type?: "drop" },
  hotKey?: number
) => {
  if (isPassiveGear(item)) return;

  let assignedSlot = hotKey;
  let existingSlot: number | undefined;

  for (let slotIndex = 1; slotIndex <= 10; slotIndex += 1) {
    const slotNumber = slotIndex % 10;
    const slotItem = items[slotNumber];
    if (!slotItem) {
      if (assignedSlot === undefined) {
        assignedSlot = slotNumber;
      }
      continue;
    }
    if (slotItem.type === item.type && matchesItem(world, slotItem, item)) {
      existingSlot = slotNumber;
      break;
    }
  }

  if (
    assignedSlot === undefined ||
    (hotKey === undefined && existingSlot !== undefined)
  )
    return;

  const { amount, carrier, bound, ...quickItem } = item;
  writing(items)[assignedSlot] = quickItem;

  // clear existing slot to prevent duplicates
  if (existingSlot !== undefined && existingSlot !== assignedSlot) {
    writing(items)[existingSlot] = undefined;
  }
  return true;
};

export const assignQuickItem = (
  world: World,
  entity: TypedEntity,
  item: Partial<Item> & { type?: "drop" },
  hotKey?: number
) => {
  if (setQuickItem(world, requireComponent(entity, PLAYER).quickItems, item, hotKey))
    rerenderEntity(world, entity);
};

export const updateInventorySelections = (
  world: World,
  hero: TypedEntity,
  removedIndex: number
) => {
  if (!hero[PLAYER]) return;
  for (const entity of world.getEntities([POPUP])) {
    if (
      entity[POPUP].owner !== undefined &&
      entity[POPUP].owner !== world.getEntityId(hero)
    )
      continue;
    entity[POPUP].tabs.forEach((tab, tabIndex) => {
      if (tab !== "forge") return;
      const selections = entity[POPUP].selections[tabIndex];
      if (!selections.length || selections.length === 4) return;
      if (!selections.slice(0, 2).some((index) => index >= removedIndex))
        return;
      const removedSelection = selections.slice(0, 2).indexOf(removedIndex);
      if (removedSelection !== -1) writing(selections).splice(removedSelection);
      for (let index = 0; index < Math.min(2, selections.length); index += 1) {
        if (selections[index] > removedIndex) writing(selections)[index] -= 1;
      }
      rerenderEntity(world, entity);
    });
  }
};

export const getPopupLength = (world: World, hero: TypedEntity, entity: TypedEntity<"POPUP">) => {
  const popup = entity[POPUP] as Popup;
  const tab = getTab(world, entity);
  const selections = getTabSelections(world, entity);
  const inventory = hero[INVENTORY] as Inventory;
  switch (tab) {
    case "use":
      return selections.length === 2 ? getQuickOptions(world, hero).length : 0;
    case "inspect":
    case "equip":
    case "plant":
      return inventory.items.filter((id) => {
        const item = world.assertByIdAndComponents(id, [ITEM]);
        const equipment = slots.some((slot) => item[ITEM][slot]);
        return tab === "inspect"
          ? !equipment
          : tab === "equip"
          ? equipment
          : isPlantable(world, item[ITEM]);
      }).length;
    case "sell":
      return inventory.items.length;
    case "forge":
      return selections.length < 2 ? inventory.items.length : 0;
    case "buy":
      return popup.deals.length;
    case "craft":
      return popup.ingredients.length;
    case "brew":
      return selections.length === 1
        ? popup.recipes.length
        : selections.length === 2
        ? popup.recipes[selections[1]]?.options.length || 0
        : 0;
    case "stats":
      return visibleStats.length + 1;
    case "gear":
      return gearSlots.length;
    case "map":
      return mapScroll;
    case "build":
      return buildConstructions.length + 1;
    case "class":
      return displayedClasses.length;
    case "style":
      return hairColors.length;
    case "credits":
      return credits.length;
    case "dialog":
      return selections.length
        ? Math.max(
            0,
            (popup.dialogs?.[selections[0]]?.content.length || 0) -
              (frameHeight - 2) +
              1
          )
        : popup.dialogs?.length || 0;
    case "load":
      return selections.length === 0 ? getSaveSummaries().length : 0;
    case "server":
      return entity[POPUP].server?.adding || isMultiplayer(world)
        ? 1
        : world.metadata.listServers().length + 1;
    case "chat":
      return requireComponent(hero, PLAYER).chatHistory.length + 1;
    case "info":
    case "warp":
    case "talk":
      return Math.max(
        0,
        (popup.lines[popup.horizontalIndex] || []).length -
          (frameHeight - 2) +
          1
      );
    case "quest":
      if (selections.length)
        return selections.length === 1 && isQuestCompleted(world, hero, entity)
          ? popup.choices.length
          : 0;
      return Math.max(
        0,
        (popup.lines[popup.horizontalIndex] || []).length +
          1 +
          (popup.targets.length ? popup.targets.length + 2 : 0) +
          (popup.builds ? 3 : 0) +
          (popup.deals[0]?.prices.length
            ? popup.deals[0].prices.length + 2
            : 0) +
          (popup.deals.length ? popup.deals.length + 2 : 0) +
          (popup.choices.length ? popup.choices.length + 2 : 0) -
          (frameHeight - 2) +
          1
      );
    default:
      return 0;
  }
};

export const updatePopupSelection = (
  world: World,
  hero: TypedEntity,
  target: TypedEntity
) => {
  const entity = world.assertComponents(target, [POPUP]);
  const selections = getTabSelections(world, entity);
  const tab = getTab(world, entity);
  if (
    tab === "quest" &&
    selections.length === 1 &&
    !isQuestCompleted(world, hero, entity)
  ) {
    writing(selections).length = 0;
    setVerticalIndex(world, entity, 0);
  }
  if (
    tab === "forge" &&
    selections.length >= 2 &&
    selections.length < 4 &&
    !getForgeStatus(world, hero, selections[0], selections[1]).forgeable
  ) {
    writing(selections).splice(1);
    rerenderEntity(world, entity);
  }
  const index = getVerticalIndex(world, entity);
  const boundIndex = clamp(
    index,
    0,
    Math.max(0, getPopupLength(world, hero, entity) - 1)
  );
  if (index !== boundIndex) setVerticalIndex(world, entity, boundIndex);
  return boundIndex;
};

export const isStrikingAnvil = (world: World, entity: TypedEntity<"PLAYER" | "ACTIONABLE">) => {
  if (entity[PLAYER].actionTriggered !== "right") return false;
  const anvil = world.getEntityByIdAndComponents(entity[ACTIONABLE].use, [FORGABLE]);
  return !!anvil && anvil[FORGABLE].lastAction === "swing" && !forgingCompleted(anvil);
};

export const navigatePopup = (
  world: World, hero: TypedEntity<"PLAYER">, view: TypedEntity<"POPUP">, action: InputAction
) => {
  const popup = view[POPUP];
  const sequence = getSequence(world, view, "popup");
  const { kind, index, offset, tab } = action;
  if (getTab(world, view) === "use" && navigateQuickMenu(world, hero, view, action)) return "handled";
  if (kind === "tab" || kind === "backtab") {
    const previous = popup.horizontalIndex;
    writing(popup);
    popup.horizontalIndex = normalize(tab ?? previous + (kind === "backtab" ? -1 : 1), popup.tabs.length);
    if (!world.metadata.network) updateMovementInterval(world, hero);
    if (previous !== popup.horizontalIndex && sequence) {
      writing(sequence).elapsed = sequence.args.windowHeight * popupDelay;
      writing(sequence.args).contentIndex = 0;
      rerenderEntity(world, view);
      play(world, undefined, "tab", { variant: kind === "backtab" ? 2 : 1 });
    }
  } else if (kind === "type") {
    typeChat(world, hero, tab !== undefined && offset !== undefined && index !== undefined
      ? tab * keyboardSize + offset * keyboardColumns + index : undefined);
  } else {
    const previous = getVerticalIndex(world, view);
    let next: number;
    if (kind === "scroll") {
      const maximum = sequence?.args.scrollMax;
      if (maximum === undefined) return "handled";
      next = Math.round(clamp(index ?? 0, 0, 1) * maximum);
      if (popup.sprite && getTab(world, view) === "pack") writing(popup.sprite).selected = next;
    } else if (kind === "content") {
      if (!sequence?.args.contentClickable || index === undefined || sequence.args.scrollIndex === undefined ||
          index >= frameHeight - 2 - (sequence.args.detailsPadding || 0)) return "handled";
      next = index + sequence.args.scrollIndex;
      if (next === previous) return "confirm";
    } else if (kind === "up" || kind === "down") {
      if (getTab(world, view) === "chat") {
        navigateChat(world, hero, kind === "up" ? -1 : 1);
        return "handled";
      }
      next = previous + (kind === "up" ? -1 : 1);
    } else return;
    if (kind !== "scroll") next = clamp(next, 0, Math.max(0, getPopupLength(world, hero, view) - 1));
    if (next !== previous) play(world, undefined, "select", { variant: kind === "up" ? 2 : 1 });
    setVerticalIndex(world, view, next);
  }
  return "handled";
};

export default function setupPopup(world: World) {
  const generations = new WeakMap<TypedEntity, number>();
  const updatePlayer = (
    heroEntity: TypedEntity<
      | "ACTIONABLE"
      | "EQUIPPABLE"
      | "MOVABLE"
      | "PLAYER"
      | "POSITION"
      | "RENDERABLE"
      | "INVENTORY"
      | "TOOLTIP"
    >
  ) => {
    const heroReference = world.assertByIdAndComponents(
      heroEntity[MOVABLE].reference,
      [RENDERABLE, REFERENCE]
    );
    const referenceGeneration = heroReference[RENDERABLE].generation;
    const generation = referenceGeneration + heroEntity[RENDERABLE].generation;

    // Sample an anvil strike on the input frame so every hammer position is reachable.
    const striking = isStrikingAnvil(world, heroEntity);
    if (!striking && generations.get(heroEntity) === generation) return;

    generations.set(heroEntity, generation);

    const popupEntity = world.getEntityByIdAndComponents(
      heroEntity[PLAYER].popup,
      [POPUP]
    );

    // skip if player is not in popup
    if (!popupEntity) return;

    const owner = world.getEntityId(heroEntity);
    if (
      popupEntity[POPUP].owner !== undefined &&
      popupEntity[POPUP].owner !== owner
    ) {
      writing(heroEntity[PLAYER]).popup = undefined;
      updateMovementInterval(world, heroEntity);
      rerenderEntity(world, heroEntity);
      return;
    }
    writing(popupEntity[POPUP]).owner = owner;
    const viewpoint = world.getEntityByIdAndComponents(
      popupEntity[POPUP].viewpoint,
      [VIEWABLE]
    );
    if (viewpoint) writing(viewpoint[VIEWABLE]).owner = owner;

    if (!striking && heroEntity[MOVABLE].lastInteraction === referenceGeneration) return;

    const committed = () => reportNativeVerb(world, heroEntity);

    // capture movements while popup is open
    const targetOrientation: Orientation | undefined =
      heroEntity[MOVABLE].pendingOrientation ||
      heroEntity[MOVABLE].orientations[0];

    if (heroEntity[PLAYER].actionTriggered === "scroll") {
      committed();
      navigatePopup(world, heroEntity, popupEntity, { kind: "scroll", index: heroEntity[PLAYER].contentTriggered });
      writing(heroEntity[PLAYER]).actionTriggered = undefined;
      writing(heroEntity[PLAYER]).contentTriggered = undefined;
      writing(heroEntity[MOVABLE]).pendingOrientation = undefined;
      writing(heroEntity[MOVABLE]).lastInteraction = referenceGeneration;
      return;
    }

    if (
      popupEntity[POPUP].sprite &&
      !["close", "tab", "backtab"].includes(
        heroEntity[PLAYER].actionTriggered || ""
      )
    ) {
      if (targetOrientation || heroEntity[PLAYER].actionTriggered) {
        if (heroEntity[PLAYER].actionTriggered) committed();
        updateSpriteBuilder(world, heroEntity, popupEntity, targetOrientation);
        if (targetOrientation) reportNativeMotion(world, heroEntity, referenceGeneration, "idle");
        writing(heroEntity[MOVABLE]).pendingOrientation = undefined;
        writing(heroEntity[MOVABLE]).lastInteraction = referenceGeneration;
        rerenderEntity(world, popupEntity);
      }
      return;
    }

    if (!targetOrientation && !heroEntity[PLAYER].actionTriggered) return;

    const inventoryItems = (heroEntity[INVENTORY]?.items || []).map((itemId) =>
      world.assertByIdAndComponents(itemId, [ITEM])
    );
    const inspectItems = inventoryItems.filter(
      (item) => !slots.some((slot) => item[ITEM][slot])
    );
    const plantItems = inventoryItems.filter((item) =>
      isPlantable(world, item[ITEM])
    );
    const equipItems = inventoryItems.filter((item) =>
      slots.some((slot) => item[ITEM][slot])
    );

    const tradeEntity = world.getEntityByIdAndComponents(
      heroEntity[ACTIONABLE].trade,
      [POPUP, POSITION]
    );
    const useEntity = world.getEntityByIdAndComponents(
      heroEntity[ACTIONABLE].use,
      [POPUP, POSITION]
    );
    const addEntity = world.getEntityByIdAndComponents(
      heroEntity[ACTIONABLE].add,
      [POPUP, POSITION]
    );
    const warpEntity = world.getEntityByIdAndComponents(
      heroEntity[ACTIONABLE].warp,
      [POSITION]
    );

    const selections = getTabSelections(world, popupEntity);
    const popupSequence = getSequence(world, popupEntity, "popup");

    const player = heroEntity[PLAYER];
    const action = player.actionTriggered;
    if (targetOrientation === "up" || targetOrientation === "down") {
      if (action !== "up" && action !== "down")
        navigatePopup(world, heroEntity, popupEntity, { kind: targetOrientation });
    }
    if (action && action !== "build") {
      const result = navigatePopup(world, heroEntity, popupEntity, {
        kind: action, index: player.contentTriggered, offset: player.offsetTriggered, tab: player.tabTriggered,
      });
      if (result) {
        if (result === "handled") committed();
        writing(player);
        player.actionTriggered = result === "confirm" ? "right" : undefined;
        player.contentTriggered = player.tabTriggered = player.offsetTriggered = undefined;
      }
    }
    const lines = getPopupLength(world, heroEntity, popupEntity);
    const currentIndex = getVerticalIndex(world, popupEntity);
    const boundIndex = clamp(currentIndex, 0, Math.max(0, lines - 1));
    if (currentIndex !== boundIndex) setVerticalIndex(world, popupEntity, boundIndex);

    // handle actions
    if (heroEntity[PLAYER].actionTriggered === "close") {
      // close popup
      writing(heroEntity[PLAYER]).actionTriggered = undefined;
      if (popupSequence) {
        closePopup(world, heroEntity, popupEntity);
        play(world, undefined, "close");
        committed();
      }
    } else if (heroEntity[PLAYER].actionTriggered === "right") {
      writing(heroEntity[PLAYER]).actionTriggered = undefined;

      const verticalIndex = getVerticalIndex(world, popupEntity);
      const tab = getTab(world, popupEntity);

      if (tab === "quest") {
        if (tradeEntity && isQuestCompleted(world, heroEntity, tradeEntity)) {
          pushTabSelection(world, tradeEntity);
          completeQuest(world, heroEntity, tradeEntity);
          play(world, undefined, "confirm");
          committed();

          // advance to completed screen
          if (selections.length === 1) pushTabSelection(world, tradeEntity);
        } else if (addEntity) {
          const focus =
            addEntity[POPUP].focuses[addEntity[POPUP].horizontalIndex];
          if (
            !isQuestCompleted(world, heroEntity, addEntity) &&
            focus &&
            selections.length === 0
          ) {
            // set focus
            questSequence(world, heroEntity, "waypointQuest", {
              ...focus,
              distance: 2,
            });

            closePopup(world, heroEntity, addEntity);
            play(world, undefined, "confirm");
            committed();
          } else {
            // proceed to choices screen
            pushTabSelection(world, addEntity);
            setVerticalIndex(world, addEntity, 0);
            play(world, undefined, "confirm");
            committed();
          }
        } else if (!isQuestCompleted(world, heroEntity, popupEntity)) {
          play(world, undefined, "deny");
          queueMessage(world, heroEntity, {
            line: createText("Not completed!", colors.silver, colors.black),
            orientation: "up",
            fast: false,
            delay: 0,
          });
        }
      } else if (tab === "buy") {
        const deal = tradeEntity && getDeal(world, heroEntity, tradeEntity);
        if (deal) {
          const missingItem = missingFunds(world, heroEntity, deal)[0];

          if (canShop(world, heroEntity, deal)) {
            performTrade(world, heroEntity, tradeEntity);
            committed();
          } else if (deal.stock === 0) {
            play(world, undefined, "deny");
            queueMessage(world, heroEntity, {
              line: createText("Sold out!", colors.silver, colors.black),
              orientation: "up",
              fast: false,
              delay: 0,
            });
          } else if (missingItem) {
            play(world, undefined, "deny");
            queueMessage(world, heroEntity, {
              line: addBackground(
                [
                  ...createText("Need ", colors.silver),
                  ...createItemName(missingItem),
                  ...createText("!", colors.silver),
                ],
                colors.black
              ),
              orientation: "up",
              fast: false,
              delay: 0,
            });
          }
        }
      } else if (tab === "sell") {
        const deal = tradeEntity && getDeal(world, heroEntity, tradeEntity);
        if (deal) {
          if (canSell(world, deal.prices[0])) {
            performTrade(world, heroEntity, tradeEntity);
            committed();
            rerenderEntity(world, heroEntity);
            rerenderEntity(world, popupEntity);
          } else {
            play(world, undefined, "deny");
            queueMessage(world, heroEntity, {
              line: addBackground(
                [
                  ...createText("Can't sell ", colors.silver),
                  ...createItemName(deal.prices[0]),
                  ...createText("!", colors.silver),
                ],
                colors.black
              ),
              orientation: "up",
              fast: false,
              delay: 0,
            });
          }
        }
      } else if (tab === "forge") {
        const [firstIndex, secondIndex] = selections;
        const forgeStatus = getForgeStatus(
          world,
          heroEntity,
          firstIndex,
          secondIndex,
          verticalIndex
        );
        const { forgeable, baseItem, addItem, resultItem } = forgeStatus;
        if (
          tradeEntity?.[FORGABLE] &&
          forgeable &&
          addItem &&
          resultItem &&
          selections.length === 3 &&
          forgingCompleted(tradeEntity)
        ) {
          writing(tradeEntity[FORGABLE]).steps = [];
          writing(tradeEntity[FORGABLE]).progress = 0;
          writing(tradeEntity[FORGABLE]).completed = resultItem;
          writing(tradeEntity[FORGABLE]).lastElapsed = 0;
          writing(tradeEntity[FORGABLE]).lastAction = undefined;
          writing(tradeEntity[FORGABLE]).hitIndex = undefined;
          const items = heroEntity[INVENTORY].items;
          const base = world.assertByIdAndComponents(items[firstIndex], [
            ITEM,
            SPRITE,
          ]);
          const ingredient = world.assertByIdAndComponents(items[secondIndex], [
            ITEM,
          ]);
          const hotKey = Object.keys(heroEntity[PLAYER].quickItems).find(
            (key) => {
              const item = heroEntity[PLAYER].quickItems[Number(key)];
              return item && matchesItem(world, item, base[ITEM]);
            }
          );
          pushTabSelection(world, tradeEntity);
          spendItem(world, heroEntity, addItem, ingredient);
          Object.assign(writing(base[ITEM]), resultItem);
          writing(base)[SPRITE] = spriteRef(getItemBaseSprite(base[ITEM]));
          if (hotKey !== undefined)
            assignQuickItem(world, heroEntity, base[ITEM], Number(hotKey));
          const xp = tradeEntity[FORGABLE].xp ?? 0;
          if (xp > 0) {
            createItemAsDrop(
              world,
              { ...tradeEntity[POSITION] },
              entities.createItem,
              {
                [ITEM]: { stat: "xp", amount: xp, bound: false },
                [SPRITE]: none,
              },
              false
            );
          }
          rerenderEntity(world, base);
          rerenderEntity(world, heroEntity);
          play(world, undefined, "equip", { notes: 4, spacing: 45 });
          committed();
        } else if (
          ((addEntity && selections.length === 2) ||
            (useEntity && forgingFailed(useEntity))) &&
          popupEntity[FORGABLE] &&
          forgeable &&
          resultItem &&
          popupSequence
        ) {
          const forge = popupEntity[FORGABLE];
          writing(forge);
          forge.steps = getForgingSteps(forgeStatus);
          forge.progress = 0;
          forge.xp = 0;
          forge.imperfect = false;
          forge.target = chooseForgeTarget(forge.steps[0]);
          forge.completed = undefined;
          forge.hitIndex = undefined;
          forge.lastElapsed = popupSequence.elapsed;
          forge.lastAction = "swing";
          if (selections.length === 2) pushTabSelection(world, popupEntity);
          else rerenderEntity(world, popupEntity);
          play(world, undefined, "confirm");
          committed();
        } else if (addEntity) {
          const nextItem = addItem || baseItem;

          if (forgeable && selections.length < 2) {
            pushTabSelection(world, addEntity);
            play(world, undefined, "confirm");
            committed();

            // scroll up for preview
            if (selections.length === 2) {
              setVerticalIndex(world, addEntity, 0);
            }
          } else {
            play(world, undefined, "deny");
            queueMessage(world, heroEntity, {
              line: nextItem
                ? addBackground(
                    [
                      ...createText("Can't add ", colors.silver),
                      ...createItemName(nextItem),
                      ...createText("!", colors.silver),
                    ],
                    colors.black
                  )
                : createText("Nothing to add!", colors.silver, colors.black),
              orientation: "up",
              fast: false,
              delay: 0,
            });
          }
        } else if (useEntity && useEntity[FORGABLE]) {
          const popupSequence = getSequence(world, useEntity, "popup");
          if (useEntity[FORGABLE].lastAction === "swing" && popupSequence) {
            const forge = useEntity[FORGABLE];
            const elapsed = player.offsetTriggered ?? (popupSequence.elapsed - forge.lastElapsed);
            writing(forge);
            forge.hitIndex = forgeHitIndex(elapsed, world.metadata.gameEntity[REFERENCE].tick);
            forge.lastElapsed = popupSequence.elapsed;
            forge.lastAction = "trigger";

            rerenderEntity(world, useEntity);
            committed();
          }
        }
      } else if (tab === "craft") {
        const deal = tradeEntity && getDeal(world, heroEntity, tradeEntity);
        if (deal) {
          const missingItem = missingFunds(world, heroEntity, deal)[0];
          if (canShop(world, heroEntity, deal)) {
            performTrade(world, heroEntity, tradeEntity);
            committed();
          } else if (missingItem) {
            play(world, undefined, "deny");
            queueMessage(world, heroEntity, {
              line: addBackground(
                [
                  ...createText("Need ", colors.silver),
                  ...createItemName(missingItem),
                  ...createText("!", colors.silver),
                ],
                colors.black
              ),
              orientation: "up",
              fast: false,
              delay: 0,
            });
          }
        }
      } else if (tab === "brew") {
        const deal = tradeEntity && getDeal(world, heroEntity, tradeEntity);
        if (deal) {
          const missingItem = missingFunds(world, heroEntity, deal)[0];
          if (canShop(world, heroEntity, deal)) {
            const recipeIndex = selections[1];
            const recipe = popupEntity[POPUP].recipes[recipeIndex];
            queueBrew(world, heroEntity, tradeEntity, recipe, verticalIndex);
            play(world, undefined, "confirm");
            committed();
          } else if (missingItem) {
            play(world, undefined, "deny");
            queueMessage(world, heroEntity, {
              line: addBackground(
                [
                  ...createText("Need ", colors.silver),
                  ...createItemName(missingItem),
                  ...createText("!", colors.silver),
                ],
                colors.black
              ),
              orientation: "up",
              fast: false,
              delay: 0,
            });
          }
        } else if (addEntity) {
          pushTabSelection(world, addEntity);
          setVerticalIndex(world, addEntity, 0);
          play(world, undefined, "confirm");
          committed();
        }
      } else if (tab === "plant") {
        const plantedItem = plantItems[verticalIndex];

        if (addEntity && plantedItem) {
          if (isPlantable(world, plantedItem[ITEM])) {
            closePopup(world, heroEntity, popupEntity);
            plantSeed(world, heroEntity, plantedItem);
            play(world, undefined, "confirm");
            committed();
          } else {
            play(world, undefined, "deny");
            queueMessage(world, heroEntity, {
              line: addBackground(
                [
                  ...createText("Need ", colors.silver),
                  berry,
                  flower,
                  grain,
                  ...createText("Seeds", colors.grey),
                  ...createText("!", colors.silver),
                ],
                colors.black
              ),
              orientation: "up",
              fast: false,
              delay: 0,
            });
          }
        }
      } else if (tab === "build") {
        const buildingConstruction = buildConstructions[verticalIndex - 1];
        const toolEntity = world.getEntityByIdAndComponents(
          heroEntity[EQUIPPABLE].tool,
          [ITEM]
        );

        if (addEntity && toolEntity?.[ITEM].tool === "hammer") {
          if (
            verticalIndex === 0 ||
            (buildingConstruction &&
              canBuild(world, heroEntity, buildingConstruction))
          ) {
            closePopup(world, heroEntity, popupEntity);
            castConditionable(world, heroEntity, toolEntity);
            committed();
          } else if (
            buildingConstruction &&
            !canConstruct(world, heroEntity, buildingConstruction)
          ) {
            const buildingSprite = buildingConstruction.sprite;
            play(world, undefined, "deny");
            queueMessage(world, heroEntity, {
              line: addBackground(
                [
                  ...createText("Can't build ", colors.silver),
                  buildingSprite,
                  ...createText(buildingSprite.name, colors.grey),
                  ...createText("!", colors.silver),
                ],
                colors.black
              ),
              orientation: "up",
              fast: false,
              delay: 0,
            });
          } else {
            const missingItem = missingFunds(
              world,
              heroEntity,
              getBuildingDeal(buildingConstruction)
            )[0];
            play(world, undefined, "deny");
            queueMessage(world, heroEntity, {
              line: addBackground(
                [
                  ...createText("Need ", colors.silver),
                  ...createItemName(missingItem),
                  ...createText("!", colors.silver),
                ],
                colors.black
              ),
              orientation: "up",
              fast: false,
              delay: 0,
            });
          }
        }
      } else if (tab === "inspect") {
        const consumption =
          useEntity && getConsumption(world, heroEntity, useEntity);
        if (useEntity && consumption) {
          const consumed = consumeItem(world, heroEntity, consumption);
          if (consumed) {
            setVerticalIndex(world, popupEntity, Math.max(0, boundIndex - 1));
          }
        } else if (useEntity) {
          const useItem =
            inspectItems[getVerticalIndex(world, useEntity)]?.[ITEM];
          play(world, undefined, "deny");
          queueMessage(world, heroEntity, {
            line: useItem
              ? [
                  ...createText("Can't use ", colors.silver),
                  ...createItemName(useItem),
                  ...createText("!", colors.silver),
                ]
              : createText("Nothing to use!", colors.silver),
            orientation: "up",
            fast: false,
            delay: 0,
          });
        }
      } else if (tab === "equip") {
        const targetItem = useEntity && equipItems[verticalIndex];

        if (useEntity && targetItem) {
          equipItem(world, heroEntity, targetItem);
          committed();
          closePopup(world, heroEntity, useEntity);
          rerenderEntity(world, heroEntity);
        }
      } else if (tab === "class" || tab === "style") {
        if (!addEntity) {
          // ignore
        } else if (tab === "style" || hasUnlock(displayedClasses[verticalIndex], heroEntity)) {
          pickAppearance(world, addEntity);
          committed();
        } else {
          play(world, undefined, "deny");
          queueMessage(world, heroEntity, {
            line: createText("Not unlocked!", colors.silver, colors.black),
            orientation: "up",
            fast: false,
            delay: 0,
          });
        }
      } else if (tab === "dialog") {
        if (
          selections.length === 0 &&
          popupEntity[POPUP].dialogs?.[verticalIndex]
        ) {
          pushTabSelection(world, popupEntity);
          setVerticalIndex(world, popupEntity, 0);
          play(world, undefined, "confirm");
          committed();
        }
      } else if (tab === "load") {
        const erasing = selections.length === 1;
        const restorable = world.assertComponents(popupEntity, [RESTORABLE])[
          RESTORABLE
        ];
        const save = erasing
          ? getSaveSummaries().find((save) => save.id === restorable.saveId)
          : getSaveSummaries()[verticalIndex];

        if (erasing) {
          // stay at the same row, which then shows the next save
          setVerticalIndex(world, popupEntity, selections[0]);
          popTabSelection(world, popupEntity);
          writing(restorable).saveId = undefined;
          if (save && !world.metadata.readOnlySaves) {
            removeSaveSummary(save.id);
            world.metadata.eraseGame(save.id);
            play(world, undefined, "die", { variant: 2 });
          }
        } else if (save && isLoadable(save)) {
          initiateLoad(world, popupEntity, heroEntity, save.id);
          play(world, undefined, "confirm");
          committed();
        } else {
          play(world, undefined, "deny");
          queueMessage(world, heroEntity, {
            line: createText(
              save ? "Newer version!" : "No saves yet!",
              colors.silver,
              colors.black
            ),
            orientation: "up",
            fast: false,
            delay: 0,
          });
        }
      } else if (tab === "warp") {
        const selectedLevel = warpEntity && getSelectedLevel(world, warpEntity);
        if (!warpEntity) {
          // ignore
        } else if (canWarp(world, heroEntity, warpEntity)) {
          initiateWarp(world, warpEntity, heroEntity);
          play(world, undefined, "confirm");
          committed();
        } else if (selectedLevel) {
          play(world, undefined, "deny");
          queueMessage(world, heroEntity, {
            line: createText(
              getSelectedLevel(world, warpEntity) ===
                world.metadata.gameEntity[LEVEL].name
                ? "Already here!"
                : "Not unlocked!",
              colors.silver,
              colors.black
            ),
            orientation: "up",
            fast: false,
            delay: 0,
          });
        }
      } else if (tab === "chat" || tab === "server") {
        if (!submitChat(world, heroEntity, selections.map(getKeyFromIndex))) committed();
      } else if (tab === "use") {
        if (addEntity && selections.length === 2 && lines > 0) {
          const { item, drop } = getQuickOptions(world, heroEntity)[boundIndex];
          assignQuickItem(
            world,
            heroEntity,
            drop ? { ...item[ITEM], type: "drop" } : item[ITEM],
            selections[1]
          );
          popTabSelection(world, addEntity);
          popTabSelection(world, addEntity);
          setVerticalIndex(world, addEntity, 0);
          play(world, undefined, "confirm");
          committed();
        }
      }
    } else if (heroEntity[PLAYER].actionTriggered === "left") {
      writing(heroEntity[PLAYER]).actionTriggered = undefined;
      const tab = getTab(world, popupEntity);
      const questCompleted =
        isQuestCompleted(world, heroEntity, popupEntity) &&
        selections.length === 2;
      const forgeCompleted = tab === "forge" && selections.length === 4;

      if (tab === "server") {
        cancelServerJoin(world);
        const config = (writing(popupEntity[POPUP]).server ||= {});
        if (!config.adding) {
          const address =
            world.metadata.listServers()[getVerticalIndex(world, popupEntity)];
          if (address) world.metadata.eraseServer(address);
        } else if (selections.length) {
          writing(popupEntity[POPUP].selections)[popupEntity[POPUP].horizontalIndex] =
            [];
        } else if (config.address) {
          delete writing(config).address;
        } else {
          writing(popupEntity[POPUP]).server = {};
        }
        committed();
      } else if (tab === "chat") {
        clearChat(world, popupEntity);
        play(world, undefined, "back", { actor: heroEntity });
        committed();
      } else if (tab === "gear") {
        const id = heroEntity[EQUIPPABLE]?.[gearSlots[boundIndex]];
        const item = world.getEntityByIdAndComponents(id, [ITEM]);
        if (item) {
          stashItem(world, heroEntity, item);
          committed();
        }
      } else if (tab === "inspect") {
        const selected = inspectItems[boundIndex];
        if (selected) {
          assignQuickItem(world, heroEntity, { ...selected[ITEM], type: "drop" });
          dropBagItem(world, heroEntity, world.assertComponents(selected, [ITEM, SPRITE]));
          play(world, undefined, "back", { actor: heroEntity });
          committed();
        }
      } else if (tab === "use" && selections.length === 0) {
        writing(popupEntity[POPUP]).horizontalIndex = popupEntity[POPUP].tabs.indexOf("chat");
        play(world, undefined, "open", { actor: heroEntity });
        committed();
      } else if (tab === "load" && selections.length === 0) {
        // ask before erasing a saved game
        const save = getSaveSummaries()[getVerticalIndex(world, popupEntity)];
        if (save && !world.metadata.readOnlySaves) {
          // the confirmation only shows the selected save in the first row
          writing(world.assertComponents(popupEntity, [RESTORABLE])[RESTORABLE]).saveId = save.id;
          pushTabSelection(world, popupEntity);
          setVerticalIndex(world, popupEntity, 0);
          play(world, undefined, "confirm");
          committed();
        }
      } else if (
        selections.length > 0 &&
        !questCompleted &&
        !forgeCompleted &&
        tab !== "class" &&
        tab !== "style"
      ) {
        // don't allow going back from completed screen or customizations
        const verticalIndex = popTabSelection(world, popupEntity);
        if (tab === "load")
          writing(world.assertComponents(popupEntity, [RESTORABLE])[RESTORABLE]).saveId =
            undefined;
        setVerticalIndex(world, popupEntity, verticalIndex ?? 0);
        play(world, undefined, "back");
        committed();
      } else if (questCompleted || forgeCompleted) {
        // close final screens on escape
        closePopup(world, heroEntity, popupEntity);
        play(world, undefined, "close");
        committed();
      }
    }

    // mark as interacted
    if (targetOrientation) reportNativeMotion(world, heroEntity, referenceGeneration, "idle");
    writing(heroEntity[MOVABLE]).pendingOrientation = undefined;
    writing(heroEntity[MOVABLE]).lastInteraction = referenceGeneration;

    rerenderEntity(world, popupEntity);
  };

  const updateViews = () => {
    for (const view of [...world.getEntities([POPUP, POSITION])]) {
      if (!view[POPUP].source) continue;
      const source = world.getEntityByIdAndComponents(view[POPUP].source, [POPUP, POSITION]);
      if (!source || !world.getEntityById(view[POPUP].owner)?.[PLAYER]) {
        // Disposing closes an active reader. Its inventory belongs to the source.
        disposeEntity(world, view, false, false);
        continue;
      }
      writing((writing(source[POPUP]).viewers ||= {}))[view[POPUP].owner!] =
        world.getEntityId(view);
      if (!view.POPUP.questId && source[POPUP].revision !== view[POPUP].sourceRevision) {
        bindPopupView(view, source);
        writing(view[POPUP]).horizontalIndex = 0;
        writing(view[POPUP]).verticalIndezes = [...source[POPUP].verticalIndezes];
        writing(view[POPUP]).selections = source[POPUP].tabs.map(() => []);
        rerenderEntity(world, view);
      }
      if (
        view[POSITION].x !== source[POSITION].x ||
        view[POSITION].y !== source[POSITION].y
      )
        moveEntity(world, view, source[POSITION]);
    }
  };

  const onUpdate = () => {
    if (world.metadata.warpPlayer) updateViews();
    const players = world.getEntities([
      ACTIONABLE,
      EQUIPPABLE,
      MOVABLE,
      PLAYER,
      POSITION,
      RENDERABLE,
      INVENTORY,
      TOOLTIP,
    ]);
    for (const player of orderNativeAttempts(world, players, "popup"))
      withSoundSource(soundSource(world, player, true), () =>
        updatePlayer(player)
      );
  };
  return { onUpdate };
}
