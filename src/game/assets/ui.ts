import { customSprite, namedSprite, parseSprite } from "./spriteIds";
import {
  Layer,
  Sprite,
  SpriteArtwork,
  SpriteLayers,
} from "../../engine/components/sprite";
import { brightColors, colors, recolor } from "./colors";
import {
  questPointer,
  enemyPointer,
  tombstonePointer,
  dialogStart,
  dialogEnd,
  shoutEnd,
  shoutStart,
  none,
  blocked,
  emptySlot,
  absorb,
  delay,
  drain,
  flux,
  fire,
  freeze,
  healHit,
  magicHit,
  meleeHit,
  trueHit,
  range,
  time,
} from "./sprites/particles";
import { clamp, lerp, normalize, padCenter, repeat } from "../math/std";
import {
  armor,
  bless,
  build,
  damp,
  farming,
  fishing,
  haste,
  heart,
  heartUp,
  level,
  logging,
  mana,
  manaUp,
  mining,
  power,
  resist,
  spike,
  thaw,
  vision,
  wisdom,
  xp,
} from "./sprites/items";
import { ItemStats } from "../../engine/components/item";
import { Countable, UnitStats } from "../../engine/components/stats";
import { Orientation } from "../../engine/components/orientable";

export const createCounter: (amount: number) => Sprite = (amount) =>
  customSprite({
    name: "counter_generic",
    layers: [{ char: amount.toString(), color: colors.red }],
  });

const terminalLayers = (
  sprite: SpriteArtwork,
  transform: (layers: Layer[]) => Layer[]
): Sprite["terminal"] => {
  const terminal = sprite.terminal || sprite;
  const map = (layers: Layer[]) =>
    sprite.terminal && layers.length === 0 ? [] : transform(layers);
  return {
    layers: map(terminal.layers),
    ...(terminal.facing && {
      facing: Object.fromEntries(
        Object.entries(terminal.facing).map(([key, layers]) => [
          key,
          map(layers!),
        ])
      ),
    }),
    ...(terminal.amounts && {
      amounts: Object.fromEntries(
        Object.entries(terminal.amounts).map(([key, layers]) => [
          key,
          map(layers!),
        ])
      ),
    }),
  };
};

export const addBackground = (
  sprites: Sprite[],
  background: string = colors.white,
  char = "█"
) =>
  sprites.map((sprite) =>
    customSprite({
      name: sprite.name,
      layers: [{ char, color: background }, ...sprite.layers],
      ...(sprite.terminal && {
        terminal: terminalLayers(sprite, (layers) => [
          { char, color: background },
          ...layers,
        ]),
      }),
    })
  );

export const addForeground = (
  sprites: Sprite[],
  foreground: string,
  char: string
) =>
  sprites.map((sprite) =>
    customSprite({
      name: sprite.name,
      layers: [...sprite.layers, { char, color: foreground }],
      ...(sprite.terminal && {
        terminal: terminalLayers(sprite, (layers) => [
          ...layers,
          { char, color: foreground },
        ]),
      }),
    })
  );

export const strikethrough = (
  sprites: Sprite[],
  color: string = colors.silver
) =>
  sprites.map((sprite) =>
    customSprite({
      name: sprite.name,
      layers: [...sprite.layers, { char: "─", color }],
      terminal: terminalLayers(sprite, (layers) => layers),
    })
  );

export const underline = (
  sprites: Sprite[],
  color: string = colors.silver,
  onTop = false
) =>
  sprites.map((sprite) =>
    customSprite({
      name: sprite.name,
      layers: onTop
        ? [...sprite.layers, { char: "_", color }]
        : [{ char: "_", color }, ...sprite.layers],
      terminal: terminalLayers(sprite, (layers) => layers),
    })
  );

const selectionLayers = (layers: Layer[], color: string): Layer[] => {
  const dark = [
    colors.black,
    colors.maroon,
    colors.green,
    colors.olive,
    colors.navy,
    colors.blue,
    colors.purple,
    colors.teal,
  ];
  return [
    { char: "█", color },
    ...layers
      .filter((layer) => !"█▀▄▌▐".includes(layer.char))
      .map((layer) => ({
        ...layer,
        color: dark.includes(color) ? colors.white : colors.black,
      })),
  ];
};

export const dotted = (sprites: Sprite[], color: string = colors.silver) =>
  underline(addBackground(sprites, colors.black, "▓"), color).map(
    (sprite, index) =>
      customSprite({
        ...sprite,
        terminal: terminalLayers(sprites[index], (layers) =>
          selectionLayers(layers, color)
        ),
      })
  );

