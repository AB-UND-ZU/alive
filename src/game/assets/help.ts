import type { Dialog } from "../../engine/components/popup";
import type { Sprite } from "../../engine/components/sprite";
import { brewingRecipes } from "../balancing/brewing";
import { craftingIngredients } from "../balancing/crafting";
import { getItemBuyPrice, getItemSellPrice } from "../balancing/trading";
import type { UnitKey } from "../balancing/units";
import { choice, repeat } from "../math/std";
import { colors } from "./colors";
import { centerLayer, pixelFrame } from "./pixels";
import * as s from "./sprites";
import { spirit } from "./templates/items";
import {
  brew, craft, createButton, createText, forge, getOrientedSprite, getStatColor,
  spriteLabel as label, spriteLine as row, type Palette,
  maxCountable, mergeSprites, plot, quest, shop, slotShadow,
} from "./ui";
import {
  createItemName as item, createUnitName as unit,
  getClassSprite, getItemSprite, getUnitSprite,
} from "./utils";

const settlers = [
  choice<UnitKey>("earthGuard", "earthTrader", "earthDruid"),
  choice<UnitKey>("fireTrader", "fireSmith", "fireChief"),
  choice<UnitKey>("waterDruid", "waterSmith", "waterGuard"),
];

const button = (text: string, width = text.length + 2, palette: Palette = "lime") =>
  createButton(text, width, false, false, false, palette);
const topic = (title: string, icon: Sprite, ...content: Sprite[][]): Dialog =>
  ({ title, icon, content });

const exchange = (left: Sprite[], right: Sprite[]) =>
  row(left, repeat(s.none, 8 - left.length), " ", s.menuArrow, " ", right);

function trades(buy: boolean) {
  const examples = buy ? ["apple", "sand", "plank"] as const : ["stick", "pike", "pearl"] as const;
  return examples.map(stackable => {
    const goods = item({ stackable });
    const [price] = (buy ? getItemBuyPrice : getItemSellPrice)({ stackable });
    const coins = row(createText(String(price.amount).padStart(3), colors.white), s.coin);
    return buy ? exchange(coins, goods) : exchange(goods, coins);
  });
}

function flaskRecipes() {
  const flask = brewingRecipes.find(({ item }) =>
    item.consume === "potion" && item.material === "wood" && item.stat === "hp"
  )!;
  return flask.options.flatMap((ingredients, index) => [
    [],
    ...centerLayer(pixelFrame(
      13, ingredients.length + 2, colors.white, "solid",
      ingredients.map(part => row(" ", createText(String(part.amount), colors.white), item(part))),
      createText(`Recipe ${index + 1}`, colors.white)
    ), 17),
  ]);
}

function harvest(tool: Sprite, target: Sprite, remains: Sprite, drop: Sprite) {
  const hero = getClassSprite("scout");
  return row(
    mergeSprites(hero, tool), target, "  ", s.menuArrow, "  ",
    hero, mergeSprites(target, getOrientedSprite(tool, "right")), "  ", s.menuArrow, "  ",
    hero, mergeSprites(slotShadow, remains, s.shadow, drop)
  );
}

let topics: Dialog[] | undefined;

