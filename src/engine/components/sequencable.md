# Sequencable

Stores running animation, quest, and dialog sequences.

`PopupSequence.backButton` routes Escape through ←BACK, or PLACE while positioning a sprite layer.

Start states with `createSequence` from [Sequence](../systems/sequence.md). Dispose them with the [Map](../systems/map.md) helpers so their reference frames and particles are removed too.

| Field       | Meaning                                                                     |
| ----------- | --------------------------------------------------------------------------- |
| `states`    | Named running sequence states; each owns its reference frame and particles. |
| `elapsed`   | Sequence elapsed time in milliseconds.                                      |
| `particles` | Names mapped to particle entity IDs; disposal must remove these entities.   |
<!-- source-types -->

## EmptyObject

```ts src/engine/components/sequencable.ts
type EmptyObject = Record<string, never>;
```

## ConsumeSequence

```ts src/engine/components/sequencable.ts
export type ConsumeSequence = Required<Pick<Item, "consume" | "material" | "stat">>;
```

## DropSequence

```ts src/engine/components/sequencable.ts
export type DropSequence = {
  height: number;
  fast: boolean;
  type: Exclude<Liquid["type"], "bubble">;
};
```

## RainBatch

```ts src/engine/components/sequencable.ts
export type RainBatch = [timestamp: number, center: number, count: number, seed: number];
```

## WeatherSequence

```ts src/engine/components/sequencable.ts
export type WeatherSequence = {
  position: Position;
  start: number;
  end: number;
  intensity: number;
  ratio?: number;
  local?: { targets: Position[]; perTick: number };
  generation: number;
  batches?: RainBatch[];
  drops: {
    landed?: boolean;
    owner?: number;
    position: Position;
    fast: boolean;
    timestamp: number;
    particle: string;
  }[];
  type: Weather;
};
```

## PortalSequence

```ts src/engine/components/sequencable.ts
export type PortalSequence = {
  traveler: number;
  movable: Movable;
  destination: Destination;
};
```

## VisionSequence

```ts src/engine/components/sequencable.ts
export type VisionSequence = {
  light?: Light;
  previousLight?: Light;
  brightness?: number;
  fast: boolean;
};
```

## PerishSequence

```ts src/engine/components/sequencable.ts
export type PerishSequence = { fast: boolean };
```

## PointerSequence

```ts src/engine/components/sequencable.ts
export type PointerSequence = {
  target?: number;
  lastOrientation?: Orientation;
};
```

## MarkerSequence

```ts src/engine/components/sequencable.ts
export type MarkerSequence = {
  amount: number;
  type: MarkerType;
  orientation?: Orientation;
};
```

## Message

```ts src/engine/components/sequencable.ts
export type Message = {
  line: Sprite[];
  orientation: Orientation;
  fast: boolean;
  delay: number;
  stack?: number;
  shared?: boolean;
};
```

## MessageSequence

```ts src/engine/components/sequencable.ts
export type MessageSequence = {
  messages: Message[];
  index: number;
  lastMessage: number;
};
```

## DecaySequence

```ts src/engine/components/sequencable.ts
export type DecaySequence = { fast: boolean };
```

## EvaporateSequence

```ts src/engine/components/sequencable.ts
export type EvaporateSequence = { fast: boolean; sprite: Sprite };
```

## VanishSequence

```ts src/engine/components/sequencable.ts
export type VanishSequence = {
  type: Vanishable["type"];
  speaker?: number;
  generation: number;
  grow: boolean;
  limbs?: Record<
    string,
    {
      generation: number;
      delta: Position;
      decayed: boolean;
    }
  >;
  remaining: number;
};
```

## BurnSequence

```ts src/engine/components/sequencable.ts
export type BurnSequence = {
  combustion?: { factor: number; remaining: number };
  generation: number;
  castable?: number;
  exertable?: number;
  igniter?: number;
  lastAffected?: Castable["affected"][number];
};
```

## FreezeSequence

```ts src/engine/components/sequencable.ts
export type FreezeSequence = {
  total: number;
};
```

## SmokeSequence

```ts src/engine/components/sequencable.ts
export type SmokeSequence = {
  generation: number;
  extinguish: number;
  simmer: boolean;
};
```

## FlashSequence

```ts src/engine/components/sequencable.ts
export type FlashSequence = {
  targets: Position[];
  color?: string;
  duration?: number;
  sound?: boolean;
  blink?: { intervals: number[]; sprites?: SpriteRef[] };
};
```

## DisposeSequence

```ts src/engine/components/sequencable.ts
export type DisposeSequence = { iceCaster?: number; delay?: number; warning?: SpriteRef };
```

