import { writing } from "../../engine/changes";
import { createRng } from "../math/rng";
import { tooltipCooldown } from "../../engine/systems/text";
import { getClosestPlayer, getPopupPlayer, getScriptPlayer, getLocalPlayer, getInteraction } from "../../engine/players";
import { noteEffect } from "../../engine/effectEvents";
import { mapCellBase, mapData, mapView } from "../../engine/mapPresentation";
import { tornadoSpeed } from "../../engine/systems/tornado";
import { beamSpeed, beamSpacing, blastSpeed, waveSpeed } from "../balancing/abilities";
import { petLevels } from "../balancing/pets";
import { gainPetXp, petRespawnOffset, petSkillSprite, setPetDialog } from "../../engine/systems/petCare";
import { inPetAuraRange } from "../../engine/systems/petSkills";
import { TAMEABLE } from "../../engine/components/tameable";
import { homingSprite } from "../../engine/systems/homing";
import { customSprite, resolveSprite, spriteRef } from "./spriteIds";
import type { World } from "../../engine";
import type { SequenceState } from "../../engine/components/sequencable";
import { getPopupInputs, isPopupViewCurrent, PopupView } from "./popupView";
import { RESTORABLE } from "../../engine/components/restorable";
import { bumpEntity, previewBump } from "../../engine/motion";
import { carryPet, landPets } from "../../engine/systems/vessel";
import { warnOn, warnOff } from "./sprites/particles";
import { aim, getMotion, getRenderedPosition, sampleMotion, setParticleMotion, updateCameraMotion } from "../../engine/motion";
import { isImmersible } from "../../engine/systems/immersion";
import { displayTurn, pendingHooks, pendingPlots, pendingStrikes, predictedHealth, previewSequences, toolSwings, xpRecipients } from "../../engine/presentation";
import { displaySpriteBuilder } from "./spriteBuilder";
import { completeChatCommand } from "./cheatCommands";
import { NPC } from "../../engine/components/npc";
import { getWarpMap, portalDuration, warpBlink } from "./warp";
import { getUpdateDetails } from "./updates";
import { IDENTIFIABLE } from "../../engine/components/identifiable";
import {
  decayHeight,
  dialogHeight,
  effectHeight,
  floatHeight,
  fixedHeight,
  focusHeight,
  fogHeight,
  idleHeight,
  immersibleHeight,
  interactHeight,
  lootHeight,
  objectHeight,
  particleHeight,
  selectionHeight,
  tooltipHeight,
  terrainHeight,
  transientHeight,
  wireHeight,
} from "../../renderers/interface/segments";
import { entities } from "../../engine";
import { DROPPABLE, DROPPABLE_PENDING } from "../../engine/components/droppable";
import {
  Equipment,
  EQUIPPABLE,
  slots,
} from "../../engine/components/equippable";
import { Focusable, FOCUSABLE } from "../../engine/components/focusable";
import { Inventory, INVENTORY } from "../../engine/components/inventory";
import { ITEM, ItemStats } from "../../engine/components/item";
import { LEVEL } from "../../engine/components/level";
import { LIGHT } from "../../engine/components/light";
import { LOOTABLE } from "../../engine/components/lootable";
import { MELEE } from "../../engine/components/melee";
import {
  ORIENTABLE,
  Orientation,
  orientationPoints,
  orientations,
} from "../../engine/components/orientable";
import { PARTICLE } from "../../engine/components/particle";
import { Position, POSITION } from "../../engine/components/position";
import { RENDERABLE } from "../../engine/components/renderable";
import { REVIVABLE } from "../../engine/components/revivable";
import { Sprite, SPRITE, SpriteRef } from "../../engine/components/sprite";
import { TOOLTIP } from "../../engine/components/tooltip";
import { getPlayerFocus } from "../../engine/utils";
import { isUnlocked } from "../../engine/systems/action";
import {
  addToInventory,
  carriesLoot,
  collectedDrop,
  isEmpty,
} from "../../engine/systems/collect";
import {
  calculateHealing,
  getEntityDisplayStats,
  getLimbs,
  getRoot,
  getStructure,
  isDead,
  isFriendlyFire,
  isTribe,
} from "../../engine/systems/damage";
import {
  disposeEntity,
  disposeParticles,
  getCellEntities,
  moveEntity,
  registerEntity,
} from "../../engine/systems/map";
import { rerenderEntity } from "../../engine/systems/renderer";
import {
  castSpell,
  getSelectedConstruction,
  openDoor,
} from "../../engine/systems/trigger";
import { brighten, colors, darken, goldGolemColors } from "../../game/assets/colors";
import {
  add,
  clamp,
  choice,
  chunked,
  combine,
  copy,
  distribution,
  getDistance,
  lerp,
  normalize,
  random,
  range,
  repeat,
  reversed,
  shuffle,
  signedDistance,
} from "../math/std";
import {
  iterations,
  pixelCircle,
  pointToDegree,
  reversedIterations,
} from "../math/tracing";
import {
  decay,
  fire,
  ghost,
  none,
  emptyBottle,
  bubbleUp,
  bubbleRight,
  bubbleDown,
  bubbleLeft,
  shoutUp,
  shoutRight,
  shoutDown,
  shoutLeft,
  smokeLight,
  smokeThick,
  levelProgress,
  freeze,
  xpDot,
  bubble,
  rain,
  crackle,
  keyHole,
  portalBackdrop,
  portalEntered,
  fountain,
  fountainDrop,
  soil,
  soilWet,
  fountainHeal,
  fountainHealing,
  meleeHit,
  magicHit,
  missing,
  weaponSlot,
  offhandSlot,
  ringSlot,
  amuletSlot,
  compassSlot,
  torchSlot,
  spellSlot,
  skillSlot,
  times,
  tombstone1,
  kills,
  portal,
  portalVortex,
  delay,
  popupActive,
  emptyFlask,
  emptyPotion,
  popupBlocked,
  star,
  blocked,
  woodChest,
  snowflake,
  bootsSlot,
  zapParticle,
  mapSlot,
  mapZoom1,
  mapZoom2,
  mapZoom3,
  mapPlayer,
  mapZoom4,
  oakBranchSide,
  oakBranchCorner,
  oakBranchEnd,
  oakBranchSplit,
  oakLoopSide,
  oakLoopCorner,
  wormMouthCornerLeft,
  wormMouthCornerRight,
  wormMouthSideLeft,
  wormMouthCenter,
  wormMouthSideRight,
  vanishGrow0,
  vanishGrow1,
  vanishGrow2,
  vanishGrow3,
  vanishGrow4,
  vanishGrow5,
  vanishShrink0,
  vanishShrink1,
  vanishShrink2,
  vanishEvaporate,
  golemStrikeUp,
  golemStrikeUpRight,
  golemStrikeRight,
  golemStrikeRightDown,
  golemStrikeDown,
  golemStrikeDownLeft,
  golemStrikeLeft,
  golemStrikeLeftUp,
  interactBar,
  interactLeft,
  interactRight,
  auraEdge,
  tooltipLine,
  enemyLine,
  allyLine,
  lightningSide,
  lightninCorner,
  zapSwordParticle,
  healHit,
  trueHit,
  toolSlot,
  ninePlus,
  ninePlusWhite,
  bait,
  wire,
  emptySlot,
  caret,
  craftCenterTop,
  scroll,
  craftDownLeft,
  craftDown,
  craftLeft,
  craftLeftActive,
  craftDownLeftActive,
  craftDownActive,
  forgeHammer,
  forgeHandle,
  coin,
  popupCenterStart,
  popupCenterEnd,
  popupSide,
  forgeMiss,
  forgeHit,
  buildCenterTop,
  buildDown,
  buildDownActive,
  buildDownLeft,
  buildDownLeftActive,
  buildLeft,
  buildLeftActive,
  repair,
  build,
} from "./sprites";
import {
  ArrowSequence,
  BurnSequence,
  CollectSequence,
  ConsumeSequence,
  DecaySequence,
  DialogSequence,
  DiscoverySequence,
  DisposeSequence,
  FocusSequence,
  FountainSequence,
  FreezeSequence,
  MarkerSequence,
  MeleeSequence,
  Message,
  MessageSequence,
  PerishSequence,
  PointerSequence,
  PopupSequence,
  ProgressSequence,
  ReviveSequence,
  SEQUENCABLE,
  Sequence,
  SlashSequence,
  SmokeSequence,
  SpellSequence,
  TornadoSequence,
  UnlockSequence,
  VisionSequence,
  PortalSequence,
  VortexSequence,
  XpSequence,
  WeatherSequence,
  RainBatch,
  sharesWeatherDrops,
  ConditionSequence,
  BranchSequence,
  LimbSequence,
  VanishSequence,
  EvaporateSequence,
  InteractSequence,
  AuraSequence,
  FlashSequence,
} from "../../engine/components/sequencable";
import { SOUL } from "../../engine/components/soul";
import { VIEWABLE } from "../../engine/components/viewable";
import { MOVABLE } from "../../engine/components/movable";
import { REFERENCE } from "../../engine/components/reference";
import {
  getProjectiles,
  getShootable,
  getStackableArrow,
  isBouncable,
} from "../../engine/systems/ballistics";
import { PROJECTILE } from "../../engine/components/projectile";
import { groundShadow, SHADOWABLE } from "../../engine/components/shadowable";
import { STATS } from "../../engine/components/stats";
import {
  findPath,
  invertOrientation,
  orientationDelta,
  relativeOrientations,
  rotateOrientation,
} from "../math/path";
import { TEMPO } from "../../engine/components/tempo";
import { EXERTABLE } from "../../engine/components/exertable";
import {
  consumptionConfigs,
  displayedAmount,
  getEffectiveStatLimit,
  getItemConsumption,
} from "../../engine/systems/consume";
import {
  decayTime,
  decayDelay,
  popupDelay,
  contentDelay,
  renderPopup,
  queueMessage,
  displayPopupView,
  frameHeight,
  frameWidth,
  getItemSprite,
  getQuickItemSprite,
  getItemBaseSprite,
  getLootDelay,
  lootSpeed,
  scrolledVerticalIndex,
  createUnitName,
  createItemName,
  getClassSprite,
  questWidth,
  rewardWidth,
  hookSpeed,
} from "./utils";
import { getItemDescription } from "./descriptions";
import { getEntityDescription } from "./descriptions";
import { entitySprites } from "./descriptions";
import { PLAYER } from "../../engine/components/player";
import { BELONGABLE } from "../../engine/components/belongable";
import {
  CASTABLE,
  getEmptyCastable,
  MarkerType,
} from "../../engine/components/castable";
import { BURNABLE, BURNABLE_COMBUSTED } from "../../engine/components/burnable";
import { AFFECTABLE } from "../../engine/components/affectable";
import {
  showStatGain,
  getDashDistance,
  getTrapBurstTime,
  trapBurstDuration,
  trapWarningStep,
  getWarningStep,
  glacierWarningStep,
  getExertables,
  getParticleAmount,
  hasTriggered,
} from "../../engine/systems/magic";
import { FRAGMENT } from "../../engine/components/fragment";
import { Popup, POPUP } from "../../engine/components/popup";
import {
  hasQuestBuilding,
  canRedeem,
  canSell,
  canShop,
  shopAmount,
  shopDeals,
  existingFund,
  getQuickOptions,
  getQuickSlot,
  isItemEquipped,
  gearSlots,
  gearTitles,
  getDefeated,
  getTab,
  getPickedClass,
  getTabSelections,
  getVerticalIndex,
  updatePopupSelection,
  popTabSelection,
  setVerticalIndex,
  hasCompletedTargets,
  hasReadSign,
  isInPopup,
  mapScroll,
  matchesItem,
  missingFunds,
  popupIdles,
  visibleStats,
} from "../../engine/systems/popup";
import { isMultiplayer, isTestMode } from "../../engine/mode";
import { pickupOptions, play } from "../sound";
import { extinguishEntity } from "../../engine/systems/burn";
import {
  alienPixels,
  bodyPixels,
  centerSprites,
  displayedClasses,
  hairColors,
  knightPixels,
  magePixels,
  overlay,
  pixelFrame,
  recolorLine,
  recolorPixels,
  roguePixels,
  kettlePixels,
  brewingPixels,
  centerLayer,
  anvilPixels,
} from "./pixels";
import { credits } from "./credits";
import {
  formatPlaytime,
  getSaveSummaries,
  isLoadable,
  SaveSummary,
} from "../saves";
import { brightenSprites, plot } from "./ui";
import { getItemSellPrice } from "../balancing/trading";
import {
  hittingOffset,
  hittingArea,
  getForgeOptions,
  getForgeStatus,
  hittingWidth,
  forgingCompleted,
  forgingFailed,
  forgeTicks,
  chooseForgeTarget,
  performForgeHit,
} from "../balancing/forging";
import { getItemDiff, getItemStats, spearRange } from "../balancing/equipment";
import { getCraftingDeal } from "../balancing/crafting";
import {
  getEnterable,
  getFragments,
  isInside,
  onSameLayer,
} from "../../engine/systems/enter";
import { SPAWNABLE } from "../../engine/components/spawnable";
import { hasUnlock } from "../unlocks";
import { ClassKey } from "../balancing/classes";
import { levelConfig } from "../levels";
import { getActiveViewable } from "../../renderers/interface/hooks";
import {
  getPrecipitation,
  rainDrops,
  weatherArea,
  createBubble,
  Weather,
} from "../../engine/systems/water";
import { LIQUID } from "../../engine/components/liquid";
import {
  coverSnow,
  isCampfireWarm,
  meltNearCampfire,
} from "../../engine/systems/freeze";
import { aspectRatio } from "../../renderers/interface/dimensions";
import { Harvestable, HARVESTABLE } from "../../engine/components/harvestable";
import {
  Conditionable,
  CONDITIONABLE,
} from "../../engine/components/conditionable";
import { FOG } from "../../engine/components/fog";
import { cellNames, CellType } from "../../bindings/creation";
import { ACTIONABLE } from "../../engine/components/actionable";
import { COLLIDABLE } from "../../engine/components/collidable";
import { LAYER } from "../../engine/components/layer";
import { SHOOTABLE } from "../../engine/components/shootable";
import { ATTACKABLE } from "../../engine/components/attackable";
import { generateNpcData, generateUnitData } from "../balancing/units";
import { Vanishable, VANISHABLE } from "../../engine/components/vanishable";
import { previewBounds, previewRows } from "./halfBlocks";
import {
  addBackground,
  addForeground,
  blockedInactive,
  class_,
  colorToCode,
  craft,
  focusPointers,
  createButton,
  createCountable,
  createDialog,
  createShout,
  createProgress,
  createSpriteButton,
  createText,
  discovery,
  dotted,
  forge,
  getBlockedSlot,
  getMaxCounter,
  getStatColor,
  getStatSprite,
  mergeSprites,
  parseSprite,
  rage2,
  recolorSprite,
  getFacingLayers,
  shaded,
  shop,
  stretch,
  strikethrough,
  underline,
} from "./ui";
import {
  blast,
  blockCorner1,
  blockCorner2,
  blockSide1,
  blockSide2,
  bolt,
  dash,
  edge,
  gustCorner,
  gustSide,
  slashCorner,
  slashSide,
  spearLine,
  spearTip,
  trigger,
  triggerSide,
  triggerCorner,
  trapBorder,
  waveCorner,
  waveCornerDouble,
  waveSide,
  waveSideDouble,
  windCorner,
  windSide,
} from "./templates/particles";
import {
  animateEvaporate,
  dropEntity,
  MAX_DROP_RADIUS,
} from "../../engine/systems/drop";
import {
  canPlow,
  nearWater,
  getHarvestTarget,
  playHarvest,
  isPlantable,
  performDig,
  performHarvest,
} from "../../engine/systems/harvest";
import { requireComponent, hasComponent, TypedEntity } from "../../engine/entities";
import { BUMPABLE } from "../../engine/components/bumpable";
import { artilleryImpact, createScratchParticle, drawArtilleryTrail, getSequence, hitScratchDuration } from "../../engine/systems/sequence";
import {
  getHookables,
  canExtendLine,
} from "../../engine/systems/fishing";
import { BAITABLE } from "../../engine/components/baitable";
import { SWIMMABLE } from "../../engine/components/swimmable";
import { HOOKABLE } from "../../engine/components/hookable";
import {
  harvestConditions,
  harvestScratches,
  plantConfigs,
} from "../balancing/harvesting";
import { getKeyFromIndex } from "./keyboard";
import { brewingDurationFactor, getBrewingDeal } from "../balancing/brewing";
import { Brewable, BREWABLE } from "../../engine/components/brewable";
import { Forgable, FORGABLE } from "../../engine/components/forgable";
import { REMAINABLE } from "../../engine/components/remainable";
import { getBuildTarget } from "../../engine/systems/harvest";
import { workstationSprites, buildConstructions, Construction } from "../balancing/building";
import {
  canConstruct,
  canPlot,
  getBuildingDeal,
  getPlotPreview,
} from "../../engine/systems/build";

export * from "./npcs";
export * from "./quests";

export const swordAttack: Sequence<MeleeSequence, "EQUIPPABLE" | "MELEE"> = (world, entity, state) => {
  // align sword with facing direction
  const finished =
    state.elapsed > state.args.tick / (state.args.rotate ? 0.5 : 2);
  const weaponEntity = world.getEntityByIdAndComponents(
    entity[EQUIPPABLE].weapon,
    [ORIENTABLE]
  );

  // abort if wood sword is converted to stick on entity death during animation
  if (!weaponEntity) {
    return { updated: false, finished: true };
  }
  if (world.metadata.headless) {
    if (finished) writing(entity[MELEE]).facing = undefined;
    return { finished, updated: false };
  }

  // rotate sword if needed
  const facing =
    state.args.rotate && state.elapsed < state.args.tick
      ? orientations[
          (orientations.indexOf(state.args.facing) -
            Math.floor((2 * state.elapsed) / state.args.tick) +
            4) %
            4
        ]
      : state.args.facing;
  if (world.metadata.presentation) {
    const pose = finished ? undefined : facing;
    const updated = state.args.pose !== pose;
    writing(state.args);
    state.args.pose = pose;
    return { finished, updated };
  }
  const currentFacing = weaponEntity[ORIENTABLE].facing;
  const updated = currentFacing !== facing;

  if (updated) {
    writing(weaponEntity[ORIENTABLE]).facing = facing;
    rerenderEntity(world, weaponEntity);
  }

  if (finished) {
    writing(entity[MELEE]).facing = undefined;
    writing(weaponEntity[ORIENTABLE]).facing = undefined;
    rerenderEntity(world, entity);
  }

  return { finished, updated };
};

const zapTick = 250;

export const zapCondition: Sequence<ConditionSequence, "ACTIONABLE" | "CONDITIONABLE" | "EQUIPPABLE"> = (
  world,
  entity,
  state
) => {
  const generation = Math.ceil(state.elapsed / zapTick);
  let updated = false;
  const finished =
    !entity[CONDITIONABLE].zap ||
    entity[ACTIONABLE].toolEquipped ||
    generation > state.args.modifier;
  if (world.metadata.headless) {
    if (finished) delete writing(entity[CONDITIONABLE]).zap;
    return { finished, updated };
  }

  const weaponEntity = world.getEntityByIdAndComponents(
    entity[EQUIPPABLE].weapon,
    [SPRITE]
  );

  if (!state.particles.condition) {
    const conditionParticle = entities.createParticle(world, {
      [PARTICLE]: {
        offsetX: 0,
        offsetY: 0,
        offsetZ: lootHeight,
        amount: 0,
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: weaponEntity ? zapSwordParticle : zapParticle,
    });
    writing(state.particles).condition = world.getEntityId(conditionParticle);

    if (weaponEntity) {
      const swordParticle = entities.createParticle(world, {
        [PARTICLE]: {
          offsetX: 0,
          offsetY: 0,
          offsetZ: decayHeight,
          amount: 0,
        },
        [RENDERABLE]: { generation: 1 },
        [SPRITE]: weaponEntity[SPRITE],
      });
      writing(state.particles).sword = world.getEntityId(swordParticle);
    }

    updated = true;
  }

  // blink particle
  const targetAmount = generation % 2;

  const conditionParticle = world.assertByIdAndComponents(
    state.particles.condition,
    [PARTICLE]
  );

  if (conditionParticle[PARTICLE].amount !== targetAmount) {
    writing(conditionParticle[PARTICLE]).amount = targetAmount;
    rerenderEntity(world, conditionParticle);
    updated = true;

    if (targetAmount === 1 && !finished) play(world, entity, "zap", { variant: 3 });
  }

  if (finished) {
    for (const particleName in state.particles) {
      const particleEntity = world.assertById(state.particles[particleName]);
      disposeEntity(world, particleEntity);
      delete writing(state.particles)[particleName];
    }

    // clear condition from entity
    if (!world.metadata.presentation) delete writing(entity[CONDITIONABLE]).zap;
  }

  return { finished, updated };
};

export const blockCondition: Sequence<ConditionSequence, "ACTIONABLE" | "CONDITIONABLE"> = (
  world,
  entity,
  state
) => {
  const tick = world.metadata.gameEntity[REFERENCE].tick;
  const generation = Math.ceil(state.elapsed / tick);
  let updated = false;
  const inactive =
    !entity[CONDITIONABLE].block ||
    entity[ACTIONABLE].toolEquipped ||
    generation >= state.args.modifier;

  // trim duration on popping bubble
  if (inactive && state.args.modifier > generation + 1) {
    writing(state.args);
    state.args.modifier = generation;
  }

  const finished = generation >= state.args.modifier + 1;
  if (world.metadata.headless) {
    if (inactive) delete writing(entity[CONDITIONABLE]).block;
    return { finished, updated };
  }

  const sideSprite = [
    blockSide1[state.args.material].default,
    blockSide2[state.args.material].default,
  ][generation % 2];
  const cornerSprite = [
    blockCorner1[state.args.material].default,
    blockCorner2[state.args.material].default,
  ][generation % 2];

  if (!state.particles["side-up"]) {
    for (const iteration of iterations) {
      const sidePosition = iteration.direction;
      const sideParticle = entities.createFibre(world, {
        [ORIENTABLE]: { facing: iteration.orientation },
        [PARTICLE]: {
          offsetX: sidePosition.x,
          offsetY: sidePosition.y,
          offsetZ: particleHeight,
          animatedOrigin: { x: 0, y: 0 },
          amount: 0,
          duration: tick,
        },
        [RENDERABLE]: { generation: 1 },
        [SPRITE]: sideSprite,
      });
      writing(state.particles)[`side-${iteration.orientation}`] =
        world.getEntityId(sideParticle);

      const cornerPosition = add(sidePosition, iteration.normal);
      const cornerParticle = entities.createFibre(world, {
        [ORIENTABLE]: { facing: iteration.orientation },
        [PARTICLE]: {
          offsetX: cornerPosition.x,
          offsetY: cornerPosition.y,
          offsetZ: particleHeight,
          animatedOrigin: { x: 0, y: 0 },
          amount: 0,
          duration: tick,
        },
        [RENDERABLE]: { generation: 1 },
        [SPRITE]: cornerSprite,
      });
      writing(state.particles)[`corner-${iteration.orientation}`] =
        world.getEntityId(cornerParticle);

      updated = true;
    }
  }

  // blink particles
  const targetAmount = generation % 2;

  const conditionParticle = world.assertByIdAndComponents(
    state.particles["side-up"],
    [PARTICLE]
  );

  if (conditionParticle[PARTICLE].amount !== targetAmount) {
    for (const particleName in state.particles) {
      const particleEntity = world.assertByIdAndComponents(
        state.particles[particleName],
        [PARTICLE, SPRITE]
      );
      writing(particleEntity[PARTICLE]).amount = targetAmount;
      writing(particleEntity)[SPRITE] = spriteRef(
        particleName.startsWith("side-") ? sideSprite : cornerSprite
      );
      rerenderEntity(world, particleEntity);
    }
    updated = true;

    if (!inactive) play(world, entity, "block", { variant: 4 });
  }

  // burst bubble
  if (
    inactive &&
    (conditionParticle[PARTICLE].offsetX !== 0 ||
      conditionParticle[PARTICLE].offsetY !== 0)
  ) {
    for (const particleName in state.particles) {
      const particleEntity = world.assertByIdAndComponents(
        state.particles[particleName],
        [PARTICLE, SPRITE]
      );
      writing(particleEntity[PARTICLE]).offsetX = 0;
      writing(particleEntity[PARTICLE]).offsetY = 0;
      rerenderEntity(world, particleEntity);
    }
    updated = true;

    // clear condition from entity
    if (!world.metadata.presentation) delete writing(entity[CONDITIONABLE]).block;
  }

  if (finished) {
    for (const particleName in state.particles) {
      const particleEntity = world.assertById(state.particles[particleName]);
      disposeEntity(world, particleEntity);
      delete writing(state.particles)[particleName];
    }
  }

  return { finished, updated };
};

export const toolCondition: Sequence<ConditionSequence, "ACTIONABLE" | "CONDITIONABLE" | "EQUIPPABLE" | "POSITION"> = (
  world,
  entity,
  state
) => {
  const tick = world.getEntityByIdAndComponents(entity[MOVABLE]?.reference, [
    REFERENCE,
  ])?.[REFERENCE].tick;
  let updated = false;

  const toolEntity = world.getEntityByIdAndComponents(entity[EQUIPPABLE].tool, [
    ITEM,
    SPRITE,
  ]);
  const conditionName =
    toolEntity?.[ITEM].tool && harvestConditions[toolEntity[ITEM].tool];
  const equipping = previewSequences.has(state) && state.started === undefined;
  const condition =
    conditionName && ((entity[CONDITIONABLE] as Conditionable)[conditionName] ||
      (equipping ? { modifier: 0, amount: 0, orientation: undefined } : undefined));

  const finished =
    !toolEntity ||
    !condition ||
    !conditionName ||
    !entity[ACTIONABLE].toolEquipped ||
    !tick ||
    (toolEntity?.[ITEM].tool !== "axe" &&
      toolEntity?.[ITEM].tool !== "pickaxe" &&
      toolEntity?.[ITEM].tool !== "hammer");

  // requires tool to be worn
  if (!toolEntity || !condition || !conditionName) {
    return { updated: false, finished: true };
  }

  if (finished) {
    if (!world.metadata.presentation) delete writing(entity[CONDITIONABLE])[conditionName];
    return { finished, updated };
  }

  if (!world.metadata.presentation) {
    const targetModifier = condition.modifier;
    const targetOrientation = condition.orientation as Orientation | undefined;
    const targetEntity =
      toolEntity[ITEM].tool === "hammer"
        ? getBuildTarget(world, entity, toolEntity, targetOrientation || "up")
        : getHarvestTarget(
            world,
            entity,
            toolEntity,
            targetOrientation || "up"
          );
    const progress = state.elapsed - state.args.modifier;

    if (
      targetEntity &&
      targetModifier &&
      targetModifier !== state.args.modifier &&
      targetOrientation
    ) {
      // move tool out
      writing(state.args);
      state.args.modifier = targetModifier;
      state.args.orientation = targetOrientation;
      state.args.scratches = undefined;

      updated = true;
    } else if (
      targetEntity &&
      state.args.orientation &&
      targetOrientation &&
      progress > tick / 2
    ) {
      noteEffect(world, "impact", world.getEntityId(entity), requireComponent(targetEntity, POSITION),
        [world.getEntityId(targetEntity)]);
      playHarvest(world, entity, targetEntity, toolEntity.ITEM.tool);

      if (toolEntity[ITEM].tool === "hammer") {
        const stats = requireComponent(targetEntity, STATS);
        writing(stats);
        stats.hp = Math.min(
          stats.maxHp,
          stats.hp + condition.amount
        );
        rerenderEntity(world, targetEntity);
      } else {
        // perform harvest and get entities to show scratches
        const scratchEntities = performHarvest(
          world,
          entity,
          toolEntity,
          targetEntity,
          targetOrientation
        );

        for (
          let scratchIndex = 0;
          scratchIndex < scratchEntities.length;
          scratchIndex += 1
        ) {
          const scratchEntity = scratchEntities[scratchIndex];
          const entityOrientation = relativeOrientations(
            world,
            entity[POSITION],
            requireComponent(scratchEntity, POSITION)
          )[0];
          const scratchOrientation =
            scratchIndex === 0
              ? targetOrientation || entityOrientation
              : entityOrientation || targetOrientation;
          writing(state.args);
          writing((state.args.scratches ||= [])).push({
            color: harvestScratches[(targetEntity[HARVESTABLE] as Harvestable).resource],
            orientation: scratchOrientation,
          });
        }
      }

      // move tool back
      writing(condition);
      condition.orientation = undefined;
      writing(state.args);
      state.args.orientation = undefined;
      updated = true;
    } else if (
      !state.args.orientation &&
      !targetOrientation &&
      state.args.modifier &&
      targetModifier &&
      progress > tick
    ) {
      // reset tool
      writing(condition);
      condition.modifier = 0;
      writing(state.args);
      state.args.modifier = 0;
      state.args.scratches = undefined;
      updated = true;
    }
  }

  if (world.metadata.headless) return { finished, updated };

  if (!state.particles.tool) {
    const toolParticle = entities.createFibre(world, {
      [ORIENTABLE]: {},
      [PARTICLE]: {
        offsetX: 0,
        offsetY: 0,
        offsetZ: particleHeight,
        amount: 0,
        animatedOrigin: { x: 0, y: 0 },
        duration: tick && tick / 2,
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: toolEntity[SPRITE],
    });
    writing(state.particles).tool = world.getEntityId(toolParticle);

    updated = true;
  }

  const toolParticle = world.assertByIdAndComponents(state.particles.tool, [
    ORIENTABLE,
    PARTICLE,
  ]);
  let { orientation: facing, modifier } = condition;
  let scratches = state.args.scratches;
  const swing = toolSwings.get(state);
  if (swing) {
    // The host may publish only the return stroke, or skip both halves.
    const progress = state.elapsed - swing.started;
    facing = progress <= tick / 2 ? swing.facing : undefined;
    if (!facing && swing.impact) {
      swing.impact();
      delete swing.impact;
    }
    modifier = progress <= tick ? 1 : 0;
    scratches = undefined;
    if (!facing && modifier && toolEntity.ITEM.tool !== "hammer" && swing.target.HARVESTABLE) {
      if (!swing.cancel) {
        const bumps = getLimbs(world, swing.target)
          .filter(limb => limb.BUMPABLE)
          .map(limb => previewBump(world, limb, swing.facing));
        bumps.forEach(finish => finish());
        writing(swing).cancel = () => bumps.forEach(finish => finish(true));
      }
      scratches = [{
        color: harvestScratches[swing.target.HARVESTABLE.resource],
        orientation: swing.facing,
      }];
    }
    // A round trip can outlast the swing. Keep the predicted resource count until settlement.
    if (!swing.pending && !modifier && !condition.modifier && !state.args.scratches) toolSwings.delete(state);
  }
  const delta = facing ? orientationPoints[facing] : { x: 0, y: 0 };
  if (toolParticle[PARTICLE].offsetX !== delta.x || toolParticle[PARTICLE].offsetY !== delta.y ||
      (!modifier && toolParticle[ORIENTABLE].facing)) {
    writing(toolParticle[PARTICLE]).offsetX = delta.x;
    writing(toolParticle[PARTICLE]).offsetY = delta.y;
    if (facing || !modifier) writing(toolParticle[ORIENTABLE]).facing = facing;
    rerenderEntity(world, toolParticle);
    updated = true;
  }
  if (scratches && !state.particles["scratch-0"]) {
    scratches.forEach(({ orientation, color }, index) => {
      const delta = orientationPoints[orientation];
      writing(state.particles)[`scratch-${index}`] = world.getEntityId(
        createScratchParticle(world, delta, delta, color, tick / 2)
      );
    });
    updated = true;
  } else if (!scratches) {
    for (const name in state.particles) {
      if (!name.startsWith("scratch-")) continue;
      disposeEntity(world, world.assertById(state.particles[name]));
      delete writing(state.particles)[name];
      updated = true;
    }
  }

  return { finished, updated };
};

export const shovelCondition: Sequence<ConditionSequence, "ACTIONABLE" | "CONDITIONABLE" | "EQUIPPABLE" | "POSITION"> = (
  world,
  entity,
  state
) => {
  const tick = world.getEntityByIdAndComponents(entity[MOVABLE]?.reference, [
    REFERENCE,
  ])?.[REFERENCE].tick;
  let updated = false;

  const toolEntity = world.getEntityByIdAndComponents(entity[EQUIPPABLE].tool, [
    ITEM,
    SPRITE,
  ]);
  const conditionName =
    toolEntity?.[ITEM].tool && harvestConditions[toolEntity[ITEM].tool];

  const harvestSpeed = tick && tick - 50;
  const finished =
    !conditionName ||
    !entity[ACTIONABLE].toolEquipped ||
    (!entity[CONDITIONABLE][conditionName] && !previewSequences.has(state)) ||
    !harvestSpeed ||
    state.elapsed > harvestSpeed ||
    toolEntity?.[ITEM].tool !== "shovel";

  // requires tool to be worn
  if (!toolEntity || !conditionName) {
    return { updated: false, finished: true };
  }

  if (state.particles.soil) {
    const position = getRenderedPosition(entity);
    const origin = state.args.soil!;
    return { finished: position.x !== origin.x || position.y !== origin.y, updated: false };
  }
  if (!world.metadata.headless && !state.particles.tool) {
    const toolParticle = entities.createParticle(world, {
      [PARTICLE]: {
        offsetX: 0,
        offsetY: 0,
        offsetZ: particleHeight,
        amount: 0,
        animatedOrigin: { x: 0, y: -1 },
        duration: harvestSpeed,
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: toolEntity[SPRITE],
    });
    writing(state.particles).tool = world.getEntityId(toolParticle);

    updated = true;
  }

  if (finished && previewSequences.has(state)) {
    if (entity.BUMPABLE) previewBump(world, entity, "down")();
    const position = getRenderedPosition(entity);
    if (canPlow(world, entity, position)) {
      // Keep a cosmetic tile until the host replaces or rejects the condition.
      disposeParticles(world, state);
      const tile = entities.createParticle(world, {
        [PARTICLE]: { offsetX: 0, offsetY: 0, offsetZ: terrainHeight, amount: 1 },
        [RENDERABLE]: { generation: 1 },
        [SPRITE]: nearWater(world, position) ? soilWet : soil,
      });
      writing(state.args);
      state.args.soil = copy(position);
      writing(state.particles).soil = world.getEntityId(tile);
      return { finished: false, updated: true };
    }
  }
  if (finished && !world.metadata.presentation) {
    play(world, entity, "dig");
    performDig(world, entity, toolEntity);
    noteEffect(world, "presentation", world.getEntityId(entity), entity[POSITION]);

    if (entity[BUMPABLE]) {
      bumpEntity(world, entity, "down");
      rerenderEntity(world, entity);
    }

    disposeParticles(world, state);
    delete writing(entity[CONDITIONABLE])[conditionName];
  }

  return { finished, updated };
};

export const buildCondition: Sequence<ConditionSequence, "ACTIONABLE" | "CONDITIONABLE" | "EQUIPPABLE" | "ORIENTABLE" | "POSITION"> = (
  world,
  entity,
  state
) => {
  let updated = false;
  const size = world.metadata.gameEntity[LEVEL].size;
  const worldGeneration = displayTurn(world);
  const showPreview = worldGeneration % 2 === 0;

  const toolEntity = world.getEntityByIdAndComponents(entity[EQUIPPABLE].tool, [
    ITEM,
    SPRITE,
  ]);
  const conditionName = "build";
  const condition = (entity[CONDITIONABLE] as Conditionable)[conditionName];
  const construction = getSelectedConstruction(world, entity);

  const finished =
    !toolEntity ||
    !construction ||
    !conditionName ||
    !entity[ACTIONABLE].toolEquipped ||
    !condition ||
    toolEntity?.[ITEM].tool !== "hammer";

  // requires tool to be worn
  if (!toolEntity || !construction || !condition) {
    return { updated: false, finished: true };
  }
  if (world.metadata.headless) {
    if (finished) delete writing(entity[CONDITIONABLE])[conditionName];
    return { finished, updated };
  }

  const orientation = (entity[ORIENTABLE].facing || "up") as Orientation;
  const delta = orientationPoints[orientation];
  const target = combine(size, entity[POSITION], delta);

  if (!state.particles.preview) {
    const previewParticle = entities.createParticle(world, {
      [PARTICLE]: {
        offsetX: delta.x,
        offsetY: delta.y,
        offsetZ: particleHeight,
        amount: 0,
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: none,
    });
    writing(state.particles).preview = world.getEntityId(previewParticle);

    updated = true;
  }

  const previewParticle = world.assertByIdAndComponents(
    state.particles.preview,
    [PARTICLE]
  );

  const placement = pendingPlots.get(entity);
  const placed = placement?.x === target.x && placement.y === target.y;
  const plottable = canPlot(world, entity, target);
  const targetAmount = placed ? 2 : showPreview
    ? plottable
      ? -condition.modifier
      : undefined
    : 1;

  if (previewParticle[PARTICLE].amount !== targetAmount) {
    writing(previewParticle)[SPRITE] = spriteRef(
      placed ? plot : showPreview
        ? plottable
          ? getPlotPreview(world, construction, condition.modifier, target)
          : addBackground([blocked], colors.black)[0]
        : none
    );
    writing(previewParticle[PARTICLE]).amount = targetAmount;
    rerenderEntity(world, previewParticle);
    updated = true;
  }

  if (state.args.orientation !== orientation) {
    writing(previewParticle[PARTICLE]).offsetX = delta.x;
    writing(previewParticle[PARTICLE]).offsetY = delta.y;
    rerenderEntity(world, previewParticle);
    updated = true;
  }

  if (finished) {
    disposeEntity(world, previewParticle);
    delete writing(state.particles).preview;
    if (!world.metadata.presentation) delete writing(entity[CONDITIONABLE])[conditionName];
  }

  return { finished, updated };
};

export const hookCondition: Sequence<ConditionSequence, "CONDITIONABLE" | "EQUIPPABLE" | "POSITION"> = (
  world,
  entity,
  state
) => {
  const size = world.metadata.gameEntity[LEVEL].size;
  const condition = pendingHooks.get(state) ?? (entity[CONDITIONABLE] as Conditionable).hook;
  const entityId = world.getEntityId(entity);
  const isCatching = state.args.catching ?? state.args.modifier <= 0;
  const catchGeneration =
    isCatching && condition
      ? Math.ceil((state.elapsed - condition.generation) / hookSpeed)
      : 0;
  let updated = false;
  const finished = !condition || catchGeneration > condition.modifier + 1;

  const hookEntity = world.getEntityByIdAndComponents(entity[EQUIPPABLE].tool, [
    SPRITE,
    ITEM,
  ]);

  if (!hookEntity || !condition || finished) {
    if (!world.metadata.presentation) delete writing(entity[CONDITIONABLE]).hook;
    return { finished: true, updated };
  }

  const hookGeneration = isCatching
    ? condition.modifier
    : state.args.tossed
    ? Math.ceil((state.elapsed - condition.generation) / hookSpeed)
    : 0;

  if (!state.args.tossed && condition.orientation) {
    writing(state.args);
    state.args.tossed = true;
    if (!world.metadata.presentation) {
      writing(condition);
      condition.generation = state.elapsed;
      condition.amount = -1;
      play(world, entity, "fish", { variant: 1 });
    }
  }

  const baitEntity = world
    .getEntities([BAITABLE, POSITION])
    .find((entity) => entity[BAITABLE].caster === entityId);
  if (!world.metadata.presentation && condition.orientation) {
    const delta = orientationPoints[condition.orientation];
    if (!isCatching) {
      for (
        let wireLength = condition.amount + 1;
        wireLength < hookGeneration && wireLength <= condition.modifier;
        wireLength += 1
      ) {
        writing(condition);
        condition.amount = wireLength;
        updated = true;

        if (wireLength >= condition.modifier) break;

        if (!canExtendLine(world, entity[POSITION], condition.orientation, wireLength)) {
          writing(condition);
          condition.modifier = wireLength;
          break;
        }
      }
      if (condition.amount === condition.modifier && hookGeneration > condition.amount + 1 && !baitEntity) {
        const baitStats = getItemStats(hookEntity[ITEM]);
        const baitEntity = entities.createBait(world, {
          [BAITABLE]: { caster: entityId, amount: baitStats.fishing },
          [BUMPABLE]: { generation: 0 },
          [FOG]: { type: "object", visibility: "hidden" },
          [LIGHT]: { darkness: 0, brightness: 0, visibility: 2 },
          [POSITION]: combine(size, entity[POSITION], {
            x: delta.x * condition.amount,
            y: delta.y * condition.amount,
          }),
          [RENDERABLE]: { generation: 1 },
          [SPRITE]: bait,
          [SWIMMABLE]: { swimming: false },
        });
        registerEntity(world, baitEntity);
        play(world, baitEntity, "fish", { actor: entity, variant: 2 });

        updated = true;
      }
    } else {
      if (baitEntity) {
        writing(state.args);
        state.args.showBait = !world.getEntityById(baitEntity[BAITABLE].caught);
        disposeEntity(world, baitEntity);
        updated = true;
      }
      for (
        let wireLength = condition.modifier + state.args.modifier;
        wireLength >= 0 && state.args.modifier * -1 < catchGeneration;
        wireLength -= 1
      ) {
        const previous = {
          x: delta.x * (wireLength + 1),
          y: delta.y * (wireLength + 1),
        };
        const offset = {
          x: delta.x * wireLength,
          y: delta.y * wireLength,
        };
        const target = combine(size, entity[POSITION], offset);
        writing(state.args);
        state.args.modifier = wireLength - condition.modifier - 1;

        // move catch
        const caughtEntity = getHookables(
          world,
          combine(size, entity[POSITION], previous)
        ).filter((hookable) => hookable[HOOKABLE].catching === entityId)[0];

        if (caughtEntity && wireLength > 0) {
          moveEntity(world, caughtEntity, target);
          rerenderEntity(world, caughtEntity);
        } else if (caughtEntity && wireLength === 0) {
          writing(caughtEntity[HOOKABLE]).hooked = undefined;
          writing(caughtEntity[HOOKABLE]).catching = undefined;
          writing(caughtEntity[HOOKABLE]).escaping = false;
          rerenderEntity(world, caughtEntity);
        }

        updated = true;
      }
    }
  }

  if (world.metadata.headless) return { finished, updated };
  if (!state.particles.tool) {
    const toolParticle = entities.createFibre(world, {
      [ORIENTABLE]: {},
      [PARTICLE]: {
        offsetX: 0,
        offsetY: 0,
        offsetZ: idleHeight,
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: hookEntity[SPRITE],
    });
    writing(state.particles).tool = world.getEntityId(toolParticle);

    updated = true;
  }

  const toolParticle = world.assertByIdAndComponents(state.particles.tool, [
    ORIENTABLE,
    PARTICLE,
  ]);

  // toss bait
  if (!toolParticle[ORIENTABLE].facing && condition.orientation) {
    writing(toolParticle[ORIENTABLE]).facing = condition.orientation;
    updated = true;
    const baitParticle = entities.createFibre(world, {
      [ORIENTABLE]: {},
      [PARTICLE]: {
        offsetX: 0,
        offsetY: 0,
        offsetZ: particleHeight,
        animatedOrigin: { x: 0, y: 0 },
        duration: hookSpeed,
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: bait,
    });
    writing(state.particles).bait = world.getEntityId(baitParticle);
  }

  const baitParticle = world.getEntityByIdAndComponents(state.particles.bait, [
    PARTICLE,
  ]);
  if (condition.orientation && baitParticle) {
    const delta = orientationPoints[condition.orientation];
    const length = isCatching
      ? Math.max(0, condition.modifier - catchGeneration + 1)
      : Math.min(condition.modifier, Math.max(0, hookGeneration));
    // The projected line can land before the bait row arrives.
    const visible = isCatching ? !!state.args.showBait :
      !baitEntity && (world.metadata.presentation || hookGeneration <= condition.modifier + 1);
    const sprite = visible ? bait : none;
    if (baitParticle[SPRITE]?.id !== sprite.id ||
        baitParticle[PARTICLE].offsetX !== delta.x * length ||
        baitParticle[PARTICLE].offsetY !== delta.y * length) {
      writing(baitParticle[PARTICLE]).offsetX = delta.x * length;
      writing(baitParticle[PARTICLE]).offsetY = delta.y * length;
      writing(baitParticle)[SPRITE] = spriteRef(sprite);
      rerenderEntity(world, baitParticle);
      updated = true;
    }
    for (let wireLength = 0; wireLength < length || state.particles[`wire-${wireLength}`]; wireLength++) {
      const key = `wire-${wireLength}`;
      if (wireLength >= length) {
        disposeEntity(world, world.assertById(state.particles[key]));
        delete writing(state.particles)[key];
      } else if (!state.particles[key]) {
        const offset = { x: delta.x * (wireLength + 1), y: delta.y * (wireLength + 1) };
        const wireParticle = entities.createFibre(world, {
          [ORIENTABLE]: { facing: condition.orientation },
          [PARTICLE]: {
            offsetX: offset.x,
            offsetY: offset.y,
            offsetZ: wireHeight,
            animatedOrigin: add(
              offset,
              orientationPoints[invertOrientation(condition.orientation)]
            ),
            duration: hookSpeed,
          },
          [RENDERABLE]: { generation: 1 },
          [SPRITE]: wire,
        });
        writing(state.particles)[`wire-${wireLength}`] = world.getEntityId(wireParticle);
      } else continue;
      updated = true;
    }
  }

  return { finished, updated };
};

export const arrowShot: Sequence<ArrowSequence, "MOVABLE" | "ORIENTABLE" | "POSITION" | "PROJECTILE"> = (world, entity, state) => {
  const tick = world.assertByIdAndComponents(entity[MOVABLE].reference, [
    REFERENCE,
  ])[REFERENCE].tick;
  const orientation = (entity[ORIENTABLE].facing || "up") as Orientation;
  const delta = orientationPoints[orientation];
  const targetDistance = Math.floor(state.elapsed / tick);
  let currentDistance = normalize(
    (entity[POSITION].x - state.args.origin.x) * delta.x +
      (entity[POSITION].y - state.args.origin.y) * delta.y,
    world.metadata.gameEntity[LEVEL].size
  );

  let finished = targetDistance > state.args.range;
  let updated = false;

  // move arrow forward
  while (!finished && targetDistance >= currentDistance) {
    const shootable = getShootable(world, entity[POSITION]);
    const projectiles = getProjectiles(world, entity[POSITION]);
    if (
      isBouncable(world, entity[POSITION]) ||
      getStackableArrow(world, entity[POSITION]) ||
      (shootable && state.args.caster !== world.getEntityId(shootable)) ||
      projectiles.length > 1
    ) {
      finished = true;
      break;
    }

    if (targetDistance === currentDistance) break;

    const targetPosition = add(entity[POSITION], delta);
    moveEntity(world, entity, targetPosition);
    writing(entity[PROJECTILE]).moved = true;
    currentDistance += 1;
    updated = true;
  }

  return { finished, updated };
};

const tornadoTicks = 21;
const gustLength = 11;

export const tornadoSpin: Sequence<TornadoSequence, "CASTABLE" | "POSITION"> = (
  world,
  entity,
  state
) => {
  const size = world.metadata.gameEntity[LEVEL].size;
  const entityId = world.getEntityId(entity);
  const material = state.args.material || "default";
  const element = state.args.element || "default";
  const windSideSprite = (state.args.amount <= 1 ? windSide : gustSide)[
    material
  ][element];
  const windCornerSprite = (state.args.amount <= 1 ? windCorner : gustCorner)[
    material
  ][element];
  const radius = state.args.radius;
  const inward = state.args.inward;
  const gustStep = inward?.gustStep ?? tornadoSpeed;
  const tornadoGeneration = Math.floor(state.elapsed / gustStep);
  const height = Math.round(radius * (inward?.ratio ?? 1));
  const areaCount = radius > 0 ? (radius * 2 + 1) * (height * 2 + 1) - (inward ? 0 : 4) : 0;
  const targetKnock = Math.min(radius, inward ? 1 : 2);
  const nextGeneration = Math.floor(tornadoGeneration / tornadoTicks);

  const finished = false;
  let updated = false;

  // create new gusts in random direction
  if (state.args.last !== nextGeneration && radius > 0 && !inward?.fading) {
    const rng = createRng(Math.round(state.started ?? 0) ^ (nextGeneration * 0x9e3779b1));
    const orientation = orientations[Math.floor(rng() * orientations.length)];
    if (nextGeneration % 2 === 0 || (inward && state.args.last === undefined)) {
      play(world, entity, "tornado", {
        variant: orientation === "up" || orientation === "right" ? 1 : 2,
        range: inward?.soundRange,
        volume: Math.min(1, radius / 3),
      });
    }
    writing(state.args);
    state.args.last = nextGeneration;
    writing(state.args.gusts).push(
      ...range(0, gustLength - 1).map((offset) => ({
        index: nextGeneration * gustLength + offset,
        generation: tornadoGeneration + gustLength + offset,
        orientation,
        radius: state.args.radius,
      }))
    );

    updated = !world.metadata.headless;
  }

  // update knock intensity
  if (!world.metadata.presentation && entity[CASTABLE].knock !== targetKnock) {
    writing(entity[CASTABLE]).knock = targetKnock;
    rerenderEntity(world, entity);
    updated = true;
  }

  if (!world.metadata.presentation && state.args.exertables.length !== areaCount) {
    const previous = new Map<number, number>();
    for (const id of state.args.exertables) {
      const area = world.assertByIdAndComponents(id, [POSITION]);
      if (inward) previous.set(area.POSITION.y * size + area.POSITION.x, id);
      else disposeEntity(world, area);
    }
    writing(state.args);
    state.args.exertables = [];

    for (let x = -radius; areaCount > 0 && x <= radius; x++) {
      for (let y = -height; y <= height; y++) {
        if (!inward && Math.abs(x) === radius && Math.abs(y) === height) continue;
        const position = combine(size, state.args.position, { x, y });
        const key = position.y * size + position.x;
        const existing = previous.get(key);
        if (existing) {
          writing(state.args.exertables).push(existing);
          previous.delete(key);
          continue;
        }
        const facing = inward
          ? Math.abs(x) * inward.ratio >= Math.abs(y)
            ? x < 0 ? "right" : "left"
            : y < 0 ? "down" : "up"
          : x === -radius
            ? "right"
            : x === radius
            ? "left"
            : y === -radius
            ? "down"
            : y === radius
            ? "up"
            : undefined;
        const area = facing
          ? entities.createEffect(world, {
              [POSITION]: position,
              [EXERTABLE]: { castable: entityId },
              [ORIENTABLE]: { facing },
            })
          : entities.createArea(world, {
              [POSITION]: position,
              [TEMPO]: { amount: -4 },
            });
        registerEntity(world, area);
        writing(state.args.exertables).push(world.getEntityId(area));
      }
    }
    for (const id of previous.values()) disposeEntity(world, world.assertById(id));
    updated = true;
  }

  // update exertable positions
  const moved = {
    x: signedDistance(state.args.position.x, entity[POSITION].x, size),
    y: signedDistance(state.args.position.y, entity[POSITION].y, size),
  };
  if (!world.metadata.presentation && (moved.x !== 0 || moved.y !== 0)) {
    for (const exertableId of state.args.exertables) {
      const exertableEntity = world.assertByIdAndComponents(exertableId, [
        POSITION,
      ]);
      moveEntity(
        world,
        exertableEntity,
        combine(size, exertableEntity[POSITION], moved)
      );
    }
    writing(state.args);
    state.args.position = copy(entity[POSITION]);
    // Wake magic when the ring moves even if no gust particles are drawn.
    updated = true;
  }

  // move particles in inward circular motion around the square, or remove
  if (state.args.generation !== tornadoGeneration) {
    writing(state.args);
    state.args.generation = tornadoGeneration;
    // The host tracks gust lifetime for shrinking storms. Only a client
    // drawing the particles needs to wake the renderer on every gust step.
    if (!world.metadata.headless) updated = true;

    const remainingGusts: TornadoSequence["gusts"] = [];
    state.args.gusts.forEach((gust) => {
      const { generation, index, orientation, radius } = gust;
      const gustProgress = tornadoGeneration - generation;
      const gustName = `gust-${index}`;
      if (world.metadata.headless) {
        if (gustProgress <= (radius * 2 + 1) ** 2) writing(remainingGusts).push(gust);
        return;
      }

      // deduct current ring and offset from progress
      const gustMaximum = (radius * 2 + 1) ** 2;
      const gustGeneration = gustMaximum - gustProgress;
      const gustRing = Math.ceil((Math.sqrt(1 + gustGeneration) - 1) / 2);
      const gustRingSize = gustRing * 8;
      const ringOffset = 4 * gustRing * (gustRing - 1);
      const ringIndex = gustGeneration - ringOffset - 1;
      const sideIndex = gustRing === 0 ? 0 : ringIndex % (gustRingSize / 4);
      const sideLength = (gustRing - 1) * 2 + 1;
      const isCorner =
        ringIndex === 0 ||
        (sideIndex === gustRingSize / 4 - 1 && ringIndex !== gustRingSize - 1);

      // wait until gust becomes visible
      if (gustGeneration >= gustMaximum - 1) {
        writing(remainingGusts).push(gust);
        return;
      }

      // create new gusts
      if (!state.particles[gustName]) {
        const delta = orientationPoints[orientation];
        const gustParticle = entities.createFibre(world, {
          [ORIENTABLE]: { facing: orientation },
          [PARTICLE]: {
            offsetX: delta.x,
            offsetY: delta.y,
            offsetZ: particleHeight,
            duration: gustStep,
          },
          [RENDERABLE]: { generation: 1 },
          [SPRITE]: none,
        });
        writing(state.particles)[`gust-${index}`] = world.getEntityId(gustParticle);
      }

      const gustEntity = world.assertByIdAndComponents(
        state.particles[gustName],
        [ORIENTABLE, PARTICLE, SPRITE]
      );

      const gustOrientation = rotateOrientation(
        orientation,
        gustRing === 0 ? -1 : Math.floor(ringIndex / (gustRingSize / 4))
      );

      // delete finished gusts
      if (gustGeneration < 0) {
        disposeEntity(world, gustEntity);
        delete writing(state.particles)[gustName];
        return;
      }

      writing(remainingGusts).push(gust);

      // update particle position and sprite
      const iteration = iterations.find(
        (iter) => iter.orientation === gustOrientation
      )!;
      writing(gustEntity[PARTICLE]).offsetX =
        gustRing === 0
          ? 0
          : iteration.direction.x * gustRing +
            iteration.normal.x * (gustRing - sideLength + sideIndex);
      writing(gustEntity[PARTICLE]).offsetY = Math.round((inward?.ratio ?? 1) * (
        gustRing === 0
          ? 0
          : iteration.direction.y * gustRing +
            iteration.normal.y * (gustRing - sideLength + sideIndex)
      ));
      if (inward && gustRing > radius) {
        writing(gustEntity)[SPRITE] = spriteRef(none);
        rerenderEntity(world, gustEntity);
        return;
      }
      writing(gustEntity[ORIENTABLE]).facing = rotateOrientation(
        gustOrientation,
        ringIndex === 0 && gustGeneration !== 0 ? 0 : 1
      );
      writing(gustEntity)[SPRITE] = spriteRef(
        isCorner ? windCornerSprite : windSideSprite
      );
      rerenderEntity(world, gustEntity);
    });

    state.args.gusts = remainingGusts;
  }

  // clean up particles and exertables
  if (finished) {
    for (const particleName in state.particles) {
      const particleEntity = world.assertById(state.particles[particleName]);
      disposeEntity(world, particleEntity);
      delete writing(state.particles)[particleName];
    }

    for (const exertableId of state.args.exertables) {
      const exertableEntity = world.assertById(exertableId);
      disposeEntity(world, exertableEntity);
    }
    writing(state.args);
    state.args.exertables = [];
  }

  return { finished, updated };
};

const slashTicks = 8;
const slashInverse = true;

export const chargeSlash: Sequence<SlashSequence> = (world, entity, state) => {
  // TODO: resolve circular dependencies and move outside of handler
  const slashIterations = slashInverse
    ? [...iterations.slice(1), ...iterations.slice(0, 3)]
    : [...reversedIterations.slice(2), ...reversedIterations.slice(0, 2)];
  const size = world.metadata.gameEntity[LEVEL].size;
  const castableEntity = world.assertByIdAndComponents(state.args.castable, [
    POSITION,
  ]);
  const { sweep, windup = 0 } = state.args;
  const steps = sweep?.length ?? slashTicks;
  const caster = sweep && world.getEntityById(castableEntity.CASTABLE?.caster);
  if (sweep && (!caster || isDead(world, caster))) {
    disposeParticles(world, state);
    writing(state);
    state.particles = {};
    for (const id of state.args.exertables) disposeEntity(world, world.assertById(id));
    writing(state.args);
    state.args.exertables = [];
    return { finished: true, updated: true };
  }
  const elapsed = state.elapsed - windup;
  if (sweep && elapsed < 0) {
    if (world.metadata.headless) return { finished: false, updated: false };
    const blink = Math.floor(state.elapsed / getWarningStep(world)) % 2;
    let updated = false;
    state.args.warnings?.forEach(({ offset, sprites }, index) => {
      const sprite = sprites[blink];
      const name = `warning-${index}`;
      const warning = world.getEntityByIdAndComponents(state.particles[name], [SPRITE]);
      if (warning) {
        if (warning[SPRITE].id === sprite.id) return;
        writing(warning)[SPRITE] = sprite;
        rerenderEntity(world, warning);
      } else {
        const marker = entities.createParticle(world, {
          [PARTICLE]: { offsetX: offset.x, offsetY: offset.y, offsetZ: particleHeight },
          [RENDERABLE]: { generation: 1 },
          [SPRITE]: sprite,
        });
        writing(state.particles)[name] = world.getEntityId(marker);
      }
      updated = true;
    });
    return { finished: false, updated };
  }
  const warned = sweep && Object.keys(state.particles).some(name => name.startsWith("warning-"));
  if (warned) {
    disposeParticles(world, state);
    play(world, castableEntity, "slash");
  }

  const currentProgress = state.args.progress ?? 0;
  const targetProgress = Math.min(
    Math.ceil((elapsed * steps) / state.args.tick),
    steps
  );
  const cleanupProgress = Math.min(
    Math.max(
      Math.ceil((elapsed * steps) / state.args.tick) - steps,
      0
    ),
    steps
  );
  const recentParticle = Math.max(0, currentProgress - steps);

  let finished = elapsed > state.args.tick * 2;
  let updated = !!warned;

  // create spell AoE
  if (!world.metadata.presentation && !sweep && state.args.exertables.length === 0 && !finished) {
    // create ring around castable
    for (const iteration of iterations) {
      const sidePosition = combine(
        size,
        castableEntity[POSITION],
        iteration.direction
      );
      const sideExertable = entities.createAoe(world, {
        [EXERTABLE]: { castable: state.args.castable },
        [POSITION]: sidePosition,
      });
      const cornerExertable = entities.createAoe(world, {
        [EXERTABLE]: { castable: state.args.castable },
        [POSITION]: combine(size, sidePosition, iteration.normal),
      });
      writing(state.args.exertables).push(
        world.getEntityId(sideExertable),
        world.getEntityId(cornerExertable)
      );
    }

    updated = true;
  }

  if ((!world.metadata.headless || sweep) && targetProgress > currentProgress && !finished) {
    const slashSideSprite =
      slashSide[state.args.element ? "default" : state.args.material ?? "default"][
        state.args.element || "default"
      ];
    const slashCornerSprite =
      slashCorner[state.args.element ? "default" : state.args.material ?? "default"][
        state.args.element || "default"
      ];

    for (
      let particleIndex = currentProgress;
      particleIndex < targetProgress;
      particleIndex += 1
    ) {
      const slice = sweep?.[particleIndex];
      if (slice) {
        if (!world.metadata.headless) {
          const particle = entities.createParticle(world, {
            [PARTICLE]: { offsetX: slice.offset.x, offsetY: slice.offset.y, offsetZ: particleHeight },
            [RENDERABLE]: { generation: 1 },
            [SPRITE]: slice.sprite,
          });
          writing(state.particles)[`slash-${particleIndex}`] = world.getEntityId(particle);
        }
        if (world.metadata.presentation) continue;
        writing(slice);
        slice.exertables = slice.areas.map(position => {
          const area = entities.createAoe(world, {
            [EXERTABLE]: { castable: state.args.castable },
            [POSITION]: combine(size, castableEntity[POSITION], position),
          });
          registerEntity(world, area);
          return world.getEntityId(area);
        });
        writing(state.args.exertables).push(...slice.exertables);
        continue;
      }
      const iterationIndex = Math.floor(particleIndex / 2);
      const isCorner = particleIndex % 2 === 1;

      const slashIteration = slashIterations[iterationIndex];

      const delta = isCorner
        ? add(
            slashIteration.direction,
            slashInverse
              ? slashIteration.normal
              : {
                  x: -slashIteration.normal.x,
                  y: -slashIteration.normal.y,
                }
          )
        : slashIteration.direction;
      const slashParticle = entities.createFibre(world, {
        [ORIENTABLE]: {
          facing:
            particleIndex === 0 && slashInverse
              ? undefined
              : !slashInverse || !isCorner
              ? slashIteration.orientation
              : rotateOrientation(slashIteration.orientation, 1),
        },
        [PARTICLE]: {
          offsetX: delta.x,
          offsetY: delta.y,
          offsetZ: effectHeight,
          duration: state.args.tick / slashTicks,
          animatedOrigin:
            particleIndex === 0
              ? { x: 0, y: 0 }
              : isCorner
              ? slashIteration.direction
              : add(
                  slashIteration.direction,
                  slashInverse
                    ? {
                        x: -slashIteration.normal.x,
                        y: -slashIteration.normal.y,
                      }
                    : slashIteration.normal
                ),
        },
        [RENDERABLE]: { generation: 1 },
        [SPRITE]: isCorner ? slashCornerSprite : slashSideSprite,
      });
      writing(state.particles)[`slash-${particleIndex}`] =
        world.getEntityId(slashParticle);
    }

    updated = true;
  }

  writing(state.args);
  if (targetProgress > currentProgress) state.args.progress = targetProgress;

  // fade out circle once done
  if (cleanupProgress > recentParticle) {
    for (
      let particleIndex = recentParticle;
      particleIndex < cleanupProgress;
      particleIndex += 1
    ) {
      const particleName = `slash-${particleIndex}`;
      const particleEntity = world.getEntityByIdAndComponents(
        state.particles[particleName],
        [PARTICLE]
      );

      if (particleEntity) {
        disposeEntity(world, particleEntity);
        delete writing(state.particles)[particleName];
      }
      for (const id of sweep?.[particleIndex].exertables ?? []) {
        disposeEntity(world, world.assertById(id));
        writing(state.args.exertables).splice(state.args.exertables.indexOf(id), 1);
      }
    }
    writing(state.args);
    state.args.progress = steps + cleanupProgress;
    updated = true;
  }

  // delete castable and AoE
  if (finished && state.args.exertables.length > 0) {
    for (const exertableId of state.args.exertables) {
      disposeEntity(world, world.assertById(exertableId));
    }
    writing(state.args);
    state.args.exertables = [];
  }

  return { finished, updated };
};

const spearTicks = 5;

export const chargeSpear: Sequence<SlashSequence> = (world, entity, state) => {
  const size = world.metadata.gameEntity[LEVEL].size;
  const castableEntity = world.assertByIdAndComponents(state.args.castable, [POSITION]);
  const targetProgress = Math.min(
    Math.ceil((state.elapsed * spearTicks) / state.args.tick),
    spearTicks
  );
  const spearSpeed = (state.args.tick / spearTicks) * 2;
  const material = state.args.material ?? "default";
  const element = state.args.element || "default";
  const elemental = state.args.element3;
  const casterEntity = world.getEntityByIdAndComponents(
    entity[CASTABLE]?.caster ?? state.args.castable,
    [EQUIPPABLE, MELEE]
  );
  const weaponEntity = world.getEntityByIdAndComponents(
    casterEntity?.[EQUIPPABLE].weapon,
    [ITEM, ORIENTABLE]
  );
  const heldSpear = weaponEntity?.[ITEM].weapon === "spear" ? weaponEntity : undefined;

  if (!casterEntity) {
    return { updated: false, finished: true };
  }

  let finished = targetProgress >= spearTicks - 1;
  let updated = false;
  const orientation = (state.args.facing || castableEntity[ORIENTABLE]?.facing ||
    "right") as Orientation;

  if (!state.args.exertables.length && !state.particles["spear-0"] && !finished) {
    // orient weapon
    if (!world.metadata.presentation && heldSpear) {
      writing(heldSpear[ORIENTABLE]).facing = orientation;
      rerenderEntity(world, heldSpear);
    }

    const delta = orientationPoints[orientation];
    for (let rangeIndex = 0; rangeIndex < spearRange; rangeIndex += 1) {
      const offset = {
        x: delta.x * (rangeIndex + 1),
        y: delta.y * (rangeIndex + 1),
      };
      if (!world.metadata.presentation) {
        const rangePosition = combine(size, castableEntity[POSITION], offset);
        const area = entities.createEffect(world, {
          [EXERTABLE]: { castable: state.args.castable },
          [ORIENTABLE]: { facing: orientation },
          [POSITION]: rangePosition,
        });
        writing(state.args.exertables).push(world.getEntityId(area));
      }
      if (world.metadata.headless) continue;

      const template = rangeIndex === spearRange - 1 ? spearTip : spearLine;
      const spearParticle = entities.createFibre(world, {
        [ORIENTABLE]: { facing: orientation },
        [PARTICLE]: {
          offsetX: offset.x,
          offsetY: offset.y,
          offsetZ: particleHeight,
          duration: spearSpeed,
          animatedOrigin: { x: 0, y: 0 },
        },
        [RENDERABLE]: { generation: 1 },
        [SPRITE]: elemental
          ? template.default[elemental]
          : template[material][rangeIndex === 0 ? element : "default"],
      });
      writing(state.particles)[`spear-${rangeIndex}`] = world.getEntityId(spearParticle);
    }

    updated = true;
  }

  if (finished) {
    if (world.metadata.presentation) return { finished, updated };
    // reset weapon
    writing(casterEntity[MELEE]).facing = undefined;
    if (heldSpear) {
      writing(heldSpear[ORIENTABLE]).facing = undefined;
      rerenderEntity(world, heldSpear);
    }

    // delete castable and AoE
    for (const exertableId of state.args.exertables) {
      disposeEntity(world, world.assertById(exertableId));
    }
    writing(state.args);
    state.args.exertables = [];

    // delete particles
    for (const particleName in state.particles) {
      const particleEntity = world.assertByIdAndComponents(
        state.particles[particleName],
        [PARTICLE]
      );

      disposeEntity(world, particleEntity);
      delete writing(state.particles)[particleName];
    }
  }

  return { finished, updated };
};

// Sample particles from their launch time, even on a late paint.
const syncParticleMotion = (world: World, entity: TypedEntity<"PARTICLE">, elapsed: number) => {
  const { animatedOrigin, duration, offsetX, offsetY } = entity[PARTICLE];
  if (!animatedOrigin || !duration) return;
  const start = (world.metadata.presentation ? world.metadata.renderTime : world.metadata.elapsed) - elapsed;
  const motion = getMotion(entity);
  if (motion && motion.x === offsetX && motion.y === offsetY && motion.config.duration === duration) {
    if (motion.startedAt !== start) writing(motion).startedAt = start;
  } else {
    setParticleMotion(entity, animatedOrigin.x, animatedOrigin.y, start, duration);
  }
};

export const castBeam1: Sequence<SpellSequence, "ORIENTABLE" | "POSITION"> = (world, entity, state) => {
  const entityId = world.getEntityId(entity);
  const size = world.metadata.gameEntity[LEVEL].size;
  const progress = Math.ceil((state.elapsed - 0.001) / beamSpeed);
  const orientation = (state.args.memory?.orientation || entity[ORIENTABLE].facing || "up") as Orientation;
  const delta = orientationPoints[orientation];
  const material = state.args.material || "default";
  const element = state.args.element || "default";
  const limit = {
    x: delta.x * state.args.range,
    y: delta.y * state.args.range,
  };

  // stop casting if caster is dead
  const casterEntity = world.getEntityById(entity[CASTABLE]?.caster);
  const abort = !world.metadata.presentation && (!casterEntity || isDead(world, casterEntity));

  if (abort && state.args.duration > progress + state.args.range) {
    writing(state.args);
    state.args.duration = progress + state.args.range;
  }

  let finished = progress > state.args.duration;
  let updated = false;

  if (!world.metadata.presentation && !abort && !finished && !state.args.memory?.heard && progress !== state.args.progress) {
    writing(state.args);
    state.args.memory ??= {};
    writing(state.args.memory).heard = play(world, entity, "beam", {
      actor: casterEntity,
      variant: 3,
      offset: state.elapsed,
    });
  }

  // create edge particles
  if (!world.metadata.headless && !state.particles.start) {
    updated = true;

    const startParticle = entities.createFibre(world, {
      [ORIENTABLE]: { facing: entity[ORIENTABLE].facing },
      [PARTICLE]: {
        offsetX: limit.x,
        offsetY: limit.y,
        offsetZ: particleHeight,
        duration: beamSpeed * state.args.range,
        animatedOrigin: { x: 0, y: 0 },
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: edge[material][element],
    });
    writing(state.particles).start = world.getEntityId(startParticle);

    const endParticle = entities.createFibre(world, {
      [ORIENTABLE]: { facing: invertOrientation(entity[ORIENTABLE].facing!) },
      [PARTICLE]: {
        offsetX: delta.x,
        offsetY: delta.y,
        offsetZ: particleHeight,
        duration: beamSpeed,
        animatedOrigin: { x: 0, y: 0 },
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: edge[material][element],
    });
    writing(state.particles).end = world.getEntityId(endParticle);
  }

  if (!world.metadata.presentation) {
    // create effect areas
    for (
      let aoeProgress = state.args.progress;
      aoeProgress < progress && aoeProgress < state.args.range;
      aoeProgress += 1
    ) {
      const offset = {
        x: delta.x * (aoeProgress + 1),
        y: delta.y * (aoeProgress + 1),
      };
      const aoeEntity = entities.createAoe(world, {
        [EXERTABLE]: { castable: entityId },
        [POSITION]: combine(size, entity[POSITION], offset),
      });
      registerEntity(world, aoeEntity);
      writing(state.args.areas).push(world.getEntityId(aoeEntity));
      updated = true;
    }

    // remove effect areas
    for (
      let clearProgress =
        state.args.progress - state.args.duration + state.args.range;
      clearProgress > 0 &&
      clearProgress < progress - state.args.duration + state.args.range;
      clearProgress += 1
    ) {
      const aoeId = writing(state.args.areas).shift();

      if (!aoeId) break;

      const aoeEntity = world.assertById(aoeId);
      disposeEntity(world, aoeEntity);
      updated = true;
    }
  }

  if (!world.metadata.headless) {
    // Include bolts launched between paints.
    for (let launch = state.args.progress + 1; launch <= Math.min(progress, state.args.duration - state.args.range); launch++) {
      if (launch <= 3 || (launch - 1) % beamSpacing !== 0) continue;
      const boltParticle = entities.createParticle(world, {
        [PARTICLE]: {
          offsetX: limit.x,
          offsetY: limit.y,
          offsetZ: particleHeight,
          duration: beamSpeed * (state.args.range - 1),
          amount: 2,
          animatedOrigin: copy(delta),
        },
        [RENDERABLE]: { generation: 1 },
        [SPRITE]: bolt[material][element],
      });

      writing(state.particles)[`bolt-${launch}`] = world.getEntityId(boltParticle);
      updated = true;
    }

    for (const particleName in state.particles) {
      const particleEntity = world.assertByIdAndComponents(
        state.particles[particleName],
        [PARTICLE]
      );

      // delete particle if reaching range limit
      const particleProgress = particleName.startsWith("bolt")
        ? progress - parseInt(particleName.split("-")[1]) + 1
        : 0;
      if (particleProgress >= state.args.range) {
        if (particleName.startsWith("bolt")) {
          disposeEntity(world, particleEntity);
          delete writing(state.particles)[particleName];
          updated = true;
        }
        continue;
      }

      // move end separately
      if (
        particleName === "end" &&
        progress > state.args.duration - state.args.range &&
        particleEntity[PARTICLE].duration === beamSpeed
      ) {
        writing(particleEntity[PARTICLE]).offsetX = limit.x;
        writing(particleEntity[PARTICLE]).offsetY = limit.y;
        writing(particleEntity[PARTICLE]).duration = beamSpeed * (state.args.range - 1);
        writing(particleEntity[PARTICLE]).animatedOrigin = copy(delta);
        updated = true;
      }
      const start = particleName === "end"
        ? (progress > state.args.duration - state.args.range ? state.args.duration - state.args.range : 0)
        : particleProgress ? progress - particleProgress : 0;
      syncParticleMotion(world, particleEntity, state.elapsed - start * beamSpeed);
    }
  }
  writing(state.args);
  state.args.progress = progress;

  // dispose particles and areas
  if (finished) {
    for (const particleName in state.particles) {
      const particleEntity = world.assertById(state.particles[particleName]);
      disposeEntity(world, particleEntity);
      delete writing(state.particles)[particleName];
    }

    for (const aoeId of state.args.areas) {
      const aoeEntity = world.assertById(aoeId);
      disposeEntity(world, aoeEntity);
    }
    writing(state.args);
    state.args.areas = [];
  }

  return { finished, updated };
};

export const trapAura: Sequence<AuraSequence, "CASTABLE" | "POSITION"> = (world, entity, state) => {
  const size = world.metadata.gameEntity[LEVEL].size;
  const progress = Math.ceil(
    state.elapsed / world.metadata.gameEntity[REFERENCE].tick
  );
  const material = state.args.material || "default";
  const element = state.args.element || "default";
  const triggered = state.args.memory?.triggered;
  const burstTime = getTrapBurstTime(state);
  const finished = triggered
    ? burstTime >= trapBurstDuration
    : progress > state.args.duration;
  writing(state.args);
  state.args.progress = progress;
  if (finished) {
    disposeParticles(world, state);
    for (const id of state.args.areas)
      disposeEntity(world, world.assertById(id));
    writing(state.args);
    state.args.areas = [];
    return { finished, updated: true };
  }

  let updated = false;
  const place = (
    name: string,
    sprite: Sprite,
    offset = { x: 0, y: 0 },
    height = effectHeight,
    facing?: Orientation
  ) => {
    const particle = entities.createFibre(world, {
      [ORIENTABLE]: { facing },
      [PARTICLE]: { offsetX: offset.x, offsetY: offset.y, offsetZ: height },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: sprite,
    });
    writing(state.particles)[name] = world.getEntityId(particle);
    updated = true;
  };

  if (!world.metadata.headless && !triggered && progress <= 1) {
    if (!state.particles.placement)
      place("placement", rage2, { x: 0, y: -1 }, particleHeight);
  } else if (state.particles.placement) {
    disposeEntity(world, world.assertById(state.particles.placement));
    delete writing(state.particles).placement;
    updated = true;
  }

  const caster = world.getEntityByIdAndComponents(entity[CASTABLE].caster, [
    POSITION,
  ]);
  if (
    !world.metadata.presentation && state.args.areas.length === 0 &&
    (!caster || getDistance(entity[POSITION], caster[POSITION], size) !== 0)
  ) {
    if (!world.metadata.headless) place("trap", trigger[material][element]);
    const range = state.args.range;
    for (let y = -range; y <= range; y += 1) {
      for (let x = -range; x <= range; x += 1) {
        const area = entities.createAoe(world, {
          [EXERTABLE]: { castable: world.getEntityId(entity) },
          [POSITION]: combine(size, entity[POSITION], { x, y }),
        });
        registerEntity(world, area);
        writing(state.args.areas).push(world.getEntityId(area));
      }
    }
  }
  if (world.metadata.headless) return { finished, updated };
  if (state.args.armed && !state.particles.trap && !state.particles["border-0"])
    place("trap", trigger[material][element]);

  if (burstTime >= 0 && state.particles.trap) {
    disposeParticles(world, state);
    trapBorder.forEach((sprite, index) => {
      const iteration = iterations[Math.floor(index / 2)];
      const origin =
        index % 2
          ? add(iteration.direction, iteration.normal)
          : iteration.direction;
      const particle = entities.createParticle(world, {
        [PARTICLE]: {
          offsetX: 0,
          offsetY: 0,
          offsetZ: particleHeight,
          duration: trapBurstDuration,
          animatedOrigin: origin,
        },
        [RENDERABLE]: { generation: 1 },
        [SPRITE]: sprite[material][element],
      });
      writing(state.particles)[`border-${index}`] = world.getEntityId(particle);
    });
    play(world, entity, "trap", { intensity: 2, notes: 2, spacing: 0 });
    updated = true;
  } else if (triggered && burstTime < 0) {
    if (!state.particles.warning) {
      place("warning", none, { x: 0, y: 0 }, particleHeight);
      for (const { orientation, direction, normal } of iterations) {
        place(
          `side-${orientation}`,
          triggerSide[material][element],
          direction,
          effectHeight,
          orientation
        );
        place(
          `corner-${orientation}`,
          triggerCorner[material][element],
          { x: direction.x - normal.x, y: direction.y - normal.y },
          effectHeight,
          orientation
        );
      }
    }
    const warning = world.assertByIdAndComponents(state.particles.warning, [
      SPRITE,
    ]);
    const sprite =
      Math.floor(state.elapsed / trapWarningStep) % 2 ? warnOff : warnOn;
    if (warning[SPRITE].id !== sprite.id) {
      writing(warning)[SPRITE] = spriteRef(sprite);
      rerenderEntity(world, warning);
      if (sprite.id === warnOn.id) play(world, entity, "prompt");
      updated = true;
    }
  }

  if (burstTime >= 0) for (const id of Object.values(state.particles))
    syncParticleMotion(world, world.assertByIdAndComponents(id, [PARTICLE]), burstTime);
  return { finished, updated };
};

const dashRemain = 2;
export const dashTime = 50;

export const castDash: Sequence<SpellSequence, "CASTABLE" | "ORIENTABLE" | "POSITION"> = (world, entity, state) => {
  const casterEntity = world.getEntityByIdAndComponents(
    entity[CASTABLE].caster,
    [POSITION, RENDERABLE]
  );
  const size = world.metadata.gameEntity[LEVEL].size;
  const entityId = world.getEntityId(entity);
  const orientation = (entity[ORIENTABLE].facing || "up") as Orientation;
  const delta = orientationPoints[orientation];
  const progress = Math.ceil(state.elapsed / dashTime);
  const material = state.args.material || "default";
  const element = state.args.element || "default";
  const teleportTicks = state.args.duration;

  let finished =
    progress >= teleportTicks + dashRemain ||
    (!!casterEntity && isDead(world, casterEntity));
  let updated = false;

  // create dash particles and teleport anchor
  if (!state.args.memory?.position && (world.metadata.presentation ? !finished : progress < teleportTicks)) {
    const target = world.metadata.presentation ? state.args.range : getDashDistance(world, entity, state.args.range);
    let offset = 0;
    let position = { x: 0, y: 0 };
    while (!world.metadata.headless && offset <= target) {
      const particleEntity = entities.createFibre(world, {
        [ORIENTABLE]: { facing: orientation },
        [PARTICLE]: {
          offsetX: position.x,
          offsetY: position.y,
          offsetZ: effectHeight,
        },
        [RENDERABLE]: { generation: 1 },
        [SPRITE]: dash[material][offset % 2 === 0 ? "default" : element],
      });
      writing(state.particles)[`dash-${offset}`] = world.getEntityId(particleEntity);

      position = add(position, delta);
      offset += 1;
    }
    if (world.metadata.presentation) {
      writing(state.args);
      state.args.memory = { position };
      return { finished, updated: true };
    }

    if (target === 0) {
      finished = true;
    } else {
      updated = true;
      writing(state.args);
      state.args.memory = { position, target };
      play(world, entity, "dash", {
        actor: casterEntity,
        variant: 1,
        intensity: teleportTicks * dashTime,
      });

      // create blocking anchor
      const teleportEntity = entities.createTeleport(world, {
        [COLLIDABLE]: {},
        [POSITION]: combine(size, entity[POSITION], {
          x: delta.x * target,
          y: delta.y * target,
        }),
        [RENDERABLE]: { generation: 1 },
        [LIGHT]: {
          brightness: 0,
          visibility: casterEntity?.[LIGHT]?.visibility || 0,
          viewers: casterEntity ? [world.getEntityId(casterEntity)] : [],
          darkness: 0,
        },
      });
      registerEntity(world, teleportEntity);
      writing(state.args.memory).teleport = world.getEntityId(teleportEntity);

      // prevent movements
      if (
        casterEntity &&
        casterEntity[MOVABLE] &&
        !isDead(world, casterEntity)
      ) {
        writing(state.args.memory).movable = casterEntity[MOVABLE];
        world.removeComponentFromEntity(
          casterEntity as TypedEntity<"MOVABLE">,
          MOVABLE
        );
      }
    }
  }
  if (world.metadata.presentation) return { finished, updated };

  // move entity and activate areas
  if (
    casterEntity &&
    progress >= teleportTicks &&
    state.args.memory?.position
  ) {
    delete writing(state.args.memory).position;
    const target = state.args.memory.target;

    let offset = 0;
    let origin = copy(entity[POSITION]);
    while (offset <= target) {
      const aoeEntity = entities.createAoe(world, {
        [EXERTABLE]: { castable: entityId },
        [POSITION]: origin,
      });
      registerEntity(world, aoeEntity);
      writing(state.args.areas).push(world.getEntityId(aoeEntity));

      origin = combine(size, origin, delta);
      offset += 1;
    }

    moveEntity(
      world,
      casterEntity,
      combine(size, entity[POSITION], {
        x: delta.x * target,
        y: delta.y * target,
      })
    );
    play(world, casterEntity, "dash", { variant: 2 });
    rerenderEntity(world, casterEntity);
    const teleportEntity = world.assertById(state.args.memory.teleport);
    disposeEntity(world, teleportEntity);
    delete writing(state.args.memory).teleport;

    updated = true;
  }

  if ((progress > teleportTicks || finished) && state.args.areas.length) {
    for (const id of state.args.areas) disposeEntity(world, world.assertById(id));
    writing(state.args);
    state.args.areas = [];
    updated = true;
  }

  if (finished) {
    if (state.particles["dash-0"]) {
      disposeParticles(world, state);
      updated = true;
    }
    const teleport = world.getEntityById(state.args.memory?.teleport);
    if (teleport) disposeEntity(world, teleport);

    // Movement resumes one caster tick after the tick containing arrival.
    const movable = state.args.memory?.movable;
    if (movable && casterEntity) {
      const reference = casterEntity[PLAYER]
        ? world.assertByIdAndComponents(movable.reference, [REFERENCE])
        : world.metadata.gameEntity;
      const tick = reference[REFERENCE].tick;
      const release = (Math.ceil(teleportTicks * dashTime / tick) + 1) * tick;
      // Compare whole milliseconds so fractional frames cannot miss the release tick.
      finished = Math.round(state.elapsed) >= release || isDead(world, casterEntity);
      if (finished) {
        // Start held movement on a fresh player tick when recovery ends.
        if (casterEntity[PLAYER]) writing(reference[REFERENCE]).delta = tick;
        world.addComponentToEntity(casterEntity, MOVABLE, movable);
      }
    }
  }

  writing(state.args);
  state.args.progress = progress;

  return { finished, updated };
};

const boltSpeed = 200;

export const castBolt1: Sequence<SpellSequence, "ORIENTABLE" | "POSITION"> = (world, entity, state) => {
  const entityId = world.getEntityId(entity);
  const size = world.metadata.gameEntity[LEVEL].size;
  const progress = Math.ceil(state.elapsed / boltSpeed);
  const orientation = (state.args.memory?.orientation || entity[ORIENTABLE].facing || "up") as Orientation;
  const delta = orientationPoints[orientation];
  const material = state.args.material || "default";
  const element = state.args.element || "default";
  const limit = {
    x: delta.x * state.args.range,
    y: delta.y * state.args.range,
  };

  let finished =
    progress > state.args.duration ||
    Object.keys(entity[CASTABLE]?.affected ?? {}).length > 0;
  let updated = false;

  if (previewSequences.has(state)) {
    const player = getLocalPlayer(world, ["POSITION"]);
    const position = player && getRenderedPosition(player);
    const cell = combine(size, entity.POSITION, { x: delta.x * progress, y: delta.y * progress });
    if (position && position.x === cell.x && position.y === cell.y &&
        state.elapsed > (progress - 1) * boltSpeed + 0.001) finished = true;
  }

  // create bolt particle
  if (!world.metadata.headless && !state.particles.bolt) {
    const boltParticle = entities.createParticle(world, {
      [PARTICLE]: {
        offsetX: limit.x,
        offsetY: limit.y,
        offsetZ: particleHeight,
        duration: boltSpeed * state.args.range,
        animatedOrigin: { x: 0, y: 0 },
        amount: 3,
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: bolt[material][element],
    });
    writing(state.particles).bolt = world.getEntityId(boltParticle);
    updated = true;
  }
  if (state.particles.bolt)
    syncParticleMotion(world, world.assertByIdAndComponents(state.particles.bolt, [PARTICLE]), state.elapsed);
  if (world.metadata.presentation) return { finished, updated };

  // create effect areas
  for (
    let aoeProgress = state.args.progress;
    aoeProgress < progress && aoeProgress < state.args.range;
    aoeProgress += 1
  ) {
    const offset = {
      x: delta.x * (aoeProgress + 1),
      y: delta.y * (aoeProgress + 1),
    };
    const aoeEntity = entities.createAoe(world, {
      [EXERTABLE]: { castable: entityId },
      [POSITION]: combine(size, entity[POSITION], offset),
    });
    registerEntity(world, aoeEntity);
    writing(state.args.areas).push(world.getEntityId(aoeEntity));
    updated = true;
  }

  // remove effect areas
  for (
    let clearProgress = state.args.progress - 1;
    clearProgress > 0 && clearProgress < progress - 1;
    clearProgress += 1
  ) {
    const aoeId = writing(state.args.areas).shift();

    if (!aoeId) break;

    const aoeEntity = world.assertById(aoeId);
    disposeEntity(world, aoeEntity);
    updated = true;
  }

  // dispose particles and areas
  if (finished) {
    for (const particleName in state.particles) {
      const particleEntity = world.assertById(state.particles[particleName]);
      disposeEntity(world, particleEntity);
      delete writing(state.particles)[particleName];
    }

    for (const aoeId of state.args.areas) {
      const aoeEntity = world.assertById(aoeId);
      disposeEntity(world, aoeEntity);
    }
    writing(state.args);
    state.args.areas = [];

    updated = true;
  }

  writing(state.args);
  state.args.progress = progress;

  return { finished, updated };
};

export const castBlast: Sequence<SpellSequence, "ORIENTABLE" | "POSITION"> = (world, entity, state) => {
  const entityId = world.getEntityId(entity);
  const size = world.metadata.gameEntity[LEVEL].size;
  const speed = blastSpeed / (state.args.memory?.speed ?? 1);
  const progress = Math.round(state.elapsed / speed);
  const orientation = entity[ORIENTABLE].facing as Orientation;
  const delta = orientationPoints[orientation];
  const material = state.args.memory?.elemental
    ? "default"
    : state.args.material || "default";
  const element = state.args.element || "default";
  const limit = {
    x: delta.x * state.args.range,
    y: delta.y * state.args.range,
  };

  let finished = progress > state.args.duration;
  let updated = false;

  if (!world.metadata.headless) {
    // create blast particles
    if (!state.particles.blast) {
      updated = true;
      const blastParticle = entities.createParticle(world, {
        [PARTICLE]: {
          offsetX: 0,
          offsetY: 0,
          offsetZ: particleHeight,
          duration: speed * state.args.range,
          animatedOrigin: { x: 0, y: 0 },
          amount: 3,
        },
        [RENDERABLE]: { generation: 1 },
        [SPRITE]: blast[material][element],
      });
      writing(state.particles).blast = world.getEntityId(blastParticle);

      for (const iteration of iterations) {
        const sideParticle = entities.createFibre(world, {
          [ORIENTABLE]: { facing: iteration.orientation },
          [PARTICLE]: {
            offsetX: iteration.direction.x,
            offsetY: iteration.direction.y,
            offsetZ: particleHeight,
            duration: speed * state.args.range,
            animatedOrigin: copy(iteration.direction),
          },
          [RENDERABLE]: { generation: 1 },
          [SPRITE]: blast[material][element],
        });
        writing(state.particles)[`side-${iteration.orientation}`] =
          world.getEntityId(sideParticle);
      }
    }

    // initiate movement
    const blastEntity = world.assertByIdAndComponents(state.particles.blast, [
      PARTICLE,
    ]);

    if (
      progress > 0 &&
      blastEntity[PARTICLE].offsetX === 0 &&
      blastEntity[PARTICLE].offsetY === 0
    ) {
      writing(blastEntity[PARTICLE]).offsetX = limit.x;
      writing(blastEntity[PARTICLE]).offsetY = limit.y;
      rerenderEntity(world, blastEntity);

      // move side particles
      for (const iteration of iterations) {
        const sideEntity = world.assertByIdAndComponents(
          state.particles[`side-${iteration.orientation}`],
          [PARTICLE]
        );
        writing(sideEntity[PARTICLE]).offsetX = limit.x + iteration.direction.x;
        writing(sideEntity[PARTICLE]).offsetY = limit.y + iteration.direction.y;
        rerenderEntity(world, sideEntity);
      }

      updated = true;
    }
    if (progress > 0) for (const id of Object.values(state.particles))
      syncParticleMotion(world, world.assertByIdAndComponents(id, [PARTICLE]), state.elapsed - speed / 2);
  }

  if (world.metadata.presentation) {
    // Recheck the viewer's fog when the moving band crosses a cell.
    const motion = getMotion(world.assertById(state.particles.blast));
    if (motion) {
      const point = sampleMotion(motion, world.metadata.renderTime);
      const cell = Math.round(point.x) + Math.round(point.y);
      if (state.args.progress !== cell) updated = true;
      writing(state.args);
      state.args.progress = cell;
    }
    return { finished, updated };
  }
  // create effect areas
  for (
    let aoeProgress = state.args.progress;
    aoeProgress < progress && aoeProgress < state.args.range;
    aoeProgress += 1
  ) {
    const offset = {
      x: delta.x * (aoeProgress + 1),
      y: delta.y * (aoeProgress + 1),
    };
    const positions =
      aoeProgress === 0
        ? [
            offset,
            ...iterations.map((iteration) => add(offset, iteration.direction)),
          ]
        : iterations
            .filter(
              (iteration) =>
                orientation !== invertOrientation(iteration.orientation)
            )
            .map((iteration) => add(offset, iteration.direction));

    for (const position of positions) {
      const aoeEntity = entities.createAoe(world, {
        [EXERTABLE]: { castable: entityId },
        [POSITION]: combine(size, entity[POSITION], position),
      });
      registerEntity(world, aoeEntity);
      writing(state.args.areas).push(world.getEntityId(aoeEntity));
    }
    updated = true;
  }

  // remove effect areas
  for (
    let clearProgress = state.args.progress - 1;
    clearProgress > 0 && clearProgress < progress - 1;
    clearProgress += 1
  ) {
    const offset = {
      x: delta.x * clearProgress,
      y: delta.y * clearProgress,
    };

    const positions = iterations
      .filter((iteration) => orientation !== iteration.orientation)
      .map((iteration) => add(offset, iteration.direction));

    for (const position of positions) {
      const aoeEntities = getExertables(
        world,
        combine(size, entity[POSITION], position)
      ).filter((exertable) => exertable[EXERTABLE].castable === entityId);

      for (const aoeEntity of aoeEntities) {
        const aoeId = world.getEntityId(aoeEntity);
        const aoeIndex = state.args.areas.indexOf(aoeId);

        if (aoeIndex === -1) {
          console.log("error", position);
        } else {
          writing(state.args.areas).splice(aoeIndex, 1);
        }
        disposeEntity(world, aoeEntity);
      }
    }

    updated = true;
  }

  // dispose particles and areas
  if (finished) {
    for (const particleName in state.particles) {
      const particleEntity = world.assertById(state.particles[particleName]);
      disposeEntity(world, particleEntity);
      delete writing(state.particles)[particleName];
    }

    for (const aoeId of state.args.areas) {
      const aoeEntity = world.assertById(aoeId);
      disposeEntity(world, aoeEntity);
    }
    writing(state.args);
    state.args.areas = [];

    updated = true;
  }

  writing(state.args);
  state.args.progress = progress;

  return { finished, updated };
};

const auraSpeed = 75;

export const totemAura: Sequence<AuraSequence, "POSITION" | "STATS"> = (world, entity, state) => {
  const entityId = world.getEntityId(entity);
  const size = world.metadata.gameEntity[LEVEL].size;
  const generation = Math.floor(
    state.elapsed / world.metadata.gameEntity[REFERENCE].tick
  );
  const auraGeneration = Math.floor(state.elapsed / auraSpeed);

  const pet = !!entity[TAMEABLE];
  const finished = !world.metadata.presentation && (isDead(world, entity) || (pet && !inPetAuraRange(world, entity)));
  let updated = false;

  if (finished && !state.args.areas.length) return { finished, updated };

  // create effect areas
  if (!state.args.memory?.position) {
    writing(state.args);
    state.args.memory = {
      position: copy(entity[POSITION]),
      generation: 0,
    };

    if (!world.metadata.presentation) {
      const areaPoints = pixelCircle(
        { x: 0, y: 0 },
        state.args.range,
        pet ? 1 : undefined,
        true
      );

      for (const aoePoint of areaPoints) {
        const aoeEntity = entities.createAoe(world, {
          [EXERTABLE]: { castable: entityId },
          [POSITION]: combine(size, entity[POSITION], aoePoint),
        });
        registerEntity(world, aoeEntity);
        writing(state.args.areas).push(world.getEntityId(aoeEntity));
      }
    }

    if (!world.metadata.headless) {
      const circlePoints = pixelCircle({ x: 0, y: 0 }, state.args.range, pet ? 1 : undefined);
      const sortedPoints = writing(circlePoints).sort(
        (left, right) =>
          pointToDegree({
            x: signedDistance(0, left.x, size) * aspectRatio,
            y: signedDistance(0, left.y, size),
          }) -
          pointToDegree({
            x: signedDistance(0, right.x, size) * aspectRatio,
            y: signedDistance(0, right.y, size),
          })
      );
      writing(state.args.memory).circle = sortedPoints;
      for (const auraPoint of sortedPoints) {
        const auraParticle = entities.createParticle(world, {
          [PARTICLE]: {
            offsetX: auraPoint.x,
            offsetY: auraPoint.y,
            offsetZ: particleHeight,
            amount: 0,
          },
          [RENDERABLE]: { generation: 1 },
          [SPRITE]: auraEdge,
        });
        writing(state.particles)[`aura-${auraPoint.x}-${auraPoint.y}`] =
          world.getEntityId(auraParticle);
      }
    }

    updated = true;
  }

  // reduce hp each tick
  if (!world.metadata.presentation && !pet && state.args.progress !== generation) {
    writing(entity[STATS]).hp = Math.max(entity[STATS].hp - 1, 0);
    rerenderEntity(world, entity);
    writing(state.args);
    state.args.progress = generation;
  }

  // move if totem was pushed
  const delta = {
    x: signedDistance(state.args.memory.position.x, entity[POSITION].x, size),
    y: signedDistance(state.args.memory.position.y, entity[POSITION].y, size),
  };
  if (delta.x !== 0 || delta.y !== 0) {
    for (const aoeId of state.args.areas) {
      const aoeEntity = world.assertByIdAndComponents(aoeId, [POSITION]);
      moveEntity(world, aoeEntity, combine(size, aoeEntity[POSITION], delta));
      if (hasComponent(aoeEntity, RENDERABLE)) {
        rerenderEntity(world, aoeEntity);
      }
    }

    writing(state.args.memory).position = copy(entity[POSITION]);
    updated = true;
  }

  // animate aura
  if (!finished && state.args.memory.generation !== auraGeneration) {
    const points = state.args.memory.circle?.length ?? 0;
    for (let auraIndex = 0; auraIndex < points; auraIndex += 1) {
      const auraPoint = state.args.memory.circle[auraIndex];
      const auraParticle = world.assertByIdAndComponents(
        state.particles[`aura-${auraPoint.x}-${auraPoint.y}`],
        [PARTICLE]
      );
      const amount = Math.max(
        0,
        Math.abs(((auraGeneration + 10) % 15) - 7) -
          4 -
          Math.abs((auraIndex % 2) - 0) -
          (auraIndex % 4 === 0 ? 2 : 0)
      );
      if (auraParticle[PARTICLE].amount !== amount) {
        writing(auraParticle[PARTICLE]).amount = amount;
        rerenderEntity(world, auraParticle);
      }
    }

    // swell along with the aura brightening
    if (
      !pet &&
      Math.floor((auraGeneration - 2) / 15) >
        Math.floor((state.args.memory.generation - 2) / 15)
    ) {
      play(world, entity, "totem", { variant: 2 });
    }

    writing(state.args.memory).generation = auraGeneration;
    updated = true;
  }

  // dispose particles and areas
  if (finished) {
    for (const particleName in state.particles) {
      const particleEntity = world.assertById(state.particles[particleName]);
      disposeEntity(world, particleEntity);
      delete writing(state.particles)[particleName];
    }

    for (const aoeId of state.args.areas) {
      const aoeEntity = world.assertById(aoeId);
      disposeEntity(world, aoeEntity);
    }
    writing(state.args);
    state.args.areas = [];

    updated = true;
  }

  return { finished, updated };
};

const healMultiplier = 2;
const markerType: Record<MarkerType, Sprite> = {
  melee: meleeHit,
  magic: magicHit,
  true: trueHit,
  heal: healHit,
};


export const amountMarker: Sequence<MarkerSequence> = (
  world,
  entity,
  state
) => {
  const markerTime =
    (state.args.amount > 0 ? healMultiplier : 1) * hitScratchDuration;
  const finished = state.elapsed > markerTime;
  if (world.metadata.headless) return { finished, updated: false };
  let updated = false;
  const particleAmount = getParticleAmount(world, Math.abs(state.args.amount));

  // create hit marker
  if (!state.particles.marker) {
    const markerParticle = entities.createParticle(world, {
      [PARTICLE]: {
        offsetX: 0,
        offsetY: 0,
        offsetZ: particleHeight,
        amount: particleAmount,
        duration: markerTime,
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: markerType[state.args.type],
    });
    writing(state.particles).marker = world.getEntityId(markerParticle);
    updated = true;
  }

  // create scratch
  const orientation = state.args.orientation;
  const rootEntity = getRoot(world, entity);
  const scratchColor = rootEntity?.[ATTACKABLE]?.scratchColor;

  if (
    orientation &&
    scratchColor &&
    !state.particles.scratch &&
    state.args.type !== "heal"
  ) {
    const delta = orientationPoints[orientation];
    const hp = predictedHealth.get(rootEntity) ?? rootEntity[STATS]?.hp;
    const scratchParticle = createScratchParticle(
      world, { x: 0, y: 0 }, delta, scratchColor, markerTime,
      world.metadata.presentation && hp !== undefined ? Math.floor(hp) : undefined
    );
    writing(state.particles).scratch = world.getEntityId(scratchParticle);

    updated = true;
  }

  if (state.elapsed > markerTime && state.particles.marker) {
    disposeEntity(world, world.assertById(state.particles.marker));
    delete writing(state.particles).marker;
    updated = true;
  }

  return { finished, updated };
};

const messageDuration = 600;

export const transientMessage: Sequence<MessageSequence> = (
  world,
  entity,
  state
) => {
  const finished = state.args.messages.length === 0;
  let updated = false;

  const remainingMessages: Message[] = [];
  state.args.messages.forEach((message) => {
    const isStarted = state.elapsed > message.delay;
    const messageTime = message.fast
      ? messageDuration
      : healMultiplier * messageDuration;
    const isExpired = state.elapsed >= message.delay + messageTime;

    if (isStarted && !isExpired && !("stack" in message)) {
      const inPopup = isInPopup(world, entity);

      // mark message as executing
      writing(message).stack = state.args.index;
      writing(state.args);
      state.args.index += 1;

      const line = inPopup
        ? addBackground(message.line, colors.black)
        : message.line;

      line.forEach((char, index) => {
        const charParticle = entities.createParticle(world, {
          [PARTICLE]: {
            offsetX: index - Math.floor(message.line.length / 2),
            offsetY: message.orientation === "down" ? 4 : -4,
            offsetZ: transientHeight,
            animatedOrigin: {
              x: index - Math.floor(message.line.length / 2),
              y: message.orientation === "down" ? 1 : -1,
            },
            duration: messageTime,
          },
          [RENDERABLE]: { generation: 1 },
          [SPRITE]: char,
        });
        writing(state.particles)[`char-${message.stack}-${index}`] =
          world.getEntityId(charParticle);
      });
      updated = true;
    } else if (isExpired) {
      // dispose message
      for (const particleName in state.particles) {
        if (!particleName.startsWith(`char-${message.stack}-`)) continue;

        const particleEntity = world.assertByIdAndComponents(
          state.particles[particleName],
          [PARTICLE]
        );

        disposeEntity(world, particleEntity);
        delete writing(state.particles)[particleName];
      }
      updated = true;
      return;
    }
    writing(remainingMessages).push(message);
  });

  writing(state.args);
  state.args.messages = remainingMessages;

  // wipe all particles
  if (finished && Object.keys(state.particles).length > 0) {
    for (const particleName in state.particles) {
      const particleEntity = world.assertByIdAndComponents(
        state.particles[particleName],
        [PARTICLE]
      );

      disposeEntity(world, particleEntity);
      delete writing(state.particles)[particleName];
    }
    updated = true;
  }

  return { finished, updated };
};

export const creatureDecay: Sequence<DecaySequence> = (
  world,
  entity,
  state
) => {
  let updated = false;
  const delay = decayDelay(state.args.fast);
  // An unconfirmed victim still anchors its predicted loot particles.
  const finished = state.elapsed > delay + decayTime &&
    (!world.metadata.presentation || state.started !== undefined);

  // create decay particle
  if (!world.metadata.headless && !state.particles.decay && state.elapsed > delay && !finished) {
    const decayParticle = entities.createParticle(world, {
      [PARTICLE]: {
        offsetX: 0,
        offsetY: 0,
        offsetZ:
          entity[FOG]?.type === "float"
            ? particleHeight
            : entity[LIGHT]?.darkness
            ? floatHeight
            : decayHeight,
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: decay,
    });
    writing(state.particles).decay = world.getEntityId(decayParticle);
    updated = true;
  }

  // Loot becomes available even when a long frame skips the whole effect.
  if (finished && !world.metadata.presentation) {
    disposeParticles(world, state);

    if (entity[DROPPABLE]) {
      writing(entity[DROPPABLE]).decayed = true;
      world.addComponentToEntity(entity, DROPPABLE_PENDING, true);
    }
    if (entity[BURNABLE]) writing(entity[BURNABLE]).decayed = true;
  }

  return { finished, updated };
};

const evaporateTime = 100;
const evaporateHeight = 10;

export const creatureEvaporate: Sequence<EvaporateSequence> = (
  world,
  entity,
  state
) => {
  let updated = false;
  const evaporateSpeed = state.args.fast ? evaporateTime : evaporateTime * 4;
  const finished = state.elapsed > evaporateSpeed * evaporateHeight;
  if (world.metadata.headless) return { finished, updated: false };

  // create evaporate particle
  if (!state.particles.evaporate) {
    const evaporateParticle = entities.createParticle(world, {
      [PARTICLE]: {
        offsetX: 0,
        offsetY: -evaporateHeight,
        offsetZ: particleHeight,
        animatedOrigin: { x: 0, y: 0 },
        duration: evaporateSpeed * evaporateHeight,
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: state.args.sprite,
    });
    writing(state.particles).evaporate = world.getEntityId(evaporateParticle);
    updated = true;
  }

  // delete evaporate particle
  if (finished) {
    const evaporateParticle = world.assertByIdAndComponents(
      state.particles.evaporate,
      [PARTICLE]
    );

    disposeEntity(world, evaporateParticle);
    delete writing(state.particles).evaporate;
  }

  return { finished, updated };
};

const vanishConfig: Record<
  Vanishable["type"],
  { grow: Sprite[]; shrink: Sprite[]; evaporate?: Sprite }
> = {
  plant: {
    grow: [
      vanishGrow0,
      vanishGrow1,
      vanishGrow2,
      vanishGrow3,
      vanishGrow4,
      vanishGrow5,
      vanishGrow5,
    ],
    shrink: [vanishShrink0, vanishShrink1, vanishShrink2],
    evaporate: vanishEvaporate,
  },
  evaporate: { grow: [decay], shrink: [] },
};
const evaporateTicks = 3;

export const creatureVanish: Sequence<VanishSequence, "POSITION" | "TOOLTIP" | "VANISHABLE"> = (
  world,
  entity,
  state
) => {
  const entityId = world.getEntityId(entity);
  const size = world.metadata.gameEntity[LEVEL].size;
  const tick = world.metadata.gameEntity[REFERENCE].tick;
  const vanishGeneration = Math.floor(state.elapsed / tick);
  const config = vanishConfig[state.args.type];
  const grow = config.grow.length;
  const limbs = state.args.limbs || {};
  const finished = state.args.remaining <= 0 && !!state.args.limbs;
  let updated = false;

  if (!world.metadata.presentation) {
    if (state.args.speaker && vanishGeneration >= 4) {
      const speaker = world.getEntityById(state.args.speaker);
      if (speaker) disposeEntity(world, speaker);
      writing(state.args);
      delete state.args.speaker;
      updated = true;
    }

    if (!state.args.limbs) {
      if (entity[NPC]?.type === "wormBoss") {
        writing(entity[TOOLTIP]).idle = undefined;
        writing(entity[TOOLTIP]).dialogs = [];
        writing(entity[TOOLTIP]).override = "hidden";
        writing(entity[TOOLTIP]).changed = true;
        // Keep the dying shout independent of the dead unit's suppressed tooltip.
        const speaker = entities.createGround(world, {
          [FOG]: { visibility: "visible", type: "float", fixed: true },
          [POSITION]: copy(entity[POSITION]),
          [RENDERABLE]: { generation: 0 },
          [SPRITE]: none,
        });
        world.addComponentToEntity(speaker, TOOLTIP, {
          dialogs: [createShout(".".repeat(random(3, 5)))],
          nextDialog: 0,
          persistent: false,
          enemy: true,
          override: "visible",
        });
        world.addComponentToEntity(speaker, SEQUENCABLE, { states: {} });
        registerEntity(world, speaker);
        writing(state.args);
        state.args.speaker = world.getEntityId(speaker);
      }
      // create initial limb
      writing(state.args);
      state.args.remaining += 1;
      limbs[entityId] = {
        generation: vanishGeneration,
        delta: { x: 0, y: 0 },

        decayed: false,
      };
      state.args.limbs = limbs;
      updated = true;
    } else if (state.args.generation !== vanishGeneration) {
      writing(state.args);
      state.args.generation = vanishGeneration;
      updated = true;

      // grow vanishing limbs
      if (state.args.grow) {
        for (const { delta } of Object.values(limbs)) {
          // add adjacent limbs
          for (const iteration of iterations) {
            const target = combine(
              size,
              entity[POSITION],
              delta,
              iteration.direction
            );
            const fragmentEntity = getFragments(world, target).filter(
              (fragment) => fragment[FRAGMENT].structure === entityId
            )[0];

            if (fragmentEntity) {
              const fragmentId = world.getEntityId(fragmentEntity);

              // skip already added limbs in previous iterations
              if (fragmentId in limbs) continue;

              const delta = {
                x: signedDistance(
                  entity[POSITION].x,
                  fragmentEntity[POSITION].x,
                  size
                ),
                y: signedDistance(
                  entity[POSITION].y,
                  fragmentEntity[POSITION].y,
                  size
                ),
              };
              const delay = random(0, 1);
              limbs[fragmentId] = {
                generation: vanishGeneration + delay,
                delta: copy(delta),

                decayed: false,
              };
            }
          }
        }
      }
    }
  }

  for (const [limbId, limb] of Object.entries(limbs)) {
    const { delta, generation } = limb;
    if (vanishGeneration < generation) continue;
    // Keep the single decay frame until the same snapshot retires the body.
    const progress = world.metadata.presentation && state.args.type === "evaporate"
      ? Number(limb.decayed) : vanishGeneration - generation;
    const vanished = progress >= grow + config.shrink.length;
    const rising = !!config.evaporate && progress >= grow && progress < grow + evaporateTicks;

    if (!world.metadata.presentation && updated) {
      if (progress === grow) {
        for (const fragment of getFragments(world, add(entity[POSITION], delta))) {
          writing(fragment)[SPRITE] = spriteRef(none);
          rerenderEntity(world, fragment);
        }
      }
      if (!limb.decayed && vanished && !rising) {
        writing(state.args);
        state.args.remaining -= 1;
        writing(limb).decayed = true;
        const decayingLimbs = getFragments(world, add(entity[POSITION], delta));
        decayingLimbs.forEach((fragmentEntity) => {
          if (fragmentEntity[FRAGMENT].structure !== entityId) return;

          if (fragmentEntity === entity) {
            // drop and evaporate before unit is fully decayed with all limbs
            dropEntity(world, entity, entity[POSITION], false, MAX_DROP_RADIUS);
            animateEvaporate(world, entity);
            writing(entity);
            entity[SPRITE] = spriteRef(none);
            return;
          }

          dropEntity(world, fragmentEntity, fragmentEntity[POSITION]);
          writing(requireComponent(fragmentEntity, DROPPABLE)).decayed = true;
          world.addComponentToEntity(fragmentEntity, DROPPABLE_PENDING, true);
        });
      }
    }
    if (world.metadata.headless) continue;

    const palette = (sprite: Sprite) => entity[VANISHABLE].color
      ? recolorSprite(sprite, entity[VANISHABLE].color!)
      : sprite;
    const part = world.getEntityByIdAndComponents(state.particles[limbId], [SPRITE, PARTICLE]);
    if (vanished) {
      if (part) {
        disposeEntity(world, part);
        delete writing(state.particles)[limbId];
        updated = true;
      }
    } else if (!part || state.args.generation !== vanishGeneration || updated) {
      const sprite = palette(progress < grow ? config.grow[progress] : config.shrink[progress - grow]);
      if (part) {
        writing(part)[SPRITE] = spriteRef(sprite);
        rerenderEntity(world, part);
      } else {
        const particle = entities.createParticle(world, {
          [PARTICLE]: {
            offsetX: delta.x,
            offsetY: delta.y,
            offsetZ: entity[FOG]?.type === "float" ? particleHeight : decayHeight,
          },
          [RENDERABLE]: { generation: 1 },
          [SPRITE]: sprite,
        });
        writing(state.particles)[limbId] = world.getEntityId(particle);
      }
      updated = true;
    }

    const name = `${limbId}-evaporate`;
    const plume = world.getEntityById(state.particles[name]);
    if (rising && !plume) {
      const particle = entities.createParticle(world, {
        [PARTICLE]: {
          offsetX: delta.x,
          offsetY: delta.y - evaporateTicks * 3,
          offsetZ: particleHeight,
          duration: tick * (grow + evaporateTicks - progress),
          animatedOrigin: copy(delta),
        },
        [RENDERABLE]: { generation: 1 },
        [SPRITE]: palette(config.evaporate!),
      });
      writing(state.particles)[name] = world.getEntityId(particle);
      updated = true;
    } else if (!rising && plume) {
      disposeEntity(world, plume);
      delete writing(state.particles)[name];
      updated = true;
    }
  }
  writing(state.args);
  state.args.generation = vanishGeneration;
  if (world.metadata.presentation || !finished || getLimbs(world, entity).length > 1)
    return { updated, finished: false };

  disposeParticles(world, state);
  writing(entity[VANISHABLE]).decayed = true;
  world.addComponentToEntity(entity, DROPPABLE_PENDING, true);

  return { finished, updated };
};

const weatherConfigs: Record<Weather, { sprite: Sprite; speed: number }> = {
  rain: {
    sprite: rain,
    speed: 50,
  },
  snow: {
    sprite: snowflake,
    speed: 300,
  },
};
const dropHeight = 12;
const splashFrame = 250;
const splashFrames = (type: "drop" | "splash" | "bubble") => type === "drop" ? 3 : 4;
export const rainLifetime = dropHeight * 2 * weatherConfigs.rain.speed + splashFrame * splashFrames("splash");

export const weatherStorm: Sequence<WeatherSequence, "POSITION"> = (
  world,
  entity,
  state
) => {
  const finished = false;
  let updated = false;

  const size = world.metadata.gameEntity[LEVEL].size;
  const local = state.args.local;
  const viewables = local && world.metadata.warpPlayer
    ? [entity]
    : world.metadata.presentation
    ? [getLocalPlayer(world, [POSITION])]
    : world.metadata.warpPlayer
    ? world
        .getEntities([PLAYER, POSITION])
        .filter((player) => player[PLAYER].connected !== false)
    : [getActiveViewable(world.getEntities([VIEWABLE, POSITION]))];
  const viewable = viewables[0];
  if (!viewable) return { finished, updated };
  if (!world.metadata.presentation && (entity[POSITION].x !== viewable[POSITION].x || entity[POSITION].y !== viewable[POSITION].y))
    moveEntity(world, entity, copy(viewable[POSITION]));

  const generation = displayTurn(world);
  const createDrop = (name: string) => {
    const particle = entities.createParticle(world, {
      [PARTICLE]: {
        offsetX: 0, offsetY: 0, offsetZ: fogHeight,
        amount: distribution(50, 30, 20) + 1,
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: weatherConfigs[state.args.type].sprite,
    });
    writing(state.particles)[name] = world.getEntityId(particle);
    return particle;
  };
  const shared = world.metadata.presentation && sharesWeatherDrops(state.args);
  const rain = state.args.type === "rain" && state.args.intensity !== 0;
  if (rain && !local && world.metadata.headless) {
    writing(state.args);
    const batches = state.args.batches ??= [];
    while (batches.length && state.elapsed - batches[0][0] >= rainLifetime) writing(batches).shift();
  }
  if (!shared && generation !== state.args.generation && generation < state.args.end) {
    for (const center of viewables) {
      if (!center) continue;
      const owner = !local && world.metadata.warpPlayer
        ? world.getEntityId(center)
        : undefined;
      const precipitation = local
        ? Math.min(local.perTick, local.targets.length)
        : getPrecipitation(world, state.args, center[POSITION]);

      if (rain && !local && world.metadata.headless) {
        if (precipitation > 0) {
          const cell = center.POSITION.x * size + center.POSITION.y;
          const batch: RainBatch =
            [state.elapsed, cell, precipitation, random(0, 0xffffffff)];
          writing(state.args.batches!).push(batch);
          writing(state.args.drops).push(...rainDrops(size, batch, owner));
          updated = true;
        }
        continue;
      }
      for (let index = 0; index < precipitation; index += 1) {
        const localTarget = writing(local?.targets)?.pop();
        const offset = localTarget
          ? {
              x: signedDistance(center[POSITION].x, localTarget.x, size),
              y: signedDistance(center[POSITION].y, localTarget.y, size),
            }
          : {
              x: random(-weatherArea.x / 2, weatherArea.x / 2),
              y: random(-weatherArea.y / 2, weatherArea.y / 2),
            };
        const fast = offset.y > 0;
        const target = localTarget ?? combine(size, center[POSITION], offset);
        if (state.args.type === "snow" && isCampfireWarm(world, target)) continue;
        const dropName = `drop-${generation}-${owner === undefined ? "" : owner + "-"}${index}`;
        writing(state.args.drops).push({
          owner,
          position: target,
          fast,
          timestamp: state.elapsed,
          particle: dropName,
        });

        if (!world.metadata.headless) createDrop(dropName);
        if (local) noteEffect(world, "targeted-weather", world.getEntityId(entity), target);
        updated = true;
      }
    }

    writing(state.args);
    state.args.generation = generation;
  }

  // A view change can remove a batch before its animation finishes.
  if (shared) {
    const active = new Set(state.args.drops.map(drop => drop.particle));
    for (const [name, id] of Object.entries(state.particles)) {
      if (active.has(name)) continue;
      disposeEntity(world, world.assertById(id));
      delete writing(state.particles)[name];
      updated = true;
    }
  }

  // convert drops to bubbles
  const remainingDrops = [];
  for (const drop of state.args.drops) {
    // Match the precision of scheduled sequence deadlines after a load.
    const age = Math.round((state.elapsed - drop.timestamp) * 1000) / 1000;
    const duration =
      dropHeight * (drop.fast ? 1 : 2) * weatherConfigs[state.args.type].speed;
    if (rain && world.metadata.headless) {
      if (age >= duration && !drop.landed) {
        createBubble(world, drop.position, "rain", true, world.getEntityId(entity));
        writing(drop).landed = true;
      }
      // Age out a generation together. A late join can reconstruct a splash
      // without an entity, a sequence clock or a second network event.
      if (age < rainLifetime) remainingDrops.push(drop);
      continue;
    }
    const impact = shared && rain && age >= duration;
    const frame = Math.floor((age - duration) / splashFrame);
    const done = impact && (getEnterable(world, drop.position) ||
      frame >= splashFrames(isImmersible(world, drop.position) ? "splash" : "drop"));
    if (done || (!shared && age >= duration)) {
      updated = true;

      if (state.particles[drop.particle]) {
        disposeEntity(world, world.assertById(state.particles[drop.particle]));
        delete writing(state.particles)[drop.particle];
      }

      if (!world.metadata.presentation && state.args.intensity !== 0) {
        const source = world.getEntityId(entity);
        if (state.args.type === "rain") {
          createBubble(world, drop.position, "rain", true, source);
        } else {
          const covered = coverSnow(world, drop.position);
          if (covered) noteEffect(world, "terrain", source, drop.position, [world.getEntityId(covered)]);
        }
      }
      continue;
    }
    if (world.metadata.headless) {
      remainingDrops.push(drop);
      continue;
    }
    const particle = world.getEntityByIdAndComponents(state.particles[drop.particle], [PARTICLE])
      || createDrop(drop.particle);
    if (impact) {
      if (particle[SPRITE].id !== bubble.id) writing(particle)[SPRITE] = spriteRef(bubble);
      writing(particle[PARTICLE]).amount = frame;
      writing(particle[PARTICLE]).offsetZ = objectHeight;
    }
    // The local actor chooses where ambient drops spawn, not what they move with.
    const origin = world.metadata.presentation
      ? entity
      : (drop.owner === undefined
          ? undefined
          : world.getEntityByIdAndComponents(drop.owner, [POSITION])) || viewable;
    const x = signedDistance(origin[POSITION].x, drop.position.x, size);
    const y = signedDistance(origin[POSITION].y, drop.position.y, size);
    const fall = particle[PARTICLE];
    if (world.metadata.presentation) {
      // The replica runs this sequence on every paint, including splash frames.
      writing(fall).offsetX = x;
      fall.offsetY = y - dropHeight * Math.max(0, 1 - age / duration);
      updated = true;
    } else {
      // Solo events can be a world turn apart. Keep the landing cell as the
      // target and sample the flight from its launch time between events.
      if (!fall.animatedOrigin || fall.offsetX !== x || fall.offsetY !== y) {
        writing(fall).offsetX = x;
        fall.offsetY = y;
        fall.animatedOrigin = { x, y: y - dropHeight };
        fall.duration = duration;
        updated = true;
      }
      syncParticleMotion(world, particle, age);
    }
    remainingDrops.push(drop);
  }
  writing(state.args);
  state.args.drops = remainingDrops;
  return { finished: finished || (!!state.args.local && generation >= state.args.end && !remainingDrops.length), updated };
};

export const bubbleSplash: Sequence<Record<string, never>, "LIQUID"> = (
  world,
  entity,
  state
) => {
  const amount = Math.floor(state.elapsed / splashFrame);
  if (amount >= splashFrames(entity[LIQUID].type)) {
    if (!world.metadata.presentation) disposeEntity(world, entity);
    return { finished: true, updated: true };
  }
  if (world.metadata.headless) return { finished: false, updated: false };
  const updated = amount !== entity[LIQUID].amount;
  writing(entity[LIQUID]).amount = amount;
  return { finished: false, updated };
};

const petProgress = recolorSprite(lightningSide, colors.lime);
const progressParts = 17;
const progressTime = 60;
const ringTime = 600;

export const levelUp: Sequence<ProgressSequence, "STATS"> = (world, entity, state) => {
  const sprite = entity[TAMEABLE] ? petProgress : levelProgress;
  let updated = false;
  const crossTime = progressParts * progressTime;
  // keep running until all stats are applied
  let finished =
    state.elapsed > crossTime * 4 + (state.args.level - 1) * ringTime &&
    (!entity[PLAYER] || state.args.note >
      1 + (state.args.maxHp ? 1 : 0) + (state.args.maxMp ? 1 : 0));

  // create orthogonal lines as cross
  if (state.args.note === 0) {
    // noise riser while the cross expands to build tension for the rings
    writing(state.args);
    state.args.note = 1;
    play(world, entity, "progress", { intensity: crossTime });

    if (!world.metadata.headless) for (let i = 0; i < progressParts; i += 1) {
      for (const orientation of orientations) {
        const delta = orientationPoints[orientation];
        const progressParticle = entities.createFibre(world, {
          [ORIENTABLE]: { facing: orientation },
          [PARTICLE]: {
            offsetX: delta.x * i,
            offsetY: delta.y * i,
            offsetZ: particleHeight,
            duration: i * progressTime,
            animatedOrigin: { x: 0, y: 0 },
          },
          [RENDERABLE]: { generation: 1 },
          [SPRITE]: sprite,
        });
        writing(state.particles)[`progress-${i}-${orientation}`] =
          world.getEntityId(progressParticle);
        const inverseParticle = entities.createFibre(world, {
          [ORIENTABLE]: { facing: orientation },
          [PARTICLE]: {
            offsetX: delta.x * -i,
            offsetY: delta.y * -i,
            offsetZ: particleHeight,
            duration: i * progressTime,
            animatedOrigin: { x: 0, y: 0 },
          },
          [RENDERABLE]: { generation: 1 },
          [SPRITE]: sprite,
        });
        writing(state.particles)[`progress-${i}-${orientation}-inverse`] =
          world.getEntityId(inverseParticle);
      }
    }

    updated = true;
  }

  // send out one ring per level once cross is complete
  const rings = Math.min(
    state.args.level,
    Math.floor((state.elapsed - crossTime) / ringTime) + 1
  );
  while (state.elapsed > crossTime && state.args.ring < rings) {
    writing(state.args);
    state.args.ring += 1;
    play(world, entity, "level", { variant: state.args.ring });
    if (world.metadata.headless) continue;

    for (let i = 0; i < progressParts; i += 1) {
      for (const orientation of orientations) {
        const delta = orientationPoints[orientation];
        const sweep =
          orientationPoints[
            orientations[(orientations.indexOf(orientation) + 1) % 4]
          ];

        for (const [suffix, sign] of [
          ["", 1],
          ["-inverse", -1],
        ] as const) {
          const origin = { x: delta.x * i * sign, y: delta.y * i * sign };
          const target =
            sweep.x === 0
              ? { x: origin.x, y: sweep.y * progressParts }
              : { x: sweep.x * progressParts, y: origin.y };
          const name = `progress-${i}-${orientation}${suffix}`;

          // move cross out as first ring, then add copies for further rings
          if (state.args.ring === 1) {
            const crossParticle = world.assertByIdAndComponents(
              state.particles[name],
              [PARTICLE]
            );
            writing(crossParticle[PARTICLE]).offsetX = target.x;
            writing(crossParticle[PARTICLE]).offsetY = target.y;
            writing(crossParticle[PARTICLE]).duration = crossTime * 3;
          } else {
            const ringParticle = entities.createFibre(world, {
              [ORIENTABLE]: { facing: orientation },
              [PARTICLE]: {
                offsetX: target.x,
                offsetY: target.y,
                offsetZ: particleHeight,
                duration: crossTime * 3,
                animatedOrigin: origin,
              },
              [RENDERABLE]: { generation: 1 },
              [SPRITE]: sprite,
            });
            writing(state.particles)[`ring-${state.args.ring}-${name}`] =
              world.getEntityId(ringParticle);
          }
        }
      }
    }

    updated = true;
  }

  // apply level, then each stat one at a time, a while after the last ring
  const statSteps = [
    "level",
    ...(state.args.maxHp ? ["maxHp"] : []),
    ...(state.args.maxMp ? ["maxMp"] : []),
  ];
  const statStep = state.args.note - 1;
  if (
    !world.metadata.presentation && entity[PLAYER] &&
    state.args.note > 0 &&
    statStep < statSteps.length &&
    state.elapsed >
      crossTime + (state.args.level - 1) * ringTime + 1000 + statStep * 500
  ) {
    const stat = statSteps[statStep];
    writing(state.args);
    state.args.note += 1;

    if (stat === "level") {
      writing(entity[STATS]).xp = Math.max(entity[STATS].xp - state.args.xp, 0);
      writing(entity[STATS]).level = state.args.level;
      writing(entity[STATS]).maxXp = state.args.maxXp;
    } else if (stat === "maxHp") {
      writing(entity[STATS]).maxHp = Math.min(
        getEffectiveStatLimit(entity, "maxHp"),
        entity[STATS].maxHp + state.args.maxHp
      );
      writing(entity[STATS]).hp = Math.min(
        entity[STATS].maxHp,
        entity[STATS].hp + state.args.maxHp
      );
      writing(entity[PLAYER].receivedStats).maxHp += state.args.maxHp;
    } else {
      writing(entity[STATS]).maxMp = Math.min(
        getEffectiveStatLimit(entity, "maxMp"),
        entity[STATS].maxMp + state.args.maxMp
      );
      writing(entity[STATS]).mp = Math.min(
        entity[STATS].maxMp,
        entity[STATS].mp + state.args.maxMp
      );
      writing(entity[PLAYER].receivedStats).maxMp += state.args.maxMp;
    }

    rerenderEntity(world, entity);
    updated = true;
  }

  const pet = entity[TAMEABLE];
  if (!world.metadata.presentation && pet) {
    const level = state.args.level;
    const bonuses: ["maxHp" | "power" | "armor" | "haste", number][] = [["maxHp", state.args.maxHp]];
    for (const stat of ["power", "armor", "haste"] as const) {
      const gain = petLevels[level][stat] - petLevels[level - 1][stat];
      if (gain) writing(bonuses).push([stat, gain]);
    }
    const bonus = bonuses[statStep];
    if (bonus) finished = false;
    if (bonus && state.elapsed > crossTime + (state.args.level - 1) * ringTime + 1500 + statStep * 500) {
      const [stat, amount] = bonus;
      queueMessage(world, entity, {
        line: createText(`+${amount} ${getStatSprite(stat).name}`, colors.black, brighten(getStatColor(stat))),
        orientation: "up", fast: false, delay: 0,
      });
      play(world, entity, "pickup", pickupOptions.maxHp);
      writing(state.args);
      state.args.note++;
    }
    const learned = pet.skills[state.args.level - 1];
    if (finished && !pet.ghost && learned) {
      setPetDialog(world, entity, petSkillSprite(learned), 12);
    }
  }

  // remove each ring once it has swept out
  for (let ring = 1; ring <= state.args.ring; ring += 1) {
    const prefix = ring === 1 ? "progress-" : `ring-${ring}-`;
    if (
      !state.particles[`${prefix}${ring === 1 ? "" : "progress-"}0-up`] ||
      state.elapsed < crossTime * 4 + (ring - 1) * ringTime
    )
      continue;

    for (const particleName in state.particles) {
      if (!particleName.startsWith(prefix)) continue;
      disposeEntity(world, world.assertById(state.particles[particleName]));
      delete writing(state.particles)[particleName];
    }
    updated = true;
  }

  return { finished, updated };
};

const xpTime = 180;

export const acquireXp: Sequence<XpSequence, "POSITION"> = (world, entity, state) => {
  let updated = false;
  let finished = false;
  const { offering } = state.args;
  const recipient = offering
    ? world.getEntityByIdAndComponents(offering.pet ?? offering.owner, [POSITION, STATS])
    : state.args.recipient !== undefined
    ? world.getEntityByIdAndComponents(state.args.recipient, [PLAYER, POSITION, STATS])
    : world.metadata.presentation
    ? getClosestPlayer(world, entity.POSITION, [])
    : getScriptPlayer(world, entity, [PLAYER, POSITION, STATS]);
  if (!recipient) return { finished: !world.metadata.presentation, updated };

  // Replay from the last confirmed quarter positions. Never mutate the
  // snapshot or credit a player while drawing an unconfirmed arrival.
  const destination = world.metadata.presentation ? getRenderedPosition(recipient) : recipient.POSITION;
  const confirmed = world.metadata.presentation && entity.SEQUENCABLE.states.xp;
  const previous = confirmed && !offering && xpRecipients.get(state) === recipient
    ? state.args.dots : undefined;
  if (confirmed) {
    xpRecipients.set(state, recipient);
    // A turn already drawn must not be rerouted by a later player input.
    if (!previous || confirmed.args.generation > state.args.generation) {
      writing(state.args);
      state.args.generation = confirmed.args.generation;
      state.args.dots = confirmed.args.dots && { ...confirmed.args.dots };
    }
  }
  if (!state.args.dots) {
    writing(state.args);
    state.args.dots = {};
    for (const { orientation, direction, normal } of iterations)
      writing(state.args.dots)[orientation] = {
        x: (direction.x + normal.x) * 2, y: (direction.y + normal.y) * 2,
      };
    updated = true;
  }
  const dots = state.args.dots;
  finished = !world.metadata.presentation && Object.keys(dots).length === 0;
  const generation = Math.floor(state.elapsed / xpTime);
  const first = Math.max(3, state.args.generation + 1, world.metadata.presentation ? 0 : generation);
  for (let step = first; step <= generation; step++) {
    for (const key of orientations) {
      const offset = dots[key];
      if (!offset) continue;
      const position = add(entity[POSITION], offset);
      if (getDistance(destination, position, world.metadata.gameEntity[LEVEL].size) === 0) {
        if (!world.metadata.presentation) {
          if (offering?.pet !== undefined) gainPetXp(world, recipient, offering.owner, 1 / 4);
          else if (!offering) writing(recipient[STATS]).xp += 1 / 4;
          rerenderEntity(world, recipient);
          play(world, undefined, "xp", { delay: random(0, (recipient[STATS].xp % 1) * 75 + 75) });
        }
        delete writing(dots)[key];
      } else {
        const [direction] = relativeOrientations(world, position, destination);
        writing(dots)[key] = add(offset, orientationPoints[direction]);
      }
    }
    writing(state.args);
    state.args.generation = step;
    updated = !world.metadata.presentation;
  }
  // Never bring back a quarter already collected on either side.
  if (previous && confirmed && confirmed.args.dots) {
    for (const key of orientations) if (!previous[key] || !confirmed.args.dots[key]) delete writing(dots)[key];
  }
  if (finished && !offering && recipient[PLAYER]) writing(recipient[PLAYER].receivedStats).xp += 1;
  if (world.metadata.headless) return { finished, updated };

  for (const orientation of orientations) {
    const key = `xp-${orientation}`;
    const offset = state.args.dots?.[orientation];
    const dot = world.getEntityByIdAndComponents(state.particles[key], [PARTICLE]);
    if (!offset) {
      if (!dot) continue;
      disposeEntity(world, dot);
      delete writing(state.particles)[key];
    } else if (!dot) {
      writing(state.particles)[key] = world.getEntityId(entities.createFibre(world, {
        [ORIENTABLE]: { facing: orientation },
        [PARTICLE]: {
          offsetX: offset.x, offsetY: offset.y, offsetZ: effectHeight,
          duration: xpTime * 2 * Math.sqrt(2),
          animatedOrigin: { x: 0, y: 0 },
        },
        [RENDERABLE]: { generation: 1 },
        [SPRITE]: xpDot,
      }));
    } else {
      if (dot[PARTICLE].offsetX === offset.x && dot[PARTICLE].offsetY === offset.y) continue;
      writing(dot[PARTICLE]).duration = xpTime;
      writing(dot[PARTICLE]).offsetX = offset.x;
      writing(dot[PARTICLE]).offsetY = offset.y;
    }
    updated = true;
  }
  return { finished, updated };
};

export const displayPopup: Sequence<PopupSequence, "POPUP"> = (world, entity, state) => {
  const transaction = getTab(world, entity);
  if (world.metadata.headless && !entity[POPUP].sprite) {
    if (transaction === "forge" && entity[FORGABLE])
      updateForgeAnimation(world, world.assertComponents(entity, [FORGABLE]), state);
    return { finished: !entity[POPUP].active, updated: false };
  }
  const hero = getPopupPlayer(world, entity, [INVENTORY, RENDERABLE]);
  if (
    hero &&
    !entity[POPUP].sprite &&
    !isPopupViewCurrent(state, getPopupInputs(world, entity, state))
  ) {
    updatePopupSelection(world, hero, entity);
  }
  let handler: Sequence<PopupSequence, "POPUP"> = displayInfo;

  if (entity[POPUP].sprite) {
    handler = displaySpriteBuilder;
  } else if (transaction === "buy") {
    handler = displayBuy;
  } else if (transaction === "sell") {
    handler = displaySell;
  } else if (transaction === "forge") {
    return displayForge(world, world.assertComponents(entity, [FORGABLE]), state);
  } else if (transaction === "craft") {
    handler = displayCraft;
  } else if (transaction === "brew") {
    handler = displayBrew;
  } else if (transaction === "quest") {
    handler = displayQuest;
  } else if (transaction === "inspect") {
    handler = displayInspect;
  } else if (transaction === "stats") {
    handler = displayStats;
  } else if (transaction === "gear") {
    handler = displayGear;
  } else if (transaction === "map") {
    handler = displayMap;
  } else if (transaction === "use") {
    handler = displayUse;
  } else if (transaction === "equip") {
    handler = displayEquip;
  } else if (transaction === "class") {
    handler = displayClass;
  } else if (transaction === "style") {
    handler = displayStyle;
  } else if (transaction === "warp") {
    handler = displayWarp;
  } else if (transaction === "plant") {
    handler = displayPlant;
  } else if (transaction === "build") {
    handler = displayBuild;
  } else if (transaction === "chat" || transaction === "server") {
    handler = displayChat;
  } else if (transaction === "dialog") {
    handler = displayDialog;
  } else if (transaction === "credits") {
    handler = displayCredits;
  } else if (transaction === "load") {
    handler = displayLoad;
  }

  return handler(world, entity, state);
};

export const displayBuy = displayPopupView((world, entity, state) => {
  const heroEntity = getPopupPlayer(world, entity, [POSITION]);
  const icon = shop;
  const verticalIndex = getVerticalIndex(world, entity);
  const inventoryItems = heroEntity
    ? (heroEntity[INVENTORY] as Inventory).items.map((itemId) =>
        world.assertByIdAndComponents(itemId, [ITEM])
      )
    : [];
  const deals = heroEntity ? shopDeals(heroEntity, entity) : [];

  const content: Sprite[][] =
    heroEntity && deals.length > 0
      ? deals.map((deal, rowIndex) => {
          const buyItem = deal.item;
          const priceItem = deal.prices[0];
          const selected = verticalIndex === rowIndex;
          const inStock = deal.stock > 0;
          const shoppable = canShop(world, heroEntity, deal);

          const itemSprite = getItemSprite(buyItem, "display");
          const textColor = selected && inStock ? colors.white : colors.grey;
          const itemText = createText(itemSprite.name, textColor);
          const amountWidth = frameWidth - 5 - itemText.length;
          const amountText = createText(`${priceItem.amount}`, textColor);
          const digits = amountWidth - amountText.length - 1;
          if (selected && inStock && digits > 0) {
            const heldItem = inventoryItems.find(item => matchesItem(world, priceItem, item[ITEM]));
            const inventoryAmount = heldItem ? shopAmount(world, heroEntity, heldItem) : 0;
            const balance = String(inventoryAmount);
            const held =
              balance.length > digits
                ? [...createText("9".repeat(digits - 1)), ninePlusWhite]
                : createText(balance);
            writing(amountText).unshift(...held, ...createText("/", colors.silver));
          }
          const priceSprite =
            priceItem.stackable === "coin"
              ? coin
              : getItemSprite(priceItem, "display");
          const line = [
            ...itemText,
            ...repeat(none, amountWidth - amountText.length),
            ...amountText,
          ];
          const displayedLine = [
            itemSprite,
            ...(selected
              ? shoppable
                ? shaded(line, colors.green, "▄")
                : inStock
                ? shaded(line, colors.grey)
                : dotted(line, colors.red)
              : line),
            priceSprite,
          ];

          return [
            none,
            ...(inStock ? displayedLine : strikethrough(displayedLine)),
          ];
        })
      : [createText("Nothing to buy", colors.grey)];
  const selectedDeal = deals[verticalIndex];
  const shoppable =
    selectedDeal && heroEntity && canShop(world, heroEntity, selectedDeal);
  const selectedOutOfStock = selectedDeal?.stock === 0;
  const details = selectedOutOfStock
    ? [createText("Out of stock", colors.grey)]
    : selectedDeal
    ? getItemDescription(selectedDeal.item)
    : undefined;

  return {
    icon,
    content,
    selection:
      deals.length === 0
        ? undefined
        : selectedDeal?.stock === 0
        ? "blocked"
        : shoppable
        ? "active"
        : "selected",
    details,
    rightButton: createButton("BUY", 5, !shoppable, false, false, "lime"),
  };
});

export const displaySell = displayPopupView((world, entity, state) => {
  const heroEntity = getPopupPlayer(world, entity, [POSITION]);
  const inventoryItems = heroEntity
    ? (heroEntity[INVENTORY] as Inventory).items.map((itemId) =>
        world.assertByIdAndComponents(itemId, [ITEM])
      )
    : [];
  const hasItems = inventoryItems.length > 0;
  const verticalIndex = getVerticalIndex(world, entity);

  const content: Sprite[][] = hasItems
    ? inventoryItems.map((itemEntity, rowIndex) => {
        const selected = verticalIndex === rowIndex;
        const itemSprite = getItemSprite(itemEntity[ITEM], "display");
        const sellPrice = getItemSellPrice(itemEntity[ITEM])[0];
        const sellable = canSell(world, itemEntity[ITEM]);
        const textColor = selected ? colors.white : colors.grey;

        const amountText = [
          ...createText(`${shopAmount(world, heroEntity!, itemEntity)}`, textColor),
          recolorSprite(times, {
            [colors.white]: textColor,
            [colors.black]: selected && sellable ? colors.green : colors.black,
          }),
        ];
        const rewardText = sellable
          ? [
              ...createText("\u0119", colors.lime),
              ...createText(`${sellPrice.amount}`, textColor),
              sellPrice.stackable === "coin" ? coin : getItemSprite(sellPrice),
            ]
          : [];
        const itemText = createText(itemSprite.name, textColor);
        const line = [
          ...itemText,
          ...rewardText,
          ...repeat(
            none,
            frameWidth -
              4 -
              amountText.length -
              itemText.length -
              rewardText.length
          ),
          ...amountText,
        ];

        const displayed = !selected
          ? line
          : sellable
          ? shaded(line, colors.green, "▄")
          : dotted(line, colors.red);
        if (selected && sellable && sellPrice.stackable === "coin") {
          const priceIndex = itemText.length + rewardText.length - 1;
          writing(displayed)[priceIndex] = customSprite({
            ...displayed[priceIndex],
            terminal: coin.terminal,
          });
        }
        return [none, itemSprite, ...displayed];
      })
    : [createText("Nothing to sell", colors.grey)];

  const selectedItem = inventoryItems[verticalIndex];
  const sellable = selectedItem && canSell(world, selectedItem[ITEM]);
  const details = sellable
    ? getItemDescription(selectedItem[ITEM])
    : selectedItem
    ? [
        createText("Not able to sell", colors.grey),
        createText(
          (getItemSprite(selectedItem[ITEM]).name || "").toLowerCase(),
          colors.grey
        ),
      ]
    : inventoryItems.length > 0
    ? []
    : undefined;

  return {
    icon: shop,
    content,
    selection: !hasItems
      ? undefined
      : selectedItem && sellable
      ? "active"
      : "blocked",
    details,
    rightButton: createButton("SELL", 6, !sellable, false, false, "lime"),
  };
});

export const displayInspect = displayPopupView((world, entity, state) => {
  const heroEntity = getPopupPlayer(world, entity, [INVENTORY, POSITION]);

  if (!heroEntity) {
    return undefined;
  }

  const bagItems = (heroEntity[INVENTORY] as Inventory).items.filter(
    (item) =>
      !slots.some(
        (slot) => world.assertByIdAndComponents(item, [ITEM])[ITEM][slot]
      )
  );
  const hasItems = bagItems.length > 0;
  const verticalIndex = getVerticalIndex(world, entity);

  const content: Sprite[][] = hasItems
    ? bagItems.map((item, rowIndex) => {
        const itemEntity = world.assertByIdAndComponents(item, [ITEM]);

        if (slots.some((slot) => itemEntity[ITEM][slot])) {
          return [];
        }

        const selected = verticalIndex === rowIndex;
        const itemConsumption = getItemConsumption(itemEntity);
        const consumptionConfig =
          itemEntity &&
          consumptionConfigs[itemEntity[ITEM].consume!]?.[
            itemEntity[ITEM].material!
          ]?.[itemEntity[ITEM].stat!];

        const itemSprite = getItemSprite(
          itemEntity[ITEM],
          "display",
          undefined,
          1
        );
        const consumptionColor =
          (itemConsumption && getStatColor(itemConsumption.countable)) ||
          (consumptionConfig && getStatColor(consumptionConfig.countable));
        const textColor = selected ? colors.white : colors.grey;

        const amountText = [
          ...createText(`${displayedAmount(itemEntity, heroEntity)}`, textColor),
          recolorSprite(times, {
            [colors.white]: textColor,
            [colors.black]:
              selected && consumptionColor
                ? darken(consumptionColor)
                : colors.black,
          }),
        ];
        const consumptionText = itemConsumption
          ? createCountable(
              { [itemConsumption.countable]: itemConsumption.amount },
              itemConsumption.countable,
              "text",
              itemConsumption.percentage
            )
          : consumptionConfig
          ? createCountable(
              { [consumptionConfig.countable]: consumptionConfig.amount },
              consumptionConfig.countable
            )
          : [];
        const useText = itemConsumption
          ? [...createText("\u0119", colors.lime), ...consumptionText]
          : consumptionConfig
          ? [delay, ...consumptionText]
          : [];
        const itemText = createText(itemSprite.name, textColor);
        const line = [
          ...itemText,
          ...useText,
          ...repeat(
            none,
            frameWidth -
              4 -
              amountText.length -
              itemText.length -
              useText.length
          ),
          ...amountText,
        ];

        return [
          none,
          itemSprite,
          ...(selected
            ? itemConsumption && consumptionColor
              ? shaded(line, darken(consumptionColor), "▄")
              : consumptionConfig && consumptionColor
              ? shaded(line, darken(consumptionColor))
              : shaded(line, colors.grey)
            : line),
        ];
      })
    : [createText("No items yet.", colors.grey)];

  const selectedItem = world.getEntityByIdAndComponents(
    bagItems[verticalIndex],
    [ITEM]
  );
  const selectedUsable = selectedItem && getItemConsumption(selectedItem);
  const details = selectedItem && getItemDescription(selectedItem[ITEM]);

  return {
    content,
    selection: selectedUsable ? "active" : hasItems ? "selected" : undefined,
    details,
    leftButton: createSpriteButton(
      [
        ...createText("DROP", colors.black),
        customSprite({
          layers: [
            { char: "\u011f", color: colors.black },
            { char: "\u0115", color: selectedItem ? colors.red : colors.maroon },
          ],
          terminal: { layers: [{ char: "^", color: colors.black }] },
        }),
      ],
      7,
      !selectedItem,
      false,
      false,
      "red"
    ),
    rightButton: createButton(
      selectedUsable ? "EAT" : "USE",
      5,
      !selectedUsable,
      false,
      false,
      "lime"
    ),
  };
});

export const displayPlant = displayPopupView((world, entity, state) => {
  const heroEntity = getPopupPlayer(world, entity, [INVENTORY, POSITION]);

  if (!heroEntity) {
    return undefined;
  }

  const plantItems = (heroEntity[INVENTORY] as Inventory).items.filter((item) =>
    isPlantable(world, world.assertByIdAndComponents(item, [ITEM])[ITEM])
  );
  const hasItems = plantItems.length > 0;
  const verticalIndex = getVerticalIndex(world, entity);

  const content: Sprite[][] = hasItems
    ? plantItems.map((item, rowIndex) => {
        const itemEntity = world.assertByIdAndComponents(item, [ITEM]);

        const selected = verticalIndex === rowIndex;
        const plantConfig =
          itemEntity && plantConfigs[itemEntity[ITEM].stackable!];

        const itemSprite = getItemSprite(
          itemEntity[ITEM],
          "display",
          undefined,
          1
        );
        const textColor = selected ? colors.white : colors.grey;

        const amountText = [
          ...createText(`${itemEntity[ITEM].amount}`, textColor),
          recolorSprite(times, {
            [colors.white]: textColor,
          }),
        ];
        const plantText = [
          delay,
          ...createText(
            plantConfig?.duration.toString() || "0",
            selected ? colors.yellow : colors.olive
          ),
        ];
        const itemText = createText(itemSprite.name, textColor);
        const line = [
          ...itemText,
          ...plantText,
          ...repeat(
            none,
            frameWidth -
              4 -
              amountText.length -
              itemText.length -
              plantText.length
          ),
          ...amountText,
        ];

        return [
          none,
          itemSprite,
          ...(selected ? shaded(line, colors.grey) : line),
        ];
      })
    : [createText("Nothing to plant.", colors.grey)];

  const selectedItem = world.getEntityByIdAndComponents(
    plantItems[verticalIndex],
    [ITEM]
  );
  const details = selectedItem && getItemDescription(selectedItem[ITEM]);

  return {
    content,
    selection: hasItems ? "selected" : undefined,
    details,
    rightButton: createButton("PLANT", 6, !hasItems, false, false, "lime"),
  };
});

const buildSeparator = 9;

export const displayBuild: Sequence<PopupSequence, "POPUP"> = (world, entity, state) => {
  const heroEntity = getPopupPlayer(world, entity, [EQUIPPABLE, POSITION]);
  const verticalIndex = getVerticalIndex(world, entity);
  const toolEntity = world.getEntityByIdAndComponents(
    heroEntity?.[EQUIPPABLE].tool,
    [ITEM, SPRITE]
  );

  if (!heroEntity || !toolEntity) {
    return { finished: true, updated: true };
  }

  const buildStat = getItemStats(toolEntity[ITEM]).build;
  const entityConstructions: Construction[] = [
    {
      sprite: repair,
      description: [
        [
          ...createText("Select to "),
          build,
          ...createText("Build", colors.green),
        ],
        [
          ...createText("a "),
          plot,
          ...createText("Plot", colors.grey),
          ...createText(" or fix"),
        ],
        createText("damaged objects."),
      ],
      variants: [
        {
          cell: "air",
        },
      ],
      grounds: [],
      parts: [toolEntity[ITEM]],
      level: buildStat || 1,
      effort: 0,
    },
    ...buildConstructions,
  ];
  const selectedConstruction = entityConstructions[verticalIndex];
  const selectedShoppable =
    selectedConstruction &&
    canShop(world, heroEntity, getBuildingDeal(selectedConstruction));
  const selectedConstructable =
    selectedConstruction &&
    canConstruct(world, heroEntity, selectedConstruction);
  const selectedBuildable = selectedShoppable && selectedConstructable;

  const popupResult = renderPopup(
    world,
    entity,
    state,
    getPopupInputs(world, entity, state),
    () => {
      let content = [createText("Nothing to build.", colors.grey)];

      if (heroEntity && selectedConstruction) {
        const scrollIndex =
          verticalIndex -
          scrolledVerticalIndex(
            world,
            entity,
            state,
            Array.from({ length: entityConstructions.length }),
            "selected",
            []
          );
        const constructionLines = [
          ...selectedConstruction.parts
            .map((item, index) => {
              const existingPart = existingFund(world, heroEntity, item);
              const itemLine = [
                ...createText(existingPart.toString()),
                ...createText("/", colors.grey),
                ...createText(
                  item.amount.toString(),
                  existingPart >= item.amount ? colors.lime : colors.red
                ),
                getItemSprite(item),
              ];
              const padding =
                selectedConstruction.parts.length === 1 && index === 0;
              return [
                ...(padding
                  ? [
                      [
                        selectedBuildable ? buildLeftActive : buildLeft,
                        ...repeat(none, frameWidth - 3 - buildSeparator),
                      ],
                    ]
                  : []),
                [
                  selectedBuildable ? buildLeftActive : buildLeft,
                  ...createText(getItemSprite(item).name, colors.grey),
                ],
                [
                  selectedBuildable ? buildLeftActive : buildLeft,
                  ...repeat(
                    none,
                    frameWidth - 3 - buildSeparator - itemLine.length
                  ),
                  ...itemLine,
                ],
                ...(padding
                  ? [
                      [
                        selectedBuildable ? buildLeftActive : buildLeft,
                        ...repeat(none, frameWidth - 3 - buildSeparator),
                      ],
                    ]
                  : []),
              ];
            })
            .flat(),
          selectedBuildable
            ? [
                buildDownLeftActive,
                ...repeat(buildDownActive, frameWidth - 3 - buildSeparator),
              ]
            : [
                buildDownLeft,
                ...repeat(buildDown, frameWidth - 3 - buildSeparator),
              ],
        ];
        content = entityConstructions.map((construction, rowIndex) => {
          const selected = verticalIndex === rowIndex;
          const textColor = selected ? colors.white : colors.grey;
          const itemSprite = construction.sprite;

          const rowShoppable = canShop(
            world,
            heroEntity,
            getBuildingDeal(construction)
          );
          const rowConstructable = canConstruct(
            world,
            heroEntity,
            construction
          );
          const itemLine = [
            ...createText(
              selected
                ? itemSprite.name
                : "─".repeat(itemSprite.name?.length ?? 0),
              textColor
            ),
            ...repeat(none, 7 - (itemSprite.name?.length ?? 0)),
          ];
          const visibleIndex = rowIndex - scrollIndex;
          const line = constructionLines[visibleIndex] || [];

          return [
            !rowConstructable && !selected
              ? blocked
              : rowShoppable && !selected
              ? recolorSprite(star, colors.lime)
              : none,
            itemSprite,
            ...(selected
              ? selectedConstructable
                ? shaded(
                    itemLine,
                    selectedBuildable ? colors.green : colors.grey,
                    selectedBuildable ? "▄" : undefined
                  )
                : dotted(itemLine, colors.red)
              : itemLine),
            ...line,
          ];
        });
      }

      const details = selectedConstructable
        ? selectedConstruction.description
        : [
            [
              ...createText("Requires ", colors.grey),
              ...createCountable(
                { build: selectedConstruction.level },
                "build",
                "display"
              ),
              ...createText(".", colors.grey),
            ],
          ];
      return {
        content,
        selection: !selectedConstructable
          ? "blocked"
          : selectedShoppable
          ? "active"
          : selectedConstruction
          ? "selected"
          : undefined,
        details,
        rightButton:
          verticalIndex === 0
            ? createButton("USE", 5, false, false, false, "lime")
            : createButton("PICK", 6, !selectedBuildable, false, false, "lime"),
      };
    }
  );

  // draw top separator
  const topSeparatorParticle = world.assertByIdAndComponents(
    state.particles[`popup-up-${buildSeparator}`],
    [ORIENTABLE, PARTICLE, SPRITE]
  );
  const separatorFacing = selectedBuildable ? "right" : "down";
  if (
    topSeparatorParticle[ORIENTABLE].facing !== separatorFacing &&
    selectedConstruction
  ) {
    writing(topSeparatorParticle)[SPRITE] = spriteRef(buildCenterTop);
    writing(topSeparatorParticle[ORIENTABLE]).facing = separatorFacing;
    writing(popupResult).updated = true;
  }

  return {
    updated: popupResult.updated,
    finished: popupResult.finished,
  };
};

export const displayStats = displayPopupView((world, entity, state) => {
  const heroEntity = getPopupPlayer(world, entity, [SPAWNABLE, POSITION]);

  if (!heroEntity) {
    return undefined;
  }

  const displayStats = getEntityDisplayStats(world, heroEntity);
  const verticalIndex = getVerticalIndex(world, entity);
  const classSelected = verticalIndex === 0;
  const classConfig = entitySprites[heroEntity[SPAWNABLE].classKey as ClassKey];
  const className = classConfig.sprite.name || "";
  const classLine = [
    ...createText("Class"),
    ...repeat(none, frameWidth - 9 - className.length),
    ...createText(className, classSelected ? colors.white : colors.grey),
  ];
  const content: Sprite[][] = [
    [
      none,
      class_,
      ...(classSelected ? shaded(classLine, colors.grey) : classLine),
    ],
    ...visibleStats.map((stat, rowIndex) => {
      const selected = verticalIndex === rowIndex + 1;
      const statSprite = getStatSprite(stat);
      const statColor = getStatColor(stat);
      const statText = createText(
        statSprite.name,
        selected
          ? statColor === colors.grey
            ? colors.white
            : brighten(statColor)
          : statColor
      );
      const amountText = createText(
        displayStats[stat].toString(),
        selected ? colors.white : colors.grey
      );

      const line = [
        ...statText,
        ...repeat(none, frameWidth - 5 - statText.length - amountText.length),
        ...amountText,
        ...createText(
          "₧",
          selected
            ? statColor === colors.grey
              ? colors.white
              : brighten(statColor)
            : statColor
        ),
      ];
      return [
        none,
        statSprite,
        ...(selected
          ? shaded(
              line,
              statColor === colors.white ? colors.grey : darken(statColor)
            )
          : line),
      ];
    }),
  ];
  const details = classSelected
    ? getEntityDescription({}, classConfig)
    : getItemDescription({ stat: visibleStats[verticalIndex - 1] });
  return {
    content,
    selection: "selected",
    details,
  };
});

const gearShadows: Record<Equipment, Sprite> = {
  weapon: weaponSlot,
  offhand: offhandSlot,
  spell: spellSlot,
  skill: skillSlot,
  tool: toolSlot,
  ring: ringSlot,
  amulet: amuletSlot,
  compass: compassSlot,
  torch: torchSlot,
  map: mapSlot,
  boots: bootsSlot,
};
const gearOverscan = 1;
const classPixels: Partial<Record<ClassKey, Sprite[][]>> = {
  rogue: roguePixels,
  mage: magePixels,
  knight: knightPixels,
  "???": alienPixels,
};

export const displayGear = displayPopupView((world, entity, state) => {
  const heroEntity = getPopupPlayer(world, entity, [EQUIPPABLE, SPAWNABLE]);

  if (!heroEntity) {
    return undefined;
  }

  const verticalIndex = getVerticalIndex(world, entity);
  const scrollIndex =
    verticalIndex -
    scrolledVerticalIndex(
      world,
      entity,
      state,
      Array.from({ length: gearSlots.length + gearOverscan }),
      "selected",
      [],
      gearOverscan
    );

  const weaponItem = world.getEntityByIdAndComponents(
    heroEntity[EQUIPPABLE].weapon,
    [ITEM]
  )?.[ITEM];
  const offhandItem = world.getEntityByIdAndComponents(
    heroEntity[EQUIPPABLE].offhand,
    [ITEM]
  )?.[ITEM];

  const { classKey, hairColor } = heroEntity[SPAWNABLE];
  const shield = offhandItem ? getItemSprite(offhandItem, "display", undefined, 1) : none;
  const body = getClassSprite(classKey, hairColor);
  const weapon = weaponItem ? getItemSprite(weaponItem, "display", undefined, 1) : none;
  const bounds = previewBounds([shield, body, weapon]);
  // Apply the hero's black masks within its sprite so they leave the shield behind it visible.
  const bodyPixels = previewRows(body, bounds, true).map(row =>
    row.map(pixel => customSprite({
      layers: pixel.layers.filter(layer => layer.color !== colors.black),
    }))
  );
  const heroPixels = overlay(
    previewRows(shield, bounds, true),
    bodyPixels,
    previewRows(weapon, bounds, true)
  );
  const contentWidth = frameWidth - 2;
  const portraitColumn = contentWidth - Math.max(7, heroPixels[0]?.length ?? 0);
  const withPortrait = (row: Sprite[], index: number) => {
    const pixels = heroPixels[index - scrollIndex];
    return pixels ? stretch(row.slice(0, portraitColumn), pixels, portraitColumn + pixels.length) : row;
  };

  const descriptions: Sprite[][][] = [];
  const content: Sprite[][] = gearSlots.map((gear, rowIndex) => {
    const equippedId = heroEntity[EQUIPPABLE][gear];
    const duplicateSlot =
      equippedId &&
      gearSlots
        .slice(0, rowIndex)
        .find((slot) => heroEntity[EQUIPPABLE][slot] === equippedId);
    const item = world.getEntityByIdAndComponents(equippedId, [ITEM]);
    const name = gearTitles[gear];
    const selected = verticalIndex === rowIndex;
    const title = selected ? name : "─".repeat(name.length);

    if (!item) {
      writing(descriptions).push([
        createText(`No ${title.toLowerCase()} item.`, colors.grey),
      ]);

      const line = [
        ...createText(title, selected ? colors.white : colors.grey),
        ...repeat(none, 7 - title.length),
      ];
      return withPortrait([
        none,
        selected ? mergeSprites(emptySlot, gearShadows[gear]) : none,
        ...(selected ? dotted(line, colors.red) : line),
      ], rowIndex);
    }

    if (duplicateSlot) {
      writing(descriptions).push([
        createText(`${title} occupied`, colors.grey),
        [
          ...createText(`by `, colors.grey),
          ...createItemName(item[ITEM]),
          ...createText(".", colors.grey),
        ],
      ]);

      const line = [
        ...createText(title, selected ? colors.white : colors.grey),
        ...repeat(none, 7 - title.length),
      ];
      return withPortrait([
        none,
        selected ? getBlockedSlot(gearShadows[gear]) : blockedInactive,
        ...(selected ? dotted(line, colors.red) : line),
      ], rowIndex);
    }

    const gearSprite = getItemSprite(item[ITEM], "display", undefined, 1);
    const gearTitle = createText(
      gearSprite.name,
      selected ? colors.white : colors.grey
    );
    const line = [
      ...gearTitle,
      ...repeat(none, frameWidth - 4 - gearTitle.length - 8),
    ];

    writing(descriptions).push(getItemDescription(item[ITEM]));

    return withPortrait([
      none,
      gearSprite,
      ...(selected ? shaded(line, colors.grey) : line),
    ], rowIndex);
  });
  writing(content).push(withPortrait([], content.length));
  const gearSelected = heroEntity[EQUIPPABLE][gearSlots[verticalIndex]];
  const details = descriptions[verticalIndex];
  return {
    content,
    selection: gearSelected ? "selected" : "blocked",
    details,
    leftButton: gearSelected ? createButton("STASH", 7, false, false, false, "red") : undefined,
    overscan: gearOverscan,
  };
});

const cellColorWeights: Partial<Record<CellType, [string, number]>> = {
  water_shallow: [colors.navy, 2],
  water_deep: [colors.navy, 4],
  sand: [colors.olive, 2],
  beach: [colors.olive, 2],
  // TODO: draw path using line chars
  // path: [colors.white, 5],
  mountain: [colors.silver, 4],
  granite: [colors.silver, 4],
  ore: [colors.silver, 4],
  iron: [colors.silver, 4],
  gold: [colors.silver, 4],
  rock: [colors.silver, 3],
  tree: [colors.green, 1],
  glacier_tree: [colors.green, 1],
  birch: [colors.green, 1],
  hedge: [colors.green, 1],
  cactus: [colors.green, 3],
  ice: [colors.aqua, 1],
  palm: [colors.olive, 1],
  palm_fruit: [colors.olive, 1],
  fence: [colors.maroon, 3],
  palisade: [colors.silver, 3],
  fruit: [colors.green, 1],
};

const gridPixels = 2;
const halfBlockChars = "▀▐▄▌▀▐▄▌";

const mapViews = new WeakMap<
  SequenceState<PopupSequence>,
  { inputs: string; view: PopupView }
>();

const getCachedMapView = (world: World, entity: TypedEntity<"POPUP">, state: SequenceState<PopupSequence>): PopupView => {
  const hero = getPopupPlayer(world, entity, [POSITION]);
  const zoom = getVerticalIndex(world, entity);
  const inputs = JSON.stringify([
    world.metadata.gameEntity[LEVEL].name,
    zoom,
    mapView.get(world)?.revision,
    hero?.[POSITION],
    hero?.[EQUIPPABLE]?.map,
  ]);
  let cached = mapViews.get(state);
  if (
    !cached ||
    cached.inputs !== inputs ||
    state.args.horizontalIndex !== requireComponent(entity, POPUP).horizontalIndex
  ) {
    cached = { inputs, view: buildMapView(world, entity) };
    mapViews.set(state, cached);
  }
  return cached.view;
};

export const displayMap = displayPopupView((world, entity, state) => {
  const hero = getPopupPlayer(world, entity, [POSITION]);
  const zoom = getVerticalIndex(world, entity);
  const view = getCachedMapView(world, entity, state);
  const generation = displayTurn(world);
  if (!hero?.[EQUIPPABLE]?.map || !view.content.length || generation % (warpBlink * 2) >= warpBlink)
    return view;

  const content = view.content.slice();
  const row = (frameHeight - 3) / 2 + zoom;
  const column = (frameWidth - 3) / 2;
  writing(content)[row] = content[row].slice();
  writing(content[row])[column] = mergeSprites(content[row][column], mapPlayer);
  return { ...view, content };
});

export const buildMapView = (world: World, entity: TypedEntity<"POPUP">): PopupView => {
  const heroEntity = getPopupPlayer(world, entity, [POSITION]);

  if (!heroEntity?.[EQUIPPABLE]?.map) {
    return {
      content: [createText("No map item yet.", colors.grey)],
    };
  }

  const verticalIndex = getVerticalIndex(world, entity);
  const resolution = (verticalIndex + 1) * 2;
  const size = world.metadata.gameEntity[LEVEL].size;
  const fogSprite = [mapZoom1, mapZoom2, mapZoom3, mapZoom4][verticalIndex];

  const id = world.getEntityId(entity);
  const data = world.metadata.network ? mapView.get(world) : mapData(world, id, heroEntity);
  if (!data || data.popup !== id) return { content: [] };

  const content: Sprite[][] = heroEntity
    ? Array.from({ length: frameHeight - 2 }).map((_, gridY) =>
        Array.from({ length: frameWidth - 2 }).map((_, gridX) => {
          const topLeft = combine(size, heroEntity[POSITION], {
            x: (gridX - (frameWidth - 3) / 2) * resolution * gridPixels,
            y: (gridY - (frameHeight - 3) / 2) * resolution * gridPixels,
          });

          const gridColorPixels: Record<string, number>[] = [];
          const pois = [];
          for (let pixelX = 0; pixelX < gridPixels; pixelX += 1) {
            for (let pixelY = 0; pixelY < gridPixels; pixelY += 1) {
              const gridColors: Record<string, number> = {};
              for (let offsetX = 0; offsetX < resolution; offsetX += 1) {
                for (let offsetY = 0; offsetY < resolution; offsetY += 1) {
                  const target = combine(size, topLeft, {
                    x: offsetX + pixelX * resolution,
                    y: offsetY + pixelY * resolution,
                  });
                  const poi = data.points[target.x * size + target.y];
                  if (poi) pois.push(poi);
                  const cell = cellNames[data.terrain[target.x].charCodeAt(target.y) - mapCellBase];
                  if (!cell) continue;
                  const cellColor = cellColorWeights[cell]?.[0] || colors.black;
                  const cellWeight = cellColorWeights[cell]?.[1] || 0.5;
                  writing(gridColors)[cellColor] =
                    (gridColors[cellColor] || 0) + cellWeight;
                }
              }

              gridColorPixels.push(gridColors);
            }
          }

          let cellSprite;

          // show fog if all pixels are undiscovered
          if (
            gridColorPixels.every(
              (gridColors) => Object.keys(gridColors).length === 0
            )
          ) {
            cellSprite = fogSprite;
          } else {
            // construct padded array for easier pixel comparison
            const clockwisePixels = [
              gridColorPixels[0],
              gridColorPixels[2],
              gridColorPixels[3],
              gridColorPixels[1],
              gridColorPixels[0],
              gridColorPixels[2],
              gridColorPixels[3],
            ];

            // determine adjacent cells with highest cell sum
            const pixelPairs = [
              [gridColorPixels[0], gridColorPixels[2]],
              [gridColorPixels[2], gridColorPixels[3]],
              [gridColorPixels[3], gridColorPixels[1]],
              [gridColorPixels[1], gridColorPixels[0]],
            ];
            const mergedPairs = pixelPairs.map(([left, right]) =>
              Object.keys(left).reduce(
                (sums, key) => {
                  writing(sums)[key] = left[key] + (right[key] || 0);
                  return sums;
                },
                { ...right }
              )
            );
            const maxMerged = mergedPairs.reduce(
              (best, pair) => {
                const pairMax = Math.max(...Object.values(pair));
                return pairMax > best.max ? { pair, max: pairMax } : best;
              },
              { pair: {}, max: -Infinity }
            );
            const maxIndex = mergedPairs.indexOf(maxMerged.pair);
            const halfBlockIndex =
              maxIndex === -1
                ? (gridX + gridY) % orientations.length
                : maxIndex;

            const halfBlockColors = Object.entries(
              clockwisePixels[halfBlockIndex]
            )
              .concat(Object.entries(clockwisePixels[halfBlockIndex + 1]))
              .reduce((combined, [color, count]) => {
                writing(combined)[color] = (combined[color] || 0) + count;
                return combined;
              }, {} as Record<string, number>);

            const pixelColors = [
              halfBlockColors,
              clockwisePixels[halfBlockIndex + 2],
              clockwisePixels[halfBlockIndex + 3],
            ];
            const dominantColors = pixelColors.map(
              (gridColors) =>
                Object.entries(gridColors).reduce<[string, number]>(
                  (max, entry) => (entry[1] > max[1] ? entry : max),
                  ["", -Infinity]
                )[0]
            );

            const layers = [
              {
                char: halfBlockChars[halfBlockIndex + 2],
                color: dominantColors[1],
              },
              {
                char: halfBlockChars[halfBlockIndex + 3],
                color: dominantColors[2],
              },
              {
                char: halfBlockChars[halfBlockIndex],
                color: dominantColors[0],
              },
            ].filter((layer) => layer.color);

            cellSprite = customSprite({
              name: "",
              layers,
            });

            if (layers.length < 3) {
              cellSprite = mergeSprites(fogSprite, cellSprite);
            }
          }

          // add points of interest
          if (pois.length > 0) {
            cellSprite = pois.reduce(
              (merged, poi) => mergeSprites(merged, poi),
              cellSprite
            );
          }

          return cellSprite;
        })
      )
    : [];

  // add padding to show scroll bar
  for (let i = 0; i < verticalIndex; i += 1) {
    writing(content).unshift([]);
  }

  for (let i = 0; i < mapScroll - verticalIndex - 1; i += 1) {
    writing(content).push([]);
  }

  return {
    content,
  };
};

export const displayUse = displayPopupView((world, entity, state) => {
  const heroEntity = getPopupPlayer(world, entity, [EQUIPPABLE, PLAYER]);

  if (!heroEntity) {
    return undefined;
  }

  const useButtons: [string, string, boolean][] = [
    ["BAG", "B", true],
    ["EQUIP", "Q", true],
    ["GEAR", "G", true],
    ["STATS", "T", true],
    ["MAP", "M", !!heroEntity[EQUIPPABLE].map],
  ];

  const verticalIndex = getVerticalIndex(world, entity);
  const [firstIndex, secondIndex] = getTabSelections(world, entity);
  const isOverview = firstIndex === undefined;
  const isEditing = !isOverview && secondIndex === undefined;
  const isSelecting = !isOverview && !isEditing;
  const quickItems = isSelecting ? getQuickOptions(world, heroEntity) : [];
  const hasItems = quickItems.length > 0;

  let content;

  if (isSelecting) {
    content = hasItems
      ? quickItems.map(({ item: itemEntity, drop }, rowIndex) => {
          const selected = verticalIndex === rowIndex;
          const itemConsumption = !drop && getItemConsumption(itemEntity);
          const itemSprite = getItemSprite(
            itemEntity[ITEM],
            "display",
            undefined,
            1
          );
          const consumptionColor =
            itemConsumption && getStatColor(itemConsumption.countable);
          const textColor = selected ? colors.white : colors.grey;

          const amountText = drop
            ? createButton("DROP", 6, !selected, false, false, "red")
            : itemConsumption
            ? [
                ...createText(`${itemEntity[ITEM].amount}`, textColor),
                recolorSprite(times, {
                  [colors.white]: textColor,
                  [colors.black]:
                    selected && consumptionColor
                      ? darken(consumptionColor)
                      : colors.black,
                }),
              ]
            : itemEntity[ITEM].weapon && !itemEntity[ITEM].skill
            ? createText(gearTitles.weapon, selected ? colors.lime : colors.grey)
            : createButton(
                itemEntity[ITEM].skill || itemEntity[ITEM].tool
                  ? "SKILL"
                  : "SPELL",
                7,
                !selected,
                false,
                false,
                selected ? "lime" : "silver"
              );
          const consumptionText = itemConsumption
            ? createCountable(
                { [itemConsumption.countable]: itemConsumption.amount },
                itemConsumption.countable,
                "text",
                itemConsumption.percentage
              )
            : [];
          const useText = itemConsumption
            ? [...createText("\u0119", colors.lime), ...consumptionText]
            : [];
          const itemText = createText(itemSprite.name, textColor);
          const line = [
            ...itemText,
            ...useText,
            ...repeat(
              none,
              frameWidth -
                4 -
                amountText.length -
                itemText.length -
                useText.length
            ),
            ...amountText,
          ];

          return [
            none,
            itemSprite,
            ...(selected
              ? shaded(
                  line,
                  drop
                    ? colors.maroon
                    : itemConsumption && consumptionColor
                    ? darken(consumptionColor)
                    : colors.green,
                  "▄"
                )
              : line),
          ];
        })
      : [createText("No usable items.", colors.grey)];
  } else {
    const quickButton = (key: number) => {
      const slot = getQuickSlot(world, heroEntity, key);
      const { item, amount, available } = slot;
      return [
        ...createSpriteButton(
          underline(createText(String(key), colors.black), colors.black),
          3,
          !isEditing && !available,
          false,
          false,
          !item ? "white" : isEditing ? "yellow" : item.type === "drop" ? "red" : "lime"
        ),
        !item ? none : amount > 9 ? ninePlus : createText(String(amount), colors.grey)[0],
        getQuickItemSprite(slot, "dialog"),
      ];
    };

    content = Array.from({ length: frameHeight - 2 }).map((_, rowIndex) => {
      if (rowIndex % 2 === 1) return [];

      const index = (rowIndex - (rowIndex % 2)) / 2;
      const [title, hotkey, enabled] = useButtons[index];
      const underlineIndex = title.indexOf(hotkey);

      return [
        ...quickButton(index * 2 + 1),
        ...quickButton((index * 2 + 2) % 10),
        ...repeat(none, 5 - title.length),
        ...(index >= useButtons.length || isEditing
          ? []
          : createSpriteButton(
              [
                ...createText(title.slice(0, underlineIndex), colors.black),
                ...underline(
                  createText(title[underlineIndex], colors.black),
                  colors.black
                ),
                ...createText(title.slice(underlineIndex + 1), colors.black),
              ],
              title.length + 2,
              !enabled,
              false,
              false,
              "yellow"
            )),
      ];
    });
  }

  return {
    icon: popupIdles[getTab(world, entity)],
    content,
    selection: isSelecting && hasItems ? "active" : undefined,
    details:
      isSelecting && hasItems && secondIndex !== undefined
        ? [
            createText("Select an item", colors.grey),
            createText(`for quick slot ${secondIndex}`, colors.grey),
          ]
        : undefined,
    rightButton: isEditing
      ? undefined
      : createButton(
          isOverview ? "EDIT\u0119" : "PICK",
          isOverview ? 7 : 6,
          isEditing || (isSelecting && !hasItems),
          false,
          false,
          "lime"
        ),
    leftButton:
      isSelecting || isEditing
        ? createButton("\u011aBACK", 7, false, false, false, "red")
        : createButton("CHAT", 7, false, false, false, "yellow"),
  };
});

export const displayEquip = displayPopupView((world, entity, state) => {
  const heroEntity = getPopupPlayer(world, entity, [
    ACTIONABLE,
    EQUIPPABLE,
    INVENTORY,
    PLAYER,
  ]);

  if (!heroEntity) {
    return undefined;
  }

  const equipItems = (heroEntity[INVENTORY] as Inventory).items.filter((item) =>
    slots.some(
      (slot) => world.assertByIdAndComponents(item, [ITEM])[ITEM][slot]
    )
  );
  const hasItems = equipItems.length > 0;
  const verticalIndex = getVerticalIndex(world, entity);
  const selectedItem = world.getEntityByIdAndComponents(
    equipItems[verticalIndex],
    [ITEM]
  );
  const selectedEquipped = !!selectedItem && isItemEquipped(world, heroEntity, selectedItem);

  const content = hasItems
    ? equipItems.map((item, rowIndex) => {
        const itemEntity = world.assertByIdAndComponents(item, [ITEM]);

        const selected = verticalIndex === rowIndex;
        const itemSprite = getItemSprite(
          itemEntity[ITEM],
          "display",
          undefined,
          1
        );
        const textColor = selected ? colors.white : colors.grey;
        const slotText = selected
          ? (itemEntity[ITEM].weapon && !itemEntity[ITEM].skill) ||
            itemEntity[ITEM].offhand ||
            itemEntity[ITEM].accessory
            ? createText(
                itemEntity[ITEM].accessory
                  ? "Utility"
                  : itemEntity[ITEM].weapon
                  ? gearTitles.weapon
                  : gearTitles.offhand,
                selectedEquipped ? colors.grey : colors.lime
              )
            : createButton(
                itemEntity[ITEM].skill || itemEntity[ITEM].tool
                  ? "SKILL"
                  : "SPELL",
                7,
                selectedEquipped,
                false,
                false,
                selectedEquipped ? "silver" : "lime"
              )
          : [];

        const itemText = createText(itemSprite.name, textColor);
        const line = [...itemText, ...repeat(none, 7 - itemText.length)];

        return [
          none,
          itemSprite,
          ...(selected
            ? shaded(
                line,
                selectedEquipped ? colors.grey : colors.green,
                selectedEquipped ? undefined : "▄"
              )
            : line),
          ...repeat(none, 8 - slotText.length),
          ...slotText,
        ];
      })
    : [createText("No equipments.", colors.grey)];

  const details = selectedItem && getItemDescription(selectedItem[ITEM]);

  return {
    icon: popupIdles[getTab(world, entity)],
    content,
    selection: hasItems
      ? selectedEquipped
        ? "selected"
        : "active"
      : undefined,
    details: hasItems ? details : undefined,
    rightButton: hasItems
      ? createButton("SWAP", 6, selectedEquipped, false, false, "lime")
      : undefined,
  };
});

const classOverscan = Math.max(6 - displayedClasses.length, 1);
const getClassHint = (key: ClassKey) => {
  if (key === "???")
    return [
      [
        ...createText("?¿¿?¿ ? ", colors.grey),
        woodChest,
        ...createText("¿??¿¿?", colors.grey),
      ],
      createText("¿? ¿¿?¿??", colors.grey),
    ];
  return [
    key === "knight"
      ? [...createText("Defeat the ", colors.grey), ...createUnitName("fireNomad")]
      : [
          ...createText("Collect one ", colors.grey),
          ...createItemName({ stackable: "gem" }, colors.aqua),
        ],
    createText("to unlock", colors.grey),
  ];
};

export const displayClass = displayPopupView((world, entity, state) => {
  const verticalIndex = getVerticalIndex(world, entity);
  const scrollIndex =
    verticalIndex -
    scrolledVerticalIndex(
      world,
      entity,
      state,
      Array.from({ length: displayedClasses.length + classOverscan }),
      "selected",
      [],
      classOverscan
    );
  const [firstIndex] = getTabSelections(world, entity);
  const chosenIndex = firstIndex ?? 0;

  const selectedClass = displayedClasses[verticalIndex];
  const player = getPopupPlayer(world, entity, [PLAYER]);
  const selectedAvailable = hasUnlock(selectedClass, player);
  const lines = overlay(
    bodyPixels,
    classPixels[displayedClasses[verticalIndex]] || [],
    ...(selectedAvailable ? [] : [repeat(repeat(parseSprite("\x00░"), 7), 6)])
  );
  const heroPixels = selectedAvailable
    ? lines
    : lines.map((row) =>
        row.map((cell) =>
          customSprite({
            ...recolorSprite(cell, colors.grey),
            terminal: {
              layers: cell.layers
                .filter((layer) => layer.char !== "░")
                .map((layer) => ({
                  ...layer,
                  color:
                    layer.color === colors.black ? colors.black : colors.grey,
                })),
            },
          })
        )
      );

  const content: Sprite[][] = Array.from({
    length: Math.max(displayedClasses.length, 6),
  }).map((_, rowIndex) => {
    const className = displayedClasses[rowIndex];

    if (!className)
      return [
        ...repeat(none, 10),
        ...(heroPixels[rowIndex - scrollIndex] || []),
      ];

    const selected = verticalIndex === rowIndex;
    const chosen = chosenIndex === rowIndex;
    const available = hasUnlock(className, player);
    const classSprite = entitySprites[className].sprite;
    const classTitle = createText(
      available || selected
        ? classSprite.name
        : "─".repeat(classSprite.name?.length ?? 0),
      available && selected ? colors.white : colors.grey
    );
    const line = [
      ...classTitle,
      ...repeat(none, frameWidth - 4 - classTitle.length - 8),
    ];

    return [
      none,
      ...(available
        ? createText(
            chosen ? "*" : selected ? "\u0108" : "·",
            selected ? colors.lime : colors.green
          )
        : selected
        ? [blocked]
        : [none]),
      ...(selected
        ? available
          ? shaded(line, colors.grey)
          : dotted(line, colors.red)
        : line),
      none,
      ...(heroPixels[rowIndex - scrollIndex] || []),
    ];
  });
  writing(content).push([
    ...repeat(none, frameWidth - 2 - 7),
    ...(heroPixels[content.length - scrollIndex] || []),
  ]);
  const details = selectedAvailable
    ? getEntityDescription({}, entitySprites[selectedClass])
    : getClassHint(selectedClass);
  return {
    icon: popupIdles[getTab(world, entity)],
    content,
    selection: selectedAvailable ? "selected" : "blocked",
    details,
    overscan: classOverscan,
    rightButton: createButton(
      "PICK",
      6,
      !selectedAvailable,
      false,
      false,
      "lime"
    ),
  };
});

const styleOverscan = Math.max(6 - hairColors.length, 1);
const styleSelections = {
  scout: "a hair",
  rogue: "a hair",
  knight: "a helmet",
  mage: "a hair",
  "???": "an ear",
};

export const displayStyle = displayPopupView((world, entity, state) => {
  const verticalIndex = getVerticalIndex(world, entity);
  const scrollIndex =
    verticalIndex -
    scrolledVerticalIndex(
      world,
      entity,
      state,
      Array.from({ length: hairColors.length + styleOverscan }),
      "selected",
      [],
      styleOverscan
    );
  const [firstIndex] = getTabSelections(world, entity);
  const chosenIndex = firstIndex ?? 0;

  const selectedStyle = hairColors[verticalIndex];
  const heroEntity = getPopupPlayer(world, entity, [SPAWNABLE]);
  const selectedClass =
    getPickedClass(entity, heroEntity) ?? heroEntity?.[SPAWNABLE].classKey ?? "rogue";
  const lines = overlay(
    bodyPixels,
    recolorPixels(classPixels[selectedClass] || [], {
      [colors.white]: selectedStyle.color,
    })
  );

  const content: Sprite[][] = Array.from({
    length: hairColors.length,
  }).map((_, rowIndex) => {
    const style = hairColors[rowIndex];

    const selected = verticalIndex === rowIndex;
    const chosen = chosenIndex === rowIndex;
    const styleTitle = createText(
      style.name,
      selected ? colors.white : colors.grey
    );
    const line = [
      ...styleTitle,
      ...repeat(none, frameWidth - 4 - styleTitle.length - 8),
    ];

    return [
      none,
      ...createText(
        chosen ? "*" : selected ? "\u0108" : "·",
        selected || chosen ? style.color : colors.grey
      ),
      ...(selected ? shaded(line, colors.grey) : line),
      none,
      ...(lines[rowIndex - scrollIndex] || []),
    ];
  });
  for (let i = 0; i < Math.max(1, 7 - hairColors.length); i += 1) {
    writing(content).push([
      ...repeat(none, frameWidth - 2 - 7),
      ...(lines[content.length - scrollIndex] || []),
    ]);
  }
  return {
    icon: popupIdles[getTab(world, entity)],
    content,
    selection: "selected",
    details: [
      createText(`Choose ${styleSelections[selectedClass]}`),
      createText("color."),
    ],
    overscan: styleOverscan,
    rightButton: createButton("PICK", 6, false, false, false, "lime"),
  };
});

export const displayDialog = displayPopupView((world, entity) => {
  const popup = entity[POPUP] as Popup;
  const selections = getTabSelections(world, entity);
  const verticalIndex = getVerticalIndex(world, entity);
  const dialogs = popup.dialogs || [];
  const sign = world.getEntityById(popup.source) || entity;
  const reading = selections.length > 0;
  const selected = dialogs[reading ? selections[0] : verticalIndex];

  return {
    icon: popupIdles.dialog,
    details: !reading && sign[IDENTIFIABLE]?.name === "updates_sign"
      ? getUpdateDetails()
      : undefined,
    content: reading
      ? selected?.content || []
      : dialogs.map((dialog, index) => {
          const line = createText(
            dialog.title,
            index === verticalIndex ? colors.white : colors.grey
          );
          const description =
            index === verticalIndex && !dialog.icon ? dialog.description || [] : [];
          const row = [
            ...line,
            ...repeat(none, frameWidth - 3 - Number(!!dialog.icon) - line.length - description.length),
            ...description,
          ];
          return [
            none,
            ...(dialog.icon ? [dialog.icon] : []),
            ...(index === verticalIndex ? shaded(row, colors.grey) : row),
          ];
        }),
    selection: !reading && selected ? "selected" : undefined,
    rightButton: reading
      ? undefined
      : createButton("VIEW", 6, !selected, false, false, "lime"),
    leftButton: reading
      ? createButton("\u011aBACK", 7, false, false, false, "red")
      : undefined,
  };
});

const creditsGap = "   ";

export const displayCredits = displayPopupView((world, entity, state) => {
  const generation = displayTurn(world);
  const verticalIndex = getVerticalIndex(world, entity);
  const selectedCredit = credits[verticalIndex];

  // marquee long links or names
  const footerWidth = frameWidth - 2;
  const footer = selectedCredit.link || selectedCredit.names?.join(" ") || "";
  const footerText = `${footer}${creditsGap}`;
  const marquee = footer.length > footerWidth;
  const marqueeOffset = marquee ? generation % footerText.length : 0;
  const displayedFooter = marquee
    ? `${footerText}${footerText}`.slice(
        marqueeOffset,
        marqueeOffset + footerWidth
      )
    : footer;

  const content: Sprite[][] = credits.map((credit, rowIndex) => {
    const selected = verticalIndex === rowIndex;
    const creditSprite =
      credit.classKey && credit.hairColor
        ? getClassSprite(credit.classKey, credit.hairColor)
        : credit.sprite || none;
    const creditTitle = createText(
      credit.name,
      selected ? colors.white : colors.grey
    );
    const line = [
      ...creditTitle,
      ...repeat(none, frameWidth - 4 - creditTitle.length),
    ];

    return [
      none,
      creditSprite,
      ...(selected ? shaded(line, colors.grey) : line),
    ];
  });
  return {
    icon: popupIdles[getTab(world, entity)],
    content,
    selection: "selected",
    details: [
      ...selectedCredit.thanks.map((thanks) => createText(thanks)),
      ...(selectedCredit.role
        ? [createText(selectedCredit.role, colors.grey)]
        : []),
      selectedCredit.link
        ? [...displayedFooter].map((char) =>
            char === " "
              ? none
              : underline(createText(char, colors.blue), colors.blue)[0]
          )
        : createText(displayedFooter, colors.grey),
    ],
    rightButton: createButton(
      "VISIT",
      7,
      !selectedCredit.link,
      false,
      false,
      "lime"
    ),
  };
});

// align two texts to both sides of a details line
const spreadText = (left: Sprite[], right: Sprite[]) => [
  ...left,
  ...repeat(none, Math.max(1, frameWidth - 2 - left.length - right.length)),
  ...right,
];

const eraseQuestion = [
  createText("Are you sure you"),
  [...createText("want to "), ...createText("delete", colors.red)],
  createText("this saved game?"),
];

export const displayLoad: Sequence<PopupSequence, "POPUP"> = (world, entity, state) => {
  const restorable = world.assertComponents(entity, [RESTORABLE])[RESTORABLE];
  const saves = getSaveSummaries();
  const selections = getTabSelections(world, entity);
  let erasing = selections.length === 1;
  if (
    erasing &&
    (world.metadata.readOnlySaves || !saves.some((save) => save.id === restorable.saveId))
  ) {
    setVerticalIndex(
      world,
      entity,
      clamp(selections[0], 0, Math.max(0, saves.length - 1))
    );
    popTabSelection(world, entity);
    writing(restorable).saveId = undefined;
    erasing = false;
  }
  if (restorable.saves !== saves) {
    writing(restorable).saves = saves;
    const hero = getPopupPlayer(world, entity, [INVENTORY]);
    if (hero) updatePopupSelection(world, hero, entity);
    rerenderEntity(world, entity);
  }

  return renderPopup(
    world,
    entity,
    state,
    getPopupInputs(world, entity, state),
    () => {
      const verticalIndex = getVerticalIndex(world, entity);
      const selectedSave = erasing
        ? saves.find((save) => save.id === restorable.saveId)
        : saves[verticalIndex];

      const getSaveRow = (save: SaveSummary, selected: boolean) => {
        const saveTitle = createText(
          save.name,
          !isLoadable(save)
            ? colors.maroon
            : selected
            ? colors.white
            : colors.grey
        );
        const line = [
          ...saveTitle,
          ...repeat(none, frameWidth - 4 - saveTitle.length),
        ];

        return [
          none,
          getClassSprite(save.classKey, save.hairColor),
          ...(erasing
            ? shaded(line, colors.maroon, "█")
            : selected
            ? shaded(line, colors.grey)
            : line),
        ];
      };

      const content: Sprite[][] =
        erasing && selectedSave
          ? [getSaveRow(selectedSave, true)]
          : saves.length
          ? saves.map((save, rowIndex) =>
              getSaveRow(save, verticalIndex === rowIndex)
            )
          : [[none, none, ...createText("No saves yet", colors.grey)]];

      let details: Sprite[][] | undefined;
      if (erasing) {
        details = eraseQuestion;
      } else if (selectedSave) {
        const className = createText(
          entitySprites[selectedSave.classKey].sprite.name
        );
        const pet = selectedSave.pet;
        const itemSprites = (selectedSave.items || [])
          .slice(0, frameWidth - 3 - className.length - (pet ? 1 : 0))
          .map((item) => getItemSprite(item, "display"));
        if (pet) writing(itemSprites).push(resolveSprite(pet));

        details = [
          spreadText(className, itemSprites),
          spreadText(
            createText(`Level#${selectedSave.heroLevel}`, colors.lime),
            [
              mergeSprites(portalVortex, portal),
              ...createText(
                levelConfig[selectedSave.level]?.name ?? "Unknown",
                colors.silver
              ),
            ]
          ),
          spreadText(
            [
              tombstone1,
              ...createText(
                Math.min(selectedSave.deaths, 99).toString(),
                colors.grey
              ),
              none,
              kills,
              ...createText(
                Math.min(selectedSave.kills, 999).toString(),
                colors.maroon
              ),
            ],
            [
              delay,
              ...createText(
                formatPlaytime(selectedSave.playtime),
                colors.olive
              ),
            ]
          ),
        ];
      } else {
        details = world.metadata.readOnlySaves
          ? [createText("No saved games.")]
          : [createText("Pause the game"), createText("to save it.")];
      }

      return {
        icon: popupIdles[getTab(world, entity)],
        content,
        selection: erasing ? "blocked" : selectedSave ? "selected" : undefined,
        details,
        rightButton: erasing
          ? createButton("YES", 5, false, false, false, "lime")
          : createButton(
              "LOAD",
              6,
              !selectedSave || !isLoadable(selectedSave),
              false,
              false,
              "lime"
            ),
        leftButton: erasing
          ? createButton("\u011aBACK", 7, false, false, false, "red")
          : createButton(
              "ERASE", 7, !selectedSave || world.metadata.readOnlySaves, false, false, "red"
            ),
      };
    }
  );
};

const forgeWidth = 7;
const forgeHeight = 3;
const forgeBlink = 3;
const forgeSeparator = 2;

const updateForgeAnimation = (
  world: World,
  entity: TypedEntity<"FORGABLE" | "POPUP">,
  state: SequenceState<PopupSequence>
) => {
  let updated = false;
  const isHitting = getTabSelections(world, entity).length === 3;
  const hittingDone = isHitting && forgingCompleted(entity);
  // show hammer for hitting
  const tick = world.metadata.gameEntity[REFERENCE].tick;
  let hammerGeneration = Math.floor(
    (state.elapsed - entity[FORGABLE].lastElapsed) / tick
  );
  const forge: Forgable = entity[FORGABLE];
  const striking = isHitting && !hittingDone && forge.lastAction && forge.lastAction !== "swing";
  if (striking && !world.metadata.presentation) {
    if (hammerGeneration >= 3) performForgeHit(world, entity);
    if (hammerGeneration >= 5) {
      writing(forge);
      forge.lastElapsed = state.elapsed;
      hammerGeneration = 0;
      if (forge.lastAction === "hit") forge.progress += 1;
      const next = forge.steps[forge.progress];
      if (next?.result === "failed") {
        writing(forge);
        forge.lastAction = undefined;
      } else {
        writing(forge);
        if (next) forge.target = chooseForgeTarget(next, forge.target);
        forge.lastAction = "swing";
      }
      rerenderEntity(world, entity);
    }
  }
  if (world.metadata.headless) return { updated, isHitting };

  const held = pendingStrikes.get(entity);
  const swinging = forge.lastAction === "swing" && held === undefined;
  if (held !== undefined) hammerGeneration = -1;
  const hammerLeft = (hittingWidth + 1) / -2;
  const hammerRight = (hittingWidth + 1) / 2 - 2;
  const hammerStart = {
    x: hammerRight,
    y: -8,
  };
  const particles = [forgeHammer, forgeHandle, forgeHandle].map(
    (sprite, index) => {
      const key = ["hammer", "handle", "end"][index];
      if (!state.particles[key]) {
        const origin = add(hammerStart, { x: index, y: 0 });
        const part = entities.createParticle(world, {
          [PARTICLE]: {
            offsetX: origin.x,
            offsetY: origin.y,
            offsetZ: selectionHeight,
            animatedOrigin: origin,
            amount: -1,
            duration: tick,
          },
          [RENDERABLE]: { generation: 1 },
          [SPRITE]: none,
        });
        writing(state.particles)[key] = world.getEntityId(part);
      }
      return [
        world.assertByIdAndComponents(state.particles[key], [PARTICLE]),
        sprite,
      ] as const;
    }
  );
  const hammerParticle = particles[0][0];
  const lastHammerGeneration = hammerParticle[PARTICLE].amount;
  const isAnimating = hammerParticle[PARTICLE].duration !== tick;
  const animateHammer =
    isHitting && !hittingDone && forge.lastAction;

  // rerender content on blinking
  if (
    (animateHammer &&
      (lastHammerGeneration !== hammerGeneration ||
        swinging !==
          (hammerParticle[PARTICLE].duration === tick * forgeTicks))) ||
    (!animateHammer &&
      (isAnimating || (!isHitting && hammerParticle[SPRITE]?.id !== none.id)))
  ) {
    updated = true;
    writing(hammerParticle[PARTICLE]).amount = hammerGeneration;

    if (animateHammer && swinging) {
      particles.forEach(([particleEntity, sprite], index) => {
        writing(particleEntity)[SPRITE] = spriteRef(sprite);
        writing(particleEntity[PARTICLE]).offsetX =
          hammerGeneration % (forgeTicks * 2) < forgeTicks
            ? hammerLeft + index
            : hammerRight + index;
        writing(particleEntity[PARTICLE]).offsetY = hammerStart.y;
        writing(particleEntity[PARTICLE]).duration = tick * forgeTicks;
        const duration = tick * forgeTicks;
        const offset =
          (state.elapsed - entity[FORGABLE].lastElapsed) % duration;
        const fromX =
          hammerGeneration % (forgeTicks * 2) < forgeTicks
            ? hammerRight + index
            : hammerLeft + index;
        setParticleMotion(
          particleEntity,
          fromX,
          hammerStart.y,
          (world.metadata.presentation ? world.metadata.renderTime : world.metadata.elapsed) - offset,
          duration,
          true
        );
        rerenderEntity(world, particleEntity);
      });
    } else if (striking || held !== undefined) {
      particles.forEach(([particleEntity], index) => {
        if (hammerGeneration < 2) {
          writing(particleEntity[PARTICLE]).offsetX =
            (held ?? hammerLeft + (forge.hitIndex ?? 0)) + index;
          writing(particleEntity[PARTICLE]).duration = tick / 2;
          if (held !== undefined)
            setParticleMotion(particleEntity, held + index, hammerStart.y, world.metadata.renderTime, tick / 2);
        } else if (hammerGeneration < 3) {
          writing(particleEntity[PARTICLE]).offsetY = -6;
        } else if (hammerGeneration < 4) {
          writing(particleEntity[PARTICLE]).offsetY = -8;
        } else if (hammerGeneration < 5) {
          writing(particleEntity[PARTICLE]).offsetX = hammerStart.x + index;
        }
        rerenderEntity(world, particleEntity);
      });
    } else {
      particles.forEach(([particleEntity, sprite], index) => {
        writing(particleEntity)[SPRITE] = spriteRef(isHitting ? sprite : none);
        writing(particleEntity[PARTICLE]).offsetX = hammerRight + index;
        writing(particleEntity[PARTICLE]).duration = tick;
        rerenderEntity(world, particleEntity);
      });
    }
  }

  return { updated, isHitting };
};

export const displayForge: Sequence<PopupSequence, "FORGABLE" | "POPUP"> = (world, entity, state) => {
  const animation = updateForgeAnimation(world, entity, state);
  const inputs = getPopupInputs(world, entity, state);
  const isHitting = animation.isHitting;
  let updated = animation.updated;
  const popupResult = renderPopup(world, entity, state, inputs, () => {
    const heroEntity = getPopupPlayer(world, entity, [INVENTORY]);
    const generation = displayTurn(world);

    const showItem = generation % forgeBlink > 0;

    const inventoryItems = heroEntity
      ? (heroEntity[INVENTORY] as Inventory).items.map((item) =>
          world.assertByIdAndComponents(item, [ITEM])
        )
      : [];
    const hasItems = inventoryItems.length > 0;
    const verticalIndex = getVerticalIndex(world, entity);
    const scrollIndex =
      verticalIndex -
      scrolledVerticalIndex(
        world,
        entity,
        state,
        Array.from({ length: inventoryItems.length }),
        "selected",
        []
      );
    const selections = getTabSelections(world, entity);
    const [firstIndex, secondIndex] = selections;

    const { isHitting } = animation;
    const hittingDone = isHitting && forgingCompleted(entity);
    const forgeState: Forgable = entity[FORGABLE];
    const { steps, progress, lastAction } = forgeState;
    const step = steps[progress];
    const failed = forgingFailed(entity);
    const isCompleted = selections.length === 4;
    const firstItem = inventoryItems[firstIndex];
    const secondItem = inventoryItems[secondIndex];
    const selectedItem = inventoryItems[verticalIndex];

    const {
      forgeable: selectedForgeable,
      duplicate: selectedDuplicate,
      insufficient: selectedInsufficient,
      baseItem,
      addItem,
      resultItem,
    } = getForgeStatus(
      world,
      heroEntity,
      firstIndex,
      secondIndex,
      verticalIndex
    );
    const addColor = selectedForgeable
      ? colors.lime
      : selectedInsufficient
      ? colors.yellow
      : colors.red;
    const isBasing = !firstItem && !resultItem;
    const isAdding = firstItem && !resultItem;
    const isYielding = firstItem && resultItem;

    const baseSprite =
      isBasing && !showItem
        ? none
        : baseItem
        ? getItemSprite(baseItem, undefined, undefined, 1)
        : missing;
    const addSprite =
      isAdding && !showItem
        ? none
        : addItem
        ? getItemSprite(addItem, undefined, undefined, 1)
        : missing;
    const yieldSprite = resultItem
      ? getItemSprite(resultItem, undefined, undefined, 1)
      : missing;
    const resultSprite = isYielding && !showItem ? none : yieldSprite;
    const selectedSprite = selectedItem
      ? getItemSprite(selectedItem[ITEM], undefined, undefined, 1)
      : none;
    const addingAmount = addItem ? `+${addItem.amount}` : "";

    const resultDiff =
      baseItem && resultItem && getItemDiff(world, baseItem, resultItem);
    const resultContent = resultItem && [
      createText("Preview:  ", colors.grey),
      [
        popupActive,
        yieldSprite,
        ...shaded(
          createText(
            `${yieldSprite.name}${" ".repeat(
              7 - (yieldSprite.name?.length ?? 0)
            )}`
          ),
          colors.green,
          "▄"
        ),
        none,
      ],
      createText("Changes:  ", colors.grey),
      ...Object.entries(resultDiff || {})
        .filter(([key, value]) => value !== 0)
        .map(([key, value]) => {
          const stat = key as keyof ItemStats;
          const statSprite = getStatSprite(stat, "display");
          const statColor = getStatColor(stat);
          const valueText = `${value > 0 ? "+" : ""}${value}`;
          return [
            ...createText(valueText, statColor),
            statSprite,
            ...createText(statSprite.name, statColor),
            ...repeat(
              none,
              9 - valueText.length - (statSprite.name?.length ?? 0)
            ),
          ];
        }),
    ];
    const layers = [
      [
        ...repeat([], forgeHeight - 1),
        ...pixelFrame(
          forgeWidth,
          forgeHeight,
          resultItem ? colors.green : isAdding ? addColor : colors.grey,
          (isAdding || resultItem) && selectedForgeable ? "solid" : "dotted",
          [
            centerSprites(
              isAdding || resultItem
                ? [...createText(addingAmount), addSprite]
                : [...createText("+", colors.grey), none, missing],
              forgeWidth - 2
            ),
          ],
          isAdding
            ? [
                ...addForeground(
                  createText("-", addColor),
                  colors.black,
                  selectedForgeable ? " " : "▒"
                ),
                ...createText("Add", addColor),
              ]
            : [],
          true
        ),
      ],
      pixelFrame(
        forgeWidth,
        forgeHeight,
        resultItem ? colors.lime : firstItem ? colors.grey : addColor,
        baseItem && !addItem && !selectedForgeable ? "dotted" : "solid",
        [
          centerSprites(
            [baseSprite, ...createText(" \u0119 "), resultSprite],
            forgeWidth - 2
          ),
        ],
        resultItem
          ? createText("Yield", colors.lime)
          : firstItem
          ? []
          : createText("Base", addColor)
      ),
    ];
    const forgePreview = overlay(
      ...(isAdding
        ? selectedForgeable
          ? reversed(layers)
          : [
              ...reversed(layers),
              [
                ...repeat([], forgeHeight - 1),
                [
                  parseSprite(`\x08┘${colorToCode(addColor)}·\x00▌`),
                  ...repeat(none, forgeWidth - 2),
                  parseSprite(`\x08└${colorToCode(addColor)}·\x00▐`),
                ],
              ],
            ]
        : layers)
    );

    let content: Sprite[][] = [createText("Nothing to forge.", colors.grey)];
    let details: Sprite[][] | undefined = undefined;

    const xp = forgeState.xp
      ? [
          ...createText("+", colors.lime),
          ...createCountable({ xp: forgeState.xp }, "xp", "display"),
        ]
      : [];
    if (isCompleted && entity[FORGABLE].completed) {
      const reward = [createItemName(entity[FORGABLE].completed)];
      if (xp.length) writing(reward).push(xp);
      return {
        icon: forge,
        content: centerLayer(
          [
            [],
            ...pixelFrame(
              rewardWidth,
              reward.length + 2,
              colors.lime,
              "solid",
              centerLayer(reward, rewardWidth - 2),
              createText("Result", colors.lime)
            ),
          ],
          frameWidth - 2
        ),
        details: getItemDescription(entity[FORGABLE].completed),
      };
    } else if (isHitting && addItem && entity[FORGABLE]) {
      const feedback =
        lastAction === "hit"
          ? createText(step?.result === "ace" ? " Ace!" : " Hit.", colors.lime)
          : lastAction === "ouch"
          ? createText("Ouch!", colors.red)
          : lastAction === "miss"
          ? createText("Miss.", colors.red)
          : failed
          ? createText("Lost!", colors.red)
          : hittingDone
          ? createText("Done!")
          : [
              ...createText((progress + 1).toString()),
              ...createText("/", colors.grey),
              ...createText(steps.length.toString()),
            ];
      const hittingPreview = [
        [...repeat(none, forgeWidth - 1 - xp.length), ...xp],
        ...pixelFrame(forgeWidth, 3, colors.grey, undefined, [
          centerSprites(feedback, forgeWidth - 2),
        ]),
      ];
      const itemOffset = step
        ? (entity[FORGABLE].target ?? step.offset) - step.offset
        : 0;
      const lostMark = createText("_", colors.red)[0];
      const hitBox = failed
        ? [...repeat(none, hittingOffset), ...repeat(lostMark, hittingArea)]
        : step
        ? [
            ...repeat(none, hittingOffset),
            ...repeat(forgeMiss, step.offset),
            ...repeat(forgeHit, itemOffset),
            mergeSprites(getItemSprite(step.item), forgeHit),
            ...repeat(forgeHit, step.width - itemOffset - 1),
            ...repeat(forgeMiss, hittingArea - step.offset - step.width),
          ]
        : resultItem
        ? [
            ...repeat(none, hittingOffset + Math.floor((hittingArea - 1) / 2)),
            getItemSprite(resultItem),
          ]
        : [];
      const stepBar = createText("Steps: ");
      const ouchMark = recolorSprite(getStatSprite("xp"), colors.red);
      steps.forEach((recipeStep, index) => {
        for (const miss of recipeStep.misses ?? []) {
          writing(stepBar).push(
            miss === "ouch" ? mergeSprites(forgeMiss, ouchMark) : forgeMiss
          );
        }
        const item = getItemSprite(recipeStep.item);
        if (recipeStep.result === "failed") {
          writing(stepBar).push(mergeSprites(item, lostMark));
        } else if (index < progress || recipeStep.result) {
          const marked =
            recipeStep.result === "ace"
              ? mergeSprites(item, createText("^", colors.lime)[0])
              : item;
          writing(stepBar).push(...underline([marked], colors.lime, true));
        } else {
          writing(stepBar).push(
            index === progress ? underline([item], colors.grey)[0] : item
          );
        }
      });
      content = [
        stepBar,
        createText("─".repeat(frameWidth - 2), colors.silver),
        [],
        [],
        hitBox,
        ...overlay(
          anvilPixels.map((line) => [...repeat(none, hittingOffset), ...line]),
          hittingPreview.map((line) => [...repeat(none, 10), ...line])
        ),
      ];
    } else if (hasItems) {
      content = Array.from({
        length: Math.max(5, inventoryItems.length, resultContent?.length || 0),
      }).map((_, rowIndex) => {
        const forgeItem = inventoryItems[rowIndex];

        if (!forgeItem || resultContent) {
          return [
            ...(resultContent?.[rowIndex] || repeat(none, 10)),
            ...(forgePreview[rowIndex - scrollIndex] || []),
          ];
        }

        const selected = verticalIndex === rowIndex;
        const added = rowIndex === firstIndex || rowIndex === secondIndex;
        const itemSprite = getItemSprite(
          forgeItem[ITEM],
          "display",
          undefined,
          1
        );
        const textColor = selected && !added ? colors.white : colors.grey;
        const itemText = createText(itemSprite.name, textColor);
        const forgeOptions = getForgeOptions(
          firstItem?.[ITEM] || forgeItem[ITEM]
        );
        const materialOption = forgeOptions.find((option) =>
          matchesItem(world, forgeItem[ITEM], option.add)
        );
        const insufficientMaterials =
          materialOption && forgeItem[ITEM].amount < materialOption.add.amount;
        const forgeable =
          !added &&
          ((!firstItem && forgeOptions.length > 0) ||
            (firstItem &&
              !secondItem &&
              materialOption &&
              !insufficientMaterials));

        if (added) {
          const placeholder = [
            itemSprite,
            ...itemText,
            ...repeat(none, 7 - itemText.length),
          ];
          return [
            none,
            ...strikethrough(
              selected ? dotted(placeholder, colors.red) : placeholder
            ),
            none,
            ...(forgePreview[rowIndex - scrollIndex] || []),
          ];
        }

        const line = [...itemText, ...repeat(none, 7 - itemText.length)];

        if (!forgeable) {
          return [
            none,
            itemSprite,
            ...(selected ? dotted(line, colors.red) : line),
            none,
            ...(forgePreview[rowIndex - scrollIndex] || []),
          ];
        }

        return [
          none,
          itemSprite,
          ...(selected ? shaded(line, colors.grey) : line),
          none,
          ...(forgePreview[rowIndex - scrollIndex] || []),
        ];
      });

      details = resultItem
        ? getItemDescription(resultItem)
        : selectedForgeable
        ? getItemDescription(selectedItem[ITEM])
        : [
            selectedInsufficient && addItem
              ? createText(
                  `Only have ${selectedInsufficient.amount} of ${addItem.amount}`,
                  colors.grey
                )
              : selectedDuplicate
              ? createText("Already added", colors.grey)
              : createText(
                  `Not able to ${isAdding ? "add" : "forge"}`,
                  colors.grey
                ),
            createText(
              `${(selectedSprite.name || "").toLowerCase()}.`,
              colors.grey
            ),
          ];
    }

    return {
      icon: forge,
      content:
        resultContent && !isHitting
          ? content.slice(0, Math.max(5, resultContent.length))
          : content,
      selection:
        !hasItems || resultItem || isHitting || isCompleted
          ? undefined
          : selectedForgeable
          ? "selected"
          : "blocked",
      details,
      rightButton: hittingDone
        ? createButton("YIELD", 7, false, false, false, "lime")
        : isHitting && failed
        ? createButton("RETRY", 7, false, false, false, "lime")
        : isHitting
        ? createButton("HIT", 5, false, false, false, "lime")
        : resultItem
        ? createButton("START", 7, !selectedForgeable, false, false, "lime")
        : hasItems && !isCompleted
        ? createButton(
            `${isAdding ? "ADD" : "BASE"}\u0119`,
            isAdding ? 5 : 6,
            !selectedForgeable,
            false,
            false,
            "lime"
          )
        : undefined,
      leftButton: isHitting
        ? createButton("ABORT", 7, false, false, false, "red")
        : addItem
        ? createButton("\u011aBACK", 7, false, false, false, "red")
        : undefined,
    };
  });

  // draw side separators
  const leftSeparatorParticle = world.assertByIdAndComponents(
    state.particles[`popup-left-${frameHeight - 2 - forgeSeparator}`],
    [ORIENTABLE, PARTICLE, SPRITE]
  );
  const rightSeparatorParticle = world.assertByIdAndComponents(
    state.particles[`popup-right-${forgeSeparator - 1}`],
    [ORIENTABLE, PARTICLE, SPRITE]
  );
  const separatorVisible = isHitting;
  if (
    separatorVisible &&
    state.args.contentIndex > 0 &&
    entity[POPUP].tabs.length === 1 &&
    leftSeparatorParticle[ORIENTABLE].facing
  ) {
    writing(leftSeparatorParticle)[SPRITE] = spriteRef(popupCenterStart);
    writing(leftSeparatorParticle[ORIENTABLE]).facing = undefined;
    writing(rightSeparatorParticle)[SPRITE] = spriteRef(popupCenterEnd);
    writing(rightSeparatorParticle[ORIENTABLE]).facing = undefined;
    updated = true;
  } else if (!separatorVisible && !leftSeparatorParticle[ORIENTABLE].facing) {
    writing(leftSeparatorParticle)[SPRITE] = spriteRef(popupSide);
    writing(leftSeparatorParticle[ORIENTABLE]).facing = "left";
    writing(rightSeparatorParticle)[SPRITE] = spriteRef(popupSide);
    writing(rightSeparatorParticle[ORIENTABLE]).facing = "right";
    updated = true;
  }

  return {
    updated: updated || popupResult.updated,
    finished: popupResult.finished,
  };
};

const craftSeparator = 9;

export const displayCraft: Sequence<PopupSequence, "POPUP"> = (world, entity, state) => {
  const heroEntity = getPopupPlayer(world, entity, [POSITION]);
  const icon = craft;
  const verticalIndex = getVerticalIndex(world, entity);
  const ingredients = (entity[POPUP] as Popup).ingredients;
  const selectedIngredients = ingredients[verticalIndex];
  const selectedShoppable =
    heroEntity &&
    selectedIngredients &&
    canShop(world, heroEntity, getCraftingDeal(selectedIngredients));

  const popupResult = renderPopup(
    world,
    entity,
    state,
    getPopupInputs(world, entity, state),
    () => {
      let content = [createText("Nothing to craft.", colors.grey)];

      if (heroEntity && selectedIngredients) {
        const scrollIndex =
          verticalIndex -
          scrolledVerticalIndex(
            world,
            entity,
            state,
            Array.from({ length: ingredients.length }),
            "selected",
            []
          );
        const ingredientLines = [
          ...selectedIngredients.parts
            .map((item, index) => {
              const existingIngredient = existingFund(world, heroEntity, item);
              const itemLine = [
                ...createText(existingIngredient.toString()),
                ...createText("/", colors.grey),
                ...createText(
                  item.amount.toString(),
                  existingIngredient >= item.amount ? colors.lime : colors.red
                ),
                getItemSprite(item),
              ];
              const padding =
                selectedIngredients.parts.length === 1 && index === 0;
              return [
                ...(padding
                  ? [
                      [
                        selectedShoppable ? craftLeftActive : craftLeft,
                        ...repeat(none, frameWidth - 3 - craftSeparator),
                      ],
                    ]
                  : []),
                [
                  selectedShoppable ? craftLeftActive : craftLeft,
                  ...createText(getItemSprite(item).name, colors.grey),
                ],
                [
                  selectedShoppable ? craftLeftActive : craftLeft,
                  ...repeat(
                    none,
                    frameWidth - 3 - craftSeparator - itemLine.length
                  ),
                  ...itemLine,
                ],
                ...(padding
                  ? [
                      [
                        selectedShoppable ? craftLeftActive : craftLeft,
                        ...repeat(none, frameWidth - 3 - craftSeparator),
                      ],
                    ]
                  : []),
              ];
            })
            .flat(),
          selectedShoppable
            ? [
                craftDownLeftActive,
                ...repeat(craftDownActive, frameWidth - 3 - craftSeparator),
              ]
            : [
                craftDownLeft,
                ...repeat(craftDown, frameWidth - 3 - craftSeparator),
              ],
        ];
        content = ingredients.map((ingredient, rowIndex) => {
          const selected = verticalIndex === rowIndex;
          const craftItem = ingredient.item;
          const textColor = selected ? colors.white : colors.grey;
          const itemSprite = getItemSprite(craftItem, "display");

          const ingredientShoppable =
            heroEntity &&
            canShop(world, heroEntity, getCraftingDeal(ingredient));
          const itemLine = [
            ...createText(
              selected
                ? itemSprite.name
                : "─".repeat(itemSprite.name?.length ?? 0),
              textColor
            ),
            ...repeat(none, 7 - (itemSprite.name?.length ?? 0)),
          ];
          const visibleIndex = rowIndex - scrollIndex;
          const line = ingredientLines[visibleIndex] || [];

          return [
            ingredientShoppable && !selected
              ? recolorSprite(star, colors.lime)
              : none,
            itemSprite,
            ...(selected
              ? shaded(
                  itemLine,
                  selectedShoppable ? colors.green : colors.grey,
                  selectedShoppable ? "▄" : undefined
                )
              : itemLine),
            ...line,
          ];
        });
      }

      const details =
        selectedIngredients && getItemDescription(selectedIngredients.item);
      return {
        icon,
        content,
        selection: selectedShoppable
          ? "active"
          : selectedIngredients
          ? "selected"
          : undefined,
        details,
        rightButton: createButton(
          "MAKE",
          6,
          !selectedShoppable,
          false,
          false,
          "lime"
        ),
      };
    }
  );

  // draw top separator
  const topSeparatorParticle = world.assertByIdAndComponents(
    state.particles[`popup-up-${craftSeparator}`],
    [ORIENTABLE, PARTICLE, SPRITE]
  );
  const separatorFacing = selectedShoppable ? "right" : "down";
  if (
    state.args.contentIndex > 0 &&
    entity[POPUP].tabs.length === 1 &&
    topSeparatorParticle[ORIENTABLE].facing !== separatorFacing &&
    selectedIngredients
  ) {
    writing(topSeparatorParticle)[SPRITE] = spriteRef(craftCenterTop);
    writing(topSeparatorParticle[ORIENTABLE]).facing = separatorFacing;
    writing(popupResult).updated = true;
  }

  return {
    updated: popupResult.updated,
    finished: popupResult.finished,
  };
};

export const displayBrew = displayPopupView((world, entity, state) => {
  const heroEntity = getPopupPlayer(world, entity, [POSITION]);
  const icon = craft;
  const verticalIndex = getVerticalIndex(world, entity);
  const inventoryItems = heroEntity
    ? (heroEntity[INVENTORY] as Inventory).items.map((itemId) =>
        world.assertByIdAndComponents(itemId, [ITEM])
      )
    : [];
  const recipes = (entity[POPUP] as Popup).recipes;

  const [firstIndex, recipeIndex] = getTabSelections(world, entity);
  const isOverview = firstIndex === undefined;
  const selectedRecipe = isOverview ? undefined : recipes[verticalIndex];
  const selectedShoppable =
    selectedRecipe &&
    heroEntity &&
    selectedRecipe.options.some((_, optionIndex) =>
      canShop(world, heroEntity, getBrewingDeal(selectedRecipe, optionIndex))
    );
  const viewedRecipe = recipes[recipeIndex];
  const viewedSprite = viewedRecipe && getItemSprite(viewedRecipe.item);
  const viewedDeal =
    viewedRecipe && getBrewingDeal(viewedRecipe, verticalIndex);
  const viewedShoppable =
    viewedDeal && heroEntity && canShop(world, heroEntity, viewedDeal);

  const worldGeneration = displayTurn(world);
  let content = [createText("Nothing to brew.", colors.grey)];

  if (heroEntity && viewedRecipe) {
    const showScroll =
      viewedRecipe.options.length > 1 && worldGeneration % 3 > 0;
    const optionItem = viewedRecipe.item;
    const optionDeal = getBrewingDeal(viewedRecipe, verticalIndex);
    const optionShoppable = canShop(world, heroEntity, optionDeal);
    const amountText = [
      recolorSprite(times, {
        [colors.black]: optionShoppable ? colors.green : colors.black,
      }),
      ...createText(`${optionItem.amount}`),
    ];
    const durationText = [
      delay,
      ...createText(viewedRecipe.duration.toString(), colors.yellow),
    ];
    const line = [
      ...createText(viewedSprite.name),
      ...amountText,
      ...repeat(
        none,
        10 - amountText.length - (viewedSprite.name?.length ?? 0)
      ),
    ];
    content = [
      ...repeat([], verticalIndex),
      [
        optionShoppable ? popupActive : popupBlocked,
        viewedSprite,
        ...(optionShoppable
          ? shaded(line, colors.green, "▄")
          : dotted(line, colors.red)),
        ...repeat(none, frameWidth - 4 - durationText.length - line.length),
        ...durationText,
      ],
      viewedRecipe.options.length > 1
        ? [
            ...createText("Recipe ", colors.grey),
            ...underline(
              createText((verticalIndex + 1).toString(), colors.silver),
              colors.grey
            ),
            ...createText(" of ", colors.grey),
            ...createText(
              viewedRecipe.options.length.toString(),
              colors.silver
            ),
            ...createText(":", colors.grey),
            ...repeat(none, 2),
            showScroll ? scroll : none,
          ]
        : createText("Recipe:", colors.grey),
      ...optionDeal.prices.map((price) => {
        const priceSprite = getItemSprite(price);
        const hasIngredient =
          missingFunds(world, heroEntity, {
            prices: [price],
            stock: 1,
            item: { amount: 0 },
          }).length === 0;

        const ingredientColor = hasIngredient ? colors.lime : colors.red;
        const inventoryAmount =
          inventoryItems.find((item) =>
            matchesItem(world, price, item[ITEM])
          )?.[ITEM].amount || 0;
        const ingredientAmount = [
          ...createText(`${inventoryAmount}`),
          ...createText("/", colors.grey),
          ...createText(`${price.amount}`, ingredientColor),
        ];

        return [
          none,
          priceSprite,
          ...createText(priceSprite.name),
          ...repeat(
            none,
            frameWidth -
              4 -
              (priceSprite.name?.length ?? 0) -
              ingredientAmount.length
          ),
          ...ingredientAmount,
        ];
      }),
      ...repeat(
        [],
        3 -
          optionDeal.prices.length +
          viewedRecipe.options.length -
          1 -
          verticalIndex
      ),
    ];
  } else if (heroEntity && selectedRecipe) {
    content = recipes.map((recipe, rowIndex) => {
      const selected = verticalIndex === rowIndex;
      const craftItem = recipe.item;
      const textColor = selected ? colors.white : colors.grey;
      const itemSprite = getItemSprite(craftItem, "display");

      const recipeShoppable = recipe.options.some((_, optionIndex) =>
        canShop(world, heroEntity, getBrewingDeal(recipe, optionIndex))
      );
      const amountText = [
        recolorSprite(times, textColor),
        ...createText(`${craftItem.amount}`, textColor),
      ];
      const durationText = selected
        ? [
            delay,
            ...createText(selectedRecipe.duration.toString(), colors.yellow),
          ]
        : [];
      const line = [
        ...createText(itemSprite.name, textColor),
        ...amountText,
        ...repeat(
          none,
          10 - amountText.length - (itemSprite.name?.length ?? 0)
        ),
      ];

      return [
        recipeShoppable ? recolorSprite(star, colors.lime) : none,
        itemSprite,
        ...(selected
          ? shaded(
              line,
              recipeShoppable ? colors.green : colors.grey,
              recipeShoppable ? "▄" : undefined
            )
          : line),
        ...repeat(none, frameWidth - 4 - durationText.length - line.length),
        ...durationText,
      ];
    });
  } else {
    const brewedItems = (entity[INVENTORY] as Inventory).items.map((itemId) =>
      world.assertByIdAndComponents(itemId, [ITEM])
    );
    const hasLoot = brewedItems.length > 0;
    const frameColor = hasLoot ? colors.blue : colors.grey;
    const frameOverflow = brewedItems.length > 4;
    const brewingQueue = (entity[BREWABLE] as Brewable).queue;
    const brewingItem = brewingQueue[0];
    const queuedItems = brewingQueue.slice(1, 3);
    const queueOverflow = brewingQueue.length > 3;
    const barWidth = frameWidth - 5;
    const progress = brewingItem?.generation
      ? worldGeneration - brewingItem.generation
      : 0;

    content = overlay(
      overlay(kettlePixels, hasLoot ? brewingPixels : []).map((line) => [
        ...repeat(none, 9),
        ...line,
      ]),
      pixelFrame(
        8,
        4,
        frameColor,
        undefined,
        centerLayer(
          hasLoot
            ? chunked(
                [
                  ...brewedItems
                    .slice(0, frameOverflow ? 3 : 4)
                    .map((item) => [
                      ...(item[ITEM].amount > 99
                        ? [...createText("9", colors.grey), ninePlus]
                        : createText(
                            item[ITEM].amount.toString().padStart(2),
                            colors.grey
                          )),
                      getItemSprite(item[ITEM]),
                    ])
                    .flat(),
                  ...(frameOverflow ? createText("...", colors.white) : []),
                ],
                6
              )
            : [
                createText("Kettle", colors.grey),
                createText("empty.", colors.grey),
              ],
          6
        ),
        hasLoot ? createText("-Done", frameColor) : undefined
      ),
      [
        ...repeat([], 4),
        ...pixelFrame(
          frameWidth - 2,
          5,
          brewingItem ? colors.blue : colors.grey,
          "dotted",
          brewingItem
            ? [
                [
                  getItemSprite(brewingItem.item),
                  ...createProgress(
                    {
                      duration: progress,
                    },
                    "duration",
                    barWidth,
                    true,
                    [
                      ...createText(getItemSprite(brewingItem.item).name),
                      times,
                      ...createText(brewingItem.item.amount.toString()),
                    ],
                    brewingItem.duration * brewingDurationFactor - 1,
                    colors.blue
                  ),
                ],
                ...queuedItems.map((queue, index) =>
                  stretch(
                    [
                      ...createItemName(queue.item),
                      recolorSprite(times, colors.grey),
                      ...createText(queue.item.amount.toString(), colors.grey),
                    ],
                    index === 0 || !queueOverflow
                      ? createCountable(
                          { retrigger: queue.duration },
                          "retrigger"
                        )
                      : index === 1 && queueOverflow
                      ? createText(`+${brewingQueue.length - 3}`, colors.silver)
                      : [],
                    barWidth + 1
                  )
                ),
              ]
            : [
                createText("Select recipes", colors.grey),
                createText("for brewing.", colors.grey),
              ]
        ),
      ]
    );
  }

  const details = isOverview
    ? undefined
    : !(viewedRecipe && selectedRecipe) || viewedShoppable
    ? getItemDescription(viewedRecipe?.item || selectedRecipe?.item)
    : [
        createText("Not enough items", colors.grey),
        createText(
          `for ${(viewedSprite.name || "").toLowerCase()}.`,
          colors.grey
        ),
      ];
  return {
    icon,
    content,
    selection:
      viewedDeal || isOverview
        ? undefined
        : selectedShoppable
        ? "active"
        : "selected",
    details,
    rightButton: isOverview
      ? createButton("ADD\u0119", 6, false, false, false, "lime")
      : viewedRecipe
      ? createButton("COOK", 6, !viewedShoppable, false, false, "lime")
      : createButton("VIEW\u0119", 7, false, false, false, "lime"),
    leftButton: !isOverview
      ? createButton("\u011aBACK", 7, false, false, false, "red")
      : undefined,
  };
});

export const displayWarp = displayPopupView((world, entity, state) => {
  const { content, level, lockedLevel, currentLevel } = getWarpMap(
    world,
    entity
  );

  return {
    icon: popupIdles[getTab(world, entity)],
    content,
    rightButton: createButton(
      "GO!",
      5,
      !level || lockedLevel || currentLevel,
      false,
      false,
      "lime"
    ),
  };
});

export const displayInfo = displayPopupView((world, entity, state) => {
  const content: Sprite[][] = [
    ...(
      (entity[POPUP] as Popup).lines[requireComponent(entity, POPUP).horizontalIndex] || []
    ).map((line) => [...line, ...repeat(none, frameWidth - 4 - line.length)]),
  ];

  return {
    icon: popupIdles[getTab(world, entity)],
    content,
  };
});

export const displayQuest = displayPopupView((world, entity, state) => {
  const popup = entity[POPUP] as Popup;
  const heroEntity = getPopupPlayer(world, entity, [POSITION]);
  const verticalIndex = getVerticalIndex(world, entity);

  const allGathered =
    heroEntity && popup.deals.every((deal) => canShop(world, heroEntity, deal));
  const allDefeated =
    heroEntity &&
    popup.targets.every((target) =>
      hasCompletedTargets(world, heroEntity, target)
    );
  const findTarget =
    heroEntity &&
    popup.targets.some((target) =>
      isFriendlyFire(world, heroEntity, {
        [BELONGABLE]: {
          faction: generateUnitData(target.unit).faction,
        },
      })
    );
  const built = hasQuestBuilding(world, popup.builds);
  const completed = allDefeated && allGathered && built;
  const selections = getTabSelections(world, entity);
  const selectedChoice =
    selections.length === 1 && completed
      ? popup.choices[verticalIndex]
      : undefined;

  let content: Sprite[][] = [];

  if (selections.length === 0) {
    // show quest details
    const targets =
      popup.targets.length === 0
        ? []
        : pixelFrame(
            questWidth,
            popup.targets.length + 2,
            allDefeated ? colors.grey : findTarget ? colors.yellow : colors.red,
            completed ? "dotted" : "solid",
            popup.targets.map((target) => {
              const killed = heroEntity
                ? getDefeated(world, heroEntity, target)
                : 0;
              const defeated =
                heroEntity && hasCompletedTargets(world, heroEntity, target);
              const [sprite, ...name] = createUnitName(target.unit);
              const text = [
                ...(target.amount > 1
                  ? defeated
                    ? createText(
                        target.amount.toString().padStart(5),
                        colors.grey
                      )
                    : [
                        ...createText(
                          killed
                            .toString()
                            .padStart(4 - target.amount.toString().length),
                          colors.silver
                        ),
                        ...createText("/", colors.grey),
                        ...createText(target.amount.toString(), colors.silver),
                      ]
                  : repeat(none, 5)),
                sprite,
                ...(defeated ? name : brightenSprites(name)),
              ];
              const line = [
                ...text,
                ...repeat(none, questWidth - text.length - 2),
              ];
              return defeated ? strikethrough(line) : line;
            }),
            heroEntity && findTarget
              ? createText("Find", allDefeated ? colors.grey : colors.yellow)
              : createText("Defeat", allDefeated ? colors.grey : colors.red)
          );
    const prices = popup.deals[0]?.prices || [];
    const gathers =
      prices.length === 0
        ? []
        : pixelFrame(
            questWidth,
            prices.length + 2,
            allGathered ? colors.grey : colors.yellow,
            completed ? "dotted" : "solid",
            prices.map((price) => {
              const deal = { item: price, stock: 1, prices: [price] };
              const existing = heroEntity
                ? existingFund(world, heroEntity, price)
                : 0;
              const gathered = heroEntity && canRedeem(world, heroEntity, deal);
              const color = gathered ? colors.grey : colors.silver;

              const text = [
                ...(gathered
                  ? repeat(none, 3)
                  : [
                      ...createText(
                        existing
                          .toString()
                          .padStart(4 - price.amount.toString().length),
                        color
                      ),
                      ...createText("/", colors.grey),
                    ]),
                ...createText(price.amount.toString(), color),
                ...createItemName(price, color),
              ];
              const line = [
                ...text,
                ...repeat(none, questWidth - text.length - 2),
              ];
              return gathered ? strikethrough(line) : line;
            }),
            createText("Gather", allGathered ? colors.grey : colors.yellow)
          );
    const station = popup.builds && workstationSprites[popup.builds.component];
    const buildColor = built ? colors.grey : colors.yellow;
    const buildLine = station
      ? [station, ...createText(station.name, built ? colors.grey : colors.silver)]
      : [];
    const builds = station
      ? pixelFrame(
          questWidth,
          3,
          buildColor,
          completed ? "dotted" : "solid",
          [built ? strikethrough(buildLine) : buildLine],
          createText("Build", buildColor)
        )
      : [];
    const rewardColor = completed ? colors.silver : colors.grey;
    const rewards =
      popup.deals.length === 0
        ? []
        : pixelFrame(
            rewardWidth,
            popup.deals.length + 2,
            completed ? colors.lime : colors.grey,
            completed ? "solid" : "dotted",

            popup.deals.map((deal, index) => {
              const text = [
                ...createText(
                  deal.item.amount.toString().padStart(2),
                  rewardColor
                ),
                ...createItemName(deal.item, rewardColor),
              ];
              return [...text, ...repeat(none, rewardWidth - text.length - 2)];
            }),
            createText("Reward", completed ? colors.lime : colors.grey)
          );
    const choices =
      popup.choices.length === 0
        ? []
        : pixelFrame(
            rewardWidth,
            popup.choices.length + 2,
            completed ? colors.green : colors.grey,
            completed ? "solid" : "dotted",
            popup.choices.map((choice) => {
              const text = [
                ...createText(
                  choice.amount.toString().padStart(2),
                  rewardColor
                ),
                ...createItemName(choice, rewardColor),
              ];
              return [...text, ...repeat(none, rewardWidth - text.length - 2)];
            }),
            createText("Choose", completed ? colors.green : colors.grey)
          );

    const lines = (entity[POPUP] as Popup).lines[requireComponent(entity, POPUP).horizontalIndex];
    content = [
      ...lines,
      ...repeat(
        [],
        Math.max(
          1,
          frameHeight -
            2 -
            lines.length -
            targets.length -
            gathers.length -
            builds.length -
            rewards.length -
            choices.length -
            1
        )
      ),
      ...targets,
      ...gathers,
      ...builds,
      ...rewards.map((line) => [
        ...repeat(none, frameWidth - 2 - rewardWidth),
        ...line,
      ]),
      ...choices.map((line) => [
        ...repeat(none, frameWidth - 2 - rewardWidth),
        ...line,
      ]),
    ];
  } else if (selections.length === 2) {
    // show completed screen
    content = popup.lines[requireComponent(entity, POPUP).horizontalIndex];
  } else if (completed) {
    // show reward choices
    content = popup.choices.map((choice, index) => {
      const selected = index === verticalIndex;
      const [sprite, ...name] = createItemName(choice);
      const title = [...name, ...repeat(none, frameWidth - 4 - name.length)];
      const line = selected
        ? shaded(recolorLine(title, colors.white), colors.green, "▄")
        : title;
      return [none, sprite, ...line];
    });
  }

  return {
    icon: popupIdles[getTab(world, entity)],
    content,
    selection:
      selections.length !== 1 ? undefined : completed ? "active" : "blocked",
    details:
      completed && selections.length === 1 && selectedChoice
        ? getItemDescription(selectedChoice)
        : undefined,
    rightButton:
      selections.length === 0 &&
      !completed &&
      popup.focuses[popup.horizontalIndex]
        ? createButton("FOCUS", 7, false, false, false, "lime")
        : selections.length < 2
        ? createButton(
            popup.choices.length > 0 && selections.length === 0
              ? "VIEW\u0119"
              : "CLAIM",
            7,
            !completed,
            false,
            false,
            "lime"
          )
        : undefined,
    leftButton:
      selections.length === 1
        ? createButton("\u011aBACK", 7, false, false, false, "red")
        : undefined,
  };
});

export const displayChat = displayPopupView((world, entity, state) => {
  const generation = displayTurn(world);
  const player = getPopupPlayer(world, entity, [PLAYER]);
  const server = getTab(world, entity) === "server";
  const connected = server && isMultiplayer(world);
  if (connected)
    return {
      icon: popupIdles.server,
      content: [
        createText("Connected"),
        ...chunked(createText(world.metadata.serverAddress), frameWidth - 2),
        [],
        ...chunked(createText(player?.[PLAYER].username || ""), frameWidth - 2),
        [],
        createText("Player ID:"),
        ...chunked(
          createText(player?.[PLAYER].accountId || ""),
          frameWidth - 2
        ),
      ],
      leftButton: createButton("LEAVE", 7, false, false, false, "red"),
    };
  if (server && !entity[POPUP].server?.adding) {
    const servers = world.metadata.listServers();
    const selected = servers[getVerticalIndex(world, entity)];
    return {
      icon: popupIdles.server,
      content: [
        ...servers.map((address) => [
          none,
          none,
          ...createText(
            address
              .replace(/^wss?:\/\//, "")
              .replace(/\/$/, "")
              .slice(0, frameWidth - 4)
          ),
        ]),
        [none, none, ...createText("(Add server)", colors.grey)],
        ...(world.metadata.serverError
          ? [
              [],
              ...chunked(
                createText(world.metadata.serverError, colors.red),
                frameWidth - 2
              ),
            ]
          : []),
      ],
      selection: "selected",
      leftButton: createButton("ERASE", 7, !selected, false, false, "red"),
      rightButton: createButton(
        selected ? "ENTER" : "ADD",
        6,
        false,
        false,
        false,
        "lime"
      ),
    };
  }
  const naming = player?.[PLAYER].naming;
  const showCaret = generation % 2 === 0;

  const selections = getTabSelections(world, entity);
  const verticalIndex = getVerticalIndex(world, entity);
  const typed = selections.map((keyIndex) =>
    recolorSprite(parseSprite(`\x0f█\x00${getKeyFromIndex(keyIndex)}`), {
      [colors.black]: colors.white,
      [colors.white]: colors.black,
    })
  );
  const input = selections.map(getKeyFromIndex).join("");
  const suggestion =
    !server && isTestMode(world, getPopupPlayer(world, entity, [PLAYER]))
      ? createText(
          completeChatCommand(world, input, entity[POPUP].chatSuggestion),
          colors.grey
        )
      : [];
  const lines = [...typed, ...suggestion];
  lines[typed.length] = showCaret
    ? mergeSprites(caret, suggestion[0] || none)
    : suggestion[0] || none;
  const width = frameWidth - 2;
  const windowHeight = 6;
  const firstRow = Math.max(
    0,
    Math.floor(typed.length / width) - (windowHeight - 2) + 1
  );
  const content: Sprite[][] = [
    ...(server && world.metadata.serverError
      ? chunked(createText(world.metadata.serverError, colors.red), width)
      : []),
    ...(naming && player?.[PLAYER].nameError
      ? chunked(createText(player[PLAYER].nameError, colors.red), width)
      : []),
    ...repeat([], verticalIndex),
    ...chunked(lines, width).slice(firstRow),
  ];

  return {
    icon: popupIdles[getTab(world, entity)],
    content,
    rightButton: createButton(
      server
        ? entity[POPUP].server?.address
          ? "ENTER"
          : "NEXT"
        : naming
        ? "JOIN"
        : "SEND",
      6,
      selections.length === 0,
      false,
      false,
      "lime"
    ),
    leftButton: createButton(
      (server || naming) && selections.length === 0 ? "\u011aBACK" : "CLEAR",
      7,
      !(server || naming) && selections.length === 0,
      false,
      false,
      "red"
    ),
    windowHeight,
  };
});

/*           ┌─┐
      ┌─┐   ╔┘ └╗
╔─╗  ┌╝ ╚┐ ┌┘   └┐
│1│  │ 2 │ │  3  │
╚─╝  └╗ ╔┘ └┐   ┌┘
      └─┘   ╚┐ ┌╝
             └─┘    */

const waveDissolve = 1;

export const castWave1: Sequence<SpellSequence, "CASTABLE" | "POSITION"> = (world, entity, state) => {
  const entityId = world.getEntityId(entity);
  const size = world.metadata.gameEntity[LEVEL].size;
  let updated = false;
  let finished = false;

  const outerRadius = Math.ceil(state.elapsed / waveSpeed);
  const innerRadius = Math.round(state.elapsed / waveSpeed);
  const material = state.args.memory?.elemental
    ? "default"
    : state.args.material || "default";
  const element = state.args.element || "default";
  const sideTemplate =
    entity[CASTABLE].knock > 0 || state.args.memory?.double
      ? waveSideDouble
      : waveSide;
  const cornerTemplate =
    entity[CASTABLE].knock > 0 || state.args.memory?.double
      ? waveCornerDouble
      : waveCorner;

  // create wave sides, initial corners and AoE
  if (state.args.progress === 0 && !state.particles["side-up"]) {
    if (!world.metadata.headless) for (const orientation of orientations) {
      const waveParticle = entities.createFibre(world, {
        [ORIENTABLE]: { facing: orientation },
        [PARTICLE]: {
          offsetX: 0,
          offsetY: 0,
          offsetZ: particleHeight,
          amount: 1,
          duration: waveSpeed,
          animatedOrigin: { x: 0, y: 0 },
        },
        [RENDERABLE]: { generation: 1 },
        [SPRITE]: sideTemplate[material][element],
      });
      writing(state.particles)[`side-${orientation}`] = world.getEntityId(waveParticle);
    }

    if (!world.metadata.presentation) {
      const aoeEntity = entities.createAoe(world, {
        [EXERTABLE]: { castable: entityId },
        [POSITION]: copy(entity[POSITION]),
      });
      registerEntity(world, aoeEntity);
      writing(state.args.areas).push(world.getEntityId(aoeEntity));
    }

    updated = true;
  }

  // A single render can cross several radii. Build every intervening corner
  // pair, then sample the last step at its actual position in the sequence.
  const radius = Math.min(outerRadius, state.args.range - 1);
  while (state.args.progress < radius) {
    writing(state.args);
    const ring = ++state.args.progress;
    updated = true;
    if (world.metadata.headless) continue;
    for (const [name, id] of Object.entries(state.particles)) {
      const particle = world.assertByIdAndComponents(id, [PARTICLE])[PARTICLE];
      const delta = orientationPoints[name.split("-").slice(-1)[0] as Orientation];
      writing(particle).animatedOrigin = { x: particle.offsetX, y: particle.offsetY };
      writing(particle).offsetX += delta.x;
      writing(particle).offsetY += delta.y;
    }

    const inner = ring % 2 === 0;
    const distance = Math.ceil(ring / 2);
    const from = inner ? distance : distance - 1;
    for (const { orientation, direction, normal } of iterations) {
      for (const side of [-1, 1]) {
        const x = direction.x + side * normal.x;
        const y = direction.y + side * normal.y;
        const facing = side < 0
          ? rotateOrientation(orientation, inner ? 1 : -1)
          : inner ? invertOrientation(orientation) : orientation;
        const corner = entities.createFibre(world, {
          [ORIENTABLE]: { facing },
          [PARTICLE]: {
            offsetX: x * distance,
            offsetY: y * distance,
            offsetZ: particleHeight,
            amount: 1,
            duration: waveSpeed,
            animatedOrigin: { x: x * from, y: y * from },
          },
          [RENDERABLE]: { generation: 1 },
          [SPRITE]: none,
        });
        const name = `${inner ? "inner" : "outer"}-${ring}-${side < 0 ? "left" : "right"}-${orientation}`;
        writing(state.particles)[name] = world.getEntityId(corner);
      }
    }
  }

  for (const [name, id] of Object.entries(state.particles)) {
    const waveParticle = world.assertByIdAndComponents(id, [PARTICLE, SPRITE]);
    syncParticleMotion(world, waveParticle, state.elapsed - (radius - 1) * waveSpeed);
    if (innerRadius === state.args.memory.innerRadius || name.startsWith("side") ||
        Number(name.split("-")[1]) > innerRadius) continue;
    const cornerSprite = cornerTemplate[material][
      name.startsWith("inner") || material === "default" ? element : "default"
    ];
    if (waveParticle[SPRITE].id === cornerSprite.id) continue;
    writing(waveParticle)[SPRITE] = spriteRef(cornerSprite);
    rerenderEntity(world, waveParticle);
  }

  if (innerRadius !== state.args.memory.innerRadius) {
    // create AoE
    if (!world.metadata.presentation) for (const iteration of iterations) {
      const aoeSide = entities.createAoe(world, {
        [EXERTABLE]: { castable: entityId },
        [POSITION]: combine(size, entity[POSITION], {
          x: innerRadius * iteration.direction.x,
          y: innerRadius * iteration.direction.y,
        }),
      });
      const aoeCorner = entities.createAoe(world, {
        [EXERTABLE]: { castable: entityId },
        [POSITION]: combine(size, entity[POSITION], {
          x: innerRadius * iteration.direction.x + iteration.normal.x,
          y: innerRadius * iteration.direction.y + iteration.normal.y,
        }),
      });
      registerEntity(world, aoeSide);
      registerEntity(world, aoeCorner);
      writing(state.args.areas).push(
        world.getEntityId(aoeSide),
        world.getEntityId(aoeCorner)
      );

      for (let normal = 1; normal < innerRadius; normal += 1) {
        const aoeDiagonal = entities.createAoe(world, {
          [EXERTABLE]: { castable: entityId },
          [POSITION]: combine(size, entity[POSITION], {
            x:
              (innerRadius - normal) * iteration.direction.x +
              iteration.normal.x * (normal + 1),
            y:
              (innerRadius - normal) * iteration.direction.y +
              iteration.normal.y * (normal + 1),
          }),
        });
        registerEntity(world, aoeDiagonal);
        writing(state.args.areas).push(world.getEntityId(aoeDiagonal));
      }
    }

    writing(state.args);
    state.args.memory = { ...state.args.memory, innerRadius };
    updated = true;
  }

  if (state.args.memory.bounds) {
    const bounds = state.args.memory.bounds;
    for (const id of Object.values(state.particles)) {
      const particle = world.assertByIdAndComponents(id, [PARTICLE, SPRITE]);
      if (
        !bounds[`${particle[PARTICLE].offsetX},${particle[PARTICLE].offsetY}`]
      ) {
        writing(particle)[SPRITE] = spriteRef(none);
        rerenderEntity(world, particle);
      }
    }
    writing(state.args);
    state.args.areas = state.args.areas.filter((id) => {
      const area = world.assertByIdAndComponents(id, [POSITION]);
      const x = signedDistance(entity[POSITION].x, area[POSITION].x, size);
      const y = signedDistance(entity[POSITION].y, area[POSITION].y, size);
      if (bounds[`${x},${y}`]) return true;
      disposeEntity(world, area);
      return false;
    });
  }

  if (
    state.args.memory.dissolve !== false &&
    outerRadius + waveDissolve >= state.args.range &&
    outerRadius < state.args.duration
  ) {
    // slowly dissolve wave after hitting range
    const particles = Object.keys(state.particles);
    const dissolvePercentage =
      (state.elapsed / waveSpeed + 1 + waveDissolve - state.args.range) /
      (state.args.duration - state.args.range + waveDissolve);
    const totalParticles = (state.args.range * 2 - 1) * 4;
    // Remove the same parts even if several disappear in one paint.
    const remain = Math.max(0, Math.ceil(totalParticles * (1 - dissolvePercentage) - 0.00001));
    while (particles.length > remain) {
      const rng = createRng(Math.round(state.started ?? 0) ^ particles.length);
      const [name] = writing(particles).splice(Math.floor(rng() * particles.length), 1);
      disposeEntity(world, world.assertById(state.particles[name]));
      delete writing(state.particles)[name];
      updated = true;
    }
  } else if (outerRadius >= state.args.duration) {
    // clear wave on end
    for (const particleName in state.particles) {
      const particleEntity = world.assertByIdAndComponents(
        state.particles[particleName],
        [PARTICLE]
      );

      disposeEntity(world, particleEntity);
      delete writing(state.particles)[particleName];
    }

    // clear AoE
    for (const aoeId of state.args.areas) {
      const aoeEntity = world.assertById(aoeId);
      disposeEntity(world, aoeEntity);
    }
    writing(state.args);
    state.args.areas = [];

    finished = true;
    return { finished, updated };
  }

  return { finished, updated };
};

const burnTicks = 4;

export const fireBurn: Sequence<BurnSequence, "AFFECTABLE" | "BURNABLE" | "POSITION"> = (world, entity, state) => {
  const isTerrainBurning = entity[BURNABLE]?.burning;
  const isUnitBurning = entity[AFFECTABLE]?.burn > 0;
  const isBurning = isTerrainBurning || isUnitBurning;
  const isEternalFire = entity[BURNABLE]?.eternal;
  const fireTick = world.metadata.gameEntity[REFERENCE].tick;
  const burnGeneration = Math.ceil(state.elapsed / fireTick);
  const worldGeneration = world.metadata.gameEntity[RENDERABLE].generation;
  const worldDelta = world.metadata.gameEntity[REFERENCE].delta;
  const entityId = world.getEntityId(entity);

  let updated = false;
  let finished = !isBurning;
  const generation =
    isUnitBurning || world.metadata.presentation ? burnGeneration : worldGeneration;
  const changed = generation && isBurning && generation !== state.args.generation;
  const isCrackle = changed && !isUnitBurning && random(0, 4) === 0;
  if (!world.metadata.headless) {
    if (isBurning && !state.particles.fire) {
      // create fire particle
      const fireParticle = entities.createParticle(world, {
        [PARTICLE]: {
          offsetX: 0,
          offsetY: 0,
          offsetZ: particleHeight,
          amount: 1,
        },
        [RENDERABLE]: { generation: 1 },
        [SPRITE]: fire,
      });
      writing(state.particles).fire = world.getEntityId(fireParticle);

      updated = true;
    } else if (!isBurning && state.particles.fire) {
      // extinguish fire if not burning anymore
      disposeEntity(world, world.assertById(state.particles.fire));
      delete writing(state.particles).fire;
      updated = true;
    }

    if (changed) {
      // remove previous crackles
      if (state.particles.crackle) {
        const crackleParticle = world.assertByIdAndComponents(
          state.particles.crackle,
          [PARTICLE]
        );
        disposeEntity(world, crackleParticle);
        delete writing(state.particles).crackle;
      }

      const fireParticle = world.assertByIdAndComponents(state.particles.fire, [
        PARTICLE,
      ]);
      const amount = fireParticle[PARTICLE].amount;
      writing(fireParticle[PARTICLE]).amount =
        amount === 2 ? [1, 3][distribution(40, 60)] : 2;
      updated = true;

      // show crackle
      if (isCrackle) {
        const crackleParticle = entities.createParticle(world, {
          [PARTICLE]: {
            offsetX: 0,
            offsetY: -1,
            offsetZ: particleHeight,
            animatedOrigin: { x: 0, y: 0 },
            amount: random(1, 3),
            duration: fireTick,
          },
          [RENDERABLE]: { generation: 1 },
          [SPRITE]: crackle,
        });
        writing(state.particles).crackle = world.getEntityId(crackleParticle);

        updated = true;
      }
    }
  }
  if (world.metadata.presentation) {
    writing(state.args);
    state.args.generation = generation;
    return { finished, updated };
  }

  // create castable and AoE for eternal fire
  const burnFactor =
    entity[FRAGMENT]?.structure && entity[REMAINABLE]?.cell
      ? 5
      : entity[FRAGMENT]?.structure || entity[REMAINABLE]?.cell
      ? 3
      : 1;
  if (
    isEternalFire &&
    isTerrainBurning &&
    !state.args.castable &&
    !state.args.exertable
  ) {
    const spellEntity = entities.createSpell(world, {
      [BELONGABLE]: { faction: entity[BELONGABLE]?.faction ?? "nature" },
      [CASTABLE]: {
        ...getEmptyCastable(world, entity),
        true: 1,
        retrigger: 1,
        burn: 2,
      },
      [ORIENTABLE]: {},
      [POSITION]: copy(entity[POSITION]),
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SPRITE]: none,
    });
    writing(state.args);
    state.args.castable = world.getEntityId(spellEntity);

    const exertableEntity = entities.createAoe(world, {
      [EXERTABLE]: { castable: state.args.castable },
      [POSITION]: copy(entity[POSITION]),
    });
    state.args.exertable = world.getEntityId(exertableEntity);

    updated = true;
  } else if (
    isEternalFire &&
    !isTerrainBurning &&
    state.args.castable &&
    state.args.exertable
  ) {
    finished = true;
  } else if (
    !isEternalFire &&
    isTerrainBurning &&
    burnGeneration > 3 * burnFactor &&
    state.args.generation !== worldGeneration &&
    (random(0, 2 * burnFactor) === 0 || burnGeneration > 6 * burnFactor)
  ) {
    // combust organic material
    writing(entity[BURNABLE]).combusted = true;
    world.addComponentToEntity(entity, BURNABLE_COMBUSTED, true);
    writing(entity[BURNABLE]).burning = false;
    finished = true;
  }

  if (finished && state.args.castable && state.args.exertable) {
    // deactivate eternal fire AoE
    disposeEntity(world, world.assertById(state.args.castable));
    writing(state.args);
    delete state.args.castable;
    disposeEntity(world, world.assertById(state.args.exertable));
    delete state.args.exertable;
  }

  // Gameplay stays on the native reference, including damage and terrain changes.
  if (changed) {
    writing(state.args);
    state.args.generation = generation;

    if (isEternalFire && isTerrainBurning && generation % 3 === 0) {
      meltNearCampfire(world, entity[POSITION]);
    }

    // handle damage
    if (isUnitBurning) {
      const castableEntity = getExertables(world, entity[POSITION])
        .map((exertable) =>
          world.getEntityByIdAndComponents(exertable[EXERTABLE].castable, [
            CASTABLE,
          ])
        )
        .filter(
          (castable) =>
            castable &&
            castable !== world.getEntityById(state.args.castable) &&
            castable[CASTABLE].burn > 0 &&
            world.getEntityById(castable[CASTABLE].caster)?.[BURNABLE]?.eternal
        )[0];
      const castableId = castableEntity && world.getEntityId(castableEntity);

      if (!state.args.igniter) {
        if (castableEntity) {
          // persist igniting castable to stop dotting
          writing(state.args);
          state.args.igniter = castableId;

          // remember reference to last affected
          state.args.lastAffected = castableEntity[CASTABLE].affected[entityId];
        } else if (!state.args.lastAffected) {
          // start burning on proc hits
          writing(state.args);
          state.args.lastAffected = {
            generation: worldGeneration,
            delta: worldDelta,
          };
        }
      } else if (state.args.igniter) {
        const previousCastable = world.getEntityByIdAndComponents(
          state.args.igniter,
          [CASTABLE]
        );
        // remember copy of latest affected values
        const affected = previousCastable?.[CASTABLE].affected[entityId];

        writing(state.args);
        state.args.lastAffected = (state.args.lastAffected || affected) && {
          ...state.args.lastAffected!,
          ...affected,
        };

        // reset on leaving to allow retriggering on re-enter
        if (!castableEntity) {
          // allow eternal fires to proc again
          const fireEntity = world.getEntityByIdAndComponents(
            previousCastable?.[CASTABLE].caster,
            [BURNABLE]
          );
          if (fireEntity?.[BURNABLE]?.eternal) {
            delete writing(entity[AFFECTABLE]?.procs)?.[state.args.igniter];
          }

          writing(state.args);
          delete state.args.igniter;
        }
      }

      // process dot
      if (
        state.args.lastAffected &&
        !state.args.igniter &&
        hasTriggered(world, state.args.lastAffected, burnTicks)
      ) {
        writing(entity[AFFECTABLE]).dot += 1;
        writing(entity[AFFECTABLE]).burn -= 1;
        writing(state.args);
        state.args.lastAffected = {
          generation: worldGeneration,
          delta: 0,
        };
      }
    }

    if (isEternalFire || isUnitBurning || random(0, 3) === 0) {
      play(world, entity, "fire", { delay: random(0, 175) });
    }
    if (isCrackle) {
      play(world, entity, "crackle", { delay: random(0, fireTick), intensity: random(5, 10) });
    }
  }

  return { finished, updated };
};

export const unitFreeze: Sequence<FreezeSequence> = (world, entity, state) => {
  const affectable = entity[AFFECTABLE];
  if (!affectable) return { finished: true, updated: false };

  const freezeTick = world.metadata.gameEntity[REFERENCE].tick;
  const freezeGeneration = Math.floor(state.elapsed / freezeTick);
  const freezeFactor = Math.ceil(
    lerp(state.args.total, 0, freezeGeneration / state.args.total)
  );
  const particleAmount = Math.round(
    lerp(3, 1, freezeGeneration / (state.args.total - 1))
  );

  // reduce freeze counter
  if (!world.metadata.presentation && affectable.freeze > freezeFactor) {
    writing(affectable).freeze = freezeFactor;
  }
  const isFrozen = affectable.freeze > 0;

  let updated = false;
  let finished = !isFrozen;
  if (world.metadata.headless) return { finished, updated: false };

  if (isFrozen && !state.particles.freeze) {
    // create freeze particle
    const freezeParticle = entities.createParticle(world, {
      [PARTICLE]: {
        offsetX: 0,
        offsetY: 0,
        offsetZ: particleHeight,
        amount: particleAmount,
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: freeze,
    });
    writing(state.particles).freeze = world.getEntityId(freezeParticle);

    updated = true;
  } else if (!isFrozen && state.particles.freeze) {
    // remove frozen particle
    disposeEntity(world, world.assertById(state.particles.freeze));
    delete writing(state.particles).freeze;
    updated = true;
  }

  // update particle amount
  if (isFrozen) {
    const freezeParticle = world.assertByIdAndComponents(
      state.particles.freeze,
      [PARTICLE]
    );
    const amount = freezeParticle[PARTICLE].amount;

    if (amount !== particleAmount) {
      writing(freezeParticle[PARTICLE]).amount = particleAmount;
      updated = true;
    }
  }

  return { finished, updated };
};

export const smokeWind: Sequence<SmokeSequence> = (world, entity, state) => {
  const isBurning = entity[BURNABLE]?.burning || (entity[AFFECTABLE]?.burn ?? 0) > 0;
  const isEternalFire = entity[BURNABLE]?.eternal;
  const isExtinguishing = state.args.extinguish > 0;
  const generation = world.metadata.presentation
    ? Math.ceil(state.elapsed / world.metadata.gameEntity[REFERENCE].tick)
    : world.metadata.gameEntity[RENDERABLE].generation;
  if (world.metadata.headless) {
    // Detached smoke needs its shared frame until the final puff can fade.
    writing(state.args);
    if (isBurning || !state.args.generation) state.args.generation = generation;
    const tail = entity[CASTABLE] ? state.args.extinguish + 12 : 0;
    return { updated: false, finished: !isBurning && generation - state.args.generation >= tail };
  }

  let updated = false;
  let finished =
    !isBurning && !isExtinguishing && Object.keys(state.particles).length === 0;

  if (generation !== state.args.generation) {
    writing(state.args);
    state.args.generation = generation;

    // add smoke
    const step = 2 - ((generation + 2) % 2);
    if (
      isExtinguishing ||
      (isBurning &&
        random(
          0,
          Object.keys(state.particles).length + (isEternalFire ? 0 : 4)
        ) <= 1 &&
        !(state.args.simmer && step === 1))
    ) {
      const smokeParticle = entities.createParticle(world, {
        [PARTICLE]: {
          offsetX: 0,
          offsetY: 0,
          offsetZ: fogHeight,
          animatedOrigin: { x: 0, y: 0 },
          amount: random(0, 1) + step,
          duration: step * 350,
        },
        [RENDERABLE]: { generation: (generation % 2) + 2 },
        [SPRITE]: [smokeThick, smokeLight][step - 1],
      });
      writing(state.particles)[`smoke-${generation}`] = world.getEntityId(smokeParticle);
      writing(state.args);
      if (isExtinguishing) state.args.extinguish -= 1;
      updated = true;
    }

    // move or fade smoke
    const wind =
      random(0, 2) === 0 && !state.args.simmer ? random(0, 2) - 1 : 0;
    for (const particleName in state.particles) {
      const smokeParticle = world.assertByIdAndComponents(
        state.particles[particleName],
        [PARTICLE, RENDERABLE]
      );

      const particleStep = (smokeParticle[PARTICLE].duration || 350) / 350;
      if (
        (generation + smokeParticle[RENDERABLE].generation) % particleStep ===
        0
      ) {
        const { offsetX, offsetY } = smokeParticle[PARTICLE];
        writing(smokeParticle[PARTICLE]).animatedOrigin = { x: offsetX, y: offsetY };
        writing(smokeParticle[PARTICLE]).offsetY -= 1;
        writing(smokeParticle[PARTICLE]).offsetX += wind;

        const distance = smokeParticle[PARTICLE].offsetY * -1;
        const amount = smokeParticle[PARTICLE].amount || 1;
        const smokeFade =
          !state.args.simmer && random(0, 2) < distance - amount;
        const simmerFade = state.args.simmer && distance > random(1, 2);

        if (smokeFade || simmerFade) {
          writing(smokeParticle[PARTICLE]).amount = Math.max(
            0,
            amount === 2 ? 0 : amount - random(1, 2)
          );
        }

        // remove depleted smoke
        if (smokeParticle[PARTICLE].amount === 0) {
          disposeEntity(world, smokeParticle);
          delete writing(state.particles)[particleName];
        }

        updated = true;
      }
    }
  }

  return { finished, updated };
};

const lightningTime = 200;

export const lightningFlash: Sequence<FlashSequence, "POSITION"> = (
  world,
  entity,
  state
) => {
  const { blink } = state.args;
  let remaining = state.elapsed - (state.args.duration ?? lightningTime);
  let visible = true;
  // The initial hold is visible, then intervals alternate between off and on.
  for (const interval of blink?.intervals ?? []) {
    if (remaining < 0) break;
    visible = !visible;
    remaining -= interval;
  }
  const finished = remaining > 0;
  let updated = false;
  if (world.metadata.headless) return { finished, updated: false };

  // create lightning
  if (!finished && !state.particles["flash-0"]) {
    updated = true;
    const size = world.metadata.gameEntity[LEVEL].size;
    let currentPosition = copy(entity[POSITION]);
    let currentOffset = { x: 0, y: 0 };
    let currentOrientation = choice(...orientations);
    const targets = [...state.args.targets];
    const particles: [Position, Sprite, Orientation | undefined][] = [
      [currentOffset, lightningSide, undefined],
    ];

    let nextTarget = targets.shift();
    currentPosition = combine(
      size,
      currentPosition,
      orientationPoints[currentOrientation]
    );
    currentOffset = add(currentOffset, orientationPoints[currentOrientation]);

    // calculate lightning path
    while (nextTarget) {
      while (
        nextTarget &&
        (currentPosition.x !== nextTarget.x ||
          currentPosition.y !== nextTarget.y)
      ) {
        const targetOrientations = relativeOrientations(
          world,
          currentPosition,
          nextTarget,
          1
        );

        // let flash go on sides if directly facing target
        if (targetOrientations.length === 1) {
          writing(targetOrientations).push(
            rotateOrientation(targetOrientations[0], 1),
            rotateOrientation(targetOrientations[0], -1)
          );
        }

        // ensure not passing through itself
        const oppositeOrientation = invertOrientation(currentOrientation);
        const nextOrientation = choice(
          ...targetOrientations.filter(
            (orientation) => orientation !== oppositeOrientation
          )
        );
        const delta = orientationPoints[nextOrientation];

        writing(particles).push([
          currentOffset,
          nextOrientation === currentOrientation
            ? lightningSide
            : lightninCorner,
          nextOrientation === currentOrientation
            ? nextOrientation
            : rotateOrientation(
                currentOrientation,
                orientationDelta(currentOrientation, nextOrientation) > 0
                  ? 0
                  : 1
              ),
        ]);

        currentPosition = combine(size, currentPosition, delta);
        currentOffset = add(currentOffset, delta);
        currentOrientation = nextOrientation;
      }

      nextTarget = targets.shift();
    }

    // add final particle
    writing(particles).push([currentOffset, lightningSide, undefined]);

    // create lightning particles
    if (blink) writing(blink).sprites = [];
    for (
      let particleIndex = 0;
      particleIndex < particles.length;
      particleIndex += 1
    ) {
      const [offset, sprite, orientation] = particles[particleIndex];
      const flashSprite = spriteRef(state.args.color ? recolorSprite(sprite, state.args.color) : sprite);
      writing(blink?.sprites)?.push(flashSprite);
      const flashParticle = entities.createFibre(world, {
        [ORIENTABLE]: { facing: orientation },
        [PARTICLE]: {
          offsetX: offset.x,
          offsetY: offset.y,
          offsetZ: particleHeight,
        },
        [RENDERABLE]: { generation: 1 },
        [SPRITE]: flashSprite,
      });
      writing(state.particles)[`flash-${particleIndex}`] =
        world.getEntityId(flashParticle);
    }
  }

  if (blink?.sprites && !finished) {
    const first = world.assertByIdAndComponents(state.particles["flash-0"], [SPRITE]);
    if ((first[SPRITE].id !== none.id) !== visible) {
      blink.sprites.forEach((sprite, index) => {
        const particle = world.assertByIdAndComponents(state.particles[`flash-${index}`], [SPRITE]);
        writing(particle)[SPRITE] = visible ? sprite : spriteRef(none);
        rerenderEntity(world, particle);
      });
      updated = true;
    }
  }
  if (state.args.sound && updated && visible && !finished)
    play(world, entity, "zap", { variant: 2, volume: blink ? 0.25 : 1 });

  if (finished) {
    for (const particleName in state.particles) {
      disposeEntity(world, world.assertById(state.particles[particleName]));
      delete writing(state.particles)[particleName];
    }
  }

  return { finished, updated };
};

// keep door locked until animation is finished
const keyTime = 200;
const unlockTime = 500;

export const doorUnlock: Sequence<UnlockSequence, "POSITION"> = (world, entity, state) => {
  let updated = false;
  // On replicas the opening snapshot retires the keyhole with the lock.
  const finished = !world.metadata.presentation && state.elapsed > unlockTime;
  // create key particle
  if (!world.metadata.headless && !state.particles.key && !state.particles.hole && !finished) {
    const size = world.metadata.gameEntity[LEVEL].size;
    const delta = {
      x: signedDistance(entity[POSITION].x, state.args.origin.x, size),
      y: signedDistance(entity[POSITION].y, state.args.origin.y, size),
    };

    const keyParticle = entities.createParticle(world, {
      [PARTICLE]: {
        offsetX: 0,
        offsetY: 0,
        offsetZ: tooltipHeight,
        animatedOrigin: delta,
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: getItemBaseSprite(state.args.item),
    });
    writing(state.particles).key = world.getEntityId(keyParticle);
    updated = true;
  }

  if (state.particles.key && (finished || state.elapsed > keyTime)) {
    disposeEntity(world, world.assertById(state.particles.key));
    delete writing(state.particles).key;
    play(world, entity, "unlock", { notes: 2, spacing: 80 });

    const holeParticle = entities.createParticle(world, {
      [PARTICLE]: {
        offsetX: 0,
        offsetY: 0,
        offsetZ: tooltipHeight,
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: keyHole,
    });
    writing(state.particles).hole = world.getEntityId(holeParticle);
    updated = true;
  }

  if (finished) {
    openDoor(world, entity);
    play(world, entity, "door");
  }

  return { finished, updated };
};

export const enterPortal: Sequence<PortalSequence, "VIEWABLE"> = (world, portal, state) => {
  if (state.elapsed < portalDuration) return { finished: false, updated: false };

  const { traveler, movable, destination } = state.args;
  if (!world.metadata.warpPlayer) {
    world.removeComponentFromEntity(portal, VIEWABLE, false);
    // End the source label even when the destination worker cannot load.
    const tooltip = requireComponent(portal, TOOLTIP);
    writing(tooltip);
    tooltip.dialogs = [];
    delete tooltip.override;
    tooltip.changed = true;
  }
  const player = world.assertById(traveler);
  world.addComponentToEntity(player, MOVABLE, movable);
  if (world.metadata.warpPlayer && "level" in destination) {
    const spawn = requireComponent(player, SPAWNABLE);
    world.metadata.warpPlayer(traveler, destination.level, destination.classKey ?? spawn.classKey,
      destination.hairColor ?? spawn.hairColor, destination.classKey !== undefined);
  } else if ("saveId" in destination) world.metadata.loadGame(destination.saveId);
  else world.metadata.generateLevel(destination);
  return { finished: true, updated: false };
};

// floor at non-zero value to render full shadow
const MIN_LIGHT_RADIUS = 0.02;
const visionTime = 2000;

export const changeRadius: Sequence<VisionSequence, "LIGHT"> = (
  world,
  entity,
  state
) => {
  const updated = true;
  const circleTime = state.args.fast ? visionTime / 2 : visionTime;
  const finished = state.elapsed > circleTime;

  if (!state.args.previousLight) {
    writing(state.args);
    state.args.previousLight = { ...entity[LIGHT] };
  }

  const ratio = Math.min(state.elapsed / circleTime, 1);
  const targetBrightness = state.args.light?.brightness || MIN_LIGHT_RADIUS;
  const targetVisibility = state.args.light?.visibility || MIN_LIGHT_RADIUS;

  const brightness = lerp(
    state.args.previousLight.brightness || MIN_LIGHT_RADIUS,
    targetBrightness,
    ratio
  );
  if (world.metadata.presentation) {
    const changed = state.args.brightness !== brightness;
    writing(state.args);
    state.args.brightness = brightness;
    return { finished, updated: changed };
  }
  if (
    entity[LIGHT].brightness === targetBrightness &&
    entity[LIGHT].visibility === targetVisibility
  ) {
    return { updated: false, finished: true };
  }

  // reduce circular light radius
  writing(entity[LIGHT]).brightness = brightness;
  writing(entity[LIGHT]).visibility = lerp(
    state.args.previousLight?.visibility || MIN_LIGHT_RADIUS,
    targetVisibility,
    ratio
  );

  if (finished) {
    writing(entity[LIGHT]).brightness = targetBrightness;
    writing(entity[LIGHT]).visibility = targetVisibility;
  }

  return { finished, updated };
};

// how unfortunate
export const tragicDeath: Sequence<PerishSequence, "REVIVABLE" | "TOOLTIP"> = (world, entity, state) => {
  let updated = false;
  const circleTime = state.args.fast ? visionTime / 2 : visionTime;
  const ripTime = circleTime + 500;
  const spawnTime = ripTime + 1500;
  const finished = state.elapsed > spawnTime;

  if (state.elapsed > ripTime && !entity[TOOLTIP].dialogs.length) {
    writing(entity[TOOLTIP]).dialogs = [createDialog("RIP")];
    writing(entity[TOOLTIP]).changed = true;
    writing(entity[TOOLTIP]).override = "visible";
    updated = true;
  }

  if (finished) {
    writing(entity[REVIVABLE]).available = true;
    writing(entity[TOOLTIP]).dialogs = [];
    writing(entity[TOOLTIP]).changed = true;
    writing(entity[TOOLTIP]).override = undefined;
    updated = true;
  }

  return { finished, updated };
};

export const artilleryWarning: Sequence<DisposeSequence, "SPRITE" | "POSITION"> = (world, marker, state) => {
  const progress = state.elapsed / world.metadata.gameEntity[REFERENCE].tick;
  const iceCaster = state.args.iceCaster;
  const impactTick = iceCaster ? 5 : 6;
  if (progress >= impactTick) {
    if (world.metadata.presentation) return { finished: true, updated: true };
    const caster = world.getEntityByIdAndComponents(iceCaster, ["POSITION", "BELONGABLE"]);
    if (caster) {
      const wave = castSpell(world, caster, { ITEM: {
        carrier: iceCaster!, bound: true, amount: 1, spell: "wave", material: "iron", element: "water",
      } }, undefined, { origin: marker.POSITION, silent: true });
      Object.assign(writing(wave.CASTABLE), { magic: 1, freeze: 3, retrigger: 0 });
      const splash = getSequence(world, wave, "spell")!;
      writing(splash.args).range = artilleryImpact.range;
      writing(splash.args).duration = artilleryImpact.duration;
      // Skip the long swell so the wave peaks at the impact.
      play(world, marker, "wave", { intensity: splash.args.duration / 7, offset: 440, volume: 0.8 });
      writing(splash.args.memory).bounds = artilleryImpact.bounds;
    }
    disposeEntity(world, marker, false);
    return { finished: true, updated: true };
  }
  if (world.metadata.headless) return { finished: false, updated: false };
  const step = iceCaster ? glacierWarningStep : getWarningStep(world, world.metadata.gameEntity.REFERENCE.tick / 2);
  const sprite = Math.floor(state.elapsed / step) % 2 ? warnOff : warnOn;
  const falling = progress >= impactTick - 2 && !state.particles.artillery0;
  if (falling) {
    drawArtilleryTrail(world, state.particles, { x: 0, y: 0 }, false, iceCaster ? colors.aqua : colors.red);
    if (iceCaster) play(world, marker, "bolt", { volume: 0.55 });
  }
  const previous = world.metadata.presentation ? state.args.warning : marker[SPRITE];
  const updated = previous?.id !== sprite.id || falling;
  writing(state.args);
  if (world.metadata.presentation) state.args.warning = spriteRef(sprite);
  else if (updated) writing(marker)[SPRITE] = spriteRef(sprite);
  return { finished: false, updated };
};

// keep entities around to keep swimmable animation for collecting particles
const disposeTime = 200;

export const entityDispose: Sequence<DisposeSequence> = (
  world,
  entity,
  state
) => {
  const updated = false;
  const finished = state.elapsed > (state.args.delay ?? disposeTime);

  if (finished) {
    disposeEntity(world, entity, false);
  }

  return { finished, updated };
};

// The local simulation has resolved the path. Draw it relative to the
// caster only until the projectile or summon enters the committed view.
export const projectedLaunch: Sequence<{
  path: Position[]; sprite: SpriteRef; interval: number; facing?: Orientation;
}, "POSITION"> = (world, entity, state) => {
  const { path, interval, sprite, facing } = state.args;
  const index = interval ? Math.floor(state.elapsed / interval) : 0;
  const position = path[index];
  if (!position) return { updated: true, finished: true };
  const origin = getRenderedPosition(entity);
  const size = world.metadata.gameEntity.LEVEL.size;
  const offsetX = signedDistance(origin.x, position.x, size);
  const offsetY = signedDistance(origin.y, position.y, size);
  const previous = world.getEntityById(state.particles.launch);
  if (previous?.PARTICLE) {
    if (previous.PARTICLE.offsetX === offsetX && previous.PARTICLE.offsetY === offsetY)
      return { updated: false, finished: false };
    disposeParticles(world, state);
  }
  const particle = entities.createFibre(world, {
    [ORIENTABLE]: { facing },
    [PARTICLE]: {
      offsetX, offsetY, offsetZ: floatHeight,
      ...(index && { duration: interval, animatedOrigin: {
        x: signedDistance(origin.x, path[index - 1].x, size),
        y: signedDistance(origin.y, path[index - 1].y, size),
      } }),
    },
    [RENDERABLE]: { generation: 1 },
    [SPRITE]: sprite,
  });
  writing(state.particles).launch = world.getEntityId(particle);
  return { updated: true, finished: false };
};

export const discLaunch: Sequence<{
  origins: (Position & { facing?: Orientation })[]; type: "goldDisc" | "ironDisc" | "ilexTulip" | "ironOrbit"; targeted: boolean;
}, "POSITION"> = (world, entity, state) => {
  const { origins, type, targeted } = state.args;
  const size = world.metadata.gameEntity[LEVEL].size;
  const sprite = homingSprite(type, targeted, world.metadata.renderTime);
  let updated = false;
  origins.forEach((origin, i) => {
    const old = world.getEntityById(state.particles[i]);
    if (old?.SPRITE && old.ORIENTABLE) {
      if (old.SPRITE.id !== sprite.id || old.ORIENTABLE.facing !== origin.facing) {
        writing(old).SPRITE = sprite;
        writing(old.ORIENTABLE).facing = origin.facing;
        rerenderEntity(world, old);
        updated = true;
      }
      return;
    }
    const particle = entities.createFibre(world, {
      [ORIENTABLE]: {},
      [PARTICLE]: {
        offsetX: signedDistance(entity.POSITION.x, origin.x, size),
        offsetY: signedDistance(entity.POSITION.y, origin.y, size),
        offsetZ: floatHeight,
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: sprite,
    });
    writing(state.particles)[i] = world.getEntityId(particle);
    updated = true;
  });
  return { updated, finished: false };
};

export const itemCollect: Sequence<CollectSequence & { destination?: Position }, "INVENTORY" | "LOOTABLE" | "POSITION"> = (
  world,
  entity,
  state
) => {
  let updated = false;
  let finished = false;
  const entityId = world.getEntityId(entity);
  const lootId = state.particles.loot;
  const itemId = state.args.itemId;
  const size = world.metadata.gameEntity[LEVEL].size;
  const itemEntity = world.getEntityByIdAndComponents(itemId, [
    RENDERABLE,
    ITEM,
    SPRITE,
  ]);

  // abort if item has been disposed improperly
  if (!itemEntity) {
    if (lootId) {
      const lootParticle = world.assertById(lootId);
      disposeEntity(world, lootParticle);
      delete writing(state.particles).loot;
    }
    return { updated, finished: true };
  }

  // Before confirmation the victim anchors the fibre instead of the new container.
  const destination = state.args.destination;
  const distance = getDistance(destination ?? entity[POSITION], state.args.origin, size);
  const delay = state.args.delay || 0;
  const lootDelay = destination ? lootSpeed * distance : getLootDelay(world, entity, distance);

  // A replica keeps the landed fibre until the host supplies the ground item.
  const landing = world.metadata.presentation && state.args.drop;

  // add item to player's inventory
  if (!landing && state.elapsed >= lootDelay + delay) {
    if (world.metadata.presentation) return { finished: true, updated: true };
    if (lootId) {
      const lootParticle = world.assertById(lootId);
      disposeEntity(world, lootParticle);
      delete writing(state.particles).loot;
    }

    // set disposable if it is a dropped loot
    if (state.args.drop) {
      writing(entity[LOOTABLE]).disposable = true;
      writing(itemEntity[ITEM]).carrier = entityId;
      writing(entity[INVENTORY].items).push(itemId);

      world.addComponentToEntity(entity, SHADOWABLE, groundShadow);
      rerenderEntity(world, entity);
    } else if (!carriesLoot(entity) && !collectedDrop(world, entity, itemEntity.ITEM.carrier)) {
      addToInventory(world, entity, itemEntity, state.args.amount);
    }

    finished = true;
  }

  // create loot particle
  if (!world.metadata.headless && !lootId && state.elapsed >= delay && !finished) {
    // The pickup travels relative to the collector, who may be ahead of the snapshot.
    const anchor = state.args.drop ? entity[POSITION] : getRenderedPosition(entity);
    const delta = {
      x: signedDistance(anchor.x, state.args.origin.x, size),
      y: signedDistance(anchor.y, state.args.origin.y, size),
    };
    const lootParticle = entities.createFibre(world, {
      [ORIENTABLE]: { facing: itemEntity[ORIENTABLE]?.facing },
      [PARTICLE]: {
        offsetX: destination ? signedDistance(entity[POSITION].x, destination.x, size) : 0,
        offsetY: destination ? signedDistance(entity[POSITION].y, destination.y, size) : 0,
        offsetZ: tooltipHeight,
        duration: lootDelay,
        animatedOrigin: delta,
        amount: state.args.amount,
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: getItemBaseSprite(itemEntity[ITEM]),
    });
    writing(state.particles).loot = world.getEntityId(lootParticle);
    // A fresh pickup starts at the item, just as on the native turn.
    // Backdate only a flight already in progress when first painted.
    const motion = world.metadata.presentation && (state.args.drop || !previewSequences.has(state)) &&
      getMotion(lootParticle);
    if (motion) writing(motion).startedAt -= Math.min(lootDelay, state.elapsed - delay);
    updated = true;
  }

  // A shared pickup may be confirmed while the winner is already walking
  // onto the stack. Interpolate from the ground to the moving player, not
  // to the target cell of the player's spring.
  if (world.metadata.presentation && !state.args.drop && entity.PLAYER &&
      (!previewSequences.has(state) || state.started !== undefined) && state.particles.loot) {
    const motion = getMotion(world.assertById(state.particles.loot));
    const walk = getMotion(entity);
    if (motion) {
      const point = walk ? sampleMotion(walk, world.metadata.renderTime) : getRenderedPosition(entity);
      writing(motion).fromX = signedDistance(point.x, state.args.origin.x, size);
      writing(motion).fromY = signedDistance(point.y, state.args.origin.y, size);
    }
  }

  // The host lands on the sequence clock even if the first paint was late.
  if (landing && state.particles.loot && state.elapsed >= delay + lootDelay) {
    const fibre = world.assertByIdAndComponents(state.particles.loot, [PARTICLE]);
    if (!destination && !state.args.landed) {
      writing(state);
      state.args = { ...state.args, landed: true };
      updated = true;
    }
    const motion = getMotion(fibre);
    if (motion && motion.config.duration === lootDelay)
      writing(motion).startedAt = Math.min(motion.startedAt, world.metadata.renderTime - lootDelay);
  }

  return { finished, updated };
};

const consumeSpeed = 500;

const materialFlasks = {
  wood: emptyFlask,
  iron: emptyBottle,
  gold: emptyPotion,
  diamond: missing,
  ruby: missing,
};

export const flaskConsume: Sequence<ConsumeSequence, "STATS"> = (
  world,
  entity,
  state
) => {
  const { consume, material, stat } = state.args;
  const config = consumptionConfigs[consume]?.[material]?.[stat];
  const maxCountable = config && getMaxCounter(config.countable);
  if (!config || !maxCountable || isDead(world, entity)) {
    return { finished: true, updated: false };
  }

  const finished = state.elapsed >= consumeSpeed * 2;
  if (finished && !world.metadata.presentation) {
    writing(entity[STATS])[config.countable] = Math.min(
      entity[STATS][maxCountable],
      entity[STATS][config.countable] + config.amount
    );
    if (entity[PLAYER]) {
      writing(entity[PLAYER].receivedStats)[config.countable] += config.amount;
    }
  }
  if (finished || world.metadata.headless) return { finished, updated: finished };

  // The first native update creates the flask at the drinker's position.
  const elapsed = state.elapsed;
  let updated = false;
  if (!state.particles.consumable) {
    const flask = entities.createParticle(world, {
      [PARTICLE]: {
        offsetX: 0,
        offsetY: -2,
        offsetZ: focusHeight,
        duration: consumeSpeed,
        animatedOrigin: { x: 0, y: 0 },
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: getItemBaseSprite(state.args),
    });
    writing(state.particles).consumable = world.getEntityId(flask);
    updated = true;
  }

  const flask = world.assertById(state.particles.consumable);
  if (!state.particles.countable && elapsed >= consumeSpeed) {
    writing(flask)[SPRITE] = spriteRef(materialFlasks[material]);
    rerenderEntity(world, flask);

    const countable = entities.createParticle(world, {
      [PARTICLE]: {
        offsetX: 0,
        offsetY: 0,
        offsetZ: lootHeight,
        duration: consumeSpeed,
        animatedOrigin: { x: 0, y: -2 },
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: getStatSprite(config.countable),
    });
    writing(state.particles).countable = world.getEntityId(countable);
    updated = true;
  }

  // A late start or a skipped paint can advance either leg of the animation.
  if (world.metadata.presentation) {
    const start = world.metadata.renderTime - elapsed;
    const rise = getMotion(flask);
    if (rise) writing(rise).startedAt = start;
    if (state.particles.countable) {
      const fall = getMotion(world.assertById(state.particles.countable));
      if (fall) writing(fall).startedAt = start + consumeSpeed;
    }
  }
  return { finished, updated };
};

// animate light on tombstone before respawning hero
const soulTime = visionTime / 2;
const arriveTime = 2500;
const soulSpeed = 1 / 70;

export const soulRespawn: Sequence<ReviveSequence, "MOVABLE" | "POSITION" | "SOUL" | "VIEWABLE"> = (world, entity, state) => {
  let updated = false;
  const size = world.metadata.gameEntity[LEVEL].size;
  const origin =
    state.args.origin ||
    world.assertByIdAndComponents(state.args.tombstoneId, [POSITION])[POSITION];

  const delta = {
    x: signedDistance(origin.x, state.args.target.x, size),
    y: signedDistance(origin.y, state.args.target.y, size),
  };

  const spawnDistance = Math.sqrt(delta.x ** 2 + delta.y ** 2);
  const soulDuration = spawnDistance / soulSpeed;
  const moveTime = soulTime + soulDuration;
  const finished = state.elapsed > moveTime + arriveTime;

  const takingOff = state.elapsed > soulTime && state.elapsed < moveTime && !state.args.inFlight;
  if (!world.metadata.presentation && (!state.args.origin || takingOff)) {
    writing(state.args);
    state.args.origin = origin;
    if (takingOff) state.args.inFlight = true;
    const pet = world.getEntities([TAMEABLE, POSITION, SPRITE]).find(
      pet => pet[TAMEABLE].owner === world.getEntityId(entity) && pet[TAMEABLE].ghost
    );
    if (pet && spawnDistance) {
      const offset = petRespawnOffset(size, origin, state.args.target);
      if (takingOff) {
        writing(state.args);
        state.args.pet = pet[SPRITE];
        carryPet(world, pet);
      } else {
        const behind = combine(size, origin, offset);
        if (pet[POSITION].x !== behind.x || pet[POSITION].y !== behind.y) {
          moveEntity(world, pet, behind);
          rerenderEntity(world, pet);
        }
      }
    }
    updated = true;
  }

  if (!world.metadata.headless && state.args.inFlight && !state.particles.soul) {
    const createSoul = (sprite: SpriteRef, { x, y } = { x: 0, y: 0 }) =>
      world.getEntityId(entities.createParticle(world, {
        [PARTICLE]: { offsetX: x, offsetY: y, offsetZ: particleHeight },
        [RENDERABLE]: { generation: 1 },
        [SPRITE]: sprite,
      }));
    writing(state.particles).soul = createSoul(ghost);
    if (state.args.pet)
      writing(state.particles).pet = createSoul(state.args.pet, petRespawnOffset(size, origin, state.args.target));
    updated = true;
  }
  const ratio = soulDuration ? Math.max(
    0,
    Math.min(1, (state.elapsed - soulTime) / soulDuration)
  ) : 1;
  const flightLocation = origin && {
    x: normalize(origin.x + delta.x * ratio, size),
    y: normalize(origin.y + delta.y * ratio, size),
  };
  const roundedLocation = origin && {
    x: normalize(Math.round(flightLocation.x), size),
    y: normalize(Math.round(flightLocation.y), size),
  };

  if (world.metadata.presentation) {
    // Animate the same flight between snapshots without moving the ghost in the grid.
    if (state.args.inFlight) {
      aim(world, entity, roundedLocation);
      if (world.metadata.localPlayerId === world.getEntityId(entity))
        updateCameraMotion(world, false, world.metadata.renderTime, { actor: entity, position: flightLocation });
    }
    return { finished, updated };
  }

  // exit any buildings by marking as flying
  if (state.elapsed > soulTime && !entity[MOVABLE].flying) {
    writing(entity[MOVABLE]).flying = true;
    updated = true;
  }

  if (state.elapsed > soulTime && state.elapsed < moveTime) {
    if (
      roundedLocation.x !== entity[POSITION].x ||
      roundedLocation.y !== entity[POSITION].y
    ) {
      moveEntity(world, entity, roundedLocation);
    }
    writing(entity[VIEWABLE]).fraction = {
      x: signedDistance(roundedLocation.x, flightLocation.x, size),
      y: signedDistance(roundedLocation.y, flightLocation.y, size),
    };
    rerenderEntity(world, entity);
    updated = true;
  }

  if ((state.elapsed > moveTime && entity[VIEWABLE].fraction) || finished) {
    moveEntity(world, entity, state.args.target);
    writing(entity[VIEWABLE]).fraction = undefined;
  }

  // mark soul as ready to be spawned
  if (finished) {
    if (state.args.pet)
      landPets(world, entity, combine(size, state.args.target, petRespawnOffset(size, origin, state.args.target)));
    writing(entity[SOUL]).ready = true;
  }

  return { finished, updated };
};

const lineSprites: Record<NonNullable<Focusable["highlight"]>, Sprite[]> = {
  quest: createText("─┐│┘─└│┌", colors.lime),
  enemy: createText("─┐│┘─└│┌", colors.red),
  tombstone: createText("─┐│┘─└│┌", colors.silver),
};

const focusSpeed = 200;

export const focusCircle: Sequence<FocusSequence, "FOCUSABLE"> = (world, entity, state) => {
  if (world.metadata.headless) return { finished: false, updated: false };
  const finished = false;
  let updated = false;

  // create all 8 surrounding particles
  if (Object.keys(state.particles).length !== 8) {
    for (let i = 0; i < 4; i += 1) {
      const iteration = iterations[i];
      const sideParticle = entities.createParticle(world, {
        [PARTICLE]: {
          offsetX: iteration.direction.x,
          offsetY: iteration.direction.y,
          offsetZ: focusHeight,
          animatedOrigin: { x: 0, y: 0 },
        },
        [RENDERABLE]: { generation: 1 },
        [SPRITE]: none,
      });
      const cornerParticle = entities.createParticle(world, {
        [PARTICLE]: {
          offsetX: iteration.direction.x + iteration.normal.x,
          offsetY: iteration.direction.y + iteration.normal.y,
          offsetZ: focusHeight,
          animatedOrigin: { x: 0, y: 0 },
        },
        [RENDERABLE]: { generation: 1 },
        [SPRITE]: none,
      });
      writing(state.particles)[`line-${i * 2}`] = world.getEntityId(sideParticle);
      writing(state.particles)[`line-${i * 2 + 1}`] = world.getEntityId(cornerParticle);
    }
    updated = true;
  }

  const currentIndex = parseInt(
    Object.keys(Array.from({ length: 8 })).find(
      (lineIndex) =>
        resolveSprite(
          world.assertByIdAndComponents(state.particles[`line-${lineIndex}`], [
            SPRITE,
          ])[SPRITE]
        ).layers.length > 0
    ) || "-1"
  );
  const focusIndex = Math.floor(state.elapsed / focusSpeed) % 4;
  const currentActive = currentIndex !== -1;
  const isActive = !!entity[FOCUSABLE].target && !!entity[FOCUSABLE].highlight;

  // disable all on inactive
  if (currentActive && !isActive) {
    for (let i = 0; i < 8; i += 1) {
      const particle = world.assertByIdAndComponents(
        state.particles[`line-${i}`],
        [SPRITE]
      );
      writing(particle)[SPRITE] = spriteRef(none);
    }

    updated = true;
  } else if (isActive && currentIndex !== focusIndex) {
    // rotate focus by toggling visibility of 8 individual particles
    for (let i = 0; i < 8; i += 1) {
      const particle = world.assertByIdAndComponents(
        state.particles[`line-${i}`],
        [SPRITE]
      );
      const particleIndex = i % 4;
      writing(particle)[SPRITE] = spriteRef(
        particleIndex === focusIndex
          ? lineSprites[
              (entity[FOCUSABLE].highlight as Focusable["highlight"])!
            ][i]
          : none
      );
    }

    updated = true;
  }

  return { finished, updated };
};

const interactTime = 100;
const horizontalTime = 50;
const interactHighlight = 10;

export const popupInteract: Sequence<InteractSequence> = (
  world,
  entity,
  state
) => {
  if (world.metadata.headless) return { finished: !state.args.active, updated: false };
  const heroEntity =
    state.args.owner === undefined
      ? getScriptPlayer(world, entity, [POSITION])
      : world.getEntityByIdAndComponents(state.args.owner, [POSITION]);
  const orientation = state.args.orientation;
  const delta = orientationPoints[orientation];
  const horizontal = orientation === "left" || orientation === "right";
  const interactSpeed = horizontal ? horizontalTime : interactTime;
  const generation = Math.floor(state.elapsed / interactSpeed);
  const shouldHide = !heroEntity || !state.args.active;
  const interactWidth = state.args.text.length + 2;
  const interactButton = createButton(
    state.args.text,
    interactWidth,
    false,
    false,
    generation > interactWidth && normalize(generation, interactHighlight) <= 1,
    "lime"
  );
  const paddingLeft = Math.floor((interactWidth - 1) / 2);
  const paddingRight = Math.ceil((interactWidth - 1) / 2);

  const initial = !state.particles.discovery;
  const finished = shouldHide && !state.args.active;
  let updated = false;

  if (initial) {
    updated = true;

    play(world, entity, "prompt", { notes: 2, spacing: 70 });

    const discoveryParticle = entities.createParticle(world, {
      [PARTICLE]: {
        offsetX:
          delta.x * (horizontal ? 2 + interactWidth : 3) + state.args.offset.x,
        offsetY: delta.y * 3 + state.args.offset.y,
        offsetZ: particleHeight,
        amount: 1,
        animatedOrigin: add(delta, state.args.offset),
        duration: interactSpeed * (horizontal ? interactWidth + 2 : 2),
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: state.args.sprite,
    });
    writing(state.particles).discovery = world.getEntityId(discoveryParticle);

    const innerBarParticle = entities.createFibre(world, {
      [ORIENTABLE]: { facing: orientation },
      [PARTICLE]: {
        offsetX: delta.x + state.args.offset.x,
        offsetY: delta.y + state.args.offset.y,
        offsetZ: interactHeight,
        amount: 1,
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: interactBar,
    });
    writing(state.particles).inner = world.getEntityId(innerBarParticle);
  }

  // render bar extension after one tick
  if (state.args.generation === 0 && generation >= 1) {
    writing(state.args);
    state.args.generation = 1;

    const outerBarParticle = entities.createFibre(world, {
      [ORIENTABLE]: { facing: orientation },
      [PARTICLE]: {
        offsetX: delta.x * 2 + state.args.offset.x,
        offsetY: delta.y * 2 + state.args.offset.y,
        offsetZ: interactHeight,
        amount: 1,
        animatedOrigin: add(delta, state.args.offset),
        duration: interactSpeed,
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: interactBar,
    });
    writing(state.particles).outer = world.getEntityId(outerBarParticle);
    updated = true;
  }

  // render button content and shadows
  if (state.args.generation === 1 && generation >= 2) {
    writing(state.args);
    state.args.generation = 2;
    updated = true;

    const barLeftParticle = entities.createParticle(world, {
      [PARTICLE]: {
        offsetX:
          (orientation === "left"
            ? -interactWidth - 1
            : orientation === "right"
            ? 2
            : -paddingLeft) + state.args.offset.x,
        offsetY: delta.y * 2 + state.args.offset.y,
        offsetZ: dialogHeight,
        amount: 1,
        animatedOrigin: add(
          orientation === "left" ? { x: -2, y: 0 } : add(delta, delta),
          state.args.offset
        ),
        duration:
          interactSpeed *
          (orientation === "left" ? interactWidth : paddingLeft),
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: interactLeft,
    });
    writing(state.particles).left = world.getEntityId(barLeftParticle);

    const barRightParticle = entities.createParticle(world, {
      [PARTICLE]: {
        offsetX:
          (orientation === "right"
            ? interactWidth + 1
            : orientation === "left"
            ? -2
            : paddingRight) + state.args.offset.x,
        offsetY: delta.y * 2 + state.args.offset.y,
        offsetZ: dialogHeight,
        amount: 1,
        animatedOrigin: add(
          orientation === "right" ? { x: 2, y: 0 } : add(delta, delta),
          state.args.offset
        ),
        duration:
          interactSpeed *
          (orientation === "right" ? interactWidth : paddingRight),
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: interactRight,
    });
    writing(state.particles).right = world.getEntityId(barRightParticle);

    for (
      let columnIndex = 0;
      columnIndex < interactButton.length;
      columnIndex += 1
    ) {
      const offset = columnIndex - Math.ceil(interactWidth / 2) + 1;
      const cellParticle = entities.createParticle(world, {
        [PARTICLE]: {
          offsetX:
            (orientation === "left"
              ? columnIndex - interactWidth - 1
              : orientation === "right"
              ? columnIndex + 2
              : offset) + state.args.offset.x,
          offsetY: delta.y * 2 + state.args.offset.y,
          offsetZ: particleHeight,
          amount: 1,
          animatedOrigin: add(
            orientation === "right"
              ? { x: 2, y: 0 }
              : orientation === "left"
              ? { x: -2, y: 0 }
              : add(delta, delta),
            state.args.offset
          ),
          duration:
            interactSpeed *
            (orientation === "left"
              ? interactWidth - columnIndex
              : orientation === "right"
              ? columnIndex + 1
              : Math.abs(offset)),
        },
        [RENDERABLE]: { generation: 1 },
        [SPRITE]: interactButton[columnIndex],
      });
      writing(state.particles)[`cell-${columnIndex}`] = world.getEntityId(cellParticle);
    }
  }

  if (
    state.particles.left &&
    generation >=
      (horizontal
        ? orientation === "left"
          ? interactWidth + 2
          : 3
        : paddingLeft + 2)
  ) {
    updated = true;
    const leftParticle = world.assertById(state.particles.left);
    disposeEntity(world, leftParticle);
    delete writing(state.particles).left;
  }

  if (
    state.particles.right &&
    generation >=
      (horizontal
        ? orientation === "right"
          ? interactWidth + 2
          : 3
        : paddingRight + 2)
  ) {
    updated = true;
    const rightParticle = world.assertById(state.particles.right);
    disposeEntity(world, rightParticle);
    delete writing(state.particles).right;
  }

  // highlight button
  if (state.args.generation !== generation) {
    writing(state.args);
    state.args.generation = generation;
    updated = true;
    for (
      let columnIndex = 0;
      columnIndex < interactButton.length;
      columnIndex += 1
    ) {
      const cellParticle = world.assertByIdAndComponents(
        state.particles[`cell-${columnIndex}`],
        [PARTICLE, SPRITE]
      );
      writing(cellParticle)[SPRITE] = spriteRef(interactButton[columnIndex]);
      rerenderEntity(world, cellParticle);
    }
  }

  return { finished, updated };
};

const discoveryTime = 200;
const discoveryReveal = 50;
const discoveryEnter = 4;
const discoveryLeave = 6;

export const discoveryIdle: Sequence<DiscoverySequence, "POSITION"> = (
  world,
  entity,
  state
) => {
  if (world.metadata.headless) return { finished: state.args.idle.id === none.id, updated: false };
  const heroEntity = getScriptPlayer(world, entity, [POSITION, PLAYER]);

  if (world.metadata.presentation && heroEntity && hasReadSign(world, heroEntity, entity))
    return { finished: true, updated: true };

  const size = world.metadata.gameEntity[LEVEL].size;
  const controlled = state.args.force !== undefined;
  const prompt =
    world.getEntityById(
      heroEntity?.[PLAYER].interface?.prompts?.[world.getEntityId(entity)]
    ) || entity;
  const interactSequence = getSequence(world, prompt, "interact") || getSequence(world, entity, "interact");
  const shouldHide = state.args.force === false;

  const finished = state.args.idle.id === none.id;
  let updated = false;

  if (!state.particles.discovery) {
    const discoveryParticle = entities.createParticle(world, {
      [PARTICLE]: {
        offsetX: 0,
        offsetY: 0,
        offsetZ: idleHeight,
        amount: 1,
        animatedOrigin: { x: 0, y: 0 },
        duration: discoveryTime,
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: discovery,
    });
    writing(state.particles).discovery = world.getEntityId(discoveryParticle);
  }

  // delay revealing from hidden to allow rotating text
  if (state.args.hidden && !shouldHide) {
    writing(state.args);
    state.args.timestamp = state.elapsed + discoveryReveal;
  }
  writing(state.args);
  state.args.hidden = shouldHide;

  // pause while timestamp is active
  if (state.args.timestamp && state.elapsed < state.args.timestamp) {
    return { finished, updated };
  }

  const discoveryParticle = world.assertByIdAndComponents(
    state.particles.discovery,
    [PARTICLE, SPRITE]
  );

  const isUp = discoveryParticle[PARTICLE].offsetY === -1;
  const distance =
    heroEntity && !isDead(world, heroEntity)
      ? getDistance(entity[POSITION], heroEntity[POSITION], size)
      : Infinity;
  const isAdjacent =
    controlled || interactSequence
      ? !shouldHide
      : heroEntity &&
        !isDead(world, heroEntity) &&
        distance < (isUp ? discoveryLeave : discoveryEnter) &&
        !(
          isInside(world, heroEntity) && !onSameLayer(world, heroEntity, entity)
        );

  // move up when close
  const active = (controlled ? !shouldHide : isAdjacent) && !isUp;
  if (active) {
    writing(state.args);
    state.args.timestamp = state.elapsed + discoveryTime;
    writing(discoveryParticle[PARTICLE]).offsetY = -1;
    rerenderEntity(world, discoveryParticle);
    updated = true;
  }

  // move down when distant
  const inactive = (controlled ? shouldHide : !isAdjacent) && isUp;
  if (inactive) {
    writing(discoveryParticle[PARTICLE]).offsetY = 0;
    rerenderEntity(world, discoveryParticle);
    updated = true;
  }

  const visibleSprite = !!interactSequence
    ? none
    : isAdjacent && state.elapsed >= state.args.timestamp
    ? entity.POPUP?.questId ? popupIdles.quest : state.args.idle
    : discovery;

  // hide or reveal
  if (visibleSprite.id !== discoveryParticle[SPRITE].id) {
    writing(discoveryParticle)[SPRITE] = spriteRef(visibleSprite);
    rerenderEntity(world, discoveryParticle);
    updated = true;
  }

  return { finished, updated };
};

const charDelay = 33;
export const tooltipDelay = 500;
const bubbleSprites = {
  up: bubbleUp,
  right: bubbleRight,
  down: bubbleDown,
  left: bubbleLeft,
};
const shoutSprites = {
  up: shoutUp,
  right: shoutRight,
  down: shoutDown,
  left: shoutLeft,
};

// Each replica sees a different subset of the host's proximity labels.
const nextTooltip = new WeakMap<TypedEntity, number>();

export const dialogText: Sequence<DialogSequence, "POSITION" | "SPRITE" | "TOOLTIP"> = (world, entity, state) => {
  const heroEntity = getScriptPlayer(world, entity, [POSITION]);

  let updated = false;

  // display if located in any adjacent cell
  const size = world.metadata.gameEntity[LEVEL].size;
  const position = world.metadata.presentation ? getRenderedPosition(entity) : entity[POSITION];
  const viewer = heroEntity && (world.metadata.presentation ? getRenderedPosition(heroEntity) : heroEntity[POSITION]);
  const delta = heroEntity && viewer &&
    !isDead(world, heroEntity) && {
      x: signedDistance(viewer.x, position.x, size),
      y: signedDistance(viewer.y, position.y, size),
    };
  const isAdjacent =
    !!delta && Math.abs(delta.x) <= 1 && Math.abs(delta.y) <= 1;
  const changed = !previewSequences.has(state) && entity[TOOLTIP].changed;
  const totalLength = state.args.text.length;
  const dead = isDead(world, entity) && !entity[TAMEABLE]?.ghost;
  const expired =
    dead ||
    (!state.args.isIdle &&
      (entity[PLAYER] && state.args.overridden
        ? state.elapsed >= 3000
        : !state.args.overridden &&
          state.elapsed / charDelay > totalLength * 1.3 + 20));
  const label = world.metadata.presentation && !state.args.overridden && !state.args.isIdle && !state.args.isDialog;
  const isCloseBy =
    isAdjacent &&
    (!label || !heroEntity || getInteraction(world, heroEntity).active !== world.getEntityId(entity)) &&
    (!world.metadata.presentation || heroEntity !== entity) &&
    !!heroEntity &&
    !isDead(world, heroEntity) &&
    !isInPopup(world, heroEntity) &&
    !entity[TOOLTIP].override &&
    !dead &&
    !isEmpty(world, entity) &&
    !isUnlocked(world, entity);
  const active =
    !expired &&
    !changed &&
    (state.args.overridden ||
      (state.args.isIdle &&
        (!isAdjacent ||
          (entity[TOOLTIP].dialogs.length === 0 &&
            !resolveSprite(entity[SPRITE]).name))) ||
      isCloseBy);

  const orientation =
    (!state.args.isIdle &&
      active &&
      delta &&
      (delta.y > 0 ? "down" : delta.y < 0 && "up")) ||
    state.args.orientation ||
    (state.args.isDialog || state.args.isIdle ? "up" : "down");
  const heroOrientation = viewer && relativeOrientations(world, viewer, position)[0];
  const bubbleOrientation =
    heroOrientation === orientation
      ? heroOrientation
      : heroOrientation ===
        orientations[(orientations.indexOf(orientation) + 3) % 4]
      ? orientation
      : orientations[(orientations.indexOf(orientation) + 1) % 4];

  if (state.args.orientation !== orientation) {
    // prevent idle text from reorienting
    updated = !state.args.isIdle;
    writing(state.args);
    state.args.orientation = orientation;
  }

  // create char particles
  const leftOffset = Math.floor((totalLength - 1) / 2);
  const hasChars = !!state.particles.bubble;
  // A nearby player can keep the same tooltip alive for several visits.
  // Count the reading time from this viewer's approach.
  const proximity = world.metadata.presentation && !state.args.overridden && !state.args.isIdle;
  if (proximity && !active && !hasChars) {
    writing(state);
    if (!isCloseBy) state.elapsed = 0;
    writing(state.args);
    state.args.active = false;
    return { finished: false, updated };
  }
  if (!world.metadata.headless && !hasChars && !expired) {
    if (label) {
      const turn = displayTurn(world);
      if (turn < (nextTooltip.get(entity) ?? -Infinity)) {
        writing(state);
        state.elapsed = 0;
        return { finished: false, updated };
      }
      nextTooltip.set(entity, turn + tooltipCooldown(entity[TOOLTIP].persistent));
    }
    for (let i = 0; i < totalLength; i += 1) {
      const origin = add(orientationPoints[state.args.orientation], {
        x: -leftOffset,
        y: 0,
      });
      const charPosition = add(origin, { x: i, y: 0 });
      const particleName = `char-${i}`;

      const charParticle = entities.createParticle(world, {
        [PARTICLE]: {
          offsetX: charPosition.x,
          offsetY: charPosition.y,
          offsetZ: state.args.isDialog
            ? dialogHeight
            : state.args.isIdle
            ? idleHeight
            : tooltipHeight,
        },
        [RENDERABLE]: { generation: 1 },
        [SPRITE]: none,
      });
      writing(state.particles)[particleName] = world.getEntityId(charParticle);
    }

    // create bubble
    const bubbleParticle = entities.createParticle(world, {
      [PARTICLE]: {
        offsetX: 0,
        offsetY: 0,
        offsetZ: state.args.isDialog
          ? dialogHeight
          : state.args.isIdle
          ? idleHeight
          : tooltipHeight,
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: none,
    });
    writing(state.particles).bubble = world.getEntityId(bubbleParticle);
  }

  const currentLength = state.args.visibleLength ?? 0;

  // update timestamp on active change
  if (active !== state.args.active) {
    const isDelayed =
      !active &&
      entity[TOOLTIP].persistent &&
      !isDead(world, entity) &&
      !state.args.isIdle &&
      !state.args.isDialog;
    writing(state.args);
    state.args.timestamp = isDelayed
      ? state.elapsed + tooltipDelay
      : state.elapsed;
    state.args.active = active;
    state.args.lengthOffset = isDelayed ? totalLength : currentLength;
  }

  const charCount = Math.max(
    Math.floor((state.elapsed - state.args.timestamp) / charDelay),
    0
  );
  const targetLength = active
    ? Math.min(state.args.lengthOffset + charCount, totalLength)
    : Math.max(Math.min(totalLength, state.args.lengthOffset) - charCount, 0);

  writing(state.args);
  state.args.visibleLength = targetLength;
  let finished = false;
  if (currentLength !== targetLength) {
    updated = true;
  }

  // reveal characters and flip if needed
  if (state.particles.bubble && (updated || !hasChars)) {
    const origin = add(orientationPoints[state.args.orientation], {
      x: -Math.floor((totalLength - 1) / 2),
      y: 0,
    });

    for (let i = 0; i < totalLength; i += 1) {
      const charSprite = i < targetLength ? state.args.text[i] : none;
      const charPosition = add(origin, { x: i, y: 0 });
      const particleName = `char-${i}`;

      const charParticle = world.assertByIdAndComponents(
        state.particles[particleName],
        [PARTICLE, SPRITE]
      );
      writing(charParticle[PARTICLE]).offsetX = charPosition.x;
      writing(charParticle[PARTICLE]).offsetY = charPosition.y;
      writing(charParticle)[SPRITE] = spriteRef(charSprite);
    }
  }

  // reorient bubble
  const bubbleParticle = world.getEntityByIdAndComponents(
    state.particles.bubble,
    [PARTICLE, SPRITE]
  );
  const bubbleSprite =
    bubbleOrientation &&
    currentLength >
      Math.floor((totalLength - 1) / 2) +
        (orientation === bubbleOrientation ? -1 : 1) *
          (orientation === "up" ? 1 : -1)
      ? (state.args.isEnemy ? shoutSprites : bubbleSprites)[bubbleOrientation]
      : none;
  if (
    state.args.isDialog &&
    bubbleSprite &&
    bubbleParticle &&
    bubbleSprite.id !== bubbleParticle[SPRITE].id
  ) {
    writing(bubbleParticle)[SPRITE] = spriteRef(bubbleSprite);
    const bubbleOffset =
      orientationPoints[
        orientations[
          (orientations.indexOf(orientation) +
            (orientation === bubbleOrientation ? 3 : 1)) %
            4
        ]
      ];
    writing(bubbleParticle[PARTICLE]).offsetX = bubbleOffset.x;
    writing(bubbleParticle[PARTICLE]).offsetY = bubbleOffset.y;
    updated = true;
  }

  // reorient line
  const tooltipCorner = world.getEntityByIdAndComponents(
    state.particles["tooltip-corner"],
    [ORIENTABLE, PARTICLE, SPRITE]
  );
  const tooltipOrientation = tooltipCorner?.[ORIENTABLE].facing;
  if (
    targetLength > 0 &&
    !world.metadata.headless &&
    !state.args.isDialog &&
    !state.args.isIdle &&
    totalLength >= 3 &&
    tooltipOrientation !== orientation
  ) {
    const isAlly = isTribe(world, entity);

    // create tooltip line
    if (!tooltipCorner) {
      const cornerParticle = entities.createFibre(world, {
        [ORIENTABLE]: { facing: orientation },
        [PARTICLE]: {
          offsetX: -leftOffset,
          offsetY: 0,
          offsetZ: tooltipHeight,
        },
        [RENDERABLE]: { generation: 0 },
        [SPRITE]: state.args.isEnemy
          ? enemyLine
          : isAlly
          ? allyLine
          : tooltipLine,
      });
      writing(state.particles)["tooltip-corner"] = world.getEntityId(cornerParticle);
      for (let tooltipIndex = 1; tooltipIndex < leftOffset; tooltipIndex += 1) {
        const tooltipParticle = entities.createParticle(world, {
          [PARTICLE]: {
            offsetX: -tooltipIndex,
            offsetY: 0,
            offsetZ: tooltipHeight,
          },
          [RENDERABLE]: { generation: 0 },
          [SPRITE]: state.args.isEnemy
            ? enemyLine
            : isAlly
            ? allyLine
            : tooltipLine,
        });
        writing(state.particles)[`tooltip-line-${tooltipIndex}`] =
          world.getEntityId(tooltipParticle);
      }
    } else {
      writing(tooltipCorner[ORIENTABLE]).facing = orientation;
      rerenderEntity(world, tooltipCorner);
    }
    updated = true;
  }

  // remove particles if player is not in adjacent position anymore and text is fully hidden,
  // or auto advance dialog
  if (
    !active &&
    targetLength === 0 &&
    (world.metadata.headless || Object.keys(state.particles).length > 0) &&
    !state.particles.idle
  ) {
    if (!world.metadata.headless) {
      disposeParticles(world, state);
      updated = true;
    }

    if (!world.metadata.presentation) writing(entity[TOOLTIP]).changed = undefined;

    const nextDialog = Math.max(0, entity[TOOLTIP].nextDialog) + 1;
    if (expired && entity[TOOLTIP].dialogs.length > nextDialog) {
      if (!world.metadata.presentation) writing(entity[TOOLTIP]).nextDialog = nextDialog;
      finished = true;
    } else if (!world.metadata.headless && entity[TOOLTIP].idle) {
      // add idle particle
      const idleParticle = entities.createParticle(world, {
        [PARTICLE]: {
          offsetX: 0,
          offsetY: -1,
          offsetZ: idleHeight,
        },
        [RENDERABLE]: { generation: 1 },
        [SPRITE]: entity[TOOLTIP].idle,
      });
      writing(state.particles).idle = world.getEntityId(idleParticle);
      updated = true;
    }
  }

  if (
    targetLength === 0 &&
    ((!expired && !active) ||
      (expired && (!isCloseBy || entity[TOOLTIP].changed)))
  ) {
    if (!isCloseBy && !world.metadata.presentation) {
      writing(entity[TOOLTIP]).nextDialog = 0;
    }

    if (state.particles.idle) {
      disposeEntity(world, world.assertById(state.particles.idle));
      delete writing(state.particles).idle;
    }

    finished = true;
  }

  if (
    finished &&
    entity[PLAYER] &&
    state.args.overridden &&
    !world.metadata.presentation
  ) {
    writing(entity[TOOLTIP]).dialogs = [];
    writing(entity[TOOLTIP]).override = undefined;
    writing(entity[TOOLTIP]).enemy = false;
  }
  return { finished: finished && !proximity, updated };
};

const pointerX = 5;
const pointerY = 3;
const pointerDistance = 3.9;

export const pointerArrow: Sequence<PointerSequence, "POSITION"> = (
  world,
  entity,
  state
) => {
  if (world.metadata.headless) return { finished: false, updated: false };
  let updated = false;
  let finished = false;

  const highlightEntity = getPlayerFocus(world, entity);
  const targetId = highlightEntity?.[FOCUSABLE].target;
  const highlight = highlightEntity?.[FOCUSABLE].highlight;
  const targetEntity = world.getEntityByIdAndComponents(targetId, [POSITION]);

  if (!state.args.lastOrientation && (!highlightEntity || !targetEntity)) {
    return { updated, finished };
  }

  // create pointer particle
  if (!state.particles.pointer && highlight) {
    const pointerParticle = entities.createFibre(world, {
      [ORIENTABLE]: {},
      [PARTICLE]: {
        offsetX: 0,
        offsetY: 0,
        offsetZ: tooltipHeight,
        animatedOrigin: { x: 0, y: 0 },
        duration: 400,
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: focusPointers[highlight],
    });
    writing(state.particles).pointer = world.getEntityId(pointerParticle);
    updated = true;
  }

  const pointerParticle = world.assertByIdAndComponents(
    state.particles.pointer,
    [ORIENTABLE, PARTICLE]
  );

  // update pointer highlight
  if (highlight && pointerParticle[SPRITE]?.id !== focusPointers[highlight].id) {
    writing(pointerParticle)[SPRITE] = spriteRef(focusPointers[highlight]);
    updated = true;
  }

  const size = world.metadata.gameEntity[LEVEL].size;
  const shouldDisplay =
    targetEntity &&
    !(
      Math.abs(
        signedDistance(entity[POSITION].x, targetEntity[POSITION].x, size)
      ) <=
        pointerX + 1 &&
      Math.abs(
        signedDistance(entity[POSITION].y, targetEntity[POSITION].y, size)
      ) <=
        pointerY + 1
    ) &&
    getDistance(entity[POSITION], targetEntity[POSITION], size) >
      pointerDistance;
  const targetChanged = state.args.target !== targetId;
  if (
    state.args.lastOrientation &&
    (!highlightEntity || !targetEntity || targetChanged || !shouldDisplay)
  ) {
    writing(pointerParticle[ORIENTABLE]).facing = undefined;
    writing(pointerParticle[PARTICLE]).offsetX = 0;
    writing(pointerParticle[PARTICLE]).offsetY = 0;
    if (targetChanged) {
      disposeEntity(world, pointerParticle);
      delete writing(state.particles).pointer;
      writing(state.args);
      state.args.target = undefined;
    }
    writing(state.args);
    state.args.lastOrientation = undefined;
    updated = true;
  } else if (highlightEntity && targetEntity && shouldDisplay) {
    // invert orientation as needle from highlight is pointing to hero
    const orientation = highlightEntity[ORIENTABLE]?.facing;
    const invertedOrientation = orientation && invertOrientation(orientation);
    if (
      invertedOrientation &&
      state.args.lastOrientation !== invertedOrientation
    ) {
      const delta = orientationPoints[invertedOrientation];
      writing(pointerParticle[PARTICLE]).offsetX = delta.x * pointerX;
      writing(pointerParticle[PARTICLE]).offsetY = delta.y * pointerY;
      writing(pointerParticle[ORIENTABLE]).facing = invertedOrientation;
      writing(state.args);
      state.args.lastOrientation = invertedOrientation;
      state.args.target = targetId;
      updated = true;
    }
  }

  return { finished, updated };
};

const vortexTime = 150;
const vortexResolution = 6;
const vortexChars = "/-:·\u0106\u0108÷>±\u011f";
const vortexColors = ["red", "lime", "yellow"] as const;

export const vortexDots: Sequence<VortexSequence, "POSITION"> = (world, entity, state) => {
  if (world.metadata.headless) return { finished: false, updated: false };
  const generation = Math.floor(state.elapsed / vortexTime);
  const size = world.metadata.gameEntity[LEVEL].size;
  const heroEntity = getScriptPlayer(world, entity, [POSITION]);
  const particleCount = Object.keys(state.particles).length;

  let updated = false;
  let finished = false;

  // hide when hero dead
  const distance = heroEntity
    ? getDistance(heroEntity[POSITION], entity[POSITION], size)
    : Infinity;
  const isVisible = !!heroEntity && !isDead(world, heroEntity);

  // create particles
  if (particleCount === 0 && isVisible) {
    for (let i = 0; i < vortexResolution; i += 1) {
      const vortexParticle = entities.createParticle(world, {
        [PARTICLE]: {
          offsetX: 0,
          offsetY: 0,
          offsetZ: effectHeight,
        },
        [RENDERABLE]: { generation: 1 },
        [SPRITE]: none,
      });
      writing(state.particles)[`vortex-${i}`] = world.getEntityId(vortexParticle);
    }

    const backdropParticle = entities.createParticle(world, {
      [PARTICLE]: {
        offsetX: 0,
        offsetY: 0,
        offsetZ: immersibleHeight,
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: portalBackdrop,
    });
    writing(state.particles).backdrop = world.getEntityId(backdropParticle);

    updated = true;
  }

  // update faster when moving closer
  if (
    isVisible &&
    generation > state.args.generation &&
    generation % Math.max(1, Math.round(distance)) === 0
  ) {
    if (distance === 0) {
      const backdropParticle = world.assertByIdAndComponents(
        state.particles.backdrop,
        [PARTICLE]
      );
      writing(backdropParticle)[SPRITE] = spriteRef(portalEntered);
    }

    const shuffledColors = shuffle([...vortexColors]);
    for (const particleName in state.particles) {
      if (!particleName.startsWith("vortex-")) continue;

      const vortexParticle = world.assertByIdAndComponents(
        state.particles[particleName],
        [PARTICLE]
      );
      writing(vortexParticle)[SPRITE] = spriteRef(
        customSprite({
          name: "",
          layers: [
            {
              color:
                colors[
                  shuffledColors[
                    parseInt(particleName.split("-")[1]) % shuffledColors.length
                  ]
                ],
              char: choice(...vortexChars),
            },
          ],
        })
      );
    }

    writing(state.args);
    state.args.generation = generation;
    updated = true;
  }

  return { finished, updated };
};

const fountainTicks = 3;
const fountainSteps = 5;

const updateFountain = (world: World, entity: TypedEntity<"POSITION">, state: SequenceState<FountainSequence>, generation: number) => {
  const size = world.metadata.gameEntity[LEVEL].size;
  const bathers = [-1, 0, 1].flatMap(x => [-1, 0, 1].flatMap(y =>
    getCellEntities(world, combine(size, entity[POSITION], { x, y }))
      .filter(unit => (unit[PLAYER] || unit[TAMEABLE]) && unit[STATS] && !isDead(world, unit))
  ));
  if (bathers.length && !state.args.entered) {
    writing(state.args);
    state.args.entered = generation;
  } else if (!bathers.length && state.args.entered) {
    writing(state.args);
    state.args.entered = undefined;
  }

  // A healing drop lands four world ticks after it leaves the fountain.
  writing(state.args);
  const drops = state.args.healingDrops ||= [];
  if (drops.length && drops[0] <= generation) {
    writing(drops).shift();
    if (state.args.entered && generation >= (state.args.healed || 0) + fountainTicks) {
      for (const bather of bathers) {
        const stats = requireComponent(bather, STATS);
        if (stats.hp >= stats.maxHp) continue;
        const { hp, healing } = calculateHealing(stats, Math.floor(stats.maxHp / fountainSteps));
        writing(stats);
        stats.hp = hp;
        if (bather[PLAYER]) writing(bather[PLAYER].receivedStats).hp += healing;
        else showStatGain(world, bather, "hp", healing);
        rerenderEntity(world, bather);
      }
      writing(state.args);
      state.args.healed = generation;
    }
  }

  for (const bather of bathers) {
    if (bather[AFFECTABLE]?.burn) extinguishEntity(world, bather);
  }
  const emitHealing = bathers.some(bather => {
    const { hp, maxHp } = requireComponent(bather, STATS);
    return hp < maxHp;
  });
  if (emitHealing) writing(drops).push(generation + 4);

  if (emitHealing && (generation - state.args.entered!) % fountainTicks === 0) {
    play(world, entity, "fountain", { notes: 2 });
  }
  return emitHealing;
};

export const fountainSplash: Sequence<FountainSequence, "POSITION"> = (
  world,
  entity,
  state
) => {
  const clock = world.metadata.gameEntity[REFERENCE];
  writing(state.args);
  state.args.offset ??= normalize(clock.delta - state.elapsed, clock.tick);
  const elapsed = state.elapsed + state.args.offset;
  const turnNumber = 1 + Math.floor(elapsed / clock.tick);
  const generation = world.metadata.presentation ? turnNumber : world.metadata.gameEntity[RENDERABLE].generation;
  const phase = elapsed % clock.tick;
  let updated = false;
  const finished = false;

  if (!world.metadata.headless && !state.particles.fountain) {
    const fountainParticle = entities.createParticle(world, {
      [PARTICLE]: {
        offsetX: 0,
        offsetY: 0,
        offsetZ: floatHeight,
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: fountain,
    });
    writing(state.particles).fountain = world.getEntityId(fountainParticle);
    updated = true;
  }

  if (generation > state.args.generation) {
    if (!world.metadata.presentation) {
      const healing = updateFountain(world, entity, state, generation);
      if (healing !== ((state.args.healingTurn ?? 0) > 0)) {
        writing(state.args);
        state.args.healingTurn = healing ? turnNumber : -turnNumber;
        noteEffect(world, "presentation", world.getEntityId(entity), entity[POSITION]);
      }
    }
    const change = state.args.healingTurn ?? 0;
    const emitHealing = change > 0;
    if (world.metadata.headless) {
      writing(state.args);
      state.args.generation = generation;
      return { finished, updated: false };
    }

    // A drop takes four turns. Rebuild just the visible arcs on a late
    // view without replaying the healing or extinguishing logic above.
    const first = world.metadata.presentation ? Math.max(state.args.generation + 1, generation - 3) : generation;
    for (let turn = first; turn <= generation; turn++) {
      for (const particleName in state.particles) {
        if (particleName === "fountain") continue;

        const waterParticle = world.assertByIdAndComponents(
          state.particles[particleName],
          [PARTICLE]
        );

        const { offsetX, offsetY } = waterParticle[PARTICLE];
        if (offsetX === 0) {
          if (waterParticle[PARTICLE].offsetY > -2) {
            writing(waterParticle[PARTICLE]).offsetY -= 1;
          } else {
            writing(waterParticle[PARTICLE]).offsetX = particleName.endsWith("-left")
              ? -1
              : 1;
            writing(waterParticle[PARTICLE]).amount = (turn % 3) + 1;
          }
        } else if (waterParticle[PARTICLE].offsetY >= -1) {
          disposeEntity(world, waterParticle);
          delete writing(state.particles)[particleName];
          continue;
        } else {
          writing(waterParticle[PARTICLE]).offsetY += 1;
        }
        if (world.metadata.presentation && turn === generation)
          setParticleMotion(waterParticle, offsetX, offsetY, world.metadata.renderTime - phase, 350);
      }

      for (const orientation of ["left", "right"]) {
        const dropParticle = entities.createParticle(world, {
          [PARTICLE]: {
            offsetX: 0,
            offsetY: -1,
            offsetZ: immersibleHeight,
            duration: 350,
            animatedOrigin: { x: 0, y: 0 },
          },
          [RENDERABLE]: { generation: 1 },
          [SPRITE]: (world.metadata.presentation && turn < Math.abs(change) ? !emitHealing : emitHealing)
            ? fountainHeal : fountainDrop,
        });
        writing(state.particles)[`drop-${turn}-${orientation}`] =
          world.getEntityId(dropParticle);
        if (world.metadata.presentation && turn === generation)
          syncParticleMotion(world, dropParticle, phase);
      }
    }

    // show active fountain while emitting
    const fountainParticle = world.assertByIdAndComponents(
      state.particles.fountain,
      [SPRITE]
    );
    if (emitHealing && fountainParticle[SPRITE].id !== fountainHealing.id) {
      writing(fountainParticle)[SPRITE] = spriteRef(fountainHealing);
    } else if (!emitHealing && fountainParticle[SPRITE].id !== fountain.id) {
      writing(fountainParticle)[SPRITE] = spriteRef(fountain);
    }

    writing(state.args);
    state.args.generation = generation;
    updated = true;
  } else if (world.metadata.presentation && phase < 350) {
    // The common spring clock stops on a stalled connection. Keep the
    // remaining fraction of this arc tied to the fountain clock.
    for (const id of Object.values(state.particles)) {
      const motion = getMotion(world.assertById(id));
      if (motion) writing(motion).startedAt = world.metadata.renderTime - phase;
    }
  }

  return { finished, updated };
};

const branchTime = 100;

export const oakBranch: Sequence<BranchSequence, "ORIENTABLE"> = (world, entity, state) => {
  const heroEntity = getScriptPlayer(world, entity, [POSITION]);
  const oakEntity = getStructure(world, entity);

  if (!oakEntity) return { finished: true, updated: false };

  const generation = Math.floor(state.elapsed / branchTime);
  const limbCount = state.args.limbs.length;
  const size = world.metadata.gameEntity[LEVEL].size;
  const finished = !!state.args.shrink && limbCount === 0;
  let updated = false;

  if (
    (state.args.grow || !state.args.shrink) &&
    (!heroEntity ||
      (oakEntity[STATS]?.hp || 0) < Math.max(state.args.threshold, 1))
  ) {
    writing(state.args);
    state.args.grow = false;
    state.args.shrink = generation;
  }

  if (state.args.grow && heroEntity && generation > limbCount) {
    updated = true;

    const bossUnit = generateNpcData("oakBoss");
    const lastLimb =
      world.getEntityByIdAndComponents(state.args.limbs[limbCount - 1], [
        POSITION,
        ORIENTABLE,
      ]) || entity;

    const path = findPath(
      world.metadata.gameEntity[LEVEL].walkable,
      requireComponent(lastLimb, POSITION),
      heroEntity[POSITION]
    );
    const growth = Math.min(generation - limbCount, path.length);

    if (growth === 0) {
      writing(state.args);
      state.args.grow = false;

      if (
        getDistance(
          requireComponent(lastLimb, POSITION),
          heroEntity[POSITION],
          size,
          1,
          false
        ) === 1
      ) {
        // update split
        const splitOrientation = relativeOrientations(
          world,
          requireComponent(lastLimb, POSITION),
          heroEntity[POSITION],
          1
        )[0];
        if (state.args.limbs.length > 0) {
          writing(lastLimb)[SPRITE] = spriteRef(
            splitOrientation === lastLimb[ORIENTABLE].facing
              ? oakBranchSplit
              : oakBranchSide
          );
          rerenderEntity(world, lastLimb);
        }

        // create loop around hero
        for (const iteration of iterations) {
          const sidePosition = combine(
            size,
            heroEntity[POSITION],
            iteration.direction
          );
          const sideEntity = entities.createLimb(world, {
            [ACTIONABLE]: {
              spellTriggered: false,
              skillTriggered: false,
              interactTriggered: false,
              toolEquipped: false,
            },
            [BUMPABLE]: { generation: 0 },
            [COLLIDABLE]: {},
            [DROPPABLE]: { decayed: false, evaporate: bossUnit.evaporate },
            [FOG]: { visibility: "hidden", type: "object" },
            [FRAGMENT]: { structure: world.getEntityId(oakEntity) },
            [LAYER]: {},
            [MOVABLE]: {
              orientations: [],
              reference: world.getEntityId(world.metadata.gameEntity),
              lastInteraction: 0,
              flying: false,
              swimming: false,
            },
            [ORIENTABLE]: {
              facing: iteration.orientation,
            },
            [POSITION]: sidePosition,
            [REMAINABLE]: {},
            [RENDERABLE]: { generation: 0 },
            [SEQUENCABLE]: { states: {} },
            [SHOOTABLE]: { shots: 0 },
            [SPRITE]: oakLoopSide,
          });
          writing(state.args.limbs).push(world.getEntityId(sideEntity));

          const cornerPosition = combine(size, sidePosition, iteration.normal);
          const cornerEntity = entities.createLimb(world, {
            [ACTIONABLE]: {
              spellTriggered: false,
              skillTriggered: false,
              interactTriggered: false,
              toolEquipped: false,
            },
            [BUMPABLE]: { generation: 0 },
            [COLLIDABLE]: {},
            [DROPPABLE]: { decayed: false, evaporate: bossUnit.evaporate },
            [FOG]: { visibility: "hidden", type: "object" },
            [FRAGMENT]: { structure: world.getEntityId(oakEntity) },
            [LAYER]: {},
            [MOVABLE]: {
              orientations: [],
              reference: world.getEntityId(world.metadata.gameEntity),
              lastInteraction: 0,
              flying: false,
              swimming: false,
            },
            [ORIENTABLE]: {
              facing: rotateOrientation(iteration.orientation, 1),
            },
            [POSITION]: cornerPosition,
            [REMAINABLE]: {},
            [RENDERABLE]: { generation: 0 },
            [SEQUENCABLE]: { states: {} },
            [SHOOTABLE]: { shots: 0 },
            [SPRITE]: oakLoopCorner,
          });
          writing(state.args.limbs).push(world.getEntityId(cornerEntity));
        }
      }
    }

    for (let limbIndex = 0; limbIndex < growth; limbIndex += 1) {
      const limbPosition = path[limbIndex];
      const previousLimb =
        world.getEntityByIdAndComponents(state.args.limbs.slice(-1)[0], [
          POSITION,
          ORIENTABLE,
        ]) || lastLimb;
      const limbOrientation = relativeOrientations(
        world,
        requireComponent(previousLimb, POSITION),
        limbPosition,
        1
      )[0];

      if (state.args.limbs.length === 0) {
        // update stem
        writing(entity[ORIENTABLE]).facing = limbOrientation;
      } else if (previousLimb[ORIENTABLE].facing) {
        // update last limb
        if (previousLimb[ORIENTABLE].facing === limbOrientation) {
          writing(previousLimb)[SPRITE] = spriteRef(oakBranchSide);
        } else {
          // rotate corners
          const cornerOrientation = rotateOrientation(
            previousLimb[ORIENTABLE].facing,
            orientationDelta(previousLimb[ORIENTABLE].facing, limbOrientation) >
              0
              ? 0
              : 1
          );
          writing(previousLimb)[SPRITE] = spriteRef(oakBranchCorner);
          writing(previousLimb[ORIENTABLE]).facing = cornerOrientation;
        }
      }
      rerenderEntity(world, previousLimb);

      const limbEntity = entities.createLimb(world, {
        [ACTIONABLE]: {
          spellTriggered: false,
          skillTriggered: false,
          interactTriggered: false,
          toolEquipped: false,
        },
        [BUMPABLE]: { generation: 0 },
        [COLLIDABLE]: {},
        [DROPPABLE]: { decayed: false, evaporate: bossUnit.evaporate },
        [FOG]: { visibility: "hidden", type: "object" },
        [FRAGMENT]: { structure: world.getEntityId(oakEntity) },
        [LAYER]: {},
        [MOVABLE]: {
          orientations: [],
          reference: world.getEntityId(world.metadata.gameEntity),
          lastInteraction: 0,
          flying: false,
          swimming: false,
        },
        [ORIENTABLE]: {
          facing: limbOrientation,
        },
        [POSITION]: limbPosition,
        [REMAINABLE]: {},
        [RENDERABLE]: { generation: 0 },
        [SEQUENCABLE]: { states: {} },
        [SHOOTABLE]: { shots: 0 },
        [SPRITE]: oakBranchEnd,
      });
      writing(state.args.limbs).push(world.getEntityId(limbEntity));
      noteEffect(world, "terrain", world.getEntityId(oakEntity), limbPosition);
    }
  } else if (state.args.shrink) {
    updated = true;
    const shrinkage = Math.min(generation - state.args.shrink, limbCount);

    for (let limbIndex = 0; limbIndex < shrinkage; limbIndex += 1) {
      const limbId = state.args.limbs.slice(-1)[0];
      const limbEntity = world.getEntityByIdAndComponents(limbId, [POSITION]);

      if (!limbEntity) break;

      noteEffect(world, "terrain", world.getEntityId(oakEntity), limbEntity[POSITION]);
      // find any overlapping limbs
      const fragments = getFragments(world, limbEntity[POSITION]);
      for (const fragmentEntity of fragments) {
        const limbIndex = state.args.limbs.indexOf(
          world.getEntityId(fragmentEntity)
        );
        if (limbIndex === -1) continue;
        dropEntity(world, fragmentEntity, fragmentEntity[POSITION]);
        disposeEntity(world, fragmentEntity);
        writing(state.args.limbs).splice(limbIndex, 1);
      }
    }

    writing(state.args);
    state.args.shrink = generation;
  }

  return { finished, updated };
};

const limbConfig: Record<
  NonNullable<LimbSequence["type"]>,
  {
    offset: Position;
    sprite: Sprite;
    name: string;
  }[]
> = {
  wormMouth: [
    {
      offset: { x: -1, y: 0 },
      sprite: wormMouthCornerLeft,
      name: "corner-left",
    },
    {
      offset: { x: 1, y: 0 },
      sprite: wormMouthCornerRight,
      name: "corner-right",
    },
    {
      offset: { x: -1, y: -1 },
      sprite: wormMouthSideLeft,
      name: "side-left",
    },
    {
      offset: { x: 0, y: -1 },
      sprite: wormMouthCenter,
      name: "limb",
    },
    {
      offset: { x: 1, y: -1 },
      sprite: wormMouthSideRight,
      name: "side-right",
    },
  ],
  golemFist: [
    {
      offset: { x: 0, y: -1 },
      sprite: golemStrikeUp,
      name: "limb",
    },
    {
      offset: { x: 1, y: -1 },
      sprite: golemStrikeUpRight,
      name: "up-right",
    },
    {
      offset: { x: 1, y: 0 },
      sprite: golemStrikeRight,
      name: "right",
    },
    {
      offset: { x: 1, y: 1 },
      sprite: golemStrikeRightDown,
      name: "right-down",
    },
    {
      offset: { x: 0, y: 1 },
      sprite: golemStrikeDown,
      name: "down",
    },
    {
      offset: { x: -1, y: 1 },
      sprite: golemStrikeDownLeft,
      name: "down-left",
    },
    {
      offset: { x: -1, y: 0 },
      sprite: golemStrikeLeft,
      name: "left",
    },
    {
      offset: { x: -1, y: -1 },
      sprite: golemStrikeLeftUp,
      name: "left-up",
    },
  ],
};

const goldFist = limbConfig.golemFist.map(part => ({
  ...part,
  sprite: recolorSprite(part.sprite, goldGolemColors, `gold_${part.sprite.id}`),
}));

export const unitLimbs: Sequence<LimbSequence, "ORIENTABLE" | "POSITION"> = (world, entity, state) => {
  const { type, orientation: previous } = state.args;
  const finished = !type || isDead(world, entity);
  const size = world.metadata.gameEntity[LEVEL].size;
  const entityId = world.getEntityId(getRoot(world, entity));
  const orientation = world.metadata.presentation ? previous : entity[ORIENTABLE].facing;
  const golden = type === "golemFist" && entity[FRAGMENT] &&
    world.getEntityById(entity[FRAGMENT].structure)?.[NPC]?.type === "goldGolem";
  const limbs = !type ? [] : golden ? goldFist : limbConfig[type];
  const { offsets } = state.args;

  if (!orientation || finished || (world.metadata.presentation && !offsets)) {
    if (!world.metadata.presentation && finished && entity[NPC]?.type === "wormBoss") {
      offsets?.forEach((offset, index) => {
        const part = limbs[index];
        if (!part || !getFacingLayers(part.sprite, previous).length) return;
        const fragment = entities.createGround(world, {
          [FOG]: { visibility: "visible", type: "float", fixed: true },
          [POSITION]: combine(size, entity[POSITION], offset),
          [RENDERABLE]: { generation: 0 },
          [SPRITE]: part.sprite,
        });
        world.addComponentToEntity(fragment, FRAGMENT, { structure: entityId });
        world.addComponentToEntity(fragment, DROPPABLE, { decayed: false });
        world.addComponentToEntity(fragment, ORIENTABLE, { facing: previous });
        world.addComponentToEntity(fragment, SEQUENCABLE, { states: {} });
        registerEntity(world, fragment);
      });
    }
    const updated = !!offsets || Object.keys(state.particles).length > 0;
    disposeParticles(world, state);
    if (!world.metadata.presentation) {
      for (const id of state.args.areas) disposeEntity(world, world.assertById(id));
      writing(state.args);
      state.args.areas = [];
      state.args.offsets = undefined;
    }
    return { finished, updated };
  }

  // The host and the view use the same layout, even if a turn was skipped.
  if (!world.metadata.presentation) {
    const rotation = previous && Math.sign(orientationDelta(previous, orientation));
    if (offsets && !rotation && state.args.position.x === entity[POSITION].x &&
        state.args.position.y === entity[POSITION].y)
      return { finished, updated: false };
    writing(state.args);
    state.args.offsets = !offsets ? limbs.map(limb => limb.offset) : !rotation ? offsets :
      offsets.map(({ x, y }) => ({ x: -y * rotation, y: x * rotation }));
    state.args.orientation = orientation;
    state.args.position = copy(entity[POSITION]);
    state.args.offsets.forEach((offset, index) => {
      const position = combine(size, entity[POSITION], offset);
      let area = world.getEntityByIdAndComponents(state.args.areas[index], [POSITION]);
      if (!area) {
        area = entities.createAoe(world, {
          [EXERTABLE]: { castable: entityId },
          [POSITION]: position,
        });
        registerEntity(world, area);
        writing(state.args.areas).push(world.getEntityId(area));
      } else {
        moveEntity(world, area, position);
      }
      const active = limbs[index].sprite.facing?.[orientation]?.length;
      if (active && !area[EXERTABLE])
        world.addComponentToEntity(area, EXERTABLE, { castable: entityId });
      if (!active && area[EXERTABLE])
        world.removeComponentFromEntity(area as TypedEntity<"EXERTABLE">, EXERTABLE);
    });
  }

  let updated = false;
  if (!world.metadata.headless) {
    state.args.offsets?.forEach(({ x, y }, index) => {
      const { name, sprite } = limbs[index];
      const part = world.getEntityByIdAndComponents(state.particles[name], [ORIENTABLE, PARTICLE]);
      if (!part) {
        const particle = entities.createFibre(world, {
          [ORIENTABLE]: { facing: orientation },
          [PARTICLE]: {
            offsetX: x, offsetY: y,
            offsetZ: entity[FOG]?.fixed ? fixedHeight + 0.1 : floatHeight,
          },
          [RENDERABLE]: { generation: 1 },
          [SPRITE]: sprite,
        });
        writing(state.particles)[name] = world.getEntityId(particle);
      } else {
        if (part[PARTICLE].offsetX === x && part[PARTICLE].offsetY === y &&
            part[ORIENTABLE].facing === orientation) return;
        writing(part[PARTICLE]).offsetX = x;
        writing(part[PARTICLE]).offsetY = y;
        writing(part[ORIENTABLE]).facing = orientation;
      }
      updated = true;
    });
  }
  return { finished, updated };
};

export { giantRingSpikes } from "../../engine/systems/giantCombat";
export { giantMegaSpell } from "../../engine/systems/giantFinal";


// Remaining time to the next change that cannot wait for a reference or
// input. Keep these next to the sequence rules so they use the same periods.
export function sequenceDelay(world: World, entity: TypedEntity, state: SequenceState<any>): number {
  const { elapsed, args } = state;
  const after = (at: number) => at > elapsed + 0.0005 ? at - elapsed : Infinity;
  const every = (period: number, offset = 0) => {
    if (!(period > 0)) return Infinity;
    const index = Math.floor((elapsed + 0.0005 - offset) / period);
    return (index + 1) * period + offset - elapsed;
  };
  const tick = world.metadata.gameEntity.REFERENCE.tick;
  const stride = () => world.getEntityById(entity.MOVABLE?.reference)?.REFERENCE?.tick ?? tick;
  switch (state.name) {
    case "swordAttack": return after(args.tick / (args.rotate ? 0.5 : 2) + 0.001);
    case "zapCondition": return every(zapTick, 0.001);
    case "blockCondition": return every(stride(), 0.001);
    case "toolCondition": return args.modifier
      ? after(args.modifier + stride() * (args.orientation ? 0.5 : 1) + 0.001) : Infinity;
    case "shovelCondition": return after(stride() - 50 + 0.001);
    case "hookCondition": return every(hookSpeed, 0.001);
    case "arrowShot": return every(stride());
    case "tornadoSpin": {
      const step = args.inward?.gustStep ?? tornadoSpeed;
      // Only the presentation moves individual gusts. The authority creates
      // one group at a time and updates the damage area when the ring moves.
      return world.metadata.headless ? (args.radius && !args.inward?.fading
        ? every(step * tornadoTicks) : Infinity) : every(step);
    }
    case "chargeSlash": {
      const { sweep, windup = 0, tick } = args as SlashSequence;
      if (elapsed < windup) return Math.min(after(windup), every(getWarningStep(world)));
      // Only a directional sweep changes its damage area as the blade moves.
      if (world.metadata.headless && !sweep) return after(tick * 2 + 0.001);
      return every(tick / (sweep?.length ?? slashTicks), windup + 0.001);
    }
    case "chargeSpear": return every(args.tick / spearTicks, 0.001);
    case "castBeam1": return every(beamSpeed, 0.002);
    case "castDash": return every(dashTime, 0.001);
    case "castBolt1": return every(boltSpeed, 0.002);
    case "castBlast": return every(blastSpeed / (args.memory?.speed ?? 1) / 2);
    case "castWave1": return Math.min(every(waveSpeed, 0.001), every(waveSpeed, waveSpeed / 2));
    case "trapAura": return Math.min(every(trapWarningStep), after(args.delay * trapWarningStep + trapBurstDuration));
    case "totemAura": return every(tick, 0.001);
    case "giantRingSpikes": return Math.min(after(4.25 * tick), after(5 * tick), every(getWarningStep(world)));
    case "giantMegaSpell": return every(blastSpeed / 9);
    case "artilleryWarning": return every(getWarningStep(world));
    case "amountMarker": return after((args.amount > 0 ? healMultiplier : 1) * hitScratchDuration + 0.001);
    case "transientMessage": {
      if (!args.messages.length) return 0.001;
      let delay = Infinity;
      for (const line of args.messages) delay = Math.min(delay, after(line.delay + 0.001),
        after(line.delay + messageDuration * (line.fast ? 1 : healMultiplier)));
      return delay;
    }
    case "creatureDecay": {
      const first = decayDelay(args.fast) + 0.001;
      return Math.min(world.metadata.headless ? Infinity : after(first), after(first + decayTime));
    }
    case "creatureEvaporate": return after(evaporateTime * (args.fast ? 1 : 4) * evaporateHeight + 0.001);
    case "creatureVanish": return every(tick);
    case "weatherStorm": {
      const storm = args as WeatherSequence;
      const retainRain = world.metadata.headless && storm.type === "rain" && storm.intensity !== 0;
      let delay = Infinity;
      for (const drop of storm.drops) {
        const impact = drop.timestamp + dropHeight * (drop.fast ? 1 : 2) * weatherConfigs[storm.type].speed;
        delay = Math.min(delay, after(impact));
        if (retainRain) delay = Math.min(delay, after(drop.timestamp + rainLifetime));
      }
      return delay;
    }
    case "bubbleSplash": return world.metadata.headless && entity.LIQUID
      ? after(splashFrame * splashFrames(entity.LIQUID.type)) : every(splashFrame);
    case "levelUp": return every(progressTime);
    case "acquireXp": return every(xpTime);
    case "fireBurn": return entity.AFFECTABLE?.burn ? every(tick, 0.001) : Infinity;
    case "unitFreeze": return every(tick);
    case "lightningFlash": return every(lightningTime);
    case "doorUnlock": return Math.min(after(keyTime + 0.001), after(unlockTime + 0.001));
    case "enterPortal": return after(portalDuration);
    case "changeRadius": {
      const duration = args.fast ? visionTime / 2 : visionTime;
      // Keep the two-second solo reveal at 30 Hz without adding server ticks.
      const steps = args.fast || world.metadata.headless ? 40 : 60;
      return Math.min(every(duration / steps), after(duration + 0.001));
    }
    case "tragicDeath": {
      const rip = (args.fast ? visionTime / 2 : visionTime) + 500;
      return Math.min(after(rip + 0.001), after(rip + 1500 + 0.001));
    }
    case "entityDispose": return after((args.delay ?? disposeTime) + 0.001);
    case "itemCollect": {
      if (!entity.POSITION) return Infinity;
      const distance = getDistance(args.destination ?? entity.POSITION, args.origin, world.metadata.gameEntity.LEVEL.size);
      return after((args.delay || 0) + (args.destination ? lootSpeed * distance : getLootDelay(world, entity, distance)));
    }
    case "flaskConsume": return world.metadata.headless ? after(2 * consumeSpeed) : every(consumeSpeed);
    case "oakBranch": return args.grow || args.shrink !== undefined ? every(branchTime) : Infinity;
    case "focusCircle": return world.metadata.headless ? Infinity : every(focusSpeed);
    case "vortexDots": return world.metadata.headless ? Infinity : every(vortexTime);
    case "popupInteract": return world.metadata.headless ? Infinity :
      every(args.orientation === "left" || args.orientation === "right" ? horizontalTime : interactTime);
    case "wormRoom": return !world.metadata.headless && args.artillery
      ? every(tick / 2, args.artillery.started) : Infinity;
    case "displayPopup":
    case "displayForge": {
      const forge = entity.FORGABLE;
      if (forge?.lastAction && forge.lastAction !== "swing")
        return Math.min(after(forge.lastElapsed + 3 * tick), after(forge.lastElapsed + 5 * tick));
      if (world.metadata.headless || args.instant) return Infinity;
      const open = args.windowHeight * popupDelay;
      if (elapsed < open) return Math.min(every(popupDelay), after(open));
      return after(open + (args.contentIndex + 1) * contentDelay);
    }
    case "soulRespawn": {
      const origin = args.origin ?? world.getEntityById(args.tombstoneId)?.POSITION;
      if (!origin) return Infinity;
      const size = world.metadata.gameEntity.LEVEL.size;
      const dx = Math.abs(signedDistance(origin.x, args.target.x, size));
      const dy = Math.abs(signedDistance(origin.y, args.target.y, size));
      const duration = Math.hypot(dx, dy) / soulSpeed;
      const move = soulTime + duration;
      // Cross each cell boundary, even if a stalled paint spans the flight.
      const cross = (cells: number) => !cells || elapsed < soulTime || elapsed >= move
        ? Infinity : every(duration / cells, soulTime + duration / (2 * cells) + 0.001);
      return Math.min(after(soulTime + 0.001), cross(dx), cross(dy),
        after(move + 0.001), after(move + arriveTime + 0.001));
    }
    case "discoveryIdle": return after(args.timestamp);
    case "dialogText": {
      const length = args.active ? args.text.length : 0;
      const start = args.timestamp ?? 0;
      const next = world.metadata.headless
        ? after(start + charDelay * Math.abs(length - (args.lengthOffset ?? 0)))
        : start > elapsed ? after(start) : every(charDelay, start);
      return Math.min((args.visibleLength ?? 0) === length ? Infinity : next,
        after(3000), after((args.text.length * 1.3 + 20) * charDelay + 0.001));
    }
    default: return Infinity;
  }
}
