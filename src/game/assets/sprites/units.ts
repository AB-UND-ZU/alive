import { colors } from "../colors";
import { Sprite } from "../../../engine/components/sprite";

export const woodChest: Sprite = {
  id: "wood_chest",
  name: "Chest",
  terminal: { layers: [{ char: "\u011f", color: colors.maroon }] },
  layers: [
    { char: "■", color: colors.grey },
    { char: "±", color: colors.maroon },
    { char: "∙", color: colors.silver },
    { char: "·", color: colors.maroon },
  ],
};

export const ironChest: Sprite = {
  id: "iron_chest",
  name: "Chest",
  terminal: { layers: [{ char: "\u011f", color: colors.silver }] },
  layers: [
    { char: "■", color: colors.grey },
    { char: "±", color: colors.silver },
    { char: "∙", color: colors.white },
    { char: "·", color: colors.silver },
  ],
};

export const goldChest: Sprite = {
  id: "gold_chest",
  name: "Chest",
  terminal: { layers: [{ char: "\u011f", color: colors.yellow }] },
  layers: [
    { char: "■", color: colors.grey },
    { char: "±", color: colors.yellow },
    { char: "∙", color: colors.silver },
    { char: "·", color: colors.yellow },
  ],
};

export const diamondChest: Sprite = {
  id: "diamond_chest",
  name: "Chest",
  terminal: { layers: [{ char: "\u011f", color: colors.aqua }] },
  layers: [
    { char: "■", color: colors.grey },
    { char: "±", color: colors.aqua },
    { char: "∙", color: colors.silver },
    { char: "·", color: colors.aqua },
  ],
};

export const rubyChest: Sprite = {
  id: "ruby_chest",
  name: "Chest",
  terminal: { layers: [{ char: "\u011f", color: colors.fuchsia }] },
  layers: [
    { char: "■", color: colors.white },
    { char: "±", color: colors.fuchsia },
    { char: "∙", color: colors.silver },
    { char: "·", color: colors.fuchsia },
  ],
};

export const rose: Sprite = {
  id: "rose",
  name: "Rose",
  layers: [
    { char: "┐", color: colors.green },
    { char: "╖", color: colors.black },
    { char: "\u011c", color: colors.red },
    { char: "-", color: colors.black },
    { char: "·", color: colors.green },
  ],
};

export const violet: Sprite = {
  id: "violet",
  name: "Violet",
  layers: [
    { char: "┐", color: colors.green },
    { char: "╖", color: colors.black },
    { char: "\u011c", color: colors.blue },
    { char: "-", color: colors.black },
    { char: "·", color: colors.green },
  ],
};

export const clover: Sprite = {
  id: "clover",
  name: "Clover",
  layers: [
    { char: "┐", color: colors.green },
    { char: "╖", color: colors.black },
    { char: "\u011c", color: colors.lime },
    { char: "-", color: colors.black },
    { char: "·", color: colors.green },
  ],
};

export const lily: Sprite = {
  id: "lily",
  name: "Lily",
  layers: [
    { char: "┐", color: colors.green },
    { char: "╖", color: colors.black },
    { char: "\u011c", color: colors.white },
    { char: "-", color: colors.black },
    { char: "·", color: colors.green },
  ],
};

export const tulip: Sprite = {
  id: "tulip",
  name: "Tulip",
  layers: [
    { char: "┐", color: colors.green },
    { char: "╖", color: colors.black },
    { char: "\u011c", color: colors.yellow },
    { char: "-", color: colors.black },
    { char: "·", color: colors.green },
  ],
};

export const dummy: Sprite = {
  id: "dummy",
  name: "Dummy",
  terminal: { layers: [{ char: "Ω", color: colors.grey }] },
  layers: [
    { char: "│", color: colors.maroon },
    { char: "└", color: colors.black },
    { char: "|", color: colors.maroon },
    { char: "\u0108", color: colors.white },
    { char: "\u0106", color: colors.red },
    { char: "∙", color: colors.white },
  ],
};

export const campfire: Sprite = {
  id: "campfire",
  name: "Bonfire",
  layers: [
    { char: "X", color: colors.maroon },
    { char: "|", color: colors.maroon },
    { char: "·", color: colors.black },
  ],
};

