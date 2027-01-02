import type { Destination } from "../../game/levels/generation";
import type { Movable } from "./movable";
import type { Entity, EntityId, TypedEntity } from "../entities";
import { World } from "../ecs";
import * as sequences from "../../game/assets/sequences";
import { Orientation } from "./orientable";
import { Sprite, SpriteRef } from "./sprite";
import { Position } from "./position";
import { Viewable } from "./viewable";
import { Light } from "./light";
import { Element, Item, Material } from "./item";
import { Popup } from "./popup";
import { Liquid } from "./liquid";
import { Castable, MarkerType } from "./castable";
import { Weather } from "../systems/water";
import { Vanishable } from "./vanishable";

type EmptyObject = Record<string, never>;

export type ConsumeSequence = Required<Pick<Item, "consume" | "material" | "stat">>;
export type DropSequence = {
  height: number;
  fast: boolean;
  type: Exclude<Liquid["type"], "bubble">;
};
export type RainBatch = [timestamp: number, center: number, count: number, seed: number];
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
export const sharesWeatherDrops = (weather: WeatherSequence) =>
  !!weather.local || (weather.type === "rain" && weather.intensity !== 0);

export type PortalSequence = {
  traveler: number;
  movable: Movable;
  destination: Destination;
};
export type VisionSequence = {
  light?: Light;
  previousLight?: Light;
  brightness?: number;
  fast: boolean;
};
export type PerishSequence = { fast: boolean };
export type PointerSequence = {
  target?: number;
  lastOrientation?: Orientation;
};
export type MarkerSequence = {
  amount: number;
  type: MarkerType;
  orientation?: Orientation;
};
export type Message = {
  line: Sprite[];
  orientation: Orientation;
  fast: boolean;
  delay: number;
  stack?: number;
  shared?: boolean;
};
export type MessageSequence = {
  messages: Message[];
  index: number;
  lastMessage: number;
};
export type DecaySequence = { fast: boolean };
export type EvaporateSequence = { fast: boolean; sprite: Sprite };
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
export type BurnSequence = {
  combustion?: { factor: number; remaining: number };
  generation: number;
  castable?: number;
  exertable?: number;
  igniter?: number;
  lastAffected?: Castable["affected"][number];
};
export type FreezeSequence = {
  total: number;
};
export type SmokeSequence = {
  generation: number;
  extinguish: number;
  simmer: boolean;
};
export type FlashSequence = {
  targets: Position[];
  color?: string;
  duration?: number;
  sound?: boolean;
  blink?: { intervals: number[]; sprites?: SpriteRef[] };
};
export type DisposeSequence = { iceCaster?: number; delay?: number; warning?: SpriteRef };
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
export type CollectSequence = {
  origin: Position;
  itemId: number;
  drop: boolean;
  landed?: boolean; // visual contact before the next inventory update
  delay?: number;
  amount: number;
};
export type UnlockSequence = { origin: Position; item: Item };
export type FocusSequence = EmptyObject;
export type MeleeSequence = {
  tick: number;
  facing: Orientation;
  rotate: boolean;
  pose?: Orientation;
};
export type ConditionSequence = {
  tossed?: boolean;
  showBait?: boolean;
  catching?: boolean;
  scratches?: { color: string; orientation: Orientation }[];
  modifier: number;
  material: Material;
  orientation?: Orientation;
};
export type SpellSequence = {
  element?: Element;
  material?: Material;
  progress: number;
  memory?: any;
  duration: number;
  range: number;
  areas: number[];
};
export type AuraSequence = SpellSequence & { delay: number };
export type ArrowSequence = { origin: Position; range: number; caster: number };
export type SlashSweep = {
  offset: Position;
  sprite: SpriteRef;
  areas: Position[];
  exertables?: number[];
};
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
export type BranchSequence = {
  threshold: number;
  limbs: number[];
  grow: boolean;
  shrink?: number;
};
export type LimbSequence = {
  type?: "wormMouth" | "golemFist";
  offsets?: Position[];
  orientation?: Orientation;
  position: Position;
  areas: number[];
};
export type NpcSequence = {
  step: string;
  lastStep?: string;
  memory: any;
  artillery?: { marker: number; started: number; offset?: Position; rising?: boolean };
  rising?: boolean;
};
export type QuestSequence = {
  step: string;
  lastStep?: string;
  memory: any;
  giver?: number;
};
export type InteractSequence = {
  owner?: number;
  active: boolean;
  orientation: Orientation;
  generation: number;
  text: string;
  sprite: Sprite;
  offset: Position;
};
export type DiscoverySequence = {
  idle: Sprite;
  timestamp: number;
  hidden: boolean;
  force?: boolean;
};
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
export type XpSequence = {
  recipient?: number;
  dots?: Partial<Record<Orientation, Position>>;
  previous?: Partial<Record<Orientation, Position>>;
  generation: number;
  offering?: { pet?: number; owner: number };
};
export type VortexSequence = { generation: number };
export type FountainSequence = {
  generation: number;
  entered?: number;
  healed?: number;
  healingDrops?: number[];
  offset?: number;
  // Positive when healing starts, negative when it stops.
  healingTurn?: number;
};
export type ProgressSequence = {
  level: number;
  note: number;
  ring: number;
  xp: number;
  maxXp: number;
  maxMp: number;
  maxHp: number;
};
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
export type Sequence<A, C extends keyof Entity = never> = (
  world: World,
  entity: TypedEntity<C | "SEQUENCABLE" | "RENDERABLE">,
  state: SequenceState<A>
) => { finished: boolean; updated: boolean };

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

export const SEQUENCABLE = "SEQUENCABLE";
export const SEQUENCABLE_ACTIVE = "SEQUENCABLE_ACTIVE";

export const hasStates = (sequencable: Sequencable) => {
  for (const _ in sequencable.states) return true;
  return false;
};

export default function addSequencable(
  world: World,
  entity: TypedEntity,
  sequencable: Sequencable
) {
  world.addComponentToEntity(entity, SEQUENCABLE, sequencable);
}
