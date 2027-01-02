# Giant Ascension

After the revived Giant's vanish completes, the quake replaces each fountain, the igloo footprint, and surviving stumps in parallel. The hero steps away when a new granite block covers their cell.

Each ring gains decorative spawners from its existing spawner sites. During assembly, each pulse shows one ring at a time at a steady pace, with a dark interval of the same length as one ring. Each change notifies the renderer immediately. The cells forming the Giant knock the hero and prisms outward during assembly. The rings and the knockback disappear when the Giant awakens. Arrivals place solid body blocks until the last volley reaches the grave and turns the assembled blocks into the [Giant](giantBoss.md).
<!-- source-types -->

## Block

```ts src/engine/systems/giantAscension.ts
type Block = { position: Position; kind: keyof typeof block };
```

## Debris

```ts src/engine/systems/giantAscension.ts
type Debris = { position: Position; kind: "igloo" | "stump" | "fountain" };
```

## Ring

```ts src/engine/systems/giantAscension.ts
type Ring = { steps: Position[][]; tiles: number[] };
```

## Shot

```ts src/engine/systems/giantAscension.ts
type Shot = { id: number; target: Block };
```

## AscensionMemory

```ts src/engine/systems/giantAscension.ts
type AscensionMemory = {
  center: Position;
  grave: Position;
  since: number;
  debris: { tiles: Debris[]; applied: number }[];
  vents: number[];
  rings: Ring[];
  ring: number;
  ringStep: number;
  queue: Block[];
  built: number[];
  shots: Shot[];
  lastBeat?: number;
  pulse?: number;
  finishing?: number;
};
```

## GiantAscensionSequence

```ts src/engine/systems/giantAscension.ts
export type GiantAscensionSequence = {
  step: "wait" | "quake" | "settle" | "rings" | "build";
  memory: AscensionMemory;
  scratches: Scratches;
};
```