export const fountainCorner: Sprite = {
  id: "fountain_corner",
  name: "fountain_corner",
  terminal: {
    layers: [{ char: "█", color: colors.navy }],
    facing: {
      up: [
        { char: "█", color: colors.navy },
        { char: "┐", color: colors.grey },
      ],
      right: [
        { char: "█", color: colors.navy },
        { char: "┘", color: colors.grey },
      ],
      down: [
        { char: "█", color: colors.navy },
        { char: "└", color: colors.grey },
      ],
      left: [
        { char: "█", color: colors.navy },
        { char: "┌", color: colors.grey },
      ],
    },
  },
  layers: [{ char: "█", color: colors.navy }],
  facing: {
    up: [
      { char: "█", color: colors.navy },
      { char: "▐", color: colors.black },
      { char: "▀", color: colors.black },
      { char: "┐", color: colors.grey },
      { char: "·", color: colors.black },
    ],
    right: [
      { char: "█", color: colors.navy },
      { char: "▐", color: colors.black },
      { char: "▄", color: colors.black },
      { char: "┘", color: colors.grey },
      { char: "·", color: colors.black },
    ],
    down: [
      { char: "█", color: colors.navy },
      { char: "▌", color: colors.black },
      { char: "▄", color: colors.black },
      { char: "└", color: colors.grey },
      { char: "·", color: colors.black },
    ],
    left: [
      { char: "█", color: colors.navy },
      { char: "▌", color: colors.black },
      { char: "▀", color: colors.black },
      { char: "┌", color: colors.grey },
      { char: "·", color: colors.black },
    ],
  },
};

export const fountainSide: Sprite = {
  id: "fountain_side",
  name: "fountain_side",
  terminal: {
    layers: [{ char: "█", color: colors.navy }],
    facing: {
      up: [
        { char: "█", color: colors.navy },
        { char: "─", color: colors.grey },
      ],
      right: [
        { char: "█", color: colors.navy },
        { char: "│", color: colors.grey },
      ],
      down: [
        { char: "█", color: colors.navy },
        { char: "─", color: colors.grey },
      ],
      left: [
        { char: "█", color: colors.navy },
        { char: "│", color: colors.grey },
      ],
    },
  },
  layers: [{ char: "█", color: colors.navy }],
  facing: {
    up: [
      { char: "█", color: colors.navy },
      { char: "▀", color: colors.black },
      { char: "─", color: colors.grey },
    ],
    right: [
      { char: "█", color: colors.navy },
      { char: "▐", color: colors.black },
      { char: "│", color: colors.grey },
    ],
    down: [
      { char: "█", color: colors.navy },
      { char: "▄", color: colors.black },
      { char: "─", color: colors.grey },
    ],
    left: [
      { char: "█", color: colors.navy },
      { char: "▌", color: colors.black },
      { char: "│", color: colors.grey },
    ],
  },
};

export const fountain: Sprite = {
  id: "fountain",
  name: "Fountain",
  terminal: {
    layers: [
      { char: "█", color: colors.navy },
      { char: "v", color: colors.silver },
    ],
  },
  layers: [
    { char: "v", color: colors.silver },
    { char: "\u0106", color: colors.lime },
    { char: "∙", color: colors.green },
  ],
};

export const oakLeaves: Sprite = {
  id: "oak_leaves",
  name: "Oak",
  layers: [
    { char: "█", color: colors.green },
    { char: "░", color: colors.black },
  ],
  facing: {
    up: [
      { char: "█", color: colors.green },
      { char: "░", color: colors.black },
      { char: "\u0108", color: colors.black },
      { char: "\u0106", color: colors.black },
      { char: "∙", color: colors.lime },
    ],
    right: [
      { char: "▄", color: colors.green },
      { char: "▌", color: colors.green },
      { char: "░", color: colors.black },
    ],
    down: [
      { char: "▀", color: colors.green },
      { char: "░", color: colors.black },
    ],
    left: [
      { char: "▄", color: colors.green },
      { char: "▐", color: colors.green },
      { char: "░", color: colors.black },
    ],
  },
};

export const oakMouth: Sprite = {
  id: "oak_mouth",
  name: "Oak",
  layers: [
    { char: "█", color: colors.green },
    { char: "░", color: colors.black },
  ],
  facing: {
    up: [
      { char: "█", color: colors.green },
      { char: "│", color: colors.black },
      { char: "║", color: colors.black },
      { char: "▄", color: colors.green },
      { char: "░", color: colors.black },
    ],
    right: [
      { char: "▄", color: colors.green },
      { char: "▌", color: colors.green },
      { char: "░", color: colors.black },
    ],
    down: [
      { char: "█", color: colors.green },
      { char: "░", color: colors.black },
      { char: "\u0108", color: colors.black },
      { char: "\u0106", color: colors.black },
    ],
    left: [
      { char: "▄", color: colors.green },
      { char: "▐", color: colors.green },
      { char: "░", color: colors.black },
    ],
  },
};

