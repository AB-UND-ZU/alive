# Giant Revival

The Small Giant’s ghost rises and disappears. The ghost with its halo appears as the igloo chest starts to break. The door locks, and the ghost taunts the hero before flying north through the roof and around the igloo to the resurrection site. The ghost stays visible while the frozen fountains blink and fuchsia zaps jump from the center through the future body and back.

The revived Giant breaks the door, then removes the roof and keeps the inside wall sprites. The demolition clears occupants' indoor layers so view and sound move outside.
<!-- source-types -->

## Revival

```ts src/engine/systems/giantRevival.ts
type Revival = {
  step: "wait" | "summon" | "taunt" | "approach" | "charge" | "blink";
  memory: {
    phaseStarted: number;
    door: number;
    chest?: number;
    nextMove?: number;
    path?: Position[];
    zaps?: number[];
    nextZap?: number[];
    zapPause?: number;
    announced?: boolean;
  };
};
```

## Demolition

```ts src/engine/systems/giantRevival.ts
type Demolition = {
  step: "shout" | "wait" | "charge" | "blast";
  memory: {
    door: number;
    building?: number;
    doorway: Position;
    shot: number;
    next: number;
    blast?: number;
    hit?: boolean;
  };
  scratches: Scratches;
};
```