export const shaded = (
  sprites: Sprite[],
  color: string = colors.silver,
  char = "░",
  background: string = colors.black
) =>
  sprites.map((sprite) =>
    customSprite({
      name: sprite.name,
      layers: [
        { char, color },
        { char: "▀", color: background },
        ...sprite.layers,
      ],
      terminal: terminalLayers(sprite, (layers) =>
        selectionLayers(layers, color)
      ),
    })
  );

export const createText: (
  text?: string,
  color?: string,
  background?: string
) => Sprite[] = (text = "", color = colors.white, background) => {
  const sprites = text.split("").map((char) =>
    customSprite({
      name: "text_generic",
      layers: [{ char, color }],
    })
  );

  if (background) return addBackground(sprites, background);

  return sprites;
};

export const spriteLine = (...parts: (string | Sprite | Sprite[])[]) =>
  parts.flatMap((part) =>
    typeof part === "string"
      ? createText(part, colors.silver)
      : Array.isArray(part)
      ? part
      : [part]
  );

export const spriteLabel = (sprite: Sprite, text: string, color = colors.grey) => [
  sprite,
  ...createText(text, color),
];

export const createTab = (
  title: string,
  width: number,
  selected: boolean,
  instant = false
) =>
  addBackground(
    addBackground(
      createText(
        padCenter(title.startsWith("/") ? title : title.toUpperCase(), width),
        selected ? colors.black : instant ? colors.yellow : colors.white
      ),
      selected
        ? instant
          ? colors.yellow
          : colors.white
        : instant
        ? colors.olive
        : colors.grey,
      selected ? undefined : "▄"
    ),
    colors.black
  );

export const createDialog = (...content: (string | Sprite[])[]) => [
  dialogStart,
  ...content
    .map((textOrSprite) =>
      typeof textOrSprite === "string"
        ? createText(textOrSprite, colors.black, colors.white)
        : textOrSprite
    )
    .flat(),
  dialogEnd,
];

export const createAggro = (text: string) => createText(text, colors.red);

export const createShout = (text: string) => [
  shoutStart,
  ...createText(text, colors.black, colors.red),
  shoutEnd,
];

export const buttonPalettes: Record<
  string,
  { background: string; text: string; shadow: string; contrast?: string }
> = {
  white: {
    background: colors.white,
    text: colors.black,
    shadow: colors.grey,
  },
  silver: {
    background: colors.white,
    contrast: colors.silver,
    text: colors.black,
    shadow: colors.grey,
  },
  lime: { background: colors.lime, text: colors.black, shadow: colors.green },
  red: { background: colors.red, text: colors.black, shadow: colors.maroon },
  maroon: {
    background: colors.maroon,
    text: colors.black,
    shadow: colors.maroon,
  },
  yellow: {
    background: colors.yellow,
    text: colors.black,
    shadow: colors.olive,
  },
  blue: { background: colors.blue, text: colors.black, shadow: colors.navy },
  fuchsia: {
    background: colors.fuchsia,
    text: colors.black,
    shadow: colors.purple,
  },
  aqua: {
    background: colors.aqua,
    text: colors.black,
    shadow: colors.teal,
  },
} as const;

export type Palette = keyof typeof buttonPalettes;

export const getPressedKeyEdge = (
  sprite: Sprite,
  color: string,
  side: "left" | "right",
  socket = false
): Sprite => {
  const otherHalf = side === "left" ? "▐" : "▌";
  const otherColor =
    sprite.layers
      .filter((layer) => layer.char === "█" || layer.char === otherHalf)
      .slice(-1)[0]?.color || colors.black;
  return customSprite({
    name: `${sprite.name}_pressed_${side}`,
    layers: [
      { char: "█", color },
      ...(!socket ? [{ char: "▀", color: colors.grey }] : []),
      { char: otherHalf, color: otherColor },
      ...sprite.layers.filter(
        (layer) =>
          ["│", "║"].includes(layer.char) ||
          (["▌", "▐"].includes(layer.char) && layer.color === colors.black)
      ),
      ...(socket ? [{ char: "▄", color: colors.black }] : []),
    ],
  });
};

export const getButton = (palette: Palette): Sprite =>
  customSprite({
    name: "button_empty",
    layers: [{ char: "█", color: buttonPalettes[palette].background }],
  });

export const getButtonDisabled = (palette: Palette): Sprite =>
  customSprite({
    name: "button_disabled",
    layers: [
      {
        char: "█",
        color:
          buttonPalettes[palette].contrast || buttonPalettes[palette].shadow,
      },
      { char: "░", color: colors.black },
    ],
  });