export const oakStem: Sprite = {
  id: "oak_stem",
  name: "Oak",
  layers: [{ char: "║", color: colors.maroon }],
  facing: {
    up: [{ char: "╬", color: colors.maroon }],
    right: [{ char: "╠", color: colors.maroon }],
    down: [
      { char: "╩", color: colors.maroon },
      { char: "─", color: colors.black },
    ],
    left: [{ char: "╣", color: colors.maroon }],
  },
};

export const oakBranchEnd: Sprite = {
  id: "oak_branch_end",
  name: "Oak",
  layers: [{ char: "╬", color: colors.maroon }],
  facing: {
    up: [
      { char: "╥", color: colors.maroon },
      { char: "─", color: colors.black },
    ],
    right: [
      { char: "╡", color: colors.maroon },
      { char: "│", color: colors.black },
    ],
    down: [
      { char: "╨", color: colors.maroon },
      { char: "─", color: colors.black },
    ],
    left: [
      { char: "╞", color: colors.maroon },
      { char: "│", color: colors.black },
    ],
  },
};

export const oakBranchSide: Sprite = {
  id: "oak_branch_side",
  name: "Oak",
  layers: [{ char: "╬", color: colors.maroon }],
  facing: {
    up: [{ char: "║", color: colors.maroon }],
    right: [{ char: "═", color: colors.maroon }],
    down: [{ char: "║", color: colors.maroon }],
    left: [{ char: "═", color: colors.maroon }],
  },
};

export const oakBranchCorner: Sprite = {
  id: "oak_branch_corner",
  name: "Oak",
  layers: [{ char: "╬", color: colors.maroon }],
  facing: {
    up: [{ char: "╔", color: colors.maroon }],
    right: [{ char: "╗", color: colors.maroon }],
    down: [{ char: "╝", color: colors.maroon }],
    left: [{ char: "╚", color: colors.maroon }],
  },
};

export const oakBranchSplit: Sprite = {
  id: "oak_branch_split",
  name: "Oak",
  layers: [{ char: "╬", color: colors.maroon }],
  facing: {
    up: [{ char: "╥", color: colors.maroon }],
    right: [{ char: "╡", color: colors.maroon }],
    down: [{ char: "╨", color: colors.maroon }],
    left: [{ char: "╞", color: colors.maroon }],
  },
};

export const oakLoopSide: Sprite = {
  id: "oak_loop_side",
  name: "Oak",
  layers: [{ char: "┼", color: colors.maroon }],
  facing: {
    up: [{ char: "─", color: colors.maroon }],
    right: [{ char: "│", color: colors.maroon }],
    down: [{ char: "─", color: colors.maroon }],
    left: [{ char: "│", color: colors.maroon }],
  },
};

export const oakLoopCorner: Sprite = {
  id: "oak_loop_corner",
  name: "Oak",
  layers: [{ char: "┼", color: colors.maroon }],
  facing: {
    up: [{ char: "┌", color: colors.maroon }],
    right: [{ char: "┐", color: colors.maroon }],
    down: [{ char: "┘", color: colors.maroon }],
    left: [{ char: "└", color: colors.maroon }],
  },
};

export const fountainHealing: Sprite = {
  id: "fountain_healing",
  name: "Fountain",
  terminal: {
    layers: [
      { char: "█", color: colors.navy },
      { char: "v", color: colors.lime },
    ],
  },
  layers: [
    { char: "v", color: colors.silver },
    { char: "\u0106", color: colors.lime },
    { char: "∙", color: colors.lime },
  ],
};

export const pot: Sprite = {
  id: "pot",
  name: "Vase",
  terminal: { layers: [{ char: "&", color: colors.maroon }] },
  layers: [
    { char: "I", color: colors.maroon },
    { char: "\u0106", color: colors.maroon },
    { char: "\u0108", color: colors.maroon },
    { char: "+", color: colors.grey },
    { char: "|", color: colors.maroon },
    { char: "∙", color: colors.grey },
    { char: "·", color: colors.maroon },
  ],
};