## ReviveSequence

```ts src/engine/components/sequencable.ts
export type ReviveSequence = {
  inFlight?: boolean;
  pet?: SpriteRef;
  target: Position;
  viewable: Viewable;
  light: Light;
} & (
  | {
      tombstoneId?: number;
      origin: Position;
    }
  | {
      tombstoneId: number;
      origin?: Position;
    }
);
```

## CollectSequence

```ts src/engine/components/sequencable.ts
export type CollectSequence = {
  origin: Position;
  itemId: number;
  drop: boolean;
  landed?: boolean; // visual contact before the next inventory update
  delay?: number;
  amount: number;
};
```

## UnlockSequence

```ts src/engine/components/sequencable.ts
export type UnlockSequence = { origin: Position; item: Item };
```

## FocusSequence

```ts src/engine/components/sequencable.ts
export type FocusSequence = EmptyObject;
```

## MeleeSequence

```ts src/engine/components/sequencable.ts
export type MeleeSequence = {
  tick: number;
  facing: Orientation;
  rotate: boolean;
  pose?: Orientation;
};
```

## ConditionSequence

```ts src/engine/components/sequencable.ts
export type ConditionSequence = {
  tossed?: boolean;
  showBait?: boolean;
  catching?: boolean;
  scratches?: { color: string; orientation: Orientation }[];
  modifier: number;
  material: Material;
  orientation?: Orientation;
};
```

## SpellSequence

```ts src/engine/components/sequencable.ts
export type SpellSequence = {
  element?: Element;
  material?: Material;
  progress: number;
  memory?: any;
  duration: number;
  range: number;
  areas: number[];
};
```

## AuraSequence

```ts src/engine/components/sequencable.ts
export type AuraSequence = SpellSequence & { delay: number };
```

## ArrowSequence

```ts src/engine/components/sequencable.ts
export type ArrowSequence = { origin: Position; range: number; caster: number };
```

## SlashSweep

```ts src/engine/components/sequencable.ts
export type SlashSweep = {
  offset: Position;
  sprite: SpriteRef;
  areas: Position[];
  exertables?: number[];
};
```

## SlashSequence

```ts src/engine/components/sequencable.ts
export type SlashSequence = {
  facing?: Orientation;
  material?: Material;
  element?: Element;
  element3?: Element;
  castable: number;
  exertables: number[];
  tick: number;
  sweep?: SlashSweep[];
  progress?: number;
  windup?: number;
  warnings?: { offset: Position; sprites: [SpriteRef, SpriteRef] }[];
};
```

## TornadoSequence

```ts src/engine/components/sequencable.ts
export type TornadoSequence = {
  inward?: { ratio: number; gustStep?: number; soundRange?: number; fading?: boolean };
  material?: Material;
  element?: Element;
  amount: number;
  radius: number;
  position: Position;
  exertables: number[];
  generation: number;
  last?: number;
  gusts: {
    index: number;
    radius: number;
    generation: number;
    orientation: Orientation;
  }[];
};
```

## BranchSequence

```ts src/engine/components/sequencable.ts
export type BranchSequence = {
  threshold: number;
  limbs: number[];
  grow: boolean;
  shrink?: number;
};
```

## LimbSequence

```ts src/engine/components/sequencable.ts
export type LimbSequence = {
  type?: "wormMouth" | "golemFist";
  offsets?: Position[];
  orientation?: Orientation;
  position: Position;
  areas: number[];
};
```

## NpcSequence

```ts src/engine/components/sequencable.ts
export type NpcSequence = {
  step: string;
  lastStep?: string;
  memory: any;
  artillery?: { marker: number; started: number; offset?: Position; rising?: boolean };
  rising?: boolean;
};
```

## QuestSequence

```ts src/engine/components/sequencable.ts
export type QuestSequence = {
  step: string;
  lastStep?: string;
  memory: any;
  giver?: number;
};
```

## InteractSequence

```ts src/engine/components/sequencable.ts
export type InteractSequence = {
  owner?: number;
  active: boolean;
  orientation: Orientation;
  generation: number;
  text: string;
  sprite: Sprite;
  offset: Position;
};
```

## DiscoverySequence

```ts src/engine/components/sequencable.ts
export type DiscoverySequence = {
  idle: Sprite;
  timestamp: number;
  hidden: boolean;
  force?: boolean;
};
```

## DialogSequence

