import { writing } from "../../engine/changes";
import { getElementalVariant } from "./templates";
import { customSprite, spriteRef } from "./spriteIds";
import { displayTurn, getPresentations } from "../../engine/presentation";
import { getPopupPlayer } from "../../engine/players";
import { getPopupInputs, getPopupView, PopupView } from "./popupView";
import { getMotion, setParticleMotion, updateParticleMotion } from "../../engine/motion";
import { requireComponent, hasComponent, TypedEntity } from "../../engine/entities";
import { entities, World } from "../../engine";
import type * as npcTypes from "./npcs";
import type * as questTypes from "./quests";
import {
  createSequence,
  replaceSequence,
  getSequence,
} from "../../engine/systems/sequence";
import {
  Message,
  MessageSequence,
  NpcSequence,
  PopupSequence,
  QuestSequence,
  SEQUENCABLE,
  SequenceState,
  Sequence,
} from "../../engine/components/sequencable";
import { colors } from "./colors";
import { Popup, POPUP } from "../../engine/components/popup";
import { RENDERABLE } from "../../engine/components/renderable";
import { iterations } from "../math/tracing";
import { add, lerp } from "../math/std";
import { ORIENTABLE, Orientation } from "../../engine/components/orientable";
import { PARTICLE } from "../../engine/components/particle";
import { Sprite, SPRITE } from "../../engine/components/sprite";
import {
  overlayHeight,
  popupHeight,
  selectionHeight,
} from "../../renderers/interface/segments";
import { getFacingLayers, createTab } from "./ui";
import {
  friendlyBar,
  hostileBar,
  popupBackground,
  popupCenter,
  popupCenterEnd,
  popupCenterStart,
  popupCorner,
  popupDownEnd,
  popupDownStart,
  popupSide,
  scrollBar,
  scrollBarBottom,
  scrollBarTop,
  scrollHandle,
  popupSeparator,
  popupSelection,
  popupSeparatorSelected,
  popupSeparatorInverted,
  popupCenterCrop,
  missing,
  popupActive,
  popupBlocked,
  none,
  close,
  popupHint,
  popupOverlay,
  quickSide,
  quickCorner,
  quickSeparatorSelected,
  quickCenterStart,
  quickCenterEnd,
} from "./sprites";
import { rerenderEntity } from "../../engine/systems/renderer";
import { MOVABLE } from "../../engine/components/movable";
import { REFERENCE } from "../../engine/components/reference";
import { Item, Materialized } from "../../engine/components/item";
import { ClassKey, getClassData } from "../balancing/classes";
import { unitDefinitions, unitBackdrops, UnitKey } from "../balancing/units";
import {
  getQuickSlot,
  getTab,
  getVerticalIndex,
  isShowingPopup,
  getPopupTitle,
} from "../../engine/systems/popup";
import { disposeEntity } from "../../engine/systems/map";
import { play } from "../sound";
import {
  addBackground,
  createSpriteButton,
  createText,
  getStatSprite,
  mergeSprites,
  recolorSprite,
  shaded,
} from "./ui";
import {
  elementSprites,
  entitySprites,
  materialSprites,
  SpriteDefinition,
  statSprites,
} from "./descriptions";

export const lootSpeed = 200;
export const decayTime = 300;
export const decayDelay = (fast: boolean) => fast ? 0 : 200;
export const deathDropDelay = lootSpeed + decayTime / 2;
export const hookSpeed = 100;

export const START_STEP = "START_STEP";
export const END_STEP = "END_STEP";

export const npcSequence = (
  world: World,
  entity: TypedEntity,
  name: keyof typeof npcTypes,
  memory: any
) =>
  createSequence<"npc", NpcSequence>(world, entity, "npc", name, {
    step: START_STEP,
    memory,
  });

export const questSequence = (
  world: World,
  entity: TypedEntity,
  name: keyof typeof questTypes,
  memory: any,
  giver?: TypedEntity
) =>
  replaceSequence<"quest", QuestSequence>(world, entity, "quest", name, {
    step: START_STEP,
    memory,
    giver: giver && world.getEntityId(giver),
  });

type StepAnimations = QuestSequence | NpcSequence;
export type QuestStage<T extends StepAnimations> = {
  world: World;
  entity: TypedEntity<"SEQUENCABLE">;
  state: SequenceState<T>;
  updated: boolean;
  finished: boolean;
};

const STEP_DEBUG = false;

export const step = <T extends StepAnimations>({
  stage,
  name,
  forceEnter = () => false,
  onEnter = () => true,
  isCompleted = () => false,
  onLeave = () => END_STEP,
}: {
  stage: QuestStage<T>;
  name: string;
  forceEnter?: () => boolean | undefined;
  onEnter?: () => boolean;
  isCompleted?: () => boolean | undefined;
  onLeave?: () => string;
}) => {
  const forced = forceEnter();
  const questName =
    STEP_DEBUG &&
    (stage.entity[SEQUENCABLE].states.quest?.name ||
      stage.entity[SEQUENCABLE].states.npc?.name);

  // execute for current step or if forced enter
  if (stage.state.args.step !== name && !forced) return;

  // execute enter callback only once
  if (stage.state.args.lastStep !== name) {
    const shouldEnter = onEnter();

    if (STEP_DEBUG)
      console.info(
        Date.now(),
        `${questName}: ${forceEnter() ? "forced " : ""}${
          shouldEnter ? "enter" : "skip"
        } "${name}" (from "${stage.state.args.lastStep}")`
      );

    if (shouldEnter) {
      writing(stage.state.args).lastStep = name;

      if (forced) {
        writing(stage.state.args).step = name;
      }
    }
  }

  // leave if condition is met and calculate next step
  if (isCompleted()) {
    const nextStep = onLeave();
    writing(stage.state.args).step = nextStep;
    stage.updated = true;

    if (STEP_DEBUG)
      console.info(
        Date.now(),
        `${questName}: complete "${name}" (to "${nextStep}")`
      );

    if (nextStep === END_STEP) {
      stage.finished = true;
    }
  }
};