export const getButtonPressed = (palette: Palette): Sprite =>
  customSprite({
    name: "button_pressed",
    layers: [{ char: "█", color: buttonPalettes[palette].shadow }],
  });

export const getButtonLeft = (
  palette: Palette,
  disabled: boolean,
  highlight: boolean,
  pressed: boolean
): Sprite =>
  customSprite({
    name: "button_left",
    layers: [
      {
        char: "▐",
        color: disabled
          ? buttonPalettes[palette].contrast || buttonPalettes[palette].shadow
          : pressed
          ? buttonPalettes[palette].shadow
          : buttonPalettes[palette].background,
      },
      {
        char: "│",
        color:
          highlight && !disabled
            ? buttonPalettes[palette].contrast ||
              buttonPalettes[palette].background
            : pressed
            ? buttonPalettes[palette].background
            : (disabled && buttonPalettes[palette].contrast) ||
              buttonPalettes[palette].shadow,
      },
      ...(disabled ? [{ char: "░", color: colors.black }] : []),
    ],
  });

export const getButtonLeftUp = (palette: Palette): Sprite =>
  customSprite({
    name: "button_left_up",
    layers: [
      { char: "▄", color: buttonPalettes[palette].background },
      { char: "░", color: colors.black },
      { char: "▌", color: buttonPalettes[palette].text },
      { char: "┌", color: buttonPalettes[palette].shadow },
    ],
  });

export const getButtonUp = (palette: Palette): Sprite =>
  customSprite({
    name: "button_up",
    layers: [
      { char: "▄", color: buttonPalettes[palette].background },
      { char: "░", color: colors.black },
      { char: "─", color: buttonPalettes[palette].shadow },
    ],
  });

export const getButtonUpRight = (palette: Palette): Sprite =>
  customSprite({
    name: "button_up_right",
    layers: [
      { char: "▄", color: buttonPalettes[palette].background },
      { char: "░", color: colors.black },
      { char: "▐", color: buttonPalettes[palette].text },
      { char: "┐", color: buttonPalettes[palette].shadow },
    ],
  });

export const getButtonRight = (
  palette: Palette,
  disabled: boolean,
  highlight: boolean,
  pressed: boolean
): Sprite =>
  customSprite({
    name: "button_right",
    layers: [
      {
        char: "▌",
        color: disabled
          ? buttonPalettes[palette].contrast || buttonPalettes[palette].shadow
          : pressed
          ? buttonPalettes[palette].shadow
          : buttonPalettes[palette].background,
      },
      {
        char: "│",
        color:
          highlight && !disabled
            ? buttonPalettes[palette].contrast ||
              buttonPalettes[palette].background
            : pressed
            ? buttonPalettes[palette].background
            : (disabled && buttonPalettes[palette].contrast) ||
              buttonPalettes[palette].shadow,
      },
      ...(disabled ? [{ char: "░", color: colors.black }] : []),
    ],
  });

export const getButtonRightDown = (palette: Palette): Sprite =>
  customSprite({
    name: "button_right_down",
    layers: [
      { char: "▀", color: buttonPalettes[palette].background },
      { char: "░", color: colors.black },
      { char: "▐", color: buttonPalettes[palette].text },
      { char: "┘", color: buttonPalettes[palette].shadow },
    ],
  });

export const getButtonDown = (palette: Palette): Sprite =>
  customSprite({
    name: "button_down",
    layers: [
      { char: "▀", color: buttonPalettes[palette].background },
      { char: "░", color: colors.black },
      { char: "─", color: buttonPalettes[palette].shadow },
    ],
  });

export const getButtonDownLeft = (palette: Palette): Sprite =>
  customSprite({
    name: "button_down_left",
    layers: [
      { char: "▀", color: buttonPalettes[palette].background },
      { char: "░", color: colors.black },
      { char: "▌", color: buttonPalettes[palette].text },
      { char: "└", color: buttonPalettes[palette].shadow },
    ],
  });

