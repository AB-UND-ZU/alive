# Sprite Templates

Builds material and element variants from a sprite's placeholder colors. The output uses the same layers and palette as ordinary game sprites.

| Export          | Contract                                                        |
| --------------- | --------------------------------------------------------------- |
| TEMPLATE_COLORS | Placeholder keys for transparent, material and element channels |
| colorPalettes   | Primary and secondary colors for every material and element     |
| getElementColor | Primary element color; air on gold uses silver for contrast     |
| createTemplate  | Replace the placeholders for each material/element combination  |

`createTemplate` accepts an optional separate element sprite and material/element sprite. `invertWoodIron` swaps the material channels for those two tiers. The `default`/`default` entry is the missing sprite; a pure element lives under `default` and its element key.

Gold swords, spears and wands use an olive air mark. Other gold gear uses silver. Equipment portraits use the same sprite variants. During a spear thrust, the held shaft stays plain and the first extended segment carries the element around its material-colored center. A fully elemental spear uses the element’s primary color on the shaft and its secondary color at the tip. The idle icon retains its element dot.

A second spirit adds a middle dot behind the first spirit’s small center dot. Shields with two spirits use the mark from `woodShieldAir2`, with one color on each row of the mark. A third matching spirit colors the body, and the dots take the material color. Infused gear registers IDs like `sword_wood_fire_fire_fire` before a save loads. The element suffixes follow the item’s slot order.

Use [UI recoloring helpers](../ui.md) for a single sprite, and [item configuration](../utils.md) to choose a generated variant.
<!-- source-types -->

## SpriteTemplate

```ts src/game/assets/templates/index.ts
export type SpriteTemplate = Record<
  Material | "default",
  Record<Element | "default", Sprite>
>;
```

## PartialSpriteTemplate

```ts src/game/assets/templates/index.ts
export type PartialSpriteTemplate = Partial<
  Record<Material | "default", Partial<Record<Element | "default", Sprite>>>
>;
```