export const frameWidth = 19;
export const frameHeight = 11;
export const detailsHeight = 3;
export const contentDelay = 8;
export const popupDelay = 60;
export const questWidth = 16;
export const rewardWidth = 13;

export const scrolledVerticalIndex = (
  world: World,
  entity: TypedEntity<"POPUP">,
  state: SequenceState<PopupSequence>,
  content: Sprite[][],
  selection?: PopupSelection,
  details?: Sprite[][],
  overscan = 0
) => {
  if (!selection) return 0;

  const verticalIndex = getVerticalIndex(world, entity);
  const innerHeight = details
    ? (state.args.windowHeight || frameHeight) - detailsHeight - 3
    : (state.args.windowHeight || frameHeight) - 2;
  const padding = (innerHeight - 1) / 2;

  const lines = content.length - overscan;
  const remainingItems = Math.max(0, lines - verticalIndex - 1);

  if (lines > innerHeight && remainingItems <= padding)
    return innerHeight - remainingItems - 1;
  if (
    lines > innerHeight &&
    verticalIndex >= padding &&
    remainingItems >= padding
  )
    return padding;

  return Math.min(verticalIndex, innerHeight - 1);
};

export type PopupSelection = "blocked" | "selected" | "active";

const selectionSprites = {
  blocked: popupBlocked,
  selected: popupSelection,
  active: popupActive,
};

const buttonWidth = 7;
const popupSprites = {
  corner: popupCorner,
  side: popupSide,
  downStart: popupDownStart,
  downEnd: popupDownEnd,
  background: popupBackground,
  scrollBarTop,
  scrollBarBottom,
  scrollBar,
  scrollHandle,
  separatorSelected: popupSeparatorSelected,
  separatorInverted: popupSeparatorInverted,
  separator: popupSeparator,
  centerStart: popupCenterStart,
  centerEnd: popupCenterEnd,
  center: popupCenter,
  centerCrop: popupCenterCrop,
};
const quickSprites = Object.fromEntries(
  Object.entries(popupSprites).map(([name, sprite]) => [
    name,
    recolorSprite(sprite, {
      [colors.white]: colors.yellow,
      [colors.silver]: colors.olive,
      [colors.grey]: colors.olive,
    }),
  ])
);
writing(quickSprites).side = quickSide;
writing(quickSprites).corner = quickCorner;
writing(quickSprites).separatorSelected = quickSeparatorSelected;
writing(quickSprites).centerStart = quickCenterStart;
writing(quickSprites).centerEnd = quickCenterEnd;

export function displayPopupView(
  build: (
    world: World,
    entity: TypedEntity<"POPUP" | "SEQUENCABLE" | "RENDERABLE">,
    state: SequenceState<PopupSequence>
  ) => PopupView | undefined
): Sequence<PopupSequence, "POPUP"> {
  return (world, entity, state) =>
    renderPopup(
      world,
      entity,
      state,
      getPopupInputs(world, entity, state),
      () => build(world, entity, state)
    );
}