export const leverOff: Sprite = {
  id: "lever_off",
  name: "Lever",
  layers: [
    { char: "\\", color: colors.maroon },
    { char: "\u0115", color: colors.grey },
    { char: ".", color: colors.red },
  ],
};

export const lever: Sprite = {
  id: "lever",
  name: "Lever",
  layers: [
    { char: "|", color: colors.maroon },
    { char: "\u0115", color: colors.grey },
    { char: ".", color: colors.yellow },
  ],
};

export const leverOn: Sprite = {
  id: "lever_on",
  name: "Lever",
  layers: [
    { char: "/", color: colors.maroon },
    { char: "\u0115", color: colors.grey },
    { char: ".", color: colors.lime },
  ],
};

export const box: Sprite = {
  id: "box",
  name: "Box",
  layers: [
    { char: "■", color: colors.grey },
    { char: "±", color: colors.grey },
    { char: "\u0108", color: colors.maroon },
    { char: "\u0106", color: colors.maroon },
    { char: ":", color: colors.maroon },
    { char: ".", color: colors.maroon },
  ],
};

export const ironCask: Sprite = {
  id: "iron_cask",
  name: "Cask",
  layers: [
    { char: "\u011d", color: colors.grey },
    { char: "\u011e", color: colors.grey },
    { char: "\u0103", color: colors.silver },
    { char: "≡", color: colors.grey },
  ],
};

export const fireCask: Sprite = {
  id: "fire_cask",
  name: "Cask",
  layers: [
    { char: "\u011d", color: colors.maroon },
    { char: "\u011e", color: colors.maroon },
    { char: "\u0103", color: colors.red },
    { char: "≡", color: colors.maroon },
  ],
};

export const waterCask: Sprite = {
  id: "water_cask",
  name: "Cask",
  layers: [
    { char: "\u011d", color: colors.navy },
    { char: "\u011e", color: colors.navy },
    { char: "\u0103", color: colors.blue },
    { char: "≡", color: colors.navy },
  ],
};

export const earthCask: Sprite = {
  id: "earth_cask",
  name: "Cask",
  layers: [
    { char: "\u011d", color: colors.green },
    { char: "\u011e", color: colors.green },
    { char: "\u0103", color: colors.lime },
    { char: "≡", color: colors.green },
  ],
};

export const tumbleweed: Sprite = {
  id: "tumbleweed",
  name: "Bush",
  terminal: {
    layers: [{ char: "/", color: colors.maroon }],
    facing: {
      up: [{ char: "|", color: colors.maroon }],
      right: [{ char: "/", color: colors.maroon }],
      down: [{ char: "-", color: colors.maroon }],
      left: [{ char: "\\", color: colors.maroon }],
    },
  },
  layers: [
    { char: "\u0100", color: colors.black },
    { char: "\u0101", color: colors.black },
    { char: "\u0108", color: colors.olive },
    { char: "/", color: colors.olive },
  ],
  facing: {
    up: [
      { char: "\u0100", color: colors.black },
      { char: "\u0101", color: colors.black },
      { char: "\u0108", color: colors.olive },
      { char: "|", color: colors.olive },
      { char: "~", color: colors.black },
    ],
    right: [
      { char: "\u0100", color: colors.black },
      { char: "\u0101", color: colors.black },
      { char: "\u0108", color: colors.olive },
      { char: "/", color: colors.olive },
    ],
    down: [
      { char: "\u0100", color: colors.black },
      { char: "\u0101", color: colors.black },
      { char: "\u0108", color: colors.olive },
      { char: "-", color: colors.olive },
    ],
    left: [
      { char: "\u0100", color: colors.black },
      { char: "\u0101", color: colors.black },
      { char: "\u0108", color: colors.olive },
      { char: "\\", color: colors.olive },
    ],
  },
};

export const vineGrown: Sprite = {
  id: "vine_grown",
  name: "vine_grown",
  layers: [
    { char: "┼", color: colors.olive },
    { char: "·", color: colors.black },
  ],
  facing: {
    up: [
      { char: "┌", color: colors.olive },
      { char: "·", color: colors.black },
    ],
    right: [
      { char: "┐", color: colors.olive },
      { char: "·", color: colors.black },
    ],
    down: [
      { char: "┘", color: colors.olive },
      { char: "·", color: colors.black },
    ],
    left: [
      { char: "└", color: colors.olive },
      { char: "·", color: colors.black },
    ],
  },
};