```ts src/engine/components/sequencable.ts
export type DialogSequence = {
  orientation?: Orientation;
  text: Sprite[];
  active: boolean;
  timestamp: number;
  lengthOffset: number;
  visibleLength?: number;
  isDialog: boolean;
  isIdle: boolean;
  isEnemy: boolean;
  overridden: boolean;
};
```

## XpSequence

```ts src/engine/components/sequencable.ts
export type XpSequence = {
  recipient?: number;
  dots?: Partial<Record<Orientation, Position>>;
  previous?: Partial<Record<Orientation, Position>>;
  generation: number;
  offering?: { pet?: number; owner: number };
};
```

## VortexSequence

```ts src/engine/components/sequencable.ts
export type VortexSequence = { generation: number };
```

## FountainSequence

```ts src/engine/components/sequencable.ts
export type FountainSequence = {
  generation: number;
  entered?: number;
  healed?: number;
  healingDrops?: number[];
  offset?: number;
  // Positive when healing starts, negative when it stops.
  healingTurn?: number;
};
```

## ProgressSequence

```ts src/engine/components/sequencable.ts
export type ProgressSequence = {
  level: number;
  note: number;
  ring: number;
  xp: number;
  maxXp: number;
  maxMp: number;
  maxHp: number;
};
```

## PopupSequence

```ts src/engine/components/sequencable.ts
export type PopupSequence = {
  windowHeight: number;
  contentIndex: number;
  contentHeight: number;
  contentClickable: boolean;
  detailsPadding: number;
  generation?: number;
  scrollIndex?: number;
  scrollMax?: number;
  verticalIndex: number;
  horizontalIndex: number;
  backButton?: boolean;
  transaction: Popup["tabs"][number];
  instant: boolean;
};
```

## SequenceState

```ts src/engine/components/sequencable.ts
export type SequenceState<A> = {
  commit?: number;
  started?: number;
  initialArgs?: A;
  name: Exclude<keyof typeof sequences, "sequenceDelay">;
  reference: number;
  elapsed: number;
  args: A;
  particles: Record<string, EntityId<TypedEntity<"PARTICLE" | "RENDERABLE" | "SPRITE">>>;
};
```

## Sequence

```ts src/engine/components/sequencable.ts
export type Sequence<A, C extends keyof Entity = never> = (
  world: World,
  entity: TypedEntity<C | "SEQUENCABLE" | "RENDERABLE">,
  state: SequenceState<A>
) => { finished: boolean; updated: boolean };
```

## Sequencable

```ts src/engine/components/sequencable.ts
export type Sequencable = {
  states: {
    consume?: SequenceState<ConsumeSequence>;
    spell?: SequenceState<SpellSequence>;
    aura?: SequenceState<AuraSequence>;
    drop?: SequenceState<DropSequence>;
    weather?: SequenceState<WeatherSequence>;
    splash?: SequenceState<EmptyObject>;
    vision?: SequenceState<VisionSequence>;
    portal?: SequenceState<PortalSequence>;
    perish?: SequenceState<PerishSequence>;
    pointer?: SequenceState<PointerSequence>;
    marker?: SequenceState<MarkerSequence>;
    message?: SequenceState<MessageSequence>;
    decay?: SequenceState<DecaySequence>;
    evaporate?: SequenceState<EvaporateSequence>;
    vanish?: SequenceState<VanishSequence>;
    burn?: SequenceState<BurnSequence>;
    freeze?: SequenceState<FreezeSequence>;
    smoke?: SequenceState<SmokeSequence>;
    flash?: SequenceState<FlashSequence>;
    dispose?: SequenceState<DisposeSequence>;
    revive?: SequenceState<ReviveSequence>;
    collect?: SequenceState<CollectSequence>;
    unlock?: SequenceState<UnlockSequence>;
    focus?: SequenceState<FocusSequence>;
    melee?: SequenceState<MeleeSequence>;
    condition?: SequenceState<ConditionSequence>;
    arrow?: SequenceState<ArrowSequence>;
    slash?: SequenceState<SlashSequence>;
    tornado?: SequenceState<TornadoSequence>;
    branch?: SequenceState<BranchSequence>;
    limb?: SequenceState<LimbSequence>;
    npc?: SequenceState<NpcSequence>;
    quest?: SequenceState<QuestSequence>;
    interact?: SequenceState<InteractSequence>;
    discovery?: SequenceState<DiscoverySequence>;
    dialog?: SequenceState<DialogSequence>;
    progress?: SequenceState<ProgressSequence>;
    xp?: SequenceState<XpSequence>;
    vortex?: SequenceState<VortexSequence>;
    fountain?: SequenceState<FountainSequence>;
    popup?: SequenceState<PopupSequence>;
  };
};
```