export const getButtonSeparator = (
  paletteLeft: Palette = "white",
  disabledLeft: boolean,
  highlightLeft: boolean,
  pressedLeft: boolean,
  paletteRight: Palette = "white",
  disabledRight: boolean,
  highlightRight: boolean,
  pressedRight: boolean
): Sprite =>
  customSprite({
    name: "button_separator",
    layers:
      !disabledLeft && !disabledRight
        ? [
            {
              char: "▐",
              color:
                buttonPalettes[paletteRight][
                  highlightRight || pressedRight ? "background" : "shadow"
                ],
            },
            {
              char: "▌",
              color:
                buttonPalettes[paletteLeft][
                  highlightLeft || pressedLeft ? "background" : "shadow"
                ],
            },
            { char: "║", color: colors.black },
            { char: "│", color: colors.black },
          ]
        : disabledLeft && !disabledRight
        ? [
            {
              char: "▓",
              color:
                buttonPalettes[paletteLeft].contrast ||
                buttonPalettes[paletteLeft].shadow,
            },
            {
              char: "▐",
              color:
                buttonPalettes[paletteRight][
                  highlightRight || pressedRight ? "background" : "shadow"
                ],
            },
            { char: "║", color: colors.black },
            { char: "│", color: colors.black },
          ]
        : !disabledLeft && disabledRight
        ? [
            {
              char: "▐",
              color:
                buttonPalettes[paletteRight].contrast ||
                buttonPalettes[paletteRight].shadow,
            },
            { char: "░", color: colors.black },
            {
              char: "▌",
              color:
                buttonPalettes[paletteLeft][
                  highlightLeft || pressedLeft ? "background" : "shadow"
                ],
            },
            { char: "║", color: colors.black },
            { char: "│", color: colors.black },
          ]
        : [
            {
              char: "▐",
              color:
                buttonPalettes[paletteRight].contrast ||
                buttonPalettes[paletteRight].shadow,
            },
            {
              char: "▌",
              color:
                buttonPalettes[paletteLeft].contrast ||
                buttonPalettes[paletteLeft].shadow,
            },
            { char: "░", color: colors.black },
            { char: "║", color: colors.black },
            { char: "│", color: colors.black },
          ],
  });

export const createButton: (
  text: string,
  width: number,
  disabled?: boolean,
  pressed?: boolean,
  highlight?: boolean,
  palette?: Palette
) => Sprite[] = (
  text,
  width,
  disabled = false,
  pressed = false,
  highlight,
  palette = "white"
) => {
  const { text: textColor } = buttonPalettes[palette];
  const sprites = createText(text, textColor);
  return createSpriteButton(
    sprites,
    width,
    disabled,
    pressed,
    highlight,
    palette
  );
};

export const createSpriteButton: (
  sprites: Sprite[],
  width: number,
  disabled?: boolean,
  pressed?: boolean,
  highlight?: boolean,
  palette?: Palette
) => Sprite[] = (
  sprites,
  width,
  disabled = false,
  pressed = false,
  highlight = false,
  palette = "white"
) => {
  const paddingLeft = Math.max(0, Math.floor((width - sprites.length - 2) / 2));
  const paddingRight = Math.max(0, Math.ceil((width - sprites.length - 2) / 2));

  const button = disabled
    ? getButtonDisabled(palette)
    : pressed
    ? getButtonPressed(palette)
    : getButton(palette);

  return [
    getButtonLeft(palette, disabled, highlight, pressed),
    ...repeat(button, paddingLeft),
    ...sprites.map((sprite) =>
      customSprite({
        name: "button_generic",
        layers: [...button.layers, ...sprite.layers],
        ...(sprite.terminal && {
          terminal: terminalLayers(sprite, (layers) => [
            ...(disabled ? [{ char: "█", color: colors.grey }] : button.layers),
            ...layers.map((layer) =>
              sprite.name === "text_generic" &&
              sprite.layers[0]?.char === "_" &&
              sprite.layers[0].color === colors.black &&
              layer.color === colors.black &&
              /^[A-Za-z0-9]$/.test(layer.char)
                ? { ...layer, color: disabled ? colors.olive : colors.grey }
                : layer
            ),
          ]),
        }),
      })
    ),
    ...repeat(button, paddingRight),
    getButtonRight(palette, disabled, highlight, pressed),
  ];
};

export const recolorLayers = (
  layers: Layer[],
  colorOrMap: string | Record<string, string>
): Layer[] =>
  layers.map((layer) => ({
    ...layer,
    color: recolor(layer.color, colorOrMap),
  }));

