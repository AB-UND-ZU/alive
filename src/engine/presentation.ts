import type { Conditionable } from "./components/conditionable";
import type { SpriteRef } from "./components/sprite";
import type { TypedEntity } from "./entities";
import type { World } from "./ecs";
import type { SequenceState, XpSequence } from "./components/sequencable";

// Visual timers may cross a world turn between two snapshots. Keep the
// projection separate from the generation used by gameplay and replay.
export const projectedTurns = new WeakMap<World, number>();
export const displayTurn = (world: World) =>
  Math.max(world.metadata.gameEntity.RENDERABLE.generation, projectedTurns.get(world) ?? -Infinity);

export const presentationNames = new Set([
  "menuNpc",
  "wormRoom",
  "changeRadius",
  "chargeSlash",
  "chargeSpear",
  "castBeam1",
  "acquireXp",
  "soulRespawn",
  "swordAttack",
  "artilleryWarning",
  "giantMegaSpell",
  "giantRingSpikes",
  "giantAscension",
  "giantDemolition",
  "levelUp",
  "fountainSplash",
  "toolCondition",
  "hookCondition",
  "zapCondition",
  "blockCondition",
  "shovelCondition",
  "buildCondition",
  "castBolt1",
  "castBlast",
  "castDash",
  "castWave1",
  "trapAura",
  "totemAura",
  "lightningFlash",
  "unitFreeze",
  "unitLimbs",
  "creatureVanish",
  "creatureDecay",
  "creatureEvaporate",
  "doorUnlock",
  "itemCollect",
  "flaskConsume",
  "tornadoSpin",
  "weatherStorm",
  "smokeWind",
  "vortexDots",
  "focusCircle",
  "pointerArrow",
  "bubbleSplash",
  "fireBurn",
  "amountMarker",
  "transientMessage",
  "displayPopup",
  "discoveryIdle",
  "popupInteract",
  "dialogText",
]);

export const completedPresentations = new WeakSet<object>();
export const pendingHooks = new WeakMap<object, NonNullable<Conditionable["hook"]>>();
export const previewOwners = new WeakMap<object, TypedEntity<"RENDERABLE" | "SEQUENCABLE">>();
export const previewImpacts = new WeakMap<object, { advance: (age: number) => void; clear: () => void }>();
export const pendingMana = new WeakMap<TypedEntity, number>();
export const previewSequences = new WeakSet<object>();
export const riding = new WeakMap<TypedEntity, boolean>();
export const pendingPlots = new WeakMap<TypedEntity, import("./components/position").Position>();
export const toolSwings = new WeakMap<object, {
  target: TypedEntity;
  facing: import("./components/orientable").Orientation;
  started: number;
  remaining: number;
  pending: boolean;
  cancel?: () => void;
  impact?: () => void;
}>();
export const xpRecipients = new WeakMap<SequenceState<XpSequence>, TypedEntity>();
export const pendingXp = new WeakMap<TypedEntity, number>();
export const pendingPickups = new WeakMap<TypedEntity, number>();
export const predictedBarOffset = new WeakMap<TypedEntity, number>();
export const predictedHealth = new WeakMap<TypedEntity, number>();
export const pendingStrikes = new WeakMap<TypedEntity, number>();
export const presentationFacings = new WeakMap<TypedEntity, import("./components/orientable").Orientation>();
export const presentationSprites = new WeakMap<TypedEntity, SpriteRef>();
export const presentationGenerations = new WeakMap<object, number>();

export const notifyPresentations = (world: World) => {
  const render = world.metadata.renderEntity;
  presentationGenerations.set(render, (presentationGenerations.get(render) || 0) + 1);
  for (const listener of Object.values(world.metadata.listeners)) listener();
};

export const presentations = new WeakMap<
  World,
  Map<number, Record<string, SequenceState<any>>>
>();
export const getPresentations = (world: World) => {
  let local = presentations.get(world);
  if (!local) presentations.set(world, (local = new Map()));
  return local;
};

export const getBrightness = (world: World | null, entity?: TypedEntity | null) =>
  (world && entity && entity.SEQUENCABLE?.states.vision &&
    presentations.get(world)?.get(world.getEntityId(entity))?.vision?.args.brightness as number | undefined)
    ?? entity?.LIGHT?.brightness;

export const presentationTabs = [
  "info",
  "talk",
  "buy",
  "sell",
  "craft",
  "forge",
  "build",
  "brew",
  "quest",
  "inspect",
  "stats",
  "gear",
  "equip",
  "use",
  "map",
  "class",
  "style",
  "warp",
  "chat",
  "server",
  "load",
  "plant",
  "credits",
  "dialog",
] as const;
const popupTabs = new Set<string>(presentationTabs);

export const isPresentationSequence = (
  entity: TypedEntity,
  state: SequenceState<any>
) =>
  presentationNames.has(state.name) &&
  (state.name !== "dialogText" || !!entity.TOOLTIP) &&
  (state.name !== "displayPopup" ||
    (!!entity.POPUP &&
      !entity.POPUP.sprite &&
      popupTabs.has(entity.POPUP.tabs[entity.POPUP.horizontalIndex])));
