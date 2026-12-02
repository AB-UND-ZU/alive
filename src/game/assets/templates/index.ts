import {
  Element,
  elements,
  Material,
  materials,
} from "../../../engine/components/item";
import { Sprite, SpriteArtwork } from "../../../engine/components/sprite";
import { colors } from "../colors";
import { missing } from "../sprites";
import { recolorSprite } from "../ui";

export const colorPalettes: Record<
  Material | Element,
  { primary: string; secondary: string }
> = {
  wood: { primary: colors.maroon, secondary: colors.grey },
  iron: { primary: colors.grey, secondary: colors.silver },
  gold: { primary: colors.yellow, secondary: colors.olive },
  diamond: { primary: colors.aqua, secondary: colors.teal },
  ruby: { primary: colors.fuchsia, secondary: colors.purple },

  air: { primary: colors.white, secondary: colors.silver },
  fire: { primary: colors.red, secondary: colors.maroon },
  water: { primary: colors.blue, secondary: colors.navy },
  earth: { primary: colors.lime, secondary: colors.green },
};

export const getElementColor = (element: Element, material?: Material) =>
  material === "gold" && element === "air"
    ? colors.silver
    : colorPalettes[element].primary;

export const TEMPLATE_COLORS = {
  transparent: "TRANSPARENT",
  materialPrimary: "MATERIAL_PRIMARY",
  materialSecondary: "MATERIAL_SECONDARY",
  elementPrimary: "ELEMENT_PRIMARY",
  elementSecondary: "ELEMENT_SECONDARY",
};

export type SpriteTemplate = Record<
  Material | "default",
  Record<Element | "default", Sprite>
>;
export type PartialSpriteTemplate = Partial<
  Record<Material | "default", Partial<Record<Element | "default", Sprite>>>
>;

export const createTemplate = (
  id: string,
  {
    sprite,
    elementSprite,
    materialElementSprite,
    elementSecondary,
    invertWoodIron,
  }: {
    sprite: SpriteArtwork;
    elementSprite?: SpriteArtwork;
    materialElementSprite?: SpriteArtwork;
    elementSecondary?: Partial<Record<Element, string>>;
    invertWoodIron?: boolean;
  }
) => {
  const sprites: SpriteTemplate = {} as any;

  // material sprites
  materials.forEach((material) => {
    const materialPalette = colorPalettes[material];
    const shouldInvert = invertWoodIron && ["wood", "iron"].includes(material);
    const materialPrimary = shouldInvert
      ? materialPalette.secondary
      : materialPalette.primary;
    const materialSecondary = shouldInvert
      ? materialPalette.primary
      : materialPalette.secondary;
    sprites[material] = {
      default: recolorSprite(
        sprite,
        {
          [TEMPLATE_COLORS.transparent]: colors.black,
          [TEMPLATE_COLORS.materialPrimary]: materialPrimary,
          [TEMPLATE_COLORS.materialSecondary]: materialSecondary,
          [TEMPLATE_COLORS.elementPrimary]: colors.black,
          [TEMPLATE_COLORS.elementSecondary]: colors.black,
        },
        `${id}_${material}_default`
      ),
    } as any;
  });

  // pure element sprites, reusing material templates as element
  sprites.default = { default: missing } as any;
  elements.forEach((element) => {
    const elementPalette = colorPalettes[element];
    sprites.default[element] = recolorSprite(
      elementSprite || sprite,
      {
        [TEMPLATE_COLORS.transparent]: colors.black,
        [TEMPLATE_COLORS.materialPrimary]: elementSprite
          ? colors.black
          : elementPalette.primary,
        [TEMPLATE_COLORS.materialSecondary]: elementSprite
          ? colors.black
          : elementPalette.secondary,
        [TEMPLATE_COLORS.elementPrimary]: elementSprite
          ? elementPalette.primary
          : colors.black,
        [TEMPLATE_COLORS.elementSecondary]: elementSprite
          ? elementSecondary?.[element] ?? elementPalette.secondary
          : colors.black,
      },
      `${id}_${element}`
    );
  });

  // material and element sprites
  materials.forEach((material) => {
    const materialPalette = colorPalettes[material];
    elements.forEach((element) => {
      const elementPalette = colorPalettes[element];

      const elementPrimary = getElementColor(element, material);

      // invert wood and iron for contrast with player
      const shouldInvert =
        invertWoodIron && ["wood", "iron"].includes(material);
      const materialPrimary = shouldInvert
        ? materialPalette.secondary
        : materialPalette.primary;
      const materialSecondary = shouldInvert
        ? materialPalette.primary
        : materialPalette.secondary;

      sprites[material][element] = recolorSprite(
        materialElementSprite || sprite,
        {
          [TEMPLATE_COLORS.transparent]: colors.black,
          [TEMPLATE_COLORS.materialPrimary]: materialPrimary,
          [TEMPLATE_COLORS.materialSecondary]: materialSecondary,
          [TEMPLATE_COLORS.elementPrimary]: elementPrimary,
          [TEMPLATE_COLORS.elementSecondary]: elementPalette.secondary,
        },
        `${id}_${material}_${element}`
      );
    });
  });

  return sprites;
};