export const recolorSprite = (
  sprite: SpriteArtwork,
  colorOrMap: string | Record<string, string>,
  id?: string
): Sprite => {
  const layers = recolorLayers(sprite.layers, colorOrMap);
  const recolored = { ...sprite, layers };

  if (sprite.facing) {
    recolored.facing = {};
    if (sprite.facing.up)
      recolored.facing.up = recolorLayers(sprite.facing.up, colorOrMap);
    if (sprite.facing.right)
      recolored.facing.right = recolorLayers(sprite.facing.right, colorOrMap);
    if (sprite.facing.down)
      recolored.facing.down = recolorLayers(sprite.facing.down, colorOrMap);
    if (sprite.facing.left)
      recolored.facing.left = recolorLayers(sprite.facing.left, colorOrMap);
  }

  if (sprite.amounts) {
    recolored.amounts = {};
    if (sprite.amounts.single)
      recolored.amounts.single = recolorLayers(
        sprite.amounts.single,
        colorOrMap
      );
    if (sprite.amounts.double)
      recolored.amounts.double = recolorLayers(
        sprite.amounts.double,
        colorOrMap
      );
    if (sprite.amounts.multiple)
      recolored.amounts.multiple = recolorLayers(
        sprite.amounts.multiple,
        colorOrMap
      );
  }

  if (sprite.terminal) {
    recolored.terminal = terminalLayers(sprite, (layers) =>
      recolorLayers(layers, colorOrMap)
    );
  }
  return id ? namedSprite(id, recolored) : customSprite(recolored);
};

export const colorizeSprite = (
  sprite: Sprite,
  background: string,
  foreground: string
) => {
  const constrastSprite = recolorSprite(sprite, {
    [colors.maroon]: background,
    [colors.green]: background,
    [colors.olive]: background,
    [colors.navy]: background,
    [colors.purple]: background,
    [colors.teal]: background,
    [colors.silver]: background,
    [colors.grey]: foreground,
    [colors.red]: foreground,
    [colors.lime]: foreground,
    [colors.yellow]: foreground,
    [colors.blue]: foreground,
    [colors.fuchsia]: foreground,
    [colors.aqua]: foreground,
    [colors.white]: foreground,
  });

  // if no foreground is visible, override colors again
  if (!constrastSprite.layers.some((layer) => layer.color === foreground)) {
    return recolorSprite(constrastSprite, foreground);
  }

  return constrastSprite;
};

export const blockedInactive = namedSprite(
  "blocked_inactive",
  recolorSprite(blocked, colors.grey)
);

export const mergeLayers = (
  layerSets: (Sprite["layers"] | undefined)[]
): Sprite["layers"] | undefined =>
  layerSets.reduce(
    (merged, layers) => (layers ? (merged || []).concat(layers) : merged),
    undefined
  );

const mergeViews = (sprites: SpriteLayers[]): SpriteLayers => ({
  layers: mergeLayers(sprites.map((sprite) => sprite.layers)) || [],
  // Merged units receive a starting facing even when all directions use the base layers.
  facing: sprites.some((sprite) => sprite.facing)
    ? {
        up: mergeLayers(
          sprites.map((sprite) => sprite.facing?.up || sprite.layers)
        ),
        right: mergeLayers(
          sprites.map((sprite) => sprite.facing?.right || sprite.layers)
        ),
        down: mergeLayers(
          sprites.map((sprite) => sprite.facing?.down || sprite.layers)
        ),
        left: mergeLayers(
          sprites.map((sprite) => sprite.facing?.left || sprite.layers)
        ),
      }
    : {},
  amounts: sprites.some((sprite) => sprite.amounts)
    ? {
        single: mergeLayers(
          sprites.map((sprite) => sprite.amounts?.single || sprite.layers)
        ),
        double: mergeLayers(
          sprites.map((sprite) => sprite.amounts?.double || sprite.layers)
        ),
        multiple: mergeLayers(
          sprites.map((sprite) => sprite.amounts?.multiple || sprite.layers)
        ),
      }
    : {},
});

export const mergeSprites = (...sprites: Sprite[]): Sprite =>
  customSprite({
    ...mergeViews(sprites),
    name: sprites.filter((sprite) => sprite.name).pop()?.name || "",
    ...(sprites.some((sprite) => sprite.terminal) && {
      terminal: mergeViews(sprites.map((sprite) => sprite.terminal || sprite)),
    }),
  });

export const nonCountable = (sprite: Sprite) =>
  customSprite({
    name: sprite.name,
    layers: sprite.layers,
    ...(sprite.terminal && { terminal: { layers: sprite.terminal.layers } }),
  });

export const minCountable = (sprite: Sprite) =>
  customSprite({
    name: sprite.name,
    layers: sprite.amounts?.single || sprite.layers,
    ...(sprite.terminal && {
      terminal: {
        layers: sprite.terminal.amounts?.single || sprite.terminal.layers,
      },
    }),
  });

