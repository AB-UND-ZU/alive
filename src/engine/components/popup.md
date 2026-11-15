# Popup

Stores dialog tabs, selection, deals, recipes, and focus.

The optional `sprite` field holds the native [Sprite Builder](../../game/assets/spriteBuilder.md) collection, selected sprite and draft color.

[Popup](../systems/popup.md) updates selections and confirms actions. Create dialogs with `createPopup` so their selection arrays, view and sequence are initialized together.

| Field             | Meaning                                            |
| ----------------- | -------------------------------------------------- |
| `verticalIndezes` | Cursor row for each tab; keep the source spelling. |
| `selections`      | Selected path within each tab.                     |
| `chatSuggestion` | Current command suggestion; reset on an edit or close. |
| `builds`           | Required component and inclusive house bounds for a construction quest. |
| `viewpoint`       | Entity ID used for the popup camera.               |
<!-- source-types -->

## Deal

```ts src/engine/components/popup.ts
export type Deal = {
  item: Omit<Item, "carrier" | "bound">;
  stock: number;
  prices: Omit<Item, "carrier" | "bound">[];
  carrier?: number;
};
```

## Ingredients

```ts src/engine/components/popup.ts
export type Ingredients = {
  item: Omit<Item, "carrier" | "bound">;
  parts: Omit<Item, "carrier" | "bound">[];
};
```

## Recipe

```ts src/engine/components/popup.ts
export type Recipe = {
  item: Omit<Item, "carrier" | "bound">;
  options: Omit<Item, "carrier" | "bound">[][];
  duration: number;
};
```

## Target

```ts src/engine/components/popup.ts
export type Target = {
  unit: UnitKey;
  identifier?: string;
  amount: number;
};
```

## Focus

```ts src/engine/components/popup.ts
export type Focus = {
  identifier?: string;
  targetId?: number;
  position?: Position;
  highlight: NonNullable<Focusable["highlight"]>;
  quadrant?: Position;
};
```

## Popup

```ts src/engine/components/popup.ts
export type Popup = {
  server?: { adding?: boolean; address?: string };
  source?: number;
  revision?: number;
  sourceRevision?: number;
  viewers?: Record<number, number>;
  owner?: number;
  active: boolean;
  verticalIndezes: number[];
  horizontalIndex: number;
  selections: number[][];
  chatSuggestion?: number;
  dialogs?: Dialog[];
  sprite?: {
    sprites: Sprite[];
    selected: number;
    color: number;
    colorMode: boolean;
    layer?: number;
    moving?: boolean;
  };
  deals: Deal[];
  ingredients: Ingredients[];
  recipes: Recipe[];
  lines: Sprite[][][];
  builds?: { component: keyof typeof workstationSprites; topLeft: Position; bottomRight: Position };
  targets: Target[];
  focuses: Focus[];
  choices: Omit<Item, "carrier" | "bound">[];
  viewpoint: number;
  tabs: (typeof popups)[number][];
};
```

## Dialog

A `dialog` tab lists these entries and opens their content with VIEW. Help signs show an icon and title on each row. Updates show the release date beside the selected title. Every row is an array of stacked sprites; keep text within the popup's 17-cell reading width.

```ts src/engine/components/popup.ts
export type Dialog = {
  title: string;
  icon?: Sprite;
  description?: Sprite[];
  content: Sprite[][];
};
```
