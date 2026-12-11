import type { World } from "../../../engine/ecs";
import type { TypedEntity } from "../../../engine/entities";
import type { Position } from "../../../engine/components/position";
import type { Deal } from "../../../engine/components/popup";
import { createPopup } from "../../../engine/systems/popup";
import { colors } from "../../assets/colors";
import { spirit } from "../../assets/templates/items";
import { campfire, fire, iglooRoofLeftUp, iglooRoofUp, iglooRoofUpRight, iglooWall, portal, portalVortex } from "../../assets/sprites";
import { workstationSprites } from "../../balancing/building";
import { centerLayer } from "../../assets/pixels";
import { frameClosed } from "../../assets/templates/units";
import { createText, mergeSprites } from "../../assets/ui";
import {
  createItemName,
  createItemText,
  createUnitName,
  frameWidth,
  getItemSprite,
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

export const nomadSchemaPrice = { stackable: "steel", amount: 2 } as const;
export const nomadSchemaRequest = () => [
  ...createText("How about "),
  ...createItemText(nomadSchemaPrice),
  ...createText("?"),
];

export const waterWallMaterials = [
  { stackable: "plank", amount: 2 },
  { stackable: "steel", amount: 2 },
] satisfies Deal["prices"];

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

export function startGiantQuest(world: World, chief: TypedEntity) {
  const wall = iglooWall;
  createPopup(world, chief, {
    tabs: ["quest"],
    targets: [{ unit: "giantBoss", amount: 1 }],
    focuses: [{ identifier: "glacier_port", highlight: "quest" }],
    lines: [
      [
        createText("Now it is time to"),
        [
          ...createText("face the "),
          ...createUnitName("giantBoss"),
          ...createText("."),
        ],
        [],
        createText("Be prepared, for"),
        createText("this will be a"),
        createText("long journey."),
        [],
        [
          ...createText("Bring "),
          getItemSprite({ consume: "potion", material: "iron", stat: "hp" }),
          getItemSprite({ consume: "potion", material: "iron", stat: "mp" }),
          ...createText("Potions", colors.grey),
        ],
        createText("and forge your"),
        [
          ...createText("diamond", colors.aqua),
          ...createText(" "),
          ...createItemName({ weapon: "sword", material: "diamond" }),
          ...createText("."),
        ],
        [],
        createText("Then find the"),
        createText("igloo with the"),
        [
          mergeSprites(portalVortex, portal),
          ...createText("Portal", colors.grey),
          ...createText("."),
        ],
        [],
        ...centerLayer(
          [
            [iglooRoofLeftUp, iglooRoofUp, wall, iglooRoofUp, iglooRoofUpRight],
            [wall, wall, wall, wall, wall],
            [wall, frameClosed.diamond.default, wall, wall, wall],
          ],
          frameWidth - 2
        ),
        [],
        createText("You have all our"),
        createText("blessings."),
      ],
    ],
  });
}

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