export const maxCountable = (sprite: Sprite) =>
  customSprite({
    name: sprite.name,
    layers: sprite.amounts?.multiple || sprite.layers,
    ...(sprite.terminal && {
      terminal: {
        layers: sprite.terminal.amounts?.multiple || sprite.terminal.layers,
      },
    }),
  });

export const createCountable = (
  stats: Partial<Stats>,
  stat: keyof Stats,
  display:
    | "text"
    | "countable"
    | "max"
    | "cap"
    | "display"
    | "progression" = "text",
  percentage?: boolean
) => {
  const displayedStat = display === "progression" ? getMaxCounter(stat) : stat;
  if (!displayedStat || !(displayedStat in stats)) return [];

  // const counter = stat as keyof Countable;
  const value = Math.ceil(stats[displayedStat] || 0);
  const stringified = percentage ? `${value}%` : value.toString();
  const color = statConfig[stat].color;

  const maxCounter = getMaxCounter(stat) || stat;
  const capCounter = getMaxCounter(maxCounter) || maxCounter;

  if (display === "cap") {
    return createText(stringified.padEnd(2, " "), color);
  } else if (display === "text") {
    return [...createText(stringified, color), getStatSprite(stat)];
  } else if (display === "display") {
    return [
      ...createText(stringified, color),
      getStatSprite(stat),
      ...createText(statConfig[stat].sprite.name, color),
    ];
  } else if (display === "progression") {
    return [
      ...createText((stats[maxCounter] || 0).toString(), color),
      getStatSprite(stat),
      ...createText(statConfig[stat].sprite.name, color),
    ];
  }

  return [
    ...createText(stringified.padStart(2, " "), color),
    getStatSprite(
      display === "max" &&
        maxCounter !== capCounter &&
        stats[maxCounter] === stats[capCounter]
        ? maxCounter
        : stat,
      display === "countable" ? "display" : undefined
    ),
  ];
};

export const getMaxCounter = (stat: keyof Stats) =>
  statConfig[stat] && statConfig[stat]?.max;

export const getStatColor = (stat: keyof Stats) => statConfig[stat].color;

export const getStatSprite = (
  stat: keyof Stats,
  variant?: "max" | "drop" | "resource" | "display"
) =>
  (variant === "max" && statConfig[getMaxCounter(stat) || stat]?.sprite) ||
  (variant === "drop" && statConfig[stat].drop) ||
  (variant === "resource" && statConfig[stat].resource) ||
  (variant === "display" && statConfig[stat].display) ||
  statConfig[stat].sprite;

export const progressResolution = 2;

export const createProgress = (
  stats: Partial<Stats>,
  stat: keyof Stats,
  width: number,
  depletable = true,
  content?: Sprite[],
  maximum?: number,
  background?: string
) => {
  const config = statConfig[stat];
  const statBackground = config.background || background || colors.grey;
  const statMaximum = maximum ?? (config.max && stats[config.max]) ?? 99;
  const value = Math.min(stats[stat] ?? 0, statMaximum);
  const display =
    depletable || value === 0 || value >= 1 ? Math.floor(value) : 1;
  const progress = clamp(lerp(0, width, value / (statMaximum || 1)), 0, width);
  const full = Math.floor(progress);
  const partial = normalize(progress, 1);
  const segment = Math.floor(partial * progressResolution);

  const text = padCenter(
    isFinite(statMaximum)
      ? ` ${display.toString().padStart(2, " ")}/${statMaximum
          .toString()
          .padEnd(2, " ")}`
      : ` ${display}`,
    width - 3
  );
  const sprites = content || [
    ...createText(text, config.color),
    ...repeat(none, width - text.length - stat.length - 1),
    config.sprite,
    ...createText(stat.toUpperCase(), config.color),
  ];

  return [
    ...createText("█".repeat(full), statBackground),
    ...(full < width
      ? [
          customSprite({
            name: "progress",
            layers: [[], [{ char: "▌", color: statBackground }]][
              full === 0 && partial > 0 && !depletable ? 1 : segment
            ],
          }),
        ]
      : []),
    ...repeat(none, width - full - 1),
  ].map((sprite, index) =>
    customSprite({
      ...sprite,
      layers: [
        { char: "░", color: statBackground },
        ...sprite.layers,
        { char: "▀", color: colors.black },
        ...(sprites[index]?.layers || []),
      ],
      terminal: {
        layers: [
          {
            char: index < Math.ceil(progress) ? "█" : "░",
            color: statBackground,
          },
          ...(sprites[index]?.terminal?.layers || sprites[index]?.layers || []),
        ],
      },
    })
  );
};

