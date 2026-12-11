import type { Element } from "../../engine/components/item";
import { Deal, Recipe } from "../../engine/components/popup";

const elementRecipe = (
  element: Element,
  reagent: Recipe["item"],
  options: Recipe["options"]
): Recipe => ({
  item: { stackable: "resource", material: "wood", element, amount: 1 },
  duration: 50,
  options: options.map(parts => [...parts, reagent]),
});

export const brewingRecipes: Recipe[] = [
  {
    item: { stackable: "fruit", amount: 1 },
    duration: 10,
    options: [[{ stackable: "berry", amount: 10 }]],
  },
  {
    item: { stackable: "herb", amount: 1 },
    duration: 10,
    options: [[{ stackable: "flower", amount: 10 }]],
  },
  {
    item: { stackable: "sapling", amount: 1 },
    duration: 10,
    options: [[{ stackable: "leaf", amount: 10 }]],
  },

  {
    item: { stackable: "spore", amount: 5 },
    duration: 5,
    options: [[{ stackable: "shroom", amount: 1 }]],
  },
  {
    item: { stackable: "grain", amount: 5 },
    duration: 5,
    options: [[{ stackable: "wheat", amount: 1 }]],
  },
  {
    item: { stackable: "bread", amount: 1 },
    duration: 15,
    options: [[{ stackable: "wheat", amount: 3 }]],
  },

  {
    item: { consume: "potion", material: "wood", stat: "hp", amount: 10 },
    duration: 20,
    options: [
      [
        { stackable: "apple", amount: 1 },
        { stackable: "resource", material: "wood", amount: 1 },
        { stackable: "ore", amount: 1 },
      ],
      [
        { stackable: "berry", amount: 3 },
        { stackable: "resource", material: "wood", amount: 1 },
        { stackable: "ore", amount: 1 },
      ],
      [
        { stackable: "wheat", amount: 1 },
        { stackable: "resource", material: "wood", amount: 1 },
        { stackable: "ore", amount: 1 },
      ],
    ],
  },
  {
    item: { consume: "potion", material: "iron", stat: "hp", amount: 10 },
    duration: 25,
    options: [
      [
        { stackable: "apple", amount: 3 },
        { stackable: "resource", material: "wood", amount: 3 },
        { stackable: "ore", amount: 1 },
      ],
      [
        { stackable: "fruit", amount: 1 },
        { stackable: "resource", material: "wood", amount: 3 },
        { stackable: "ore", amount: 1 },
      ],
      [
        { stackable: "banana", amount: 1 },
        { stackable: "resource", material: "wood", amount: 3 },
        { stackable: "ore", amount: 1 },
      ],
      [
        { stackable: "salmon", amount: 1 },
        { stackable: "resource", material: "wood", amount: 3 },
        { stackable: "ore", amount: 1 },
      ],
      [
        { stackable: "bread", amount: 1 },
        { stackable: "resource", material: "wood", amount: 3 },
        { stackable: "ore", amount: 1 },
      ],
      [
        { stackable: "egg", amount: 1 },
        { stackable: "resource", material: "wood", amount: 3 },
        { stackable: "ore", amount: 1 },
      ],
    ],
  },
  {
    item: { consume: "potion", material: "gold", stat: "hp", amount: 10 },
    duration: 30,
    options: [
      [
        { stackable: "fruit", amount: 2 },
        { stackable: "plank", amount: 1 },
        { stackable: "ore", amount: 1 },
      ],
      [
        { stackable: "banana", amount: 2 },
        { stackable: "plank", amount: 1 },
        { stackable: "ore", amount: 1 },
      ],
      [
        { stackable: "salmon", amount: 2 },
        { stackable: "plank", amount: 1 },
        { stackable: "ore", amount: 1 },
      ],
      [
        { stackable: "tuna", amount: 1 },
        { stackable: "plank", amount: 1 },
        { stackable: "ore", amount: 1 },
      ],
      [
        { stackable: "bread", amount: 2 },
        { stackable: "plank", amount: 1 },
        { stackable: "ore", amount: 1 },
      ],
      [
        { stackable: "egg", amount: 2 },
        { stackable: "plank", amount: 1 },
        { stackable: "ore", amount: 1 },
      ],
      [
        { stackable: "meat", amount: 1 },
        { stackable: "plank", amount: 1 },
        { stackable: "ore", amount: 1 },
      ],
    ],
  },
  {
    item: { consume: "potion", material: "wood", stat: "mp", amount: 10 },
    duration: 20,
    options: [
      [
        { stackable: "shroom", amount: 1 },
        { stackable: "resource", material: "wood", amount: 1 },
        { stackable: "ore", amount: 1 },
      ],
      [
        { stackable: "flower", amount: 3 },
        { stackable: "resource", material: "wood", amount: 1 },
        { stackable: "ore", amount: 1 },
      ],
      [
        { stackable: "sapling", amount: 1 },
        { stackable: "resource", material: "wood", amount: 1 },
        { stackable: "ore", amount: 1 },
      ],
    ],
  },
  {
    item: { consume: "potion", material: "iron", stat: "mp", amount: 10 },
    duration: 25,
    options: [
      [
        { stackable: "shroom", amount: 3 },
        { stackable: "resource", material: "wood", amount: 3 },
        { stackable: "ore", amount: 1 },
      ],
      [
        { stackable: "herb", amount: 1 },
        { stackable: "resource", material: "wood", amount: 3 },
        { stackable: "ore", amount: 1 },
      ],
      [
        { stackable: "coconut", amount: 1 },
        { stackable: "resource", material: "wood", amount: 3 },
        { stackable: "ore", amount: 1 },
      ],
      [
        { stackable: "pike", amount: 1 },
        { stackable: "resource", material: "wood", amount: 3 },
        { stackable: "ore", amount: 1 },
      ],
      [
        { stackable: "algae", amount: 1 },
        { stackable: "resource", material: "wood", amount: 3 },
        { stackable: "ore", amount: 1 },
      ],
    ],
  },
  {
    item: { consume: "potion", material: "gold", stat: "mp", amount: 10 },
    duration: 30,
    options: [
      [
        { stackable: "herb", amount: 2 },
        { stackable: "plank", amount: 1 },
        { stackable: "ore", amount: 1 },
      ],
      [
        { stackable: "coconut", amount: 2 },
        { stackable: "plank", amount: 1 },
        { stackable: "ore", amount: 1 },
      ],
      [
        { stackable: "pike", amount: 2 },
        { stackable: "plank", amount: 1 },
        { stackable: "ore", amount: 1 },
      ],
      [
        { stackable: "cod", amount: 1 },
        { stackable: "plank", amount: 1 },
        { stackable: "ore", amount: 1 },
      ],
      [
        { stackable: "algae", amount: 2 },
        { stackable: "plank", amount: 1 },
        { stackable: "ore", amount: 1 },
      ],
    ],
  },

  {
    item: { stackable: "granola", amount: 1 },
    duration: 10,
    options: [
      [
        { stackable: "stick", amount: 3 },
        { stackable: "grain", amount: 5 },
        { stackable: "sapling", amount: 1 },
      ],
    ],
  },
  {
    item: { stackable: "juice", amount: 1 },
    duration: 15,
    options: [
      [
        { stackable: "stick", amount: 3 },
        { stackable: "apple", amount: 3 },
        { stackable: "fruit", amount: 1 },
      ],
      [
        { stackable: "stick", amount: 3 },
        { stackable: "apple", amount: 3 },
        { stackable: "banana", amount: 1 },
      ],
      [
        { stackable: "stick", amount: 3 },
        { stackable: "banana", amount: 1 },
        { stackable: "fruit", amount: 1 },
      ],
    ],
  },
  {
    item: { stackable: "toast", amount: 1 },
    duration: 20,
    options: [
      [
        { stackable: "bread", amount: 1 },
        { stackable: "salmon", amount: 2 },
        { stackable: "leaf", amount: 2 },
      ],
      [
        { stackable: "bread", amount: 1 },
        { stackable: "tuna", amount: 1 },
        { stackable: "leaf", amount: 2 },
      ],
      [
        { stackable: "bread", amount: 1 },
        { stackable: "egg", amount: 2 },
        { stackable: "leaf", amount: 2 },
      ],
      [
        { stackable: "bread", amount: 1 },
        { stackable: "meat", amount: 1 },
        { stackable: "leaf", amount: 2 },
      ],
    ],
  },

  {
    item: { stackable: "tea", amount: 1 },
    duration: 10,
    options: [
      [
        { stackable: "ore", amount: 3 },
        { stackable: "herb", amount: 1 },
        { stackable: "leaf", amount: 5 },
      ],
      [
        { stackable: "ore", amount: 3 },
        { stackable: "algae", amount: 1 },
        { stackable: "leaf", amount: 5 },
      ],
    ],
  },
  {
    item: { stackable: "curry", amount: 1 },
    duration: 15,
    options: [
      [
        { stackable: "ore", amount: 3 },
        { stackable: "shroom", amount: 3 },
        { stackable: "coconut", amount: 1 },
      ],
    ],
  },
  {
    item: { stackable: "soup", amount: 1 },
    duration: 20,
    options: [
      [
        { stackable: "ore", amount: 3 },
        { stackable: "pike", amount: 2 },
        { stackable: "eel", amount: 1 },
      ],
      [
        { stackable: "ore", amount: 3 },
        { stackable: "cod", amount: 1 },
        { stackable: "eel", amount: 1 },
      ],
    ],
  },
  {
    item: { stackable: "meat", amount: 1 },
    duration: 10,
    options: [[{ stackable: "raw", amount: 1 }, { stackable: "stick", amount: 1 }]],
  },
  elementRecipe("fire", { consume: "potion", material: "gold", stat: "hp", amount: 3 }, [
    [{ stackable: "plank", amount: 4 }],
  ]),
  elementRecipe("water", { consume: "potion", material: "gold", stat: "mp", amount: 3 }, [
    [{ stackable: "tuna", amount: 20 }],
    [{ stackable: "cod", amount: 20 }],
    [{ stackable: "tuna", amount: 10 }, { stackable: "cod", amount: 10 }],
    [{ stackable: "eel", amount: 10 }],
    [{ stackable: "seastar", amount: 10 }],
  ]),
  elementRecipe("earth", { consume: "bucket", material: "iron", element: "water", amount: 3 }, [
    [{ stackable: "fruit", amount: 50 }],
    [{ stackable: "herb", amount: 50 }],
    [{ stackable: "fruit", amount: 25 }, { stackable: "herb", amount: 25 }],
    [{ stackable: "sapling", amount: 20 }],
    [{ stackable: "wheat", amount: 100 }],
  ]),
  elementRecipe("air", { stackable: "charge", amount: 10 }, [
    [{ stackable: "steel", amount: 4 }],
  ]),
];

export const getBrewingDeal = (recipe: Recipe, optionIndex: number): Deal => ({
  item: recipe.item,
  stock: Infinity,
  prices: recipe.options[optionIndex],
});

export const brewingDeals: Deal[] = brewingRecipes
  .map((recipe) =>
    recipe.options.map((option) => ({
      item: recipe.item,
      prices: option,
      stock: Infinity,
    }))
  )
  .flat();

export const brewingDurationFactor = 3;
