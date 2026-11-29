import type { World } from "../../../engine/ecs";
import type { TypedEntity } from "../../../engine/entities";
import type { Position } from "../../../engine/components/position";
import type { Deal } from "../../../engine/components/popup";
import { createPopup } from "../../../engine/systems/popup";
import { colors } from "../../assets/colors";
import { spirit } from "../../assets/templates/items";
import { campfire, fire, kettle } from "../../assets/sprites";
import { workstationSprites } from "../../balancing/building";
import { brew, createText, mergeSprites } from "../../assets/ui";
import {
  createItemName,
  createItemText,
  createUnitName,
  npcSequence,
} from "../../assets/utils";

export const waterWelcomeLine = () => [
  ...createText("Welcome to "),
  spirit.wood.water,
  ...createText("Water", colors.blue),
];

export const banditCampLine = () => [
  ...createText("in their "),
  mergeSprites(campfire, fire),
  ...createText("Camps", colors.grey),
  ...createText("."),
];

export const breadRequest = { stackable: "bread", amount: 20 } as const;

export const breadRequestLines = () => [
  createText("Please bring me"),
  [...createItemText(breadRequest), ...createText(".")],
  [],
  [brew, ...createText("Brew", colors.grey), ...createText(" it from")],
  [...createItemName({ stackable: "wheat" }), ...createText(" at the")],
  [kettle, ...createText("Kettle", colors.grey), ...createText(".")],
];

export const questRewards = (
  xp: number,
  prices: Deal["prices"] = [],
  diamond = true
): Deal[] => {
  const deals: Deal[] = [
    { item: { stat: "xp", amount: xp }, stock: 1, prices },
  ];
  if (diamond)
    deals.push({
      item: { stackable: "resource", material: "diamond", amount: 1 },
      stock: 1,
      prices: [],
    });
  return deals;
};

export const waterWorkshops = {
  waterTrader: { cell: "bench", component: "CRAFTABLE" },
  waterDruid: { cell: "kettle", component: "BREWABLE" },
  waterSmith: { cell: "anvil", component: "FORGABLE" },
} as const;

export function startWorkshopQuest(
  world: World,
  entity: TypedEntity,
  npc: keyof typeof waterWorkshops,
  topLeft: Position,
  bottomRight: Position,
  station: Position,
  traderDeals?: Deal[]
) {
  const { component } = waterWorkshops[npc];
  const sprite = workstationSprites[component];
  createPopup(world, entity, {
    tabs: ["quest"],
    builds: { component, topLeft, bottomRight },
    focuses: [{ position: station, highlight: "quest" }],
    deals: questRewards(3),
    lines: [
      [
        [...createText("What is a "), ...createUnitName(npc)],
        createText("without their"),
        [sprite, ...createText(sprite.name, colors.grey), ...createText("?")],
        [],
        createText("Can I ask you for"),
        createText("a favour to build"),
        createText("one for me?"),
      ],
    ],
  });
  if (npc === "waterTrader")
    npcSequence(world, entity, "waterTraderNpc", { traderDeals });
}
