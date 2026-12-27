import type { TypedEntity } from "./entities";
import type { World } from "./ecs";
import type { SequenceState, SlashSequence } from "./components/sequencable";

export const presentationNames = new Set([
  "menuNpc",
  "chargeSlash",
  "chargeSpear",
  "castBeam1",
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

export const presentationGenerations = new WeakMap<object, number>();

export const presentations = new WeakMap<
  World,
  Map<number, Record<string, SequenceState<any>>>
>();
export const inputFeedback = new WeakMap<World, { actor: number; particles: number[] }>();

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
  (state.name !== "chargeSlash" || !(state.args as SlashSequence).sweep) &&
  (state.name !== "dialogText" || !!entity.TOOLTIP) &&
  (state.name !== "displayPopup" ||
    (!!entity.POPUP &&
      !entity.POPUP.sprite &&
      popupTabs.has(entity.POPUP.tabs[entity.POPUP.horizontalIndex])));
