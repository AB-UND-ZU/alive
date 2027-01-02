# Glacier rooms

The 60×60 map has three columns and five rows of 20×12 cells. The Giant occupies four adjoining slots and has one entrance. The camera follows the hero inside. The other eleven rooms share doors, including across the map edges.

When a combat barrier closes, the hero's companions appear on the hero's tile. Their usual movement then lets them step aside.

All discs in the disc room share a [cast](../../../engine/components/castable.md) with a one-tick cooldown per target, like the spikes. Each disc tracks its own impact and keeps the tower that fired it.
<!-- source-types -->

## GlacierRoomKind

```ts src/game/levels/glacier/rooms.ts
export type GlacierRoomKind =
  | (typeof biomeRooms)[number]
  | (typeof combatKinds)[number]
  | "giant"
  | "start"
  | "reward"
  | "workshop"
  | "spikes"
  | "ice"
  | "discs";
```

## GlacierRoom

```ts src/game/levels/glacier/rooms.ts
export type GlacierRoom = {
  kind: GlacierRoomKind;
  center: Position;
  doors: Position[]; // towards spawn first; the optional gold door is last
  keyChest?: number;
  goldObjective?: "trees" | "lake" | "mountain" | "golem";
  discLanes?: {
    castable: number;
    towers: { id: number; target: Position; phase: number }[];
    lastTick?: number;
  };
  hazards?: {
    caster: number;
    spikes: number[];
    lastTick?: number;
  };
};
```