export const renderPopup = (
  world: World,
  entity: TypedEntity<"POPUP" | "RENDERABLE">,
  state: SequenceState<PopupSequence>,
  inputs: string,
  build: () => PopupView | undefined
) => {
  const { cached, changed } = getPopupView(state, inputs, build);
  if (!cached.view) return { updated: false, finished: true };
  const {
    icon,
    content,
    selection,
    details,
    overscan = 0,
    rightButton,
    leftButton,
    windowHeight = frameHeight,
  } = cached.view;
  let updated = false;
  let finished = !isShowingPopup(world, entity);
  writing(state.args);
  state.args.backButton = !!leftButton?.some((sprite) =>
    sprite.layers.some((layer) => layer.char === "\u011a")
  );
  const worldGeneration = displayTurn(world);
  const hero = getPopupPlayer(world, entity, [RENDERABLE]);
  const generation =
    entity[RENDERABLE].generation + (hero?.[RENDERABLE].generation || 0);
  const popupMiddle = { x: 0, y: (windowHeight + 1) / -2 };
  const initial = state.args.generation === undefined;
  const spriteConfig = state.args.instant ? quickSprites : popupSprites;
  const windowChanged = state.args.windowHeight !== windowHeight;
  const detailsPadding = details ? detailsHeight : 0;
  const detailsChanged = state.args.detailsPadding !== detailsPadding;
  const generationChanged = changed || windowChanged || detailsChanged;
  const heightChanged = state.args.contentHeight !== content.length;
  const verticalIndex = getVerticalIndex(world, entity);
  const entityPopup = requireComponent(entity, POPUP);
  const horizontalIndex = entityPopup.horizontalIndex;
  const lines = content.length - overscan;
  const scrollIndex =
    verticalIndex -
    scrolledVerticalIndex(
      world,
      entity,
      state,
      content,
      selection,
      details,
      overscan
    );
  const scrollMax =
    lines -
    (selection
      ? 1
      : details
      ? windowHeight - detailsHeight - 3
      : windowHeight - 2);
  const scrollRatio = verticalIndex / scrollMax;
  const contentSize =
    ((details ? windowHeight - detailsHeight : windowHeight) - 2) *
    (frameWidth - 2);
  const foldSize = (verticalIndex - scrollIndex) * (frameWidth - 2);
  const windowOffset = Math.floor((windowHeight - frameHeight) / 2);
  const popupTime = windowHeight * popupDelay;
  const settled =
    (state.args.contentIndex >= foldSize && state.elapsed > popupTime) ||
    state.args.instant;
  const hintGeneration = world.getEntityByIdAndComponents(
    state.particles["popup-hint-0"],
    [PARTICLE]
  )?.[PARTICLE].amount;
  const tab = getTab(world, entity);
  const visibleScroll =
    lines > (details ? windowHeight - detailsHeight - 3 : windowHeight - 2) &&
    tab !== "chat";
  state.args.scrollMax = visibleScroll ? scrollMax : undefined;
  const visibleOverlay =
    visibleScroll &&
    !entityPopup.sprite &&
    !details &&
    !selection &&
    !["use", "map", "chat"].includes(tab);
  const topOverlayTarget = visibleOverlay && scrollRatio > 0 ? 1 : 0;
  const topOverlayAmount = world.getEntityByIdAndComponents(
    state.particles["popup-overlay-up-0"],
    [PARTICLE]
  )?.[PARTICLE].amount;
  const bottomOverlayTarget = visibleOverlay && scrollRatio < 1 ? 1 : 0;
  const bottomOverlayAmount = world.getEntityByIdAndComponents(
    state.particles["popup-overlay-down-0"],
    [PARTICLE]
  )?.[PARTICLE].amount;
  const hintAmount =
    details || selection || !settled || bottomOverlayTarget === 0
      ? 0
      : worldGeneration % 4 === 0
      ? 1
      : 0;
  const scrolled = verticalIndex !== state.args.verticalIndex;
  // capture this before the scrollbar updates scrollIndex for hit testing
  const scrollChanged = scrollIndex !== state.args.scrollIndex;
  let renderContent = generationChanged;
  let renderTabs = generationChanged || horizontalIndex !== state.args.horizontalIndex;
  let renderDetails = settled && (generationChanged || !cached.settled);
  let renderSeparator = detailsChanged;
  let renderButtons = generationChanged;
  let renderHint =
    generationChanged ||
    renderTabs ||
    (!details && hintGeneration !== hintAmount);
  let renderScroll =
    visibleScroll &&
    (scrolled || heightChanged || renderTabs || detailsChanged);
  let renderTopOverlay =
    renderTabs ||
    generationChanged ||
    (visibleScroll && topOverlayAmount !== topOverlayTarget);
  let renderBottomOverlay =
    renderTabs ||
    generationChanged ||
    (visibleScroll && bottomOverlayAmount !== bottomOverlayTarget);

  // reset entire popup on window height change
  if (windowChanged) {
    writing(state.args);
    state.args.windowHeight = windowHeight;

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

  // create popup
  if (initial || windowChanged) {
    writing(state.args);
    state.args.generation = generation;

    for (const iteration of iterations) {
      // corners
      const cornerDelta = add(iteration.direction, {
        x: -iteration.normal.x,
        y: -iteration.normal.y,
      });
      const cornerParticle = entities.createFibre(world, {
        [ORIENTABLE]: { facing: iteration.orientation },
        [PARTICLE]: {
          offsetX: popupMiddle.x + cornerDelta.x * ((frameWidth - 1) / 2),
          offsetY:
            popupMiddle.y +
            cornerDelta.y * ((windowHeight - 1) / 2) +
            windowOffset,
          offsetZ: popupHeight,
        },
        [RENDERABLE]: { generation: 1 },
        [SPRITE]: spriteConfig.corner,
      });
      writing(state.particles)[`popup-${iteration.orientation}-corner`] =
        world.getEntityId(cornerParticle);

      // sides
      const directionLength = Math.abs(
        frameWidth * iteration.direction.x +
          windowHeight * iteration.direction.y
      );
      const normalLength =
        Math.abs(
          frameWidth * iteration.normal.x + windowHeight * iteration.normal.y
        ) - 2;
      for (let i = 0; i < normalLength; i += 1) {
        const sideParticle = entities.createFibre(world, {
          [ORIENTABLE]: { facing: iteration.orientation },
          [PARTICLE]: {
            offsetX:
              popupMiddle.x +
              iteration.normal.x * (i - (normalLength - 1) / 2) +
              (iteration.direction.x * (directionLength - 1)) / 2,
            offsetY:
              popupMiddle.y +
              iteration.normal.y * (i - (normalLength - 1) / 2) +
              (iteration.direction.y * (directionLength - 1)) / 2 +
              windowOffset,
            offsetZ: popupHeight,
          },
          [RENDERABLE]: { generation: 1 },
          [SPRITE]: spriteConfig.side,
        });
        writing(state.particles)[`popup-${iteration.orientation}-${i}`] =
          world.getEntityId(sideParticle);
      }
    }

    // add bottom decoration
    if (icon) {
      const downStartParticle = world.assertByIdAndComponents(
        state.particles[`popup-down-${(frameWidth - 3) / 2 + 1}`],
        [PARTICLE]
      );
      writing(downStartParticle)[SPRITE] = spriteRef(spriteConfig.downStart);
      const downEndParticle = world.assertByIdAndComponents(
        state.particles[`popup-down-${(frameWidth - 3) / 2 - 1}`],
        [PARTICLE]
      );
      writing(downEndParticle)[SPRITE] = spriteRef(spriteConfig.downEnd);
      const downCenterName = `popup-down-${(frameWidth - 3) / 2}`;
      const downCenterParticle = world.assertByIdAndComponents(
        state.particles[downCenterName],
        [PARTICLE]
      );
      writing(downCenterParticle)[SPRITE] = spriteRef(addBackground([icon], colors.black)[0]);
    }

    // add background
    for (let row = 0; row < windowHeight - 2; row += 1) {
      for (let column = 0; column < frameWidth - 2; column += 1) {
        const charParticle = entities.createParticle(world, {
          [PARTICLE]: {
            offsetX: popupMiddle.x - (frameWidth - 3) / 2 + column,
            offsetY:
              popupMiddle.y - (windowHeight - 3) / 2 + row + windowOffset,
            offsetZ: popupHeight,
          },
          [RENDERABLE]: { generation: 1 },
          [SPRITE]: spriteConfig.background,
        });
        writing(state.particles)[`popup-content-${row}-${column}`] =
          world.getEntityId(charParticle);
      }
    }

    // placeholders for tabs
    for (let column = 0; column < frameWidth; column += 1) {
      const tabParticle = entities.createFibre(world, {
        [ORIENTABLE]: {},
        [PARTICLE]: {
          offsetX: -(frameWidth + 1) / 2 + column,
          offsetY: -windowHeight + windowOffset,
          offsetZ: selectionHeight,
        },
        [RENDERABLE]: { generation: 1 },
        [SPRITE]: none,
      });
      writing(state.particles)[`popup-tab-${column}`] = world.getEntityId(tabParticle);
    }

    renderTabs = true;
    renderContent = true;
    renderSeparator = true;
    renderButtons = true;
  }

  // rerender scroll handle and bars
  if (renderScroll) {
    // top and bottom handles
    writing(world.assertByIdAndComponents(state.particles["popup-right-0"], [PARTICLE]))[
      SPRITE
    ] = spriteRef(spriteConfig.scrollBarTop);
    writing(world.assertByIdAndComponents(
      state.particles[`popup-right-${windowHeight - 3}`],
      [PARTICLE]
    ))[SPRITE] = spriteRef(spriteConfig.scrollBarBottom);

    // render bar
    for (let row = 1; row < windowHeight - 3; row += 1) {
      writing(world.assertByIdAndComponents(state.particles[`popup-right-${row}`], [
        PARTICLE,
      ]))[SPRITE] = spriteRef(spriteConfig.scrollBar);
    }

    const progress = Math.floor(lerp(2, (windowHeight - 5) * 2, scrollRatio));

    // add handle
    const handleStart = world.assertByIdAndComponents(
      state.particles[`popup-right-${Math.floor(progress / 2)}`],
      [PARTICLE, ORIENTABLE]
    );
    writing(handleStart)[SPRITE] = spriteRef(spriteConfig.scrollHandle);
    writing(handleStart[ORIENTABLE]).facing = progress % 2 === 1 ? "down" : undefined;
    const handleCenter = world.assertByIdAndComponents(
      state.particles[`popup-right-${Math.floor(progress / 2) + 1}`],
      [PARTICLE, ORIENTABLE]
    );
    writing(handleCenter)[SPRITE] = spriteRef(spriteConfig.scrollHandle);
    writing(handleCenter[ORIENTABLE]).facing = undefined;
    const handleEnd = world.assertByIdAndComponents(
      state.particles[`popup-right-${Math.ceil(progress / 2) + 1}`],
      [PARTICLE, ORIENTABLE]
    );
    writing(handleEnd)[SPRITE] = spriteRef(spriteConfig.scrollHandle);
    writing(handleEnd[ORIENTABLE]).facing = progress % 2 === 1 ? "up" : undefined;

    writing(state.args);
    state.args.scrollIndex = scrollIndex;
    renderContent = true;
  } else if (
    !visibleScroll &&
    (renderTabs || heightChanged || detailsChanged)
  ) {
    // reset scroll bar
    for (let row = 0; row < windowHeight - 2; row += 1) {
      const sideParticle = world.assertByIdAndComponents(
        state.particles[`popup-right-${row}`],
        [PARTICLE, ORIENTABLE]
      );
      writing(sideParticle)[SPRITE] = spriteRef(spriteConfig.side);
      writing(sideParticle[ORIENTABLE]).facing = "right";
    }

    renderContent = true;
  }

  if (renderTabs) {
    writing(state.args);
    state.args.horizontalIndex = horizontalIndex;

    // add top decoration
    const displayedTabs: Popup["tabs"] = state.args.instant
      ? [requireComponent(entity, POPUP).tabs[horizontalIndex]]
      : requireComponent(entity, POPUP).tabs;
    for (let tabIndex = 0; tabIndex < displayedTabs.length; tabIndex += 1) {
      const displayedHorizontalIndex = state.args.instant ? 0 : horizontalIndex;
      const selected = tabIndex === displayedHorizontalIndex;
      const offset = tabIndex * 6;

      const upStartParticle = world.assertByIdAndComponents(
        state.particles[`popup-tab-${offset}`],
        [PARTICLE, ORIENTABLE]
      );
      writing(upStartParticle)[SPRITE] = spriteRef(selected
        ? spriteConfig.separatorSelected
        : tabIndex === displayedHorizontalIndex + 1
        ? spriteConfig.separatorInverted
        : spriteConfig.separator);
      writing(upStartParticle[ORIENTABLE]).facing =
        tabIndex === 0
          ? displayedTabs.length === 3
            ? "up"
            : "right"
          : undefined;
      if (tabIndex === displayedTabs.length - 1) {
        const upEndParticle = world.assertByIdAndComponents(
          state.particles[`popup-tab-${offset + 6}`],
          [PARTICLE, ORIENTABLE]
        );
        writing(upEndParticle)[SPRITE] = spriteRef(selected
          ? spriteConfig.separatorSelected
          : spriteConfig.separator);
        writing(upEndParticle[ORIENTABLE]).facing = tabIndex === 2 ? "down" : "left";
      }
      const transaction = displayedTabs[tabIndex];
      const title = getPopupTitle(world, entity, transaction);
      const titleSprites = createTab(title, 5, selected, state.args.instant);
      titleSprites.forEach((char, index) => {
        const charParticle = world.assertByIdAndComponents(
          state.particles[`popup-tab-${offset + index + 1}`],
          [PARTICLE]
        );
        writing(charParticle)[SPRITE] = spriteRef(char);
      });
    }
    updated = true;
  }

  if (renderTabs || heightChanged || detailsChanged) {
    writing(state.args);
    state.args.contentHeight = content.length;

    // add center decoration
    const centerStartParticle = world.assertByIdAndComponents(
      state.particles[`popup-left-${detailsHeight}`],
      [PARTICLE]
    );
    writing(centerStartParticle)[SPRITE] = spriteRef(details
      ? spriteConfig.centerStart
      : spriteConfig.side);
    if (!visibleScroll) {
      const centerEndParticle = world.assertByIdAndComponents(
        state.particles[`popup-right-${windowHeight - detailsHeight - 3}`],
        [PARTICLE]
      );
      writing(centerEndParticle)[SPRITE] = spriteRef(details
        ? spriteConfig.centerEnd
        : spriteConfig.side);
    }

    updated = true;
  }

  // clear content on changes
  if (
    (generationChanged || scrollChanged) &&
    (state.elapsed > popupTime || state.args.instant)
  ) {
    writing(state.args);
    state.args.generation = generation;
    state.args.scrollIndex = scrollIndex;

    for (const particleName in state.particles) {
      // don't clear separator
      if (
        !particleName.startsWith("popup-content-") ||
        (details &&
          particleName.startsWith(
            `popup-content-${windowHeight - detailsHeight - 3}-`
          ))
      )
        continue;

      const particleEntity = world.assertByIdAndComponents(
        state.particles[particleName],
        [PARTICLE, SPRITE]
      );

      writing(particleEntity)[SPRITE] = spriteRef(spriteConfig.background);
    }

    renderContent = true;
    renderDetails = settled;
    renderSeparator = true;
  }

  if (renderSeparator) {
    for (let i = 0; i < frameWidth - 2; i += 1) {
      const centerParticle = world.assertByIdAndComponents(
        state.particles[
          `popup-content-${windowHeight - detailsHeight - 3}-${i}`
        ],
        [PARTICLE]
      );
      writing(centerParticle)[SPRITE] = spriteRef(details
        ? spriteConfig.center
        : spriteConfig.background);
    }

    updated = true;
  }

  // popup content
  if (
    renderContent ||
    (state.elapsed > popupTime && state.args.contentIndex < contentSize)
  ) {
    const contentIndex = state.args.instant
      ? contentSize
      : Math.floor((state.elapsed - popupTime) / contentDelay);
    const scrollContent = content
      .slice(scrollIndex)
      .slice(0, details ? windowHeight - detailsHeight - 2 : windowHeight - 2);

    // gradually animate typed content
    for (
      let row = renderContent
        ? 0
        : Math.floor(state.args.contentIndex / (frameWidth - 2));
      row < scrollContent.length;
      row += 1
    ) {
      for (let column = 0; column < scrollContent[row].length; column += 1) {
        const charIndex = row * (frameWidth - 2) + column;

        if (charIndex > contentIndex) {
          row = scrollContent.length - 1;
          break;
        } else if (!renderContent && charIndex < state.args.contentIndex)
          continue;

        const char = mergeSprites(popupBackground, scrollContent[row][column]);
        const charParticle = world.assertByIdAndComponents(
          state.particles[`popup-content-${row}-${column}`],
          [PARTICLE, SPRITE]
        );
        const cropContent =
          details &&
          lines >= windowHeight - 2 - detailsHeight - overscan &&
          row === scrollContent.length - 1 &&
          scrollContent.length > windowHeight - detailsHeight - 3;
        writing(charParticle)[SPRITE] = spriteRef(cropContent
          ? customSprite({
              ...mergeSprites(char, spriteConfig.centerCrop),
              terminal: { layers: spriteConfig.center.layers },
            })
          : char);
        rerenderEntity(world, charParticle);
      }
    }

    // beep on each word start of a started row, rest on remaining chars
    const typedRow = Math.ceil(contentIndex / (frameWidth - 2)) - 1;
    const typedChars = scrollContent[typedRow]
      ?.map((sprite) => sprite.layers.some((layer) => layer.char !== " "))
      .map((visible, index, visibles) => visible && !visibles[index - 1]);
    if (
      !renderContent &&
      !state.args.instant &&
      typedRow > Math.ceil(state.args.contentIndex / (frameWidth - 2)) - 1 &&
      typedChars?.includes(true)
    ) {
      play(world, undefined, "text", {
        notes: typedChars.length,
        spacing: contentDelay,
        pattern: typedChars,
      });
    }

    writing(state.args);
    if (!renderContent) state.args.contentIndex = contentIndex;

    updated = true;
  }

  // popup details
  state.args.detailsPadding = detailsPadding;
  if (renderDetails && details) {
    for (let row = 0; row < detailsHeight; row += 1) {
      for (let column = 0; column < frameWidth - 2; column += 1) {
        const char = mergeSprites(
          popupBackground,
          details[row]?.[column] || none
        );
        const charParticle = world.assertByIdAndComponents(
          state.particles[
            `popup-content-${row + windowHeight - detailsHeight - 2}-${column}`
          ],
          [PARTICLE, SPRITE]
        );
        writing(charParticle)[SPRITE] = spriteRef(char);
        rerenderEntity(world, charParticle);
      }
    }
    updated = true;
  }

  if (renderButtons) {
    // add close button
    if (initial || windowChanged) {
      const closeButton = createSpriteButton(
        [close],
        3,
        false,
        false,
        false,
        "red"
      );

      for (let column = 0; column < closeButton.length; column += 1) {
        const closeParticle = entities.createParticle(world, {
          [PARTICLE]: {
            offsetX: (frameWidth - 3) / 2 + column,
            offsetY: -windowHeight + windowOffset,
            offsetZ: selectionHeight,
          },
          [RENDERABLE]: { generation: 1 },
          [SPRITE]: closeButton[column],
        });
        writing(state.particles)[`popup-close-${column}`] =
          world.getEntityId(closeParticle);
      }
    }

    for (let column = 0; column < buttonWidth; column += 1) {
      const leftSprite = leftButton?.[column];
      const leftName = `popup-prev-${column}`;

      if (!leftSprite) {
        const leftParticle = world.getEntityByIdAndComponents(
          state.particles[leftName],
          [PARTICLE]
        );
        if (leftParticle) {
          disposeEntity(world, leftParticle);
          delete writing(state.particles)[leftName];
        }
        continue;
      }

      const leftParticle =
        world.getEntityByIdAndComponents(state.particles[leftName], [
          PARTICLE,
          SPRITE,
        ]) ||
        entities.createParticle(world, {
          [PARTICLE]: {
            offsetX: -(frameWidth + 1) / 2 + column,
            offsetY: -1 + windowOffset,
            offsetZ: selectionHeight,
          },
          [RENDERABLE]: { generation: 1 },
          [SPRITE]: leftSprite,
        });
      writing(leftParticle)[SPRITE] = spriteRef(leftSprite);
      rerenderEntity(world, leftParticle);
      writing(state.particles)[leftName] = world.getEntityId(leftParticle);
    }

    for (let column = 0; column < buttonWidth; column += 1) {
      const rightSprite = rightButton?.[column];
      const rightName = `popup-next-${column}`;

      if (!rightSprite) {
        const rightParticle = world.getEntityByIdAndComponents(
          state.particles[rightName],
          [PARTICLE]
        );
        if (rightParticle) {
          disposeEntity(world, rightParticle);
          delete writing(state.particles)[rightName];
        }
        continue;
      }

      const rightParticle =
        world.getEntityByIdAndComponents(state.particles[rightName], [
          PARTICLE,
          SPRITE,
        ]) ||
        entities.createParticle(world, {
          [PARTICLE]: {
            offsetX: (frameWidth - 1) / 2 + column - rightButton.length + 2,
            offsetY: -1 + windowOffset,
            offsetZ: selectionHeight,
          },
          [RENDERABLE]: { generation: 1 },
          [SPRITE]: rightSprite,
        });
      writing(rightParticle)[SPRITE] = spriteRef(rightSprite);
      writing(rightParticle[PARTICLE]).offsetX =
        (frameWidth - 1) / 2 + column - rightButton.length + 2;
      rerenderEntity(world, rightParticle);
      writing(state.particles)[rightName] = world.getEntityId(rightParticle);
    }
  }

  const replica = world.metadata.presentation;
  const unfolding = replica && !state.args.instant && state.elapsed < popupTime;
  if ((initial || windowChanged) && !state.args.instant && (!replica || unfolding)) {
    // Interpolate a fresh frame, but do not replay a replica's already-open popup.
    for (const particleName in state.particles) {
      if (!particleName.startsWith("popup-")) continue;

      const particleEntity = world.assertByIdAndComponents(
        state.particles[particleName],
        [PARTICLE]
      );

      const { offsetX, offsetY } = particleEntity[PARTICLE];
      if (offsetY <= -windowHeight + windowOffset) {
        writing(particleEntity[PARTICLE]).animatedOrigin = {
          x: offsetX,
          y: -3 + windowOffset,
        };
        writing(particleEntity[PARTICLE]).duration = (windowHeight - 1) * popupDelay;
      } else if (offsetY < -1 + windowOffset) {
        writing(particleEntity[PARTICLE]).animatedOrigin = {
          x: offsetX,
          y: -2 + windowOffset,
        };
        writing(particleEntity[PARTICLE]).duration = -offsetY * popupDelay;
      }
      if (!replica) updateParticleMotion(world, particleEntity);
    }
  } else if (!replica && settled && !cached.settled && !state.args.instant) {
    // stop animating settled popup
    for (const particleName in state.particles) {
      if (!particleName.startsWith("popup-")) continue;

      const particleEntity = world.assertByIdAndComponents(
        state.particles[particleName],
        [PARTICLE]
      );
      delete writing(particleEntity[PARTICLE]).animatedOrigin;
    }
  }
  if (unfolding || cached.unfolding) {
    // Match the frame to the same host-relative phase as the dialog text.
    const started = world.metadata.renderTime - state.elapsed;
    for (const name in state.particles) {
      if (!name.startsWith("popup-")) continue;
      const particle = world.assertByIdAndComponents(state.particles[name], [PARTICLE]);
      const { animatedOrigin, duration } = particle[PARTICLE];
      if (!animatedOrigin || !duration) continue;
      const motion = getMotion(particle);
      if (motion)
        writing(motion).startedAt = unfolding ? started : world.metadata.renderTime - duration;
      else if (unfolding)
        setParticleMotion(particle, animatedOrigin.x, animatedOrigin.y, started, duration);
      if (!unfolding) delete writing(particle[PARTICLE]).animatedOrigin;
    }
  }
  writing(cached).unfolding = unfolding;

  // vertical selection
  const popupOrigin = { x: 0, y: (windowHeight + 1) / -2 };
  const selectionX = popupOrigin.x - (frameWidth - 3) / 2;
  const selectionY = popupOrigin.y - (windowHeight - 3) / 2;
  state.args.contentClickable = !!selection;

  const reveal = state.args.instant ? 0 :
    popupTime + (verticalIndex - scrollIndex) * (frameWidth - 2) * contentDelay;
  if (!state.particles.selection && selection && (state.args.instant || state.elapsed > reveal)) {
    // add selection arrow
    const selectionParticle = entities.createParticle(world, {
      [PARTICLE]: {
        offsetX: selectionX,
        offsetY: selectionY + (verticalIndex - scrollIndex) + windowOffset,
        offsetZ: selectionHeight,
        animatedOrigin: {
          x: selectionX - 1,
          y: selectionY + (verticalIndex - scrollIndex) + windowOffset,
        },
        duration: 100,
      },
      [RENDERABLE]: { generation: 1 },
      [SPRITE]: selectionSprites[selection],
    });
    if (replica && !state.args.instant)
      setParticleMotion(selectionParticle, selectionX - 1, selectionParticle.PARTICLE.offsetY,
        world.metadata.renderTime - state.elapsed + reveal, 100);
    writing(state.particles).selection = world.getEntityId(selectionParticle);
  }

  // move selection
  state.args.verticalIndex = verticalIndex;
  if (
    (scrolled || renderTabs || generationChanged) &&
    state.particles.selection &&
    selection
  ) {
    const selectionParticle = world.assertByIdAndComponents(
      state.particles.selection,
      [PARTICLE]
    );
    writing(selectionParticle[PARTICLE]).offsetY =
      selectionY + (verticalIndex - scrollIndex) + windowOffset;

    // update selection type if needed
    const selectionSprite = selectionSprites[selection];
    if (selectionParticle[SPRITE]?.id !== selectionSprite.id) {
      writing(selectionParticle)[SPRITE] = spriteRef(selectionSprite);
      rerenderEntity(world, selectionParticle);
    }

    updated = true;
  }

  // delete selection
  if (state.particles.selection && !selection) {
    const selectionParticle = world.assertByIdAndComponents(
      state.particles.selection,
      [PARTICLE]
    );
    disposeEntity(world, selectionParticle);
    delete writing(state.particles).selection;
    updated = true;
  }

  // scroll overlays
  if (renderTopOverlay) {
    updated = true;
    if (!state.particles["popup-overlay-up-0"]) {
      for (
        let overlayIndex = 0;
        overlayIndex < frameWidth - 2;
        overlayIndex += 1
      ) {
        const overlayParticle = entities.createFibre(world, {
          [ORIENTABLE]: { facing: topOverlayTarget > 0 ? "up" : undefined },
          [PARTICLE]: {
            offsetX: (frameWidth - 3) / 2 - overlayIndex,
            offsetY: 1 - windowHeight + windowOffset,
            offsetZ: overlayHeight,
            amount: topOverlayTarget,
          },
          [RENDERABLE]: { generation: 1 },
          [SPRITE]: popupOverlay,
        });
        writing(state.particles)[`popup-overlay-up-${overlayIndex}`] =
          world.getEntityId(overlayParticle);
      }
    }

    for (
      let overlayIndex = 0;
      overlayIndex < frameWidth - 2;
      overlayIndex += 1
    ) {
      const overlayParticle = world.assertByIdAndComponents(
        state.particles[`popup-overlay-up-${overlayIndex}`],
        [PARTICLE, ORIENTABLE]
      );
      writing(overlayParticle[PARTICLE]).amount = topOverlayTarget;
      writing(overlayParticle[ORIENTABLE]).facing =
        topOverlayTarget > 0 ? "up" : undefined;
      rerenderEntity(world, overlayParticle);
    }
  }

  if (renderBottomOverlay) {
    updated = true;
    if (!state.particles["popup-overlay-down-0"]) {
      for (
        let overlayIndex = 0;
        overlayIndex < frameWidth - 2;
        overlayIndex += 1
      ) {
        const overlayParticle = entities.createFibre(world, {
          [ORIENTABLE]: {
            facing: bottomOverlayTarget > 0 ? "down" : undefined,
          },
          [PARTICLE]: {
            offsetX: (frameWidth - 3) / 2 - overlayIndex,
            offsetY: -2 + windowOffset,
            offsetZ: overlayHeight,
            amount: bottomOverlayTarget,
          },
          [RENDERABLE]: { generation: 1 },
          [SPRITE]: popupOverlay,
        });
        writing(state.particles)[`popup-overlay-down-${overlayIndex}`] =
          world.getEntityId(overlayParticle);
      }
    }

    for (
      let overlayIndex = 0;
      overlayIndex < frameWidth - 2;
      overlayIndex += 1
    ) {
      const overlayParticle = world.assertByIdAndComponents(
        state.particles[`popup-overlay-down-${overlayIndex}`],
        [PARTICLE, ORIENTABLE]
      );
      writing(overlayParticle[PARTICLE]).amount = bottomOverlayTarget;
      writing(overlayParticle[ORIENTABLE]).facing =
        bottomOverlayTarget > 0 ? "down" : undefined;
      rerenderEntity(world, overlayParticle);
    }
  }

  // blinking scroll hint
  if (renderHint) {
    updated = true;
    if (!state.particles["popup-hint-0"]) {
      for (let hintIndex = 0; hintIndex < 3; hintIndex += 1) {
        const hintParticle = entities.createParticle(world, {
          [PARTICLE]: {
            offsetX: (hintIndex - 1) * -3,
            offsetY: -2 + windowOffset,
            offsetZ: selectionHeight,
            amount: hintAmount,
          },
          [RENDERABLE]: { generation: 1 },
          [SPRITE]: popupHint,
        });
        writing(state.particles)[`popup-hint-${hintIndex}`] =
          world.getEntityId(hintParticle);
      }
    }

    for (let hintIndex = 0; hintIndex < 3; hintIndex += 1) {
      const hintParticle = world.assertByIdAndComponents(
        state.particles[`popup-hint-${hintIndex}`],
        [PARTICLE]
      );
      writing(hintParticle[PARTICLE]).amount = hintAmount;
      rerenderEntity(world, hintParticle);
    }
  }

  writing(cached).settled =
    settled && (state.args.instant || (!initial && !windowChanged));
  state.args.generation = generation;
  return { finished, updated };
};

export const getLootDelay = (world: World, entity: TypedEntity, distance: number) =>
  hasComponent(entity, MOVABLE)
    ? Math.min(
        200,
        world.assertByIdAndComponents(entity[MOVABLE].reference, [REFERENCE])[
          REFERENCE
        ].tick - 50
      )
    : lootSpeed * distance;

const messageDelay = 250;

export const queueMessage = (
  world: World,
  entity: TypedEntity,
  message: Message
) => {
  // Speculation starts the flight, but only the authority awards the item
  // and publishes the message with its original landing time.
  if (world.metadata.regional && world.metadata.headless) return message.delay;

  // Private UI hints run alongside confirmed messages, even between snapshots.
  const local = world.metadata.network && getPresentations(world);
  const id = world.getEntityId(entity);
  const states = local && (local.get(id) || {});
  const messageState: SequenceState<MessageSequence> | undefined = states
    ? states.notice
    : getSequence(world, entity, "message");

  // Publish the full schedule together so a quiet connection need not
  // wait for another world tick to start each line.
  if (world.metadata.headless)
    message = { ...message, stack: messageState ? writing(messageState.args).index++ : 0 };

  if (messageState) {
    let delay = messageState.elapsed + message.delay;

    if (!message.fast) {
      // prevent overlapping messages
      const lastMessage = Math.max(
        messageState.elapsed + message.delay,
        messageState.args.lastMessage + messageDelay
      );
      delay = lastMessage;
      writing(messageState.args).lastMessage = lastMessage;
    }

    writing(messageState.args.messages).push({
      ...message,
      orientation:
        messageState.args.messages[0]?.orientation ?? message.orientation,
      delay,
    });
    return delay - messageState.elapsed;
  }

  const args = { messages: [message], index: world.metadata.headless ? 1 : 0, lastMessage: message.delay };
  if (local && states) {
    writing(states).notice = {
      name: "transientMessage", reference: id, started: world.metadata.renderTime,
      elapsed: 0, args, particles: {},
    };
    local.set(id, states);
  } else {
    createSequence<"message", MessageSequence>(world, entity, "message", "transientMessage", args);
  }
  return message.delay;
};

export const getItemConfig = (
  item: Omit<Item, "amount" | "carrier" | "bound"> & {
    materialized?: Materialized;
  }
): SpriteDefinition | undefined => {
  const material = item.material;
  const element = item.element;
  const stat = item.stat;

  if (!material && !element) {
    const lookup = item.stackable || item.stat;

    if (!lookup || lookup === "resource") return;

    return entitySprites[lookup];
  }

  if (material && stat) {
    let lookup = item.consume;
    const definition = lookup && statSprites[lookup];

    if (!definition) return;

    const resource = definition.resource?.[material]?.[stat];
    const display = definition.display?.[material]?.[stat];

    return {
      ...definition,
      sprite: definition.sprite[material]?.[stat] || missing,
      resource,
      display,
    };
  }

  if (material && !element) {
    let lookup =
      item.weapon ||
      item.offhand ||
      item.spell ||
      item.skill ||
      item.tool ||
      item.accessory ||
      item.consume ||
      item.materialized ||
      (item.stackable === "resource" ? item.stackable : undefined);
    const definition = lookup && materialSprites[lookup];

    if (!definition) return;

    const resource = definition.resource?.[material]?.default;
    const display = definition.display?.[material]?.default;

    return {
      ...definition,
      sprite: definition.sprite[material]?.default || missing,
      resource,
      display,
    };
  }

  if (element) {
    let lookup =
      item.weapon ||
      item.offhand ||
      item.spell ||
      item.skill ||
      item.consume ||
      item.materialized ||
      (item.stackable === "resource" ? item.stackable : undefined) ||
      (item.accessory === "ring" || item.accessory === "amulet"
        ? item.accessory
        : undefined);
    const definition = lookup && elementSprites[lookup];

    if (!definition) return;

    const variant = (template: typeof definition.sprite) =>
      getElementalVariant(template, material, element, item.element2, item.element3);
    const resource = definition.resource && variant(definition.resource);
    const display = definition.display && variant(definition.display);

    return {
      ...definition,
      sprite: variant(definition.sprite) || missing,
      resource,
      display,
    };
  }
};

type SpriteItem = Omit<Item, "amount" | "carrier" | "bound"> & {
  materialized?: Materialized;
  amount?: number;
};

export const getItemBaseSprite = (
  item: SpriteItem,
  variant?: "resource" | "display",
  amount = item.amount
) => {
  // allow hiding claws of mobs
  if (item.weapon && amount === 0) return none;

  if (item.stat && !item.material) return getStatSprite(item.stat, variant);

  const itemConfig = getItemConfig(item);

  if (!itemConfig) return missing;

  return (variant && itemConfig[variant]) || itemConfig.sprite || missing;
};

export const getItemSprite = (
  item: SpriteItem,
  variant?: "resource" | "display",
  orientation?: Orientation,
  amount?: number
) => {
  const sprite = getItemBaseSprite(item, variant, amount);
  if (item.stat && !item.material) return sprite;

  const layers = getFacingLayers(sprite, orientation, amount);
  const terminal = sprite.terminal;
  const terminalLayers = terminal && getFacingLayers(terminal, orientation, amount ?? item.amount);
  if (layers === sprite.layers && terminalLayers === terminal?.layers) return sprite;
  return customSprite({
    ...sprite,
    layers,
    ...(terminal && { terminal: { ...terminal, layers: terminalLayers! } }),
  });
};

export const getQuickItemSprite = (
  { item, available }: ReturnType<typeof getQuickSlot>,
  view: "bar" | "dialog"
) => {
  if (!item) return none;
  const sprite = getItemSprite(item);
  const drop = item.type === "drop";
  if (!drop) return sprite;

  const color = available ? colors.red : colors.maroon;
  return customSprite({
    name: sprite.name,
    layers: [...sprite.layers, { char: "^", color }],
    terminal: view === "bar"
      ? shaded([sprite], color)[0].terminal
      : sprite.terminal || { layers: sprite.layers },
  });
};

export const createItemText = (
  item: Omit<Item, "carrier" | "bound"> & { materialized?: Materialized },
  color = colors.grey,
  type: "full" | "short" = "full"
) => {
  const stringified = item.amount.toString();

  if (type === "short") {
    return [...createText(stringified, color), getItemSprite(item)];
  }

  return [...createText(stringified, color), ...createItemName(item, color)];
};

export const createItemName = (
  item: Omit<Item, "carrier" | "bound" | "amount"> & {
    materialized?: Materialized;
  },
  color = colors.grey
) => {
  const sprite = getItemSprite(item, "display");

  return [
    sprite,
    ...createText(
      item.materialized
        ? `${item.materialized[0].toUpperCase()}${item.materialized.slice(1)}`
        : sprite.name,
      color
    ),
  ];
};

export const getClassSprite = (classKey: ClassKey, hairColor = colors.white) =>
  mergeSprites(
    unitBackdrops[classKey]?.[hairColor] || none,
    getClassData(classKey, hairColor).sprite
  );

export const getUnitSprite = (unit: UnitKey) => {
  const unitData = unitDefinitions[unit];

  const sprite = mergeSprites(
    unitData.backdrop || none,
    ...unitData.equipments
      .filter((equipment) => equipment.offhand === "shield")
      .map((equipment) => getItemSprite(equipment)),
    unitData.sprite,
    ...unitData.equipments
      .filter((equipment) => equipment.weapon && equipment.amount > 0)
      .map((equipment) => getItemSprite(equipment)),
    unitData.faction === "unit" || unitData.faction === "animal"
      ? none
      : unitData.faction === "wild"
      ? hostileBar
      : friendlyBar
  );
  return {
    ...sprite,
    ...(unitData.sprite.terminal && { terminal: unitData.sprite.terminal }),
  };
};

export const createUnitName = (unit: UnitKey) => {
  const unitData = unitDefinitions[unit];
  const sprite = getUnitSprite(unit);

  return [
    sprite,
    ...createText(
      unitData.sprite.name,
      unitData.faction === "wild"
        ? colors.maroon
        : unitData.faction === "unit" || unitData.faction === "animal"
        ? colors.grey
        : colors.green
    ),
  ];
};