export const vineHanging: Sprite = {
  id: "vine_hanging",
  name: "vine_hanging",
  layers: [
    { char: "│", color: colors.olive },
    { char: "|", color: colors.black },
    { char: "{", color: colors.olive },
    { char: "}", color: colors.olive },
  ],
  facing: {
    up: [
      { char: "│", color: colors.olive },
      { char: "|", color: colors.black },
      { char: "}", color: colors.olive },
      { char: "▄", color: colors.black },
      { char: "∙", color: colors.olive },
    ],
    right: [
      { char: "│", color: colors.olive },
      { char: "|", color: colors.black },
      { char: "}", color: colors.olive },
    ],
    down: [
      { char: "│", color: colors.olive },
      { char: "|", color: colors.black },
      { char: "{", color: colors.olive },
      { char: "▄", color: colors.black },
      { char: "∙", color: colors.olive },
    ],
    left: [
      { char: "│", color: colors.olive },
      { char: "|", color: colors.black },
      { char: "{", color: colors.olive },
    ],
  },
};

export const bamboo: Sprite = {
  id: "bamboo",
  name: "Bamboo",
  layers: [
    { char: "║", color: colors.green },
    { char: "░", color: colors.black },
  ],
};

export const portal: Sprite = {
  id: "portal",
  name: "Portal",
  layers: [{ char: "∩", color: colors.silver }],
};

export const portalBackdrop: Sprite = {
  id: "portal_backdrop",
  name: "",
  layers: [
    { char: "▒", color: colors.black },
    { char: "V", color: colors.black },
    { char: "°", color: colors.black },
  ],
};

export const portalVortex: Sprite = {
  id: "portal_vortex",
  name: "",
  layers: [
    { char: "±", color: colors.lime },
    { char: ":", color: colors.lime },
    { char: "\u011f", color: colors.red },
    { char: "/", color: colors.yellow },
    { char: "▒", color: colors.black },
    { char: "▒", color: colors.black },
    { char: "V", color: colors.black },
    { char: "°", color: colors.black },
  ],
};

export const portalEntered: Sprite = {
  id: "portal_entered",
  name: "",
  layers: [{ char: "▒", color: colors.black }],
};

export const egg: Sprite = {
  id: "egg",
  name: "Egg",
  terminal: { layers: [{ char: "•", color: colors.white }] },
  layers: [
    { char: "!", color: colors.white },
    { char: "0", color: colors.black },
    { char: "\u0106", color: colors.white },
    { char: "\u0108", color: colors.white },
  ],
};

export const eggCrack: Sprite = {
  id: "egg_crack",
  name: "Egg",
  layers: egg.layers,
  amounts: {
    single: [...egg.layers, { char: "·", color: colors.black }],
    double: [...egg.layers, { char: "+", color: colors.black }, { char: "÷", color: colors.white }],
    multiple: [...egg.layers, { char: "÷", color: colors.black }, { char: "·", color: colors.white }],
  },
};

export const spikes: Sprite = {
  id: "spikes",
  name: "Spikes",
  layers: [{ char: "-", color: colors.grey }],
  amounts: {
    single: [
      { char: "\u011c", color: colors.white },
      { char: "\u0106", color: colors.white },
      { char: "=", color: colors.black },
      { char: "-", color: colors.grey },
      { char: "\u0115", color: colors.black },
    ],
    double: [
      { char: "\u011c", color: colors.white },
      { char: "÷", color: colors.white },
      { char: "\u0106", color: colors.white },
      { char: "-", color: colors.grey },
      { char: "\u0115", color: colors.black },
    ],
    multiple: [
      { char: "\u0103", color: colors.red },
      { char: "-", color: colors.grey },
      { char: "\u0115", color: colors.black },
    ],
  },
};

export const boat: Sprite = {
  id: "boat",
  name: "Boat",
  layers: [
    { char: "\u0115", color: colors.maroon },
    { char: "─", color: colors.grey },
  ],
};

export const mapBoat: Sprite = {
  ...boat,
  id: "map_boat",
  layers: [{ char: "█", color: colors.navy }, ...boat.layers],
};

export const cart: Sprite = {
  id: "cart",
  name: "Cart",
  layers: [
    { char: "w", color: colors.grey },
    { char: "\u0115", color: colors.maroon },
    { char: "⌐", color: colors.grey },
    { char: "x", color: colors.grey },
    { char: "v", color: colors.grey },
  ],
};
