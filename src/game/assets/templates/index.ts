import {
  Element,
  elements,
  Material,
  materials,
} from "../../../engine/components/item";
import { Layer, Sprite, SpriteArtwork } from "../../../engine/components/sprite";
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

export function getInfusionColors(
  material: Material,
  element: Element,
  element2?: Element,
  element3?: Element
) {
  const first = element3 ? colorPalettes[material].primary : getElementColor(element, material);
  const second = element2
    ? element3 ? first : getElementColor(element2, material)
    : undefined;
  return { first, second };
}

export const TEMPLATE_COLORS = {
  transparent: "TRANSPARENT",
  materialPrimary: "MATERIAL_PRIMARY",
  materialSecondary: "MATERIAL_SECONDARY",
  elementPrimary: "ELEMENT_PRIMARY",
  elementSecondary: "ELEMENT_SECONDARY",
  secondElement: "SECOND_ELEMENT",
};

export type SpriteTemplate = Record<
  Material | "default",
  Record<Element | "default", Sprite>
>;
export type PartialSpriteTemplate = Partial<
  Record<Material | "default", Partial<Record<Element | "default", Sprite>>>
>;

const infusedVariants = new WeakMap<
  PartialSpriteTemplate,
  (material: Material, element: Element, element2: Element, element3?: Element) => Sprite
>();

export function getElementalVariant(
  template: PartialSpriteTemplate,
  material: Material | undefined,
  element: Element,
  element2?: Element,
  element3?: Element
) {
  if (material && element2) {
    const variant = infusedVariants.get(template);
    if (variant) return variant(material, element, element2, element3);
  }
  return template[material ?? "default"]?.[element];
}

export const createTemplate = (
  id: string,
  {
    sprite,
    elementSprite,
    materialElementSprite,
    dualElementSprite,
    fullElementSprite,
    elementSecondary,
    invertWoodIron,
    materialPalettes,
  }: {
    sprite: SpriteArtwork;
    elementSprite?: SpriteArtwork;
    materialElementSprite?: SpriteArtwork;
    dualElementSprite?: SpriteArtwork;
    fullElementSprite?: SpriteArtwork;
    elementSecondary?: Partial<Record<Element, string>>;
    invertWoodIron?: boolean;
    materialPalettes?: Partial<Record<Material, (typeof colorPalettes)[Material]>>;
  }
) => {
  const sprites: SpriteTemplate = {} as any;

  const materialColors = (material: Material) => {
    const { primary, secondary } = colorPalettes[material];
    return materialPalettes?.[material] ??
      (invertWoodIron && (material === "wood" || material === "iron")
        ? { primary: secondary, secondary: primary }
        : { primary, secondary });
  };

  // material sprites
  materials.forEach((material) => {
    const { primary, secondary } = materialColors(material);
    sprites[material] = {
      default: recolorSprite(
        sprite,
        {
          [TEMPLATE_COLORS.transparent]: colors.black,
          [TEMPLATE_COLORS.materialPrimary]: primary,
          [TEMPLATE_COLORS.materialSecondary]: secondary,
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

  const infuse = (
    material: Material,
    element: Element,
    second?: Element,
    third?: Element
  ) => {
    const artwork =
      (third && fullElementSprite) ||
      (second && dualElementSprite) ||
      materialElementSprite ||
      sprite;
    const palette = colorPalettes[third ?? material];
    const elementPalette = colorPalettes[element];
    const { primary, secondary } = third ? palette : materialColors(material);
    const { first: firstColor, second: secondColor } = getInfusionColors(
      material, element, second, third
    );
    let design = artwork;
    if (secondColor) {
      const addMark = (layers: Layer[]) => {
        if (
          !layers.some(({ color }) => color === TEMPLATE_COLORS.elementPrimary) ||
          layers.some(({ color }) => color === TEMPLATE_COLORS.secondElement)
        ) return layers;
        return [
          ...layers.filter(
            ({ char, color }) => char !== "·" || color !== TEMPLATE_COLORS.elementPrimary
          ),
          { char: "∙", color: secondColor },
          { char: "·", color: TEMPLATE_COLORS.elementPrimary },
        ];
      };
      design = {
        ...artwork,
        layers: addMark(artwork.layers),
        ...(artwork.facing && {
          facing: Object.fromEntries(Object.entries(artwork.facing)
            .map(([side, layers]) => [side, addMark(layers)])),
        }),
      };
    }

    return recolorSprite(
      design,
      {
        [TEMPLATE_COLORS.transparent]: colors.black,
        [TEMPLATE_COLORS.materialPrimary]: primary,
        [TEMPLATE_COLORS.materialSecondary]: secondary,
        [TEMPLATE_COLORS.elementPrimary]: firstColor,
        [TEMPLATE_COLORS.elementSecondary]: elementPalette.secondary,
        [TEMPLATE_COLORS.secondElement]: secondColor ?? palette.primary,
      },
      second ? undefined : `${id}_${material}_${element}`
    );
  };

  for (const material of materials)
    for (const element of elements)
      sprites[material][element] = infuse(material, element);

  const variants = new Map<string, Sprite>();
  infusedVariants.set(sprites, (material, element, second, third) => {
    const key = [material, element, second, third].join("/");
    const existing = variants.get(key);
    if (existing) return existing;
    const result = infuse(material, element, second, third);
    variants.set(key, result);
    return result;
  });

  return sprites;
};