export { colorToCode, parseSprite } from "./spriteIds";

export const parseSprites = (line: string) =>
  line.split(" ").map((definition) => parseSprite(definition));

export const stretch = (left: Sprite[], right: Sprite[], width: number) =>
  [
    ...left,
    ...repeat(none, width - left.length - right.length),
    ...right,
  ].slice(0, width);

// World shadows must not inherit the gear slot's Terminal background.
export const slotShadow: Sprite = namedSprite("slot_shadow", {
  name: emptySlot.name,
  layers: recolorLayers(emptySlot.layers, colors.black),
});
export const discovery = namedSprite(
  "discovery",
  createText("°", colors.lime)[0]
);
export const quest = namedSprite("quest", createText("?", colors.lime)[0]);
export const ongoing = namedSprite(
  "ongoing",
  createText("?", colors.silver)[0]
);
export const info = namedSprite("info", createText("i", colors.lime)[0]);
export const shop = namedSprite("shop", createText("$", colors.lime)[0]);
export const craft = namedSprite("craft", createText("¢", colors.lime)[0]);
export const forge = namedSprite("forge", createText("ƒ", colors.lime)[0]);
export const brew = namedSprite("brew", createText("Σ", colors.lime)[0]);
export const class_ = namedSprite("class", createText("\u010b")[0]);
export const foodHeart = recolorSprite(heart, colors.lime, "food_heart");
export const growthAlert = namedSprite("growth_alert", createAggro("!")[0]);
export const rage = namedSprite("rage", createAggro("\u0112")[0]);
export const rage2: Sprite = namedSprite("rage2", {
  ...mergeSprites(
    recolorSprite(emptySlot, colors.red),
    parseSprite("\x00\u0112")
  ),
  terminal: {
    layers: [
      { char: "█", color: colors.red },
      { char: "\u0112", color: colors.black },
    ],
  },
});
export const sleep1 = namedSprite("sleep1", createText("z", colors.white)[0]);
export const sleep2 = namedSprite("sleep2", createText("Z", colors.white)[0]);
export const whistle1 = namedSprite(
  "whistle1",
  createText("\u010c", colors.white)[0]
);
export const whistle2 = namedSprite(
  "whistle2",
  createText("\u010d", colors.white)[0]
);
export const confused = namedSprite(
  "confused",
  createText("?", colors.white)[0]
);

export const getBlockedSlot = (shadow: Sprite) =>
  mergeSprites(
    emptySlot,
    createText("\u0100", colors.red)[0],
    createText("■", colors.grey)[0],
    shadow,
    createText("/", colors.red)[0]
  );

export const addPower = namedSprite(
  "add_power",
  recolorSprite(power, {
    [colors.lime]: colors.fuchsia,
    [colors.green]: colors.purple,
  })
);

export const addWisdom = namedSprite(
  "add_wisdom",
  recolorSprite(wisdom, {
    [colors.lime]: colors.fuchsia,
    [colors.green]: colors.purple,
  })
);

export const addArmor = namedSprite(
  "add_armor",
  recolorSprite(armor, {
    [colors.lime]: colors.fuchsia,
    [colors.green]: colors.purple,
  })
);

export const addResist = namedSprite(
  "add_resist",
  recolorSprite(resist, {
    [colors.lime]: colors.fuchsia,
    [colors.green]: colors.purple,
  })
);

export const addHaste = namedSprite(
  "add_haste",
  recolorSprite(haste, {
    [colors.lime]: colors.fuchsia,
    [colors.green]: colors.purple,
  })
);

export const brightenSprites = (sprites: Sprite[]) =>
  sprites.map((sprite) => recolorSprite(sprite, brightColors));

export type Stats = UnitStats & ItemStats;

export const statConfig: Record<
  keyof Stats,
  {
    color: string;
    background?: string;
    sprite: Sprite;
    drop?: Sprite;
    max?: keyof Countable;
    resource?: Sprite;
    display?: Sprite;
  }
