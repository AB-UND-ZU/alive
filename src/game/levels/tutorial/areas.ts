import { within } from "../../math/std";
import type * as questTypes from "../../assets/quests";
import { Position } from "../../../engine/components/position";
import { UnitKey } from "../../balancing/units";

export const roomSize = { x: 20, y: 12 };

export const centerArea = `\
██████████ ██████████
█##ßτ,         ,τß##█
█ßτ,             ,τß█
█τ,               ,τ█
█,       ,,,       ,█
█       ,   ,       █
█   ⌠  ,  ♀  ,  *   █
█       ,   ,       █
█,       ,,,       ,█
█τ,               ,τ█
█ßτ,  ¡       s  ,τß█
█##ßτ,         ,τß##█
█████████████████████\
`;

export const up1Area = `\
██████████ ██████████
█                   █
█  ╒╦╦╦╦╕    ±±±±±  █
█  ╠╬╬╬╬╣   ±     ± █
█  ╞╪╪╪╪╡   ±  Ω  ± █
█ ■└G┴──┘o  ±     ± █
█   ▒        ±±=±±  █
█   ▒  .  c    ▒    █
█  ,▒▒▒≡     ▒▒▒    █
█ ,ττ·▒▒▒▒▒▒▒▒      █
█ ,',          g    █
█                   █
██████████ ██████████\
`;

export const up2Cactus = { x: -7, y: 1 - roomSize.y * 2 };

export const up2Area = `\
██████████ ██████████
█ø░░░░░░^░░░^░░░░░░░█
█░░░░░░░░^^^░░¶¶(¶¶░█
█░░f░░░░░░░░░░¶≈≈≈¶░█
█░░░░░░░¥░░░░░¶≈≈≈¶░█
█░░░░░░░░░░░░░¶¶(¶¶░█
█░░░░░██████░░░░░░░░ 
██¥¥¥██░░░░██░░░░░░░█
██░░░█░░░░░░█░░░░░^░█
█░░░░█^^██░░███░░░░░█
█░░░░░░░█░░░░░█░░F░░█
█░░░░░░░█░░░░░█░░░░░█
██████████ ██████████\
`;

export const up2Right1Area = `\
█████████████████████
█░░░░░░░░░░░░░░░░░░░█
█░░░░≈≈≈≈≈α≈≈≈≈≈░░░░█
█░░≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈░░█
█░α≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈░█
█░≈≈≈≈≈≈≈░░░≈≈≈≈≈≈≈░█
 ░░░≈≈≈≈░p░P░≈░░░░░░█
█░≈≈≈≈≈≈≈░░░≈≈≈≈≈≈≈░█
█░α≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈░█
█░░≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈░░█
█░░░░≈≈≈≈≈░≈≈≈≈≈░░░░█
█░░░░░░░░░░░░░░░░░░░█
█████████████████████\
`;

export const up3Left = { x: -7, y: -roomSize.y * 3 };
export const up3Right = { x: 7, y: -roomSize.y * 3 };

export const up3Area = `\
██████████ ██████████
█#.ßτ,         ,τß.#█
█ßτ,             ,τß█
█τ,               ,τ█
█,   >   ,ß,   >   ,█
█       ,# #,       █
█  ÷    ß ! ß    ÷  █
█       ,# #,       █
█,   >   ,ß,   >   ,█
█τ,               ,τ█
█ßτ,             ,τß█
█#.ßτ,         ,τß.#█
██████████ ██████████\
`;

export const up4Center = { x: 0, y: -roomSize.y * 4 - 2 };

export const up4Area = `\
██████████ ██████████
█                   █
█    ,,       ,,    █
█   ,ττ,     ,ττ,   █
█   ,ττ,  ÷  ,ττ,   █
█    ,,       ,,    █
█                   █
█    ,,       ,,    █
█   ,ττ,     ,ττ,   █
█   ,ττ,     ,ττ,   █
█    ,,       ,,    █
█                   █
██████████ ██████████\
`;

export const up5Area = `\
█████████████████████
█   ,,         ,,   █
█  ,    τ   τ    ,  █
█ ,   ττ     ττ   , █
█,   τ   ßßß   τ   ,█
█,  τ   ß   ß   τ  ,█
█,  τ  ß  ∩  ß  τ  ,█
█,  τ   ß   ß   τ  ,█
█,   τ   ßßß   τ   ,█
█ ,   ττ     ττ   , █
█  ,    τττττ    ,  █
█   ,,         ,,   █
██████████ ██████████\
`;

export const leverPosition = { x: 0, y: roomSize.y * -5 - 4 };

export const tutorialRooms: {
  name: string;
  area: string;
  offsetX: number;
  offsetY: number;
  quest?: keyof typeof questTypes;
  waves?: { types: (UnitKey | undefined)[]; position: Position }[];
}[] = [
  {
    name: "center",
    offsetX: 0,
    offsetY: 0,
    quest: "centerQuest",
    area: centerArea,
  },
  {
    name: "north1",
    offsetX: 0,
    offsetY: roomSize.y * -1,
    quest: "north1Quest",
    area: up1Area,
  },
  {
    name: "north2",
    offsetX: 0,
    offsetY: roomSize.y * -2,
    quest: "north2Quest",
    area: up2Area,
  },
  {
    name: "north2east1",
    offsetX: roomSize.x,
    offsetY: roomSize.y * -2,
    quest: "north2East1Quest",
    area: up2Right1Area,
  },
  {
    name: "north3",
    offsetX: 0,
    offsetY: roomSize.y * -3,
    waves: [
      { types: ["eye", "prism", "orb"], position: up3Left },
      { types: ["eye", "prism", "orb"], position: up3Right },
    ],
    area: up3Area,
  },
  {
    name: "north4",
    offsetX: 0,
    offsetY: roomSize.y * -4,
    area: up4Area,
    waves: [{ types: ["tutorialBoss"], position: up4Center }],
  },
  { name: "north5", offsetX: 0, offsetY: roomSize.y * -5, area: up5Area },
];

export const getTutorialRoom = (position: Position, size: number, from?: Position) => {
  let current;
  for (const room of tutorialRooms) {
    const start = { x: room.offsetX - roomSize.x / 2, y: room.offsetY - roomSize.y / 2 };
    const end = { x: room.offsetX + roomSize.x / 2, y: room.offsetY + roomSize.y / 2 };
    if (!within(start, end, position, size)) continue;
    // Doorways belong to both rooms. Prefer the one we just entered.
    if (!from || !within(start, end, from, size)) return room;
    current = room;
  }
  return current;
};