export const getHelpTopics = () =>
  (topics ||= [
    topic("Quests", quest,
      row("Some ",
        settlers.map(getUnitSprite),
        createText("Settlers", colors.grey)),
      row("offer ", label(quest, "Quests", colors.lime), "."),
      [],
      row("They may ask you"),
      row("to gather ", createText("items", colors.grey)),
      row("or kill ", createText("enemies", colors.maroon), "."),
      [],
      row("Often you can use"),
      row(button("FOCUS"), " to find"),
      row("the target."),
      [],
      row("Once completed,"),
      row("you will receive"),
      row("rewards."),
      [],
      row("Sometimes you can"),
      row(button("CHOOSE"), " an item.")
    ),
    topic("Trading", shop,
      row("Each town has a"),
      row(unit("earthTrader"), "."),
      [],
      row("In the ", label(shop, "Shop"), ", you"),
      row("can buy and sell"),
      row("items for ", label(s.coin, "Coins"), "."),
      [],
      row("Sell valuable but"),
      row("unused items to"),
      row("buy the resources"),
      row("you need."),
      [],
      row(button("BUY")), ...trades(true),
      [],
      row(button("SELL")), ...trades(false)
    ),
    topic("Crafting", craft,
      row("At the ", label(s.bench, "Bench"), " you"),
      row("can ", label(craft, "Craft"), " more"),
      row("valuable items by"),
      row("combining a few."),
      [],
      ...craftingIngredients.slice(0, 3).map(({ parts, item: result }) =>
        exchange(row(createText(String(parts[0].amount), colors.white), item(parts[0])), item(result))
      )
    ),
    topic("Brewing", brew,
      row("Find a ", label(s.kettle, "Kettle"), " to"),
      row(button("COOK"), " items."),
      [],
      row("Many items have"),
      row("multiple recipes,"),
      row("such as ", item({ consume: "potion", material: "wood", stat: "hp" }), ":"),
      ...flaskRecipes()
    ),
    topic("Forging", forge,
      row("To get stronger,"),
      row("upgrade your gear"),
      row("at an ", label(s.anvil, "Anvil"), "."),
      [],
      row("Most equipment"),
      row("can be upgraded"),
      row("with resources:"),
      ...(["wood", "iron", "gold", "diamond"] as const).map(material =>
        row(s.listBullet, item({ stackable: "resource", material }))
      ),
      [],
      row("Some gear can"),
      row("also take an"),
      row("element:"),
      ...(["earth", "fire", "water", "air"] as const).map(element =>
        row(s.listBullet, label(spirit.wood[element], element[0].toUpperCase() + element.slice(1)))
      ),
      [],
      row("To start, pick a"),
      row(button("BASE\u0119", 6), " item."),
      [],
      row("Then ", button("ADD\u0119", 5), " the"),
      row("material or"),
      row("element."),
      row("Press ", button("START"), "."),
      [],
      row(button("HIT"), " ", s.forgeHammer, s.forgeHandle, s.forgeHandle),
      row("at the right time"),
      row("and earn ", item({ stat: "xp" }, getStatColor("xp"))),
      row("on perfect hits."),
      [],
      row("Then use ", button("YIELD"), ".")
    ),
    topic("Logging", s.logging,
      row("Equip an ", item({ tool: "axe", material: "wood" }), "."),
      row("Stand beside a"),
      row(label(s.tree1, "Tree"), " and swing"),
      row("until it falls."),
      [],
      harvest(getItemSprite({ tool: "axe", material: "wood" }), s.tree1, s.treeBurnt1, s.stick)
    ),
    topic("Mining", s.mining,
      row("Equip a ", item({ tool: "pickaxe", material: "wood" }), "."),
      row("Stand beside a"),
      row(label(s.wall, "Wall"), " and strike"),
      row("until it breaks."),
      [],
      harvest(getItemSprite({ tool: "pickaxe", material: "wood" }), s.wall, s.gravel1, s.ore),
      [],
      row("At a ", label(s.bench, "Bench"), ", turn"),
      row(item({ stackable: "ore" }), " into ", item({ stackable: "resource", material: "iron" }), ".")
    ),
    topic("Digging", s.farming,
      row("Equip a ", item({ tool: "shovel", material: "wood" }), "."),
      row("Dig up grass"),
      row("to gather ", item({ stackable: "grain" }), "."),
      [],
      row("Dig bare ground"),
      row("to make soil."),
      [],
      row("An iron shovel"),
      row("also digs ", item({ stackable: "sand" }), ".")
    ),
    topic("Farming", s.wheat,
      row("Dig bare ground"),
      row("beside water."),
      row("Stand on the soil"),
      row("with a ", item({ tool: "shovel", material: "wood" }), "."),
      [],
      row(button("PLANT", 6), " ", item({ stackable: "grain" }), "."),
      row("Let it grow into"),
      row(item({ stackable: "wheat" }), "."),
      [],
      row(s.soilWet, "  ", s.menuArrow, "  ", mergeSprites(s.soilWet, s.grain), "  ", s.menuArrow, "  ", s.wheat)
    ),
    topic("Fishing", s.fishing,
      row("Equip a ", item({ tool: "hook", material: "wood" }), "."),
      row("Carry a ", item({ stackable: "worm" }), " for"),
      row("bait. Cast into"),
      row("the water."),
      [],
      row("When a fish bites"),
      row("press ", button("CATCH", 7, "silver"), ".")
    ),
    topic("Building", s.build,
      row("Equip a ", item({ tool: "hammer", material: "wood" }), "."),
      row("Choose a plan"),
      row("and place the"),
      row(label(plot, "Plot"), " on clear"),
      row("ground."),
      [],
      row("Bring its parts."),
      row("Select ", label(s.repair, "Repair")),
      row("to finish it.")
    ),
    topic("Pet", s.pet,
      row("In Earth Town,"),
      row("approach a ", label(s.pet, "Pet"), "."),
      row("See which fish"),
      row("it wants."),
      [],
      row("Open your ", button("BAG", 5, "yellow"), "."),
      row(button("DROP", 6, "red"), " the fish."),
      row("After three fish"),
      row("it follows you.")
    ),
    topic("Chicken", s.chick,
      row(button("DROP", 6, "red"), " food near"),
      row("a chick. ", item({ stackable: "grain" })),
      row("or ", item({ stackable: "worm" }), "s help it"),
      row("grow up."),
      [],
      row("Feed a ", unit("hen"), " and"),
      row("a ", unit("rooster"), ". When"),
      row("they mate, leave"),
      row("the ", item({ stackable: "egg" }), " on the"),
      row("ground to hatch."),
      [],
      row(s.hen, s.rooster, "  ", s.menuArrow, "  ", s.egg, maxCountable(s.eggCrack), "  ", s.menuArrow, "  ", s.chick)
    ),
  ]);