> = {
  hp: {
    color: colors.red,
    background: colors.maroon,
    sprite: heart,
    max: "maxHp",
  },
  maxHp: { color: colors.red, sprite: heartUp, max: "maxHpCap" },
  maxHpCap: { color: colors.maroon, sprite: heartUp },
  mp: {
    color: colors.blue,
    background: colors.navy,
    sprite: mana,
    max: "maxMp",
  },
  maxMp: { color: colors.blue, sprite: manaUp, max: "maxMpCap" },
  maxMpCap: { color: colors.navy, sprite: manaUp },
  xp: {
    color: colors.lime,
    background: colors.green,
    sprite: xp,
    display: nonCountable(xp),
    drop: xp,
    resource: xp,
    max: "maxXp",
  },
  maxXp: { color: colors.green, sprite: nonCountable(xp), max: "maxXpCap" },
  maxXpCap: { color: colors.green, sprite: nonCountable(xp) },
  level: {
    color: colors.lime,
    sprite: level,
  },
  power: {
    color: colors.aqua,
    sprite: power,
  },
  addPower: {
    color: colors.purple,
    sprite: addPower,
  },
  wisdom: {
    color: colors.fuchsia,
    sprite: wisdom,
  },
  bless: { color: colors.silver, sprite: bless },
  addWisdom: {
    color: colors.purple,
    sprite: addWisdom,
  },
  armor: {
    color: colors.teal,
    sprite: armor,
  },
  addArmor: {
    color: colors.purple,
    sprite: addArmor,
  },
  resist: {
    color: colors.purple,
    sprite: resist,
  },
  addResist: {
    color: colors.purple,
    sprite: addResist,
  },
  haste: {
    color: colors.green,
    sprite: haste,
  },
  addHaste: {
    color: colors.purple,
    sprite: addHaste,
  },
  vision: {
    color: colors.grey,
    sprite: vision,
  },
  damp: {
    color: colors.olive,
    sprite: damp,
  },
  thaw: {
    color: colors.navy,
    sprite: thaw,
  },
  spike: {
    color: colors.maroon,
    sprite: spike,
  },
  melee: {
    color: colors.red,
    sprite: minCountable(meleeHit),
  },
  magic: {
    color: colors.fuchsia,
    sprite: minCountable(magicHit),
  },
  true: { color: colors.white, sprite: minCountable(trueHit) },
  burn: {
    color: colors.yellow,
    sprite: maxCountable(fire),
  },
  freeze: {
    color: colors.aqua,
    sprite: maxCountable(freeze),
  },
  heal: {
    color: colors.lime,
    sprite: healHit,
  },
  drain: {
    color: colors.purple,
    sprite: drain,
  },
  flux: { color: colors.teal, sprite: flux },
  absorb: {
    color: colors.olive,
    sprite: absorb,
  },
  delay: {
    color: colors.olive,
    sprite: delay,
  },
  duration: {
    color: colors.purple,
    sprite: time,
  },
  range: {
    color: colors.olive,
    sprite: range,
  },
  knock: {
    color: colors.black,
    sprite: none,
  },
  retrigger: {
    color: colors.olive,
    sprite: delay,
  },
  reproc: {
    color: colors.black,
    sprite: none,
  },
  fishing: {
    color: colors.green,
    sprite: fishing,
  },
  mining: {
    color: colors.green,
    sprite: mining,
  },
  logging: {
    color: colors.green,
    sprite: logging,
  },
  farming: {
    color: colors.green,
    sprite: farming,
  },
  build: {
    color: colors.green,
    sprite: build,
  },
};

export const focusPointers = {
  quest: questPointer,
  enemy: enemyPointer,
  tombstone: tombstonePointer,
};

export const getOrientedSprite = (sprite: Sprite, orientation: Orientation) =>
  customSprite({
    ...sprite,
    layers: getFacingLayers(sprite, orientation),
    ...(sprite.terminal && {
      terminal: {
        ...sprite.terminal,
        layers: getFacingLayers(sprite.terminal, orientation),
      },
    }),
  });

export const getFacingLayers = (
  sprite: SpriteLayers,
  facing?: Orientation,
  amount?: number
) => {
  let layers;
  if (facing && sprite.facing?.[facing]) layers = sprite.facing[facing];

  if (amount && sprite.amounts && amount > 0) {
    if (amount === 1) layers = sprite.amounts.single;
    else if (amount === 2) layers = sprite.amounts.double;
    else layers = sprite.amounts.multiple;
  }

  return layers || sprite.layers;
};

export const plot: Sprite = namedSprite(
  "plot",
  mergeSprites(
    slotShadow,
    customSprite({
      name: "Plot",
      layers: [
        { char: "\u0100", color: colors.grey },
        { char: "X", color: colors.maroon },
        { char: "\u0117", color: colors.black },
        { char: "\u0118", color: colors.black },
        { char: "=", color: colors.black },
        { char: "\u010e", color: colors.black },
      ],
    })
  )
);
