import { colors } from "./colors";
import { Sprite } from "../../engine/components/sprite";
import { composeCharacterPixels, characterWidth } from "../../components/Row/characters";
import { customSprite } from "./spriteIds";
import { getFacingLayers } from "./ui";

type PreviewBounds = {
  left: number;
  right: number;
  top: number;
  bottom: number;
};
export function previewBounds(
  sprites: (Sprite | Sprite[])[]
): PreviewBounds | undefined {
  const points = sprites.flatMap((sprite) =>
    (Array.isArray(sprite) ? sprite : [sprite])
      .flatMap((part) => composeCharacterPixels(getFacingLayers(part)))
      .flatMap((color, index) =>
        color && color !== colors.black ? [index] : []
      )
  );
  if (!points.length) return;
  return {
    left: Math.min(...points.map((index) => index % characterWidth)),
    right: Math.max(...points.map((index) => index % characterWidth)),
    top: Math.min(...points.map((index) => Math.floor(index / characterWidth))),
    bottom: Math.max(
      ...points.map((index) => Math.floor(index / characterWidth))
    ),
  };
}
export function previewRows(
  sprite: Sprite | Sprite[],
  bounds?: PreviewBounds,
  transparent = false
): Sprite[][] {
  const pixels = (Array.isArray(sprite) ? sprite : [sprite]).flatMap((part) =>
    composeCharacterPixels(getFacingLayers(part))
  );
  const crop = bounds || previewBounds([sprite]);
  if (!crop) return [];
  const { left, right, top, bottom } = crop;
  const rows: Sprite[][] = [];
  for (let y = top; y <= bottom; y += 2)
    rows.push(
      Array.from({ length: right - left + 1 }, (_, offset) => {
        const x = left + offset;
        const top = pixels[y * characterWidth + x];
        const bottomPixel = y < bottom ? pixels[(y + 1) * characterWidth + x] : undefined;
        return customSprite({
          name: "preview_pixel_pair",
          layers: [
            { char: "▀", color: top ?? (transparent ? "" : colors.black) },
            { char: "▄", color: bottomPixel ?? (transparent ? "" : colors.black) },
          ].filter(layer => layer.color),
        });
      })
    );
  return rows;
}
