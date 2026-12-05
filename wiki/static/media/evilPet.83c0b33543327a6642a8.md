# Evil Pet

The Glacier miniboss uses the Pet sprite and an ordinary world-tick movement reference. Its AI tracks requests in pattern memory. Sell prices come from the shop, and offers come from items dropped by the hero. The stick uses the same fetch route as a tamed pet. The pet keeps its gifts. Fetch delivers the two keys and potions from its starting inventory. Death drops the contents still in its bag.

Damage interrupts the requests or wakes a satisfied pet and starts [combat](evilPetCombat.md). The room controls its barrier.
<!-- source-types -->

## Request

```ts src/engine/systems/evilPet.ts
type Request = Omit<Item, "bound" | "carrier" | "amount">;
```

## RequestPet

```ts src/engine/systems/evilPet.ts
type RequestPet = TypedEntity<"INVENTORY" | "MOVABLE" | "POSITION" | "TOOLTIP">;
```

## EvilPetRequests

```ts src/engine/systems/evilPet.ts
type EvilPetRequests = {
  home?: Position;
  stage?: number;
  wanted?: Request;
  attempts?: number;
  nextAsk?: number;
  fetch?: { step: number; playing: boolean; waitUntil?: number };
  heartUntil?: number;
  rewards?: { id: number; amount: number }[];
};
```

## EvilPetMemory

```ts src/engine/systems/evilPet.ts
type EvilPetMemory = EvilPetRequests & {
  peaceful?: boolean;
  combat?: EvilPetCombat;
};
```
