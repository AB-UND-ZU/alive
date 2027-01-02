import { writing } from "../../engine/changes";
import { unitDefinitions } from "../balancing/units";
import { hasPendingPopup } from "../../engine/systems/cooperation";
import { bringPetsToHero, createRoomBarrier } from "../levels/tutorial/barrier";
import { forgetCell, revealRoom } from "../../engine/systems/visibility";
import { resolveSprite, spriteRef } from "./spriteIds";
import { ensurePlayerInterface } from "../../bindings/interface";
import { getClosestPlayer, getScriptPlayer } from "../../engine/players";
import { entities } from "../../engine";
import { TAMEABLE } from "../../engine/components/tameable";
import { BEHAVIOUR, Pattern } from "../../engine/components/behaviour";
import { buildConstructions } from "../balancing/building";
import { EQUIPPABLE } from "../../engine/components/equippable";
import { FOG } from "../../engine/components/fog";
import { Item, ITEM } from "../../engine/components/item";
import { LEVEL } from "../../engine/components/level";
import { LIGHT } from "../../engine/components/light";
import { Position, POSITION } from "../../engine/components/position";
import { RENDERABLE } from "../../engine/components/renderable";
import { SPAWNABLE } from "../../engine/components/spawnable";
import { Sprite, SPRITE } from "../../engine/components/sprite";
import { TOOLTIP } from "../../engine/components/tooltip";
import { VIEWABLE } from "../../engine/components/viewable";
import { getLockable } from "../../engine/systems/action";
import { collectItem } from "../../engine/systems/collect";
import {
  disposeEntity,
  disposeSequence,
  getCell,
  getCellEntities,
  moveEntity,
  registerEntity,
} from "../../engine/systems/map";
import { rerenderEntity } from "../../engine/systems/renderer";
import {
  initializeArea,
  initializeCell,
} from "../../engine/systems/initialize";
import { lockDoor } from "../../engine/systems/trigger";
import {
  add,
  angledOffset,
  choice,
  combine,
  copy,
  getDistance,
  normalize,
  random,
  repeat,
  signedDistance,
  within,
} from "../math/std";
import {
  bossArea,
  spawnArea,
  wormRadius,
  wormSize,
} from "../levels/island/areas";
import {
  goldChest,
  woodChest,
  menuDot,
  fog,
  menuArrow,
  popupSelection,
  popupBlocked,
  none,
  leverOn,
  enemySpawner,
  leverOff,
  barrierCorner,
  barrierSide,
  swirl,
  oakLeaves,
  oakStem,
  ilex,
  ironChest,
  anvil,
  iron,
  gold,
  berryDrop,
  grain,
  farming,
  soil,
  logging,
  tree1,
  tree2,
  fishing,
  bubble,
  salmon,
  cod,
  flowerDrop,
  kettle,
  bench,
  boat,
  rock1, rock2,
  cactus1,
  mining,
  repair,
} from "./sprites";
import {
  createItemName,
  createItemText,
  createUnitName,
  END_STEP,
  frameWidth,
  getItemSprite,
  getUnitSprite,
  npcSequence,
  questSequence,
  QuestStage,
  queueMessage,
  START_STEP,
  step,
} from "./utils";
import { getOrientedSprite } from "./ui";
import { warnOn, warnOff } from "./sprites/particles";
import {
  NpcSequence,
  SEQUENCABLE,
  Sequence,
} from "../../engine/components/sequencable";
import { STATS } from "../../engine/components/stats";
import { CASTABLE } from "../../engine/components/castable";
import { defaultLight, spawnLight } from "../../engine/systems/consume";
import {
  assertIdentifierAndComponents,
  getIdentifier,
  getIdentifierAndComponents,
  setIdentifier,
  setNeedle,
  getPlayerFocus,
  setHighlight,
} from "../../engine/utils";
import { INVENTORY } from "../../engine/components/inventory";
import { PLAYER } from "../../engine/components/player";
import { BELONGABLE } from "../../engine/components/belongable";
import {
  createPopup,
  isShowingPopup,
  removePopup,
} from "../../engine/systems/popup";
import { getLimbs, isDead, isEnemy } from "../../engine/systems/damage";
import {
  createCell,
  createWormBait,
  insertArea,
  setContinuePortal,
} from "../../bindings/creation";
import { SOUL } from "../../engine/components/soul";
import { matrixFactory } from "../math/matrix";
import { drawArtilleryTrail, getSequence } from "../../engine/systems/sequence";
import { presentationSprites } from "../../engine/presentation";
import { IDENTIFIABLE } from "../../engine/components/identifiable";
import { getTutorialRoom, roomSize, tutorialRooms } from "../levels/tutorial/areas";
import { isGhost, isRespawning } from "../../engine/systems/fate";
import { MOVABLE } from "../../engine/components/movable";
import { requireComponent, hasComponent } from "../../engine/entities";
import { COLLIDABLE } from "../../engine/components/collidable";
import { centerLayer, centerSprites, getCircleOrientations } from "./pixels";
import { colors } from "./colors";
import { ORIENTABLE, orientationPoints } from "../../engine/components/orientable";
import { CLICKABLE } from "../../engine/components/clickable";
import { pixelCircle } from "../math/tracing";
import { getClickables } from "../../engine/systems/click";
import { isMusicEnabled, setMusicEnabled } from "../music/player";
import { muteAudio, unmuteAudio } from "../sound/resumable";
import { play } from "../sound";
import { REFERENCE } from "../../engine/components/reference";
import {
  banditCampLine,
  nomadSchemaPrice,
  nomadSchemaRequest,
  questRewards,
  startGiantQuest,
  waterWallMaterials,
  waterWelcomeLine,
} from "../levels/island/quests";
import { getTraderDeals } from "../balancing/trading";
import { Deal, POPUP, Target } from "../../engine/components/popup";
import { isTouch } from "../../renderers/interface/platform";
import { COVERABLE } from "../../engine/components/coverable";
import {
  addBackground,
  brew,
  createButton,
  createDialog,
  createShout,
  createText,
  forge,
  maxCountable,
  plot,
  parseSprite,
  parseSprites,
  recolorSprite,
} from "./ui";
import { BLOCKABLE } from "../../engine/components/blockable";
import { boots, bow, sword, waveSpell } from "./templates/equipments";
import { spirit } from "./templates/items";
import { actorRandom } from "../../engine/decisions";
import { tornadoRoute, tornadoStep } from "../../engine/systems/tornado";
import { isWalkable } from "../../engine/systems/movement";
import { relativeOrientations, rotateOrientation } from "../math/path";
import { brewingRecipes } from "../balancing/brewing";
import { dotted, shaded } from "./ui";
import { MELEE } from "../../engine/components/melee";
import { getSaveSummaries } from "../saves";
import { lastTitleBlock } from "../levels/menu/title";

const menuOffset = { x: -8, y: 1 };
const menuSize = { x: 17, y: 3 };
const menuPadding = 4;
const menuArrows = [10, 13];
const menuItems: { name: string; disabled?: () => boolean }[] = [
  { name: "tutorial" },
  { name: "new-game" },
  { name: "servers" },
  { name: "continue", disabled: () => getSaveSummaries().length === 0 },
  { name: "bg-music" },
  { name: "sound-fx" },
  { name: "controls" },
  { name: "updates" },
  { name: "credits" },
];

const circleTime = 100;
const circleRange = 19;
const circleColors = [
  colors.maroon,
  colors.grey,
  colors.blue,
  colors.yellow,
  colors.purple,
  colors.green,
  colors.black,
];

const deselectItem = (stage: QuestStage<NpcSequence>) => {
  if (!stage.state.args.memory.grounds?.length) {
    writing(stage.state.args.memory).grounds = [];
    return;
  }

  for (
    let groundIndex = 0;
    groundIndex < stage.state.args.memory.grounds.length;
    groundIndex += 1
  ) {
    const groundEntity = stage.state.args.memory.grounds[groundIndex];
    disposeEntity(stage.world, groundEntity);

    const dotEntity = Object.values(
      getCell(stage.world, groundEntity[POSITION])
    ).find((entity) => entity[COLLIDABLE]);

    if (dotEntity) {
      writing(dotEntity)[SPRITE] = spriteRef(
        menuArrows.includes(groundIndex)
          ? menuDot
          : recolorSprite(
              resolveSprite(requireComponent(dotEntity, SPRITE)),
              colors.grey
            )
      );
      rerenderEntity(stage.world, dotEntity);
    }
  }

  const discoveryState = Object.values(
    getCell(
      stage.world,
      add(stage.state.args.memory.grounds.slice(-1)[0][POSITION], {
        x: 1,
        y: 0,
      })
    )
  )
    .map((entity) => getSequence(stage.world, entity, "discovery"))
    .find(Boolean);

  if (discoveryState) {
    writing(discoveryState.args).force = false;
  }
  writing(stage.state.args.memory).grounds = [];
};

type ContactCircle = {
  generation: number;
  rendered: number;
  position: Position;
  color: string;
};

const shade = shaded([none], colors.grey)[0];
const dots = dotted([none], colors.red)[0];

const settingLabels: Record<string, Sprite[]> = {};

const updateTitle = (stage: QuestStage<NpcSequence>) => {
  const { world, state } = stage;
  const circles = state.args.memory.circles as ContactCircle[];
  const circleGeneration = Math.floor(state.elapsed / circleTime);

  // handle clicks on blocks
  world
    .getEntities([CLICKABLE, POSITION, SPRITE])
    .filter(
      (entity) =>
        entity[CLICKABLE].clicked && !entity[SEQUENCABLE] && !entity[COVERABLE]
    )
    .forEach((clickEntity) => {
      const current = resolveSprite(clickEntity[SPRITE]).layers[0].color;
      const color = circleColors[
        (circleColors.indexOf(current) + 1) % circleColors.length
      ];
      lastTitleBlock.set(world.metadata.gameEntity[LEVEL], clickEntity);
      circles.push({
        generation: circleGeneration,
        position: clickEntity[POSITION],
        rendered: circleGeneration - 1,
        color,
      });
      writing(clickEntity[CLICKABLE]).clicked = false;
    });

  // render circles in reverse order to allow in-place splicing
  for (
    let circleIndex = circles.length - 1;
    circleIndex >= 0;
    circleIndex -= 1
  ) {
    const circle = circles[circleIndex];

    if (circle.rendered === circleGeneration) continue;

    const radius = circleGeneration - circle.generation;
    stage.updated = true;

    if (radius > circleRange) {
      circles.splice(circleIndex, 1);
      continue;
    }

    // color next ring
    const pixels = pixelCircle({ x: 0, y: 0 }, radius, 1);
    const fractions = pixels.map((pixel) =>
      add(circle.position, { x: pixel.x, y: pixel.y / 4 })
    );

    fractions.forEach((fraction) => {
      const pixel = {
        x: fraction.x,
        y:
          fraction.y % 1 === 0
            ? fraction.y
            : fraction.y + 0.5 * Math.sign(fraction.y),
      };
      getClickables(world, pixel).forEach((clickable) => {
        // eslint-disable-next-line no-mixed-operators
        const half = pixel.y > 0 !== (fraction.y % 1 === 0) ? "▀" : "▄";
        const sprite = resolveSprite(requireComponent(clickable, SPRITE));
        if (pixel.y === 0 || sprite.layers[0].char === half) {
          writing(clickable)[SPRITE] = spriteRef(
            recolorSprite(
              sprite,
              sprite.layers[0].color === colors.black
                ? { [colors.black]: circle.color }
                : circle.color
            )
          );
          rerenderEntity(world, clickable);
        }
      });
    });

    writing(circle).rendered = circleGeneration;
  }

  // open continue portal when saves are listed and close it after erasing all
  const continuePortal = getIdentifier(world, "continue_portal");
  const loadable = getSaveSummaries().length > 0;
  if (continuePortal && loadable !== !!continuePortal[POPUP]) {
    setContinuePortal(world, continuePortal, loadable);

    const discovery = getSequence(world, continuePortal, "discovery");
    if (discovery) writing(discovery.args).force = false;

    // enter current menu item again to update it
    writing(state.args);
    state.args.lastStep = undefined;
  }
};

export const menuNpc: Sequence<NpcSequence> = (world, entity, state) => {
  const stage: QuestStage<NpcSequence> = {
    world,
    entity,
    state,
    finished: false,
    updated: false,
  };

  const size = world.metadata.gameEntity[LEVEL].size;
  const heroEntity = getScriptPlayer(world, entity, [MOVABLE, POSITION]);
  const heroPosition =
    heroEntity && !isDead(world, heroEntity)
      ? heroEntity.POSITION
      : { x: 0, y: 0 };

  if (world.metadata.headless) {
    writing(state.args.memory).circles ??= [];
    updateTitle(stage);
    return { finished: false, updated: stage.updated };
  }

  if (!state.args.memory.circles) {
    // initialize circles
    writing(state.args.memory).circles = [];

    // create moving arrow
    const frameEntity = entities.createFrame(world, {
      [REFERENCE]: {
        tick: -1,
        delta: 0,
        suspended: true,
        suspensionCounter: -1,
      },
      [RENDERABLE]: { generation: 0 },
    });
    const arrowEntity = entities.createTransient(world, {
      [FOG]: {
        visibility: "visible",
        type: "terrain",
      },
      [MOVABLE]: {
        orientations: [],
        reference: world.getEntityId(frameEntity),
        spring: {
          duration: 200,
        },
        lastInteraction: 0,
        flying: false,
        swimming: false,
      },
      [POSITION]: add(menuOffset, { x: -1, y: 1 }),
      [RENDERABLE]: { generation: 0 },
      [SPRITE]: none,
    });
    if (world.metadata.presentation) registerEntity(world, arrowEntity);
    writing(state.args.memory).arrow = world.getEntityId(arrowEntity);

    // set controlled discovery
    world.getEntities([SEQUENCABLE]).forEach((entity) => {
      const discovery = getSequence(world, entity, "discovery");
      if (!discovery) return;
      writing(discovery.args).force = false;
    });
  }

  const arrowEntity = world.assertByIdAndComponents(state.args.memory.arrow, [
    SPRITE,
    POSITION,
  ]);

  if (!world.metadata.presentation) updateTitle(stage);

  const { memory } = state.args;
  const lever = (name: string) =>
    assertIdentifierAndComponents(world, name, [CLICKABLE, SPRITE, TOOLTIP]);
  const music = lever("settings_music");
  const sound = lever("settings_sound");
  const controls = lever("settings_controls");

  // A hosted lever belongs to the device that bumped it. A snapshot can
  // repeat the last bump, including the one present when joining.
  if (world.metadata.presentation) {
    const bump = heroEntity?.BUMPABLE;
    if (heroEntity && bump?.orientation && memory.bump !== undefined &&
        memory.bump !== bump.generation) {
      const target = add(heroEntity[POSITION], orientationPoints[bump.orientation]);
      for (const cell of getCellEntities(world, target)) {
        if (cell === music || cell === sound || cell === controls) writing(cell[CLICKABLE]!).clicked = true;
      }
    }
    writing(memory);
    memory.bump = bump?.generation;
  }

  if (music[CLICKABLE].clicked) {
    setMusicEnabled(!isMusicEnabled());
    play(world, undefined, "lever", { intensity: 1 });
  }
  if (sound[CLICKABLE].clicked) {
    writing(memory);
    memory.muted = !memory.muted;
    if (memory.muted) muteAudio();
    else {
      unmuteAudio();
      play(world, undefined, "lever", { intensity: 1 });
    }
  }
  if (controls[CLICKABLE].clicked) {
    writing(memory);
    memory.flipped = !memory.flipped;
    world.metadata.setFlipped(memory.flipped);
    play(world, undefined, "lever", { intensity: memory.flipped ? 2 : 1 });
  }

  const showSetting = (target: typeof music, on: boolean, text: string) => {
    writing(target[CLICKABLE]).clicked = false;
    const sprite = on ? leverOn : leverOff;
    const label = (writing(settingLabels)[text] ??= createDialog(text));
    if (target[SPRITE].id === sprite.id && target[TOOLTIP].dialogs[0] === label) return;
    if (!world.metadata.presentation && target[SPRITE].id !== sprite.id) writing(target[TOOLTIP]).changed = true;
    writing(target)[SPRITE] = spriteRef(sprite);
    writing(target[TOOLTIP]).dialogs = [label];
    rerenderEntity(world, target);
  };
  showSetting(music, isMusicEnabled(), isMusicEnabled() ? "Music on" : "Music off");
  showSetting(sound, !memory.muted, memory.muted ? "Sound off" : "Sound on");
  showSetting(controls, !memory.flipped, memory.flipped ? "Right side" : "Left side");

  // select and deselect menu items
  menuItems.forEach(({ name, disabled }, menuIndex) => {
    const topLeft = add(menuOffset, {
      x: -menuPadding,
      y: menuSize.y * menuIndex,
    });
    const bottomRight = add(add(topLeft, menuSize), {
      x: menuPadding * 2 - 1,
      y: -1,
    });

    step({
      stage,
      name,
      forceEnter: () => within(topLeft, bottomRight, heroPosition, size),
      onEnter: () => {
        const blocked = !!disabled && (world.metadata.presentation || disabled());
        const position = add(topLeft, { x: menuPadding - 1, y: 1 });
        if (arrowEntity[SPRITE].id === none.id || arrowEntity[POSITION].y !== position.y) {
          play(world, undefined, "select", {
            variant: heroEntity?.[ORIENTABLE]?.facing === "up" ? 2 : 1,
          });
        }
        stage.updated = true;
        deselectItem(stage);
        writing(arrowEntity)[SPRITE] = spriteRef(
          blocked ? popupBlocked : popupSelection
        );
        moveEntity(world, arrowEntity, position);
        rerenderEntity(world, arrowEntity);

        for (let cellIndex = 0; cellIndex < menuSize.x - 1; cellIndex += 1) {
          const cellPosition = add(topLeft, {
            x: menuPadding + cellIndex,
            y: 1,
          });

          const groundEntity = entities.createGround(world, {
            [FOG]: {
              visibility: "visible",
              type: "terrain",
            },
            [POSITION]: cellPosition,
            [RENDERABLE]: { generation: 0 },
            [SPRITE]: blocked ? dots : shade,
          });
          writing(state.args.memory.grounds).push(groundEntity);
          registerEntity(world, groundEntity);

          const dotEntity = getCellEntities(world, cellPosition).find(
            (entity) => entity[COLLIDABLE]
          );

          if (dotEntity) {
            writing(dotEntity)[SPRITE] = spriteRef(
              menuArrows.includes(cellIndex) && !blocked
                ? menuArrow
                : recolorSprite(
                    resolveSprite(requireComponent(dotEntity, SPRITE)),
                    colors.white
                  )
            );
            rerenderEntity(world, dotEntity);
          }
        }
        const discoveryState = Object.values(
          getCell(world, add(bottomRight, { x: -menuPadding, y: -1 }))
        )
          .map((entity) => getSequence(world, entity, "discovery"))
          .find(Boolean);

        if (discoveryState) {
          writing(discoveryState.args).force = true;
        }

        return true;
      },
      isCompleted: () => !within(topLeft, bottomRight, heroPosition, size),
      onLeave: () => {
        deselectItem(stage);
        writing(arrowEntity)[SPRITE] = spriteRef(none);
        rerenderEntity(world, arrowEntity);

        return "wait";
      },
    });
  });

  step({
    stage,
    name: "wait",
  });

  return { finished: stage.finished, updated: stage.updated };
};

export const tutorialNpc: Sequence<NpcSequence, "VIEWABLE"> = (world, entity, state) => {
  const stage: QuestStage<NpcSequence> = {
    world,
    entity,
    state,
    finished: false,
    updated: false,
  };

  const size = world.metadata.gameEntity[LEVEL].size;
  let heroEntity = world.metadata.warpPlayer
    ? getScriptPlayer(world, entity, [
        PLAYER,
        POSITION,
        VIEWABLE,
        LIGHT,
        SPAWNABLE,
      ])
    : world.getEntity([PLAYER, POSITION, VIEWABLE, LIGHT, SPAWNABLE]);

  // unlock final room when lever is activated
  const unlockLever = assertIdentifierAndComponents(world, "unlock_lever", [
    POSITION,
    CLICKABLE,
    SPRITE,
    TOOLTIP,
  ]);

  if (
    unlockLever[CLICKABLE].clicked &&
    unlockLever[SPRITE].id === leverOff.id
  ) {
    getCellEntities(world, { x: 0, y: roomSize.y / 2 }).forEach((entity) => {
      if (!entity[COLLIDABLE]) return;
      disposeEntity(world, entity);
    });

    writing(unlockLever)[SPRITE] = spriteRef(leverOn);
    play(world, unlockLever, "lever", { intensity: 1 });
    rerenderEntity(world, unlockLever);
  }

  step({
    stage,
    name: START_STEP,
    isCompleted: () => !!heroEntity,
    onLeave: () => {
      delete writing(entity[VIEWABLE]).spring;
      return "center";
    },
  });

  if (world.metadata.warpPlayer) {
    for (const player of world.getEntities([PLAYER, POSITION])) {
      if (player[PLAYER].connected === false || isDead(world, player)) continue;
      const playerId = world.getEntityId(player);
      if (world.metadata.regional && playerId !== world.metadata.localPlayerId) continue;
      const ui = player[PLAYER].interface ?? ensurePlayerInterface(world, player);
      const previous = ui.room;
      const last = previous?.actor === playerId ? previous : undefined;
      const position = player[POSITION];
      const room = last && last.x === position.x && last.y === position.y
        ? tutorialRooms.find(room => room.name === last.name)
        : getTutorialRoom(position, size, last);
      const camera = world.assertByIdAndComponents(
        ui.camera,
        [VIEWABLE, POSITION]
      );
      writing(camera[VIEWABLE]).active = !!room;
      if (
        room &&
        (camera[POSITION].x !== room.offsetX ||
          camera[POSITION].y !== room.offsetY)
      ) {
        moveEntity(world, camera, { x: room.offsetX, y: room.offsetY });
        rerenderEntity(world, camera);
      }
      if (!room) continue;
      if (last?.x !== position.x || last?.y !== position.y)
        writing(ui).room = { ...position, name: room.name, actor: playerId };
      if (last?.name !== room.name) {
        revealRoom(world,
          { x: room.offsetX - roomSize.x / 2, y: room.offsetY - roomSize.y / 2 },
          { x: room.offsetX + roomSize.x / 2, y: room.offsetY + roomSize.y / 2 },
          player, room.name);
        if (room.quest) questSequence(world, player, room.quest, {});
        else if (player.SEQUENCABLE?.states.quest) disposeSequence(world, player, "quest");
      }
      // Quests end when a teammate opens the door. Keep the exit marked
      // until this player actually leaves, including on a later visit.
      if (player.SEQUENCABLE?.states.quest || player.PLAYER.popup) continue;
      const waveKey = room.waves && world.getEntityById(state.args.memory.waveKey);
      const boss = room.name === "north4" ? world.getEntityById(state.args.memory.boss) : undefined;
      const fighting = state.args.step === "fight" && state.args.memory.room?.name === room.name;
      const enemy = boss && !isDead(world, boss) ? boss : undefined;
      let target = enemy;
      if (waveKey?.INVENTORY?.items.length) target = waveKey;
      else if (room.name === "north5") target = world.getEntity(["WARPABLE", POSITION]);
      else if (!fighting && !enemy) target = getIdentifier(world, room.name + ":door");
      const focus = getPlayerFocus(world, player);
      if (focus && focus.FOCUSABLE.pendingTarget !== (target && world.getEntityId(target)))
        setHighlight(world, enemy ? "enemy" : target ? "quest" : undefined, target, undefined, player);
    }
  }

  if (world.metadata.warpPlayer && state.args.step === "fight") {
    const room = state.args.memory.room;
    heroEntity =
      room &&
      world
        .getEntities([PLAYER, POSITION, VIEWABLE, LIGHT, SPAWNABLE])
        .find(
          (player) =>
            player[PLAYER].connected !== false &&
            !isDead(world, player) &&
            within(
              {
                x: room.offsetX - roomSize.x / 2,
                y: room.offsetY - roomSize.y / 2,
              },
              {
                x: room.offsetX + roomSize.x / 2,
                y: room.offsetY + roomSize.y / 2,
              },
              player[POSITION],
              size
            )
        );
  }
  tutorialRooms.forEach(({ name, offsetX, offsetY, quest, waves }) => {
    const topLeft = {
      x: offsetX - roomSize.x * 0.5,
      y: offsetY - roomSize.y * 0.5,
    };
    const bottomRight = {
      x: offsetX + roomSize.x * 0.5,
      y: offsetY + roomSize.y * 0.5,
    };
    step({
      stage,
      name,
      forceEnter: () => {
        if (
          [name, "fight", "death"].includes(state.args.step) ||
          state.args.memory.changed
        )
          return false;
        if (world.metadata.warpPlayer) {
          if (state.args.memory.visitedRooms?.includes(name))
            return false;
          const candidate = world
            .getEntities([PLAYER, POSITION, VIEWABLE, LIGHT, SPAWNABLE])
            .find(
              (player) =>
                player[PLAYER].connected !== false &&
                !isDead(world, player) &&
                within(topLeft, bottomRight, player[POSITION], size)
            );
          if (!candidate) return false;
          heroEntity = candidate;
          return true;
        }
        return (
          !!heroEntity &&
          !isDead(world, heroEntity) &&
          within(topLeft, bottomRight, heroEntity[POSITION], size)
        );
      },
      onEnter: () => {
        writing(state.args.memory).changed = true;
        if (
          world.metadata.warpPlayer &&
          !state.args.memory.visitedRooms?.includes(name)
        )
          writing((writing(state.args.memory).visitedRooms ||= [])).push(name);

        writing(entity[VIEWABLE]).active = true;

        if (!world.metadata.warpPlayer) {
          revealRoom(world, topLeft, bottomRight);
          world
            .getEntities([IDENTIFIABLE])
            .filter((entity) => entity[IDENTIFIABLE].name === `${name}:float`)
            .forEach((entity) => disposeEntity(world, entity));
        }

        if (heroEntity && quest && !world.metadata.warpPlayer)
          questSequence(world, heroEntity, quest, {});

        moveEntity(world, entity, {
          x: offsetX,
          y: offsetY,
        });
        return true;
      },
      isCompleted: () =>
        !!heroEntity &&
        !getLockable(world, heroEntity[POSITION]) &&
        stage.state.args.step === name,
      onLeave: () => {
        writing(state.args.memory).changed = false;
        return "wait";
      },
    });

    // Revealing the room and starting its encounter are separate events.
    // Either player can start it, even after another player has visited.
    if (state.args.step !== "wait" || (!waves && name !== "north4")) return;
    const center = { x: offsetX, y: offsetY };
    const player = getClosestPlayer(world, center, [VIEWABLE, LIGHT, SPAWNABLE], position =>
      within(add(topLeft, { x: 1, y: 1 }), add(bottomRight, { x: -1, y: -1 }), position, size));
    if (!player) return;
    if (waves) {
      if (world.getEntityById(state.args.memory.waveKey)?.INVENTORY?.items.length) return;
      let started = false;
      for (const { position, types } of waves) {
        const spawner = getCellEntities(world, position).find(
          e => e.SPRITE?.id === enemySpawner.id && e.BEHAVIOUR?.patterns.length === 0
        );
        if (!spawner?.BEHAVIOUR) continue;
        writing(spawner.BEHAVIOUR).patterns = [{ name: "spawner", memory: { types: [...types], name } }];
        if (!spawner.IDENTIFIABLE) setIdentifier(world, spawner, `${name}:spawner`);
        started = true;
      }
      if (!started) return;
    } else {
      const boss = world.getEntityById(state.args.memory.boss);
      if (!boss || isDead(world, boss) ||
          !boss.BEHAVIOUR?.patterns.some(p => p.name === "bandit_camp" && p.memory.engaged)) return;
    }
    for (const y of [-0.5, 0.5]) {
      const blocker = createCell(world, { x: offsetX, y: roomSize.y * y + offsetY }, "mountain", "visible").cell;
      setIdentifier(world, blocker, `${name}:blocker`);
    }
    for (const barrier of createRoomBarrier(world, center))
      setIdentifier(world, barrier, `${name}:barrier`);
    heroEntity = player;
    writing(state.args.memory).room = { name, offsetX, offsetY };
    writing(state.args);
    state.args.step = "fight";
  });

  step({
    stage,
    name: "fight",
    isCompleted: () => {
      if (!heroEntity || isRespawning(world, heroEntity)) return true;
      if (state.args.memory.room.name !== "north4")
        return !getIdentifier(world, `${state.args.memory.room.name}:spawner`);
      const boss = world.getEntityById(state.args.memory.boss);
      return !boss || isDead(world, boss);
    },
    onLeave: () => {
      // despawn previous mobs
      world
        .getEntities([IDENTIFIABLE])
        .filter(
          (entity) =>
            entity[IDENTIFIABLE].name === `${state.args.memory.room?.name}:mob`
        )
        .forEach((entity) => {
          disposeEntity(world, entity);
        });

      // deactivate spawners
      world.getEntities([BEHAVIOUR]).forEach((entity) => {
        if (entity[IDENTIFIABLE]?.name === `${state.args.memory.room.name}:spawner`) {
          writing(entity[BEHAVIOUR]).patterns = [];
        }
      });

      // unblock entrances and remove barrier
      world
        .getEntities([IDENTIFIABLE])
        .filter(
          (entity) =>
            entity[IDENTIFIABLE].name ===
              `${state.args.memory.room?.name}:blocker` ||
            entity[IDENTIFIABLE].name ===
              `${state.args.memory.room?.name}:barrier`
        )
        .forEach((entity) => {
          disposeEntity(world, entity);
        });

      writing(state.args.memory).room = undefined;
      return "wait";
    },
  });

  step({
    stage,
    name: "death",
    forceEnter: () =>
      !!heroEntity &&
      isGhost(world, heroEntity) &&
      heroEntity[MOVABLE]?.flying &&
      state.args.step !== "death",
    onEnter: () => {
      writing(entity[VIEWABLE]).active = false;
      return true;
    },
    isCompleted: () => !!heroEntity && !isDead(world, heroEntity),
    onLeave: () => START_STEP,
  });

  return { finished: stage.finished, updated: stage.updated };
};

export const earthTownNpc: Sequence<NpcSequence> = (world, entity, state) => {
  const stage: QuestStage<NpcSequence> = {
    world,
    entity,
    state,
    finished: false,
    updated: false,
  };
  const size = world.metadata.gameEntity[LEVEL].size;
  const { topLeft, bottomRight, spawn } = state.args.memory;

  const heroEntity = getScriptPlayer(world, entity, [
    POSITION,
    VIEWABLE,
    LIGHT,
    SPAWNABLE,
  ]);

  step({
    stage,
    name: START_STEP,
    isCompleted: () =>
      !!heroEntity && within(topLeft, bottomRight, heroEntity[POSITION], size),
    onLeave: () => {
      if (heroEntity) {
        writing(heroEntity[SPAWNABLE]).position = { ...spawn };
        const spawnEntity = getIdentifier(world, "spawn");
        if (spawnEntity) {
          moveEntity(world, spawnEntity, heroEntity[SPAWNABLE].position);
          setNeedle(world, spawnEntity);
        }

        queueMessage(world, heroEntity, {
          line: createText("Spawn updated!", colors.black, colors.lime),
          orientation: "up",
          fast: false,
          delay: 0,
        });
      }

      return END_STEP;
    },
  });

  return { finished: stage.finished, updated: stage.updated };
};

const spellChoices: Deal["item"][] = [
  {
    spell: "wave",
    material: "wood",
    amount: 1,
  },
  {
    spell: "beam",
    material: "wood",
    amount: 1,
  },
  {
    spell: "trap",
    material: "wood",
    amount: 1,
  },
  {
    spell: "dash",
    material: "wood",
    amount: 1,
  },
];

const skillChoices: Deal["item"][] = [
  {
    weapon: "spear",
    skill: "spear",
    material: "wood",
    amount: 1,
  },
  {
    weapon: "wand",
    skill: "wand",
    material: "wood",
    amount: 1,
  },
  {
    skill: "bow",
    material: "wood",
    amount: 1,
  },
  {
    skill: "slash",
    material: "wood",
    amount: 1,
  },
  {
    skill: "zap",
    material: "wood",
    amount: 1,
  },
  {
    skill: "block",
    material: "wood",
    amount: 1,
  },
  {
    skill: "totem",
    material: "wood",
    amount: 1,
  },
];

const toolGuide = () => [
  [
    ...centerSprites(
      [farming, ...createText("Farming", colors.green)],
      frameWidth - 2,
      swirl
    ),
  ],
  [
    ...createText("Dig "),
    soil,
    ...createText("Soil", colors.grey),
    ...createText(" and"),
  ],
  [
    ...createText("use "),
    ...createText("water", colors.blue),
    ...createText(" "),
    ...createItemName({ consume: "bucket", material: "iron" }),
  ],
  [
    ...createText("to plant "),
    grain,
    flowerDrop,
    berryDrop,
    ...createText("Seed", colors.grey),
    ...createText("."),
  ],
  [],
  [
    ...centerSprites(
      [logging, ...createText("Logging", colors.green)],
      frameWidth - 2,
      swirl
    ),
  ],
  [
    ...createText("Fell "),
    tree1,
    tree2,
    ...createText("Trees", colors.grey),
    ...createText(" and"),
  ],
  [
    ...createText("use "),
    ...createItemName({ stackable: "resource", material: "wood" }),
    ...createText(" to"),
  ],
  [
    ...createText("brew "),
    getItemSprite({
      consume: "potion",
      material: "gold",
      stat: "hp",
    }),
    ...createItemName({
      consume: "potion",
      material: "gold",
      stat: "mp",
    }),
    ...createText("s", colors.grey),
    ...createText("."),
  ],
  [],
  [
    ...centerSprites(
      [fishing, ...createText("Fishing", colors.green)],
      frameWidth - 2,
      swirl
    ),
  ],
  [
    ...createText("Use a "),
    ...createItemName({ stackable: "worm" }),
    ...createText(" to"),
  ],
  [
    ...createText("bait "),
    salmon,
    cod,
    ...createText("Fish", colors.grey),
    ...createText(" near"),
  ],
  [
    ...createText("water "),
    maxCountable(bubble),
    ...createText("Bubbles", colors.blue),
    ...createText("."),
  ],
];

export const earthChiefNpc: Sequence<NpcSequence> = (world, entity, state) => {
  const stage: QuestStage<NpcSequence> = {
    world,
    entity,
    state,
    finished: false,
    updated: false,
  };
  const druidEntity = getIdentifier(world, "earthDruid");
  const smithEntity = getIdentifier(world, "earthSmith");
  const fireGateGuardEntity = getIdentifierAndComponents(
    world,
    "fireGateGuard",
    [POSITION]
  );

  step({
    stage,
    name: START_STEP,
    isCompleted: () => true,
    onLeave: () => "compass",
  });

  step({
    stage,
    name: "compass",
    onEnter: () => {
      createPopup(world, entity, {
        deals: [
          {
            item: {
              accessory: "compass",
              material: "iron",
              amount: 1,
            },
            stock: 1,
            prices: [],
          },
          {
            item: {
              stat: "xp",
              amount: 3,
            },
            stock: 1,
            prices: [],
          },
        ],
        lines: [
          [
            createText("Welcome to the"),
            [...createText("earth", colors.lime), ...createText(" town! I am")],
            [
              ...createText("the "),
              ...createText("Chief", colors.green),
              ...createText("."),
            ],
            [],
            createText("I have something"),
            createText("for you:"),
            [],
            [
              ...createText("A "),
              ...createItemName({ accessory: "compass", material: "iron" }),
              ...createText("."),
            ],
            [],
            createText("It points to your"),
            createText("spawn, follow it"),
            createText("if you get lost."),
            [],
            createText("See bottom right"),
            createText("of your screen."),
          ],
        ],
        questId: "compass",
        tabs: ["quest"],
      });
      return true;
    },
    isCompleted: () => !hasPendingPopup(entity),
    onLeave: () => "wood",
  });

  step({
    stage,
    name: "wood",
    onEnter: () => {
      // set new quests for chief and druid
      createPopup(world, entity, {
        deals: [
          {
            item: {
              stat: "xp",
              amount: 3,
            },
            stock: 1,
            prices: [{ stackable: "resource", material: "wood", amount: 1 }],
          },
          {
            item: {
              consume: "key",
              material: "iron",
              amount: 1,
            },
            stock: 1,
            prices: [],
          },
        ],
        choices: [
          { tool: "shovel", material: "wood", amount: 1 },
          { tool: "axe", material: "wood", amount: 1 },
          { tool: "hook", material: "wood", amount: 1 },
        ],
        lines: [
          [
            createText("Gathering is the"),
            createText("key to survive."),
            [],
            createText("For now, please"),
            [
              ...createText("collect "),
              ...createItemText({ stackable: "stick", amount: 10 }),
            ],
            [
              ...createText("and craft "),
              ...createItemText({
                stackable: "resource",
                material: "wood",
                amount: 1,
              }),
            ],
            [
              ...createText("at the "),
              bench,
              ...createText("Bench", colors.grey),
              ...createText("."),
            ],
            [],
            createText("Then you can pick"),
            createText("one of the tools:"),
            [],
            ...toolGuide(),
          ],
        ],
        questId: "wood",
        tabs: ["quest"],
      });

      if (druidEntity) {
        const questItem: Omit<Item, "carrier" | "bound"> = choice(
          {
            consume: "potion",
            material: "wood",
            stat: "hp",
            amount: 5,
          },
          {
            consume: "potion",
            material: "wood",
            stat: "mp",
            amount: 5,
          }
        );
        createPopup(world, druidEntity, {
          deals: [
            {
              item: {
                stat: "xp",
                amount: 3,
              },
              stock: 1,
              prices: [questItem],
            },
            {
              item: {
                stackable: "resource",
                material: "iron",
                amount: 1,
              },
              stock: 1,
              prices: [],
            },
          ],
          focuses: [],
          lines: [
            [
              createText("Hello stranger!"),
              [
                ...createText("My name is "),
                ...createText("Druid", colors.green),
                ...createText("."),
              ],
              [],
              createText("I can help you"),
              [
                ...createText("with "),
                brew,
                ...createText("Brewing", colors.grey),
                ...createText("."),
              ],
              [],
              createText("Could you make me"),
              [...createItemText(questItem), ...createText("?")],
              [],
              [
                ...createText("Craft "),
                ...createItemText({
                  stackable: "resource",
                  material: "wood",
                  amount: 1,
                }),
                ...createText(","),
              ],
              [
                ...createText("buy "),
                ...createItemText({
                  stackable: "ore",
                  amount: 1,
                }),
                ...createText(" and"),
              ],
              [
                ...createText("find a "),
                ...createItemText({
                  stackable: questItem.stat === "hp" ? "apple" : "shroom",
                  amount: 1,
                }),
                ...createText(","),
              ],
              createText("then combine all."),
              [],
              [
                ...createText("Use the "),
                kettle,
                ...createText("Kettle", colors.grey),
              ],
              createText("next to me."),
            ],
          ],
          questId: "earthDruid",
          tabs: ["quest"],
        });
        npcSequence(world, druidEntity, "earthDruidNpc", {});
      }

      return true;
    },
    isCompleted: () => !hasPendingPopup(entity),
    onLeave: () => "plants",
  });

  step({
    stage,
    name: "plants",
    onEnter: () => {
      // set new quest for chief
      createPopup(world, entity, {
        deals: [
          {
            item: {
              stat: "xp",
              amount: 5,
            },
            stock: 1,
            prices: [{ stackable: "sapling", amount: 5 }],
          },
          {
            item: {
              stackable: "resource",
              material: "iron",
              amount: 1,
            },
            stock: 1,
            prices: [],
          },
        ],
        choices: [{ offhand: "shield", material: "wood", amount: 1 }, ...spellChoices],
        lines: [
          [
            createText("There have been a"),
            createText("few dangerous"),
            [
              getUnitSprite("rose"),
              getUnitSprite("clover"),
              getUnitSprite("violet"),
              ...createText("Plants", colors.maroon),
              ...createText(" around."),
            ],
            [],
            createText("Fight them and"),
            [
              ...createText("get "),
              ...createItemText({
                stackable: "sapling",
                amount: 5,
              }),
              ...createText(", or"),
            ],
            [
              brew,
              ...createText("Brew", colors.grey),
              ...createText(" from "),
              ...createItemName({ stackable: "leaf" }),
            ],
            [
              ...createText("at the "),
              kettle,
              ...createText("Kettle", colors.grey),
              ...createText("."),
            ],
          ],
        ],
        questId: "plants",
        tabs: ["quest"],
      });

      return true;
    },
    isCompleted: () => !hasPendingPopup(entity),
    onLeave: () => "ilex",
  });

  step({
    stage,
    name: "ilex",
    onEnter: () => {
      // set new quests for chief and druid
      createPopup(world, entity, {
        targets: [{ amount: 1, unit: "ilexElite" }],
        focuses: [{ identifier: "ilex_elite", highlight: "enemy" }],
        deals: [
          {
            item: {
              stat: "xp",
              amount: 5,
            },
            stock: 1,
            prices: [],
          },
          {
            item: {
              consume: "key",
              material: "gold",
              amount: 1,
            },
            stock: 1,
            prices: [],
          },
          {
            item: {
              stackable: "resource",
              material: "iron",
              amount: 1,
            },
            stock: 1,
            prices: [],
          },
        ],
        choices: skillChoices,
        lines: [
          [
            createText("Great you got rid"),
            [
              ...createText("of the "),
              getUnitSprite("rose"),
              getUnitSprite("clover"),
              getUnitSprite("violet"),
              ...createText("Plants", colors.maroon),
              ...createText("!"),
            ],
            [],
            createText("Can you fight the"),
            [...createText("Ilex", colors.maroon), ...createText(" for us?")],
            [],
            centerSprites(repeat(ilex, 3), frameWidth - 2),
            centerSprites([ilex, ironChest, ilex], frameWidth - 2),
            centerSprites(repeat(ilex, 3), frameWidth - 2),
            [],
            [...createText("Talk to "), ...createUnitName("earthTrader")],
            [
              ...createText("and "),
              ...createUnitName("earthDruid"),
              ...createText(" to get"),
            ],
            [
              ...createText("some "),
              ...createItemName({
                consume: "potion",
                material: "wood",
                stat: "hp",
              }),
              ...createText("s", colors.grey),
              ...createText("."),
            ],
          ],
        ],
        questId: "ilex",
        tabs: ["quest"],
      });

      if (smithEntity) {
        const questItem: Omit<Item, "bound" | "carrier"> = choice(
          { stackable: "apple", amount: 5 },
          { stackable: "shroom", amount: 5 },
          { stackable: "fruit", amount: 2 },
          { stackable: "herb", amount: 2 },
          { stackable: "banana", amount: 1 },
          { stackable: "coconut", amount: 1 }
        );

        createPopup(world, smithEntity, {
          deals: [
            {
              item: {
                stat: "xp",
                amount: 3,
              },
              stock: 1,
              prices: [questItem],
            },
            {
              item: {
                stackable: "coin",
                amount: 5,
              },
              stock: 1,
              prices: [],
            },
            {
              item: {
                stackable: "resource",
                material: "iron",
                amount: 1,
              },
              stock: 1,
              prices: [],
            },
          ],
          choices: [],
          lines: [
            [
              createText("Hey mate! My name"),
              [
                ...createText("is "),
                ...createText("Smith", colors.green),
                ...createText(", and I"),
              ],
              createText("can teach about"),
              [
                forge,
                ...createText("Forging", colors.silver),
                ...createText("."),
              ],
              [],
              createText("But first, get me"),
              [...createItemText(questItem), ...createText(".")],
            ],
          ],
          questId: "earthSmith",
          tabs: ["quest"],
        });
        npcSequence(world, smithEntity, "earthSmithNpc", {});
      }
      return true;
    },
    isCompleted: () => !hasPendingPopup(entity),
    onLeave: () => "oak",
  });

  step({
    stage,
    name: "oak",
    onEnter: () => {
      // set oak quest for chief
      createPopup(world, entity, {
        targets: [{ amount: 1, unit: "oakBoss" }],
        focuses: [{ identifier: "oak_boss", highlight: "enemy" }],
        deals: [
          {
            item: {
              stackable: "coin",
              amount: 50,
            },
            stock: 1,
            prices: [],
          },
          {
            item: {
              stackable: "letter",
              amount: 1,
            },
            stock: 1,
            prices: [],
          },
        ],
        choices: [
          { accessory: "boots", material: "wood", amount: 1 },
          { accessory: "torch", material: "wood", amount: 1 },
          { accessory: "map", material: "gold", amount: 1 },
        ],
        lines: [
          [
            createText("We appreciate you"),
            createText("helped us fight"),
            [
              ...createText("the "),
              ...createUnitName("ilexElite"),
              ...createText("."),
            ],
            [],
            createText("Can you help us"),
            [
              ...createText("defeat the "),
              ...createText("Oak", colors.maroon),
              ...createText("?"),
            ],
            [],
            [
              ...repeat(none, 3),
              getOrientedSprite(oakLeaves, "left"),
              oakLeaves,
              getOrientedSprite(oakLeaves, "right"),
            ],
            [
              ...repeat(none, 2),
              getOrientedSprite(oakLeaves, "left"),
              oakLeaves,
              oakLeaves,
              oakLeaves,
              getOrientedSprite(oakLeaves, "right"),
            ],
            [
              ...repeat(none, 2),
              getOrientedSprite(oakLeaves, "down"),
              oakLeaves,
              oakLeaves,
              oakLeaves,
              getOrientedSprite(oakLeaves, "down"),
              ...createText(" <- evil", colors.red),
            ],
            [
              ...repeat(none, 4),
              getOrientedSprite(oakStem, choice("left", "right")),
            ],
            [...repeat(none, 4), getOrientedSprite(oakStem, "down")],
            [],
            [...createText("Go to the "), ...createUnitName("earthSmith")],
            createText("and forge an iron"),
            [
              ...createItemName({ weapon: "sword", material: "iron" }),
              ...createText(" to become"),
            ],
            createText("stronger."),
            [],
            [...createText("Good luck! "), parseSprite("\x0a\u0102")],
          ],
        ],
        questId: "oak",
        tabs: ["quest"],
      });
      return true;
    },
    isCompleted: () => !hasPendingPopup(entity),
    onLeave: () => "haven",
  });

  step({
    stage,
    name: "haven",
    onEnter: () => {
      // set guard note quest for chief
      createPopup(world, entity, {
        targets: [{ amount: 1, unit: "fireGateGuard" }],
        focuses: [
          {
            identifier: "fireGateGuard",
            highlight: "quest",
            quadrant: fireGateGuardEntity && { x: 0, y: 0 },
          },
        ],
        lines: [
          [
            [...createText("Finally, the "), ...createUnitName("oakBoss")],
            createText("has been slain!"),
            [],
            createText("Please bring the"),
            [
              ...createItemName({ stackable: "letter" }),
              ...createText(" to the"),
            ],
            [...createText("fire", colors.red), ...createText(" haven and")],
            createText("report the news."),
          ],
        ],
        questId: "haven",
        tabs: ["quest"],
      });
      return true;
    },
    // wait for quest to attach
    isCompleted: () => !!fireGateGuardEntity?.[POPUP],
    onLeave: () => "guard",
  });

  step({
    stage,
    name: "guard",
    isCompleted: () => !hasPendingPopup(fireGateGuardEntity),
    onLeave: () => {
      if (!world.metadata.warpPlayer) removePopup(world, entity);
      return END_STEP;
    },
  });

  return { finished: stage.finished, updated: stage.updated };
};

export const earthDruidNpc: Sequence<NpcSequence> = (world, entity, state) => {
  const stage: QuestStage<NpcSequence> = {
    world,
    entity,
    state,
    finished: false,
    updated: false,
  };
  const kettleEntity = getIdentifier(world, "earth_kettle");

  step({
    stage,
    name: START_STEP,
    isCompleted: () => isShowingPopup(world, entity),
    onLeave: () => {
      if (kettleEntity) {
        createPopup(world, kettleEntity, {
          recipes: brewingRecipes,
          tabs: ["brew"],
        });
      }

      return "quest";
    },
  });

  step({
    stage,
    name: "quest",
    isCompleted: () => !hasPendingPopup(entity),
    onLeave: () => {
      createPopup(world, entity, {
        lines: [
          [
            [brew, ...createText("Brewing", colors.silver)],
            repeat(swirl, frameWidth - 2),
            [],
            createText("Gather some items"),
            [
              ...createText("like "),
              ...createItemName({ stackable: "leaf" }),
              ...createText(" or"),
            ],
            [...createItemName({ stackable: "berry" }), ...createText(".")],
            [],
            createText("Then go to the"),
            [
              kettle,
              ...createText("Kettle", colors.grey),
              ...createText(" to view"),
            ],
            createText("and pick recipes."),
            [],
            ...centerLayer(
              [
                [
                  ...repeat(none, 9),
                  ...createItemText(
                    { stackable: "berry", amount: 10 },
                    colors.grey,
                    "short"
                  ),
                  ...createText(" = "),
                  ...createItemText(
                    { stackable: "fruit", amount: 1 },
                    colors.grey,
                    "short"
                  ),
                ],
                [],
                [
                  ...createItemText(
                    { stackable: "berry", amount: 3 },
                    colors.grey,
                    "short"
                  ),
                  ...createText(" + "),
                  ...createItemText(
                    {
                      stackable: "resource",
                      material: "wood",
                      amount: 1,
                    },
                    colors.grey,
                    "short"
                  ),
                  ...createText(" + "),
                  ...createItemText(
                    { stackable: "ore", amount: 1 },
                    colors.grey,
                    "short"
                  ),
                  ...createText(" ="),
                  ...createItemText(
                    {
                      consume: "potion",
                      material: "wood",
                      stat: "hp",
                      amount: 10,
                    },
                    colors.grey,
                    "short"
                  ),
                ],
                [],
                [
                  ...createItemText(
                    { stackable: "fruit", amount: 1 },
                    colors.grey,
                    "short"
                  ),
                  ...createText(" + "),
                  ...createItemText(
                    {
                      stackable: "resource",
                      material: "wood",
                      amount: 3,
                    },
                    colors.grey,
                    "short"
                  ),
                  ...createText(" + "),
                  ...createItemText(
                    { stackable: "ore", amount: 1 },
                    colors.grey,
                    "short"
                  ),
                  ...createText(" ="),
                  ...createItemText(
                    {
                      consume: "potion",
                      material: "iron",
                      stat: "hp",
                      amount: 10,
                    },
                    colors.grey,
                    "short"
                  ),
                ],
                [],
                [
                  ...createItemText(
                    { stackable: "shroom", amount: 1 },
                    colors.grey,
                    "short"
                  ),
                  ...createText(" + "),
                  ...createItemText(
                    {
                      stackable: "resource",
                      material: "wood",
                      amount: 1,
                    },
                    colors.grey,
                    "short"
                  ),
                  ...createText(" + "),
                  ...createItemText(
                    { stackable: "ore", amount: 1 },
                    colors.grey,
                    "short"
                  ),
                  ...createText(" ="),
                  ...createItemText(
                    {
                      consume: "potion",
                      material: "wood",
                      stat: "mp",
                      amount: 10,
                    },
                    colors.grey,
                    "short"
                  ),
                ],
              ],
              frameWidth - 2
            ),
            [],
          ],
        ],
        tabs: ["talk"],
      });

      return END_STEP;
    },
  });

  return { finished: stage.finished, updated: stage.updated };
};

export const earthSmithNpc: Sequence<NpcSequence> = (world, entity, state) => {
  const stage: QuestStage<NpcSequence> = {
    world,
    entity,
    state,
    finished: false,
    updated: false,
  };
  const anvilEntity = getIdentifier(world, "earth_anvil");

  step({
    stage,
    name: START_STEP,
    isCompleted: () => !hasPendingPopup(entity),
    onLeave: () => {
      if (anvilEntity) {
        createPopup(world, anvilEntity, {
          tabs: ["forge"],
        });
      }

      return "talk";
    },
  });

  step({
    stage,
    name: "talk",
    onEnter: () => {
      createPopup(world, entity, {
        lines: [
          [
            [forge, ...createText("Forging", colors.silver)],
            repeat(swirl, frameWidth - 2),
            [],
            [
              ...createText("With an "),
              anvil,
              ...createText("Anvil", colors.grey),
            ],
            createText("you can forge the"),
            createText("gear you hold."),
            [],
            [
              ...createText("View "),
              ...addBackground(createText(" GEAR "), colors.grey, "▄"),
              ...createText(" by"),
            ],
            isTouch
              ? [
                  ...createText("tapping on "),
                  ...createButton("BAG", 5, false, false, false, "white"),
                  ...createText("."),
                ]
              : [
                  ...createText("pressing "),
                  ...createText("[i]", colors.grey),
                  ...createText("."),
                ],
            [],
            createText("Select some gear"),
            createText("and add it with"),
            createText("material to make"),
            createText("it stronger."),
            [],
            ...centerLayer(
              [
                [
                  sword.wood.default,
                  waveSpell.wood.default,
                  bow.wood.default,
                  boots.wood.default,
                  ...createText(" + 5"),
                  iron,
                  ...parseSprites(" = "),
                  sword.iron.default,
                  waveSpell.iron.default,
                  bow.iron.default,
                  boots.iron.default,
                ],
                [],
                [
                  sword.wood.default,
                  waveSpell.wood.default,
                  ...createText(" + 1"),
                  spirit.wood.earth,
                  ...parseSprites(" = "),
                  sword.wood.earth,
                  waveSpell.wood.earth,
                ],
                [],
                [
                  sword.wood.earth,
                  waveSpell.wood.earth,
                  ...createText(" + 5"),
                  iron,
                  ...parseSprites(" = "),
                  sword.iron.earth,
                  waveSpell.iron.earth,
                ],
                [],
                [
                  sword.iron.default,
                  waveSpell.iron.default,
                  bow.iron.default,
                  boots.iron.default,
                  ...createText(" + 5"),
                  gold,
                  ...parseSprites(" = "),
                  sword.gold.default,
                  waveSpell.gold.default,
                  bow.gold.default,
                  boots.gold.default,
                ],
              ],
              frameWidth - 2
            ),
            [],
          ],
        ],
        tabs: ["talk"],
      });

      return true;
    },
    isCompleted: () => !hasPendingPopup(entity),
    onLeave: () => END_STEP,
  });

  return { finished: stage.finished, updated: stage.updated };
};

export const fireHavenNpc: Sequence<NpcSequence> = (world, entity, state) => {
  const stage: QuestStage<NpcSequence> = {
    world,
    entity,
    state,
    finished: false,
    updated: false,
  };
  const size = world.metadata.gameEntity[LEVEL].size;
  const { spawn, center, radius, ratio } = state.args.memory;

  const heroEntity = getScriptPlayer(world, entity, [
    POSITION,
    VIEWABLE,
    LIGHT,
    SPAWNABLE,
  ]);

  step({
    stage,
    name: START_STEP,
    isCompleted: () =>
      !!heroEntity &&
      getDistance(center, heroEntity[POSITION], size, ratio) < radius,
    onLeave: () => {
      if (heroEntity) {
        writing(heroEntity[SPAWNABLE]).position = { ...spawn };
        const spawnEntity = getIdentifier(world, "spawn");
        if (spawnEntity) {
          moveEntity(world, spawnEntity, heroEntity[SPAWNABLE].position);
          setNeedle(world, spawnEntity);
        }

        queueMessage(world, heroEntity, {
          line: createText("Spawn updated!", colors.black, colors.lime),
          orientation: "up",
          fast: false,
          delay: 0,
        });
      }

      return END_STEP;
    },
  });

  return { finished: stage.finished, updated: stage.updated };
};

export const waterChiefNpc: Sequence<NpcSequence> = (world, entity, state) => {
  const stage = { world, entity, state, finished: false, updated: false };
  step({
    stage,
    name: START_STEP,
    onEnter: () => {
      createPopup(world, entity, {
        questId: "welcome",
        tabs: ["quest"],
        deals: questRewards(5, [{ stackable: "letter", amount: 1 }], false),
        choices: [
          { accessory: "map", material: "gold", amount: 1 },
          { accessory: "torch", material: "wood", amount: 1 },
          { accessory: "boots", material: "wood", amount: 1 },
        ],
        lines: [
          [
            createText("Finally someone"),
            createText("found us!"),
            [],
            waterWelcomeLine(),
            createText("town."),
            [],
            createText("Pick one item to"),
            createText("find us again."),
          ],
        ],
      });
      return true;
    },
    isCompleted: () => !hasPendingPopup(entity),
    onLeave: () => "books",
  });
  step({
    stage,
    name: "books",
    onEnter: () => {
      createPopup(world, entity, {
        questId: "books",
        tabs: ["quest"],
        deals: questRewards(10, [{ stackable: "book", amount: 3 }]),
        choices: [
          { tool: "axe", material: "wood", amount: 1 },
          { tool: "shovel", material: "wood", amount: 1 },
          { tool: "hook", material: "wood", amount: 1 },
        ],
        lines: [
          [
            createText("It has been tough"),
            createText("to defend against"),
            [
              ...createText("those "),
              getUnitSprite("banditRogue"),
              ...createText("Bandits", colors.maroon),
              ...createText("."),
            ],
            [],
            createText("And they stole"),
            [
              ...createText("our "),
              ...createItemName({ stackable: "book" }),
              ...createText("s", colors.grey),
              ...createText("!"),
            ],
            [],
            createText("Please take them"),
            [
              ...createText("from the "),
              goldChest,
              ...createText("Chest", colors.grey),
            ],
            banditCampLine(),
            [],
            createText("Then, choose one"),
            createText("more tool:"),
            [],
            ...toolGuide(),
          ],
        ],
      });
      return true;
    },
    isCompleted: () => !hasPendingPopup(entity),
    onLeave: () => "walls",
  });
  step({
    stage,
    name: "walls",
    onEnter: () => {
      createPopup(world, entity, {
        questId: "walls",
        tabs: ["quest"],
        deals: [
          ...questRewards(10, [
            ...waterWallMaterials,
            { stackable: choice("bread", "fruit", "herb"), amount: 20 },
            {
              consume: "potion",
              material: "iron",
              stat: choice("hp", "mp"),
              amount: 20,
            },
            { stackable: choice("sand", "gravel"), amount: 30 },
          ]),
          { item: { consume: "key", material: "diamond", amount: 1 }, stock: 1, prices: [] },
        ],
        choices: [
          ...spellChoices,
          ...skillChoices,
          { offhand: "shield", material: "wood", amount: 1 },
        ],
        lines: [
          [
            createText("Thank you for the"),
            createText("help."),
            [],
            createText("We tried to build"),
            createText("our town walls"),
            createText("but need items."),
            [],
            createText("Can you collect"),
            createText("them for us?"),
          ],
        ],
      });
      return true;
    },
    isCompleted: () => !hasPendingPopup(entity),
    onLeave: () => {
      startGiantQuest(world, entity);
      return END_STEP;
    },
  });
  return { finished: stage.finished, updated: stage.updated };
};

export const waterTraderNpc: Sequence<NpcSequence> = (world, entity, state) => {
  if (hasPendingPopup(entity)) return { finished: false, updated: false };
  createPopup(world, entity, {
    tabs: ["buy", "sell"],
    deals: state.args.memory.traderDeals ?? getTraderDeals(),
  });
  return { finished: true, updated: true };
};

export const fireChiefNpc: Sequence<NpcSequence> = (world, entity, state) => {
  const stage: QuestStage<NpcSequence> = {
    world,
    entity,
    state,
    finished: false,
    updated: false,
  };

  step({
    stage,
    name: START_STEP,
    isCompleted: () => true,
    onLeave: () => "golem",
  });

  step({
    stage,
    name: "golem",
    onEnter: () => {
      createPopup(world, entity, {
        deals: [
          {
            item: {
              stackable: "resource",
              material: "gold",
              amount: 1,
            },
            stock: 1,
            prices: [{ stackable: "golem", amount: 3 }],
          },
          {
            item: {
              stat: "xp",
              amount: 10,
            },
            stock: 1,
            prices: [],
          },
          {
            item: {
              tool: "pickaxe",
              material: "wood",
              amount: 1,
            },
            stock: 1,
            prices: [],
          },
        ],
        lines: [
          [
            createText("Greetings, I am"),
            [
              ...createText("the "),
              ...createText("Chief", colors.red),
              ...createText(" of "),
              ...createText("fire", colors.red),
            ],
            createText("haven."),
            [],
            createText("It's a dangerous"),
            createText("place, especially"),
            [
              ...createUnitName("golem"),
              ...createText("s", colors.maroon),
              ...createText(" nearby."),
            ],
            [],
            createText("Please, bring me"),
            [
              ...createItemText({
                stackable: "golem",
                amount: 3,
              }),
              ...createText(" from those"),
            ],
            createText("monsters."),
            [],
            createText("As a reward, you"),
            [
              ...createText("get a "),
              ...createItemName({
                tool: "pickaxe",
                material: "wood",
              }),
            ],
            [
              ...createText("for "),
              mining,
              ...createText("Mining", colors.green),
              ...createText("."),
            ],
          ],
        ],
        questId: "golem",
        tabs: ["quest"],
      });

      return true;
    },
    isCompleted: () => !hasPendingPopup(entity),
    onLeave: () => "nomad",
  });

  step({
    stage,
    name: "nomad",
    onEnter: () => {
      createPopup(world, entity, {
        targets: [{ unit: "fireNomad", amount: 1, identifier: "fireNomad" }],
        focuses: [
          {
            identifier: "fireNomad",
            highlight: "quest",
            quadrant: { x: 0, y: 0 },
          },
        ],
        deals: [
          {
            item: {
              stackable: "resource",
              material: "gold",
              amount: 1,
            },
            stock: 1,
            prices: [{ stackable: "schema", amount: 1 }],
          },
          {
            item: {
              stat: "xp",
              amount: 3,
            },
            stock: 1,
            prices: [],
          },
        ],
        choices: [
          {
            accessory: "ring",
            material: "wood",
            amount: 1,
          },
          {
            accessory: "amulet",
            material: "wood",
            amount: 1,
          },
        ],
        lines: [
          [
            createText("I need to ask you"),
            createText("for a favor..."),
            [],
            [...createText("Find the "), ...createUnitName("fireNomad")],
            createText("and take away the"),
            [
              ...createItemName({
                stackable: "schema",
              }),
              ...createText(" from him."),
            ],
            [],
            createText("We will need it"),
            createText("later!"),
            [],
            createText("He is not very"),
            createText("welcoming though."),
          ],
        ],
        questId: "nomad",
        tabs: ["quest"],
      });

      return true;
    },
    isCompleted: () => !hasPendingPopup(entity),
    onLeave: () => "worm",
  });

  step({
    stage,
    name: "worm",
    onEnter: () => {
      const cells: string[][] = world.metadata.gameEntity[LEVEL].cells;
      const caveX = cells.findIndex((column) => column.includes("worm_sign"));
      if (caveX >= 0)
        initializeCell(world, caveX, cells[caveX].indexOf("worm_sign"));
      createPopup(world, entity, {
        targets: [{ amount: 1, unit: "wormBoss" }],
        focuses: [{ identifier: "worm_sign", highlight: "quest" }],
        deals: [
          { item: { stackable: "coin", amount: 75 }, stock: 1, prices: [] },
          { item: { stat: "xp", amount: 10 }, stock: 1, prices: [] },
          { item: { stackable: "letter", amount: 1 }, stock: 1, prices: [] },
          {
            item: { tool: "hammer", material: "wood", amount: 1 },
            stock: 1,
            prices: [],
          },
        ],
        lines: [
          [
            createText("Legends tell of a"),
            [
              ...createText("deadly "),
              ...createItemName({ stackable: "worm" }),
              ...createText(" that"),
            ],
            createText("lives in a cave."),
            [],
            createText("Open the cave"),
            [
              ...createText("with a "),
              ...createItemName({ tool: "pickaxe", material: "wood" }),
              ...createText("."),
            ],
            [],
            createText("Craft a golden"),
            [
              ...createItemName(
                { weapon: "sword", material: "gold" },
                colors.yellow
              ),
              ...createText(" to fight"),
            ],
            createText("this monster!"),
          ],
        ],
        questId: "worm",
        tabs: ["quest"],
      });
      return true;
    },
    isCompleted: () => !hasPendingPopup(entity),
    onLeave: () => "boat",
  });

  step({
    stage,
    name: "boat",
    onEnter: () => {
      const boatParts = buildConstructions.find((construction) =>
        construction.variants.some((variant) => variant.cell === "boat")
      )!.parts;
      createPopup(world, entity, {
        targets: [{ unit: "waterChief", identifier: "waterChief", amount: 1 }],
        focuses: [{ identifier: "waterChief", highlight: "quest" }],
        lines: [
          [
            createText("Time to move on"),
            [
              ...createText("with a "),
              boat,
              ...createText("Boat.", colors.grey),
            ],
            [],
            [
              ...createText("Use this "),
              ...createItemName({ tool: "hammer", material: "wood" }),
              ...createText(","),
            ],
            [
              ...createText("craft "),
              ...createItemText(boatParts[0]),
              ...createText(" and"),
            ],
            [...createItemText(boatParts[1]), ...createText(".")],
            [],
            [
              ...createText("Place a "),
              plot,
              ...createText("Plot", colors.grey),
            ],
            createText("in shallow water."),
            [
              ...createText("Select "),
              repair,
              ...createText("Repair", colors.grey),
            ],
            createText("to build it."),
            [],
            createText("Sail to glacier"),
            createText("island. Give the"),
            [
              ...createItemName({ stackable: "letter" }),
              ...createText(" to its"),
            ],
            [...createUnitName("waterChief"), ...createText(".")],
          ],
        ],
        questId: "boat",
        tabs: ["quest"],
      });
      return true;
    },
    isCompleted: () => !hasPendingPopup(entity),
    onLeave: () => {
      return END_STEP;
    },
  });

  return { finished: stage.finished, updated: stage.updated };
};

export const fireJettyGuardNpc: Sequence<NpcSequence, "BEHAVIOUR" | "POSITION"> = (
  world,
  entity,
  state
) => {
  const hero = getScriptPlayer(world, entity, [POSITION]);
  const size = world.metadata.gameEntity[LEVEL].size;
  const memory = state.args.memory;
  writing(memory);
  memory.origin ||= copy(entity[POSITION]);
  if (
    entity[BEHAVIOUR].patterns.some(
      (pattern: Pattern) => pattern.name === "move"
    )
  )
    return { finished: false, updated: false };
  const nearby = (position: Position) =>
    getDistance(position, memory.origin, size, 1) <= 2;
  const near =
    hero &&
    (nearby(hero[POSITION]) ||
      world
        .getEntities([TAMEABLE, POSITION])
        .some(
          (pet) =>
            pet[TAMEABLE].owner === world.getEntityId(hero) &&
            !pet[TAMEABLE].ghost &&
            nearby(pet[POSITION])
        ));
  let target = memory.origin;
  if (near) {
    if (!memory.side || !isWalkable(world, memory.side, entity)) {
      const sides = [-1, 1].map((turn) =>
        combine(
          size,
          memory.origin,
          orientationPoints[rotateOrientation(memory.orientation, turn)]
        )
      );
      const free = sides.filter((position) =>
        isWalkable(world, position, entity)
      );
      writing(memory);
      memory.side = free.length
        ? free[random(0, free.length - 1, actorRandom(world, entity, "guard.side"))]
        : undefined;
    }
    target = memory.side;
  } else if (getDistance(entity[POSITION], memory.origin, size) === 0) {
    writing(memory);
    delete memory.side;
  }
  if (
    !target ||
    getDistance(entity[POSITION], target, size) === 0 ||
    !isWalkable(world, target, entity)
  )
    return { finished: false, updated: false };
  writing(entity[BEHAVIOUR].patterns).push({
    name: "move",
    memory: { targetPosition: copy(target) },
  });
  return { finished: false, updated: true };
};

export const fireGateGuardNpc: Sequence<NpcSequence> = (
  world,
  entity,
  state
) => {
  const stage: QuestStage<NpcSequence> = {
    world,
    entity,
    state,
    finished: false,
    updated: false,
  };
  const earthChiefEntity = getIdentifier(world, "earthChief");

  step({
    stage,
    name: START_STEP,
    isCompleted: () =>
      !!earthChiefEntity &&
      getSequence(world, earthChiefEntity, "npc")?.args.step === "haven",
    onLeave: () => "quest",
  });

  step({
    stage,
    name: "quest",
    onEnter: () => {
      createPopup(world, entity, {
        deals: [
          {
            item: {
              stackable: "resource",
              material: "gold",
              amount: 1,
            },
            stock: 1,
            prices: [{ stackable: "letter", amount: 1 }],
          },
          {
            item: {
              stat: "xp",
              amount: 5,
            },
            stock: 1,
            prices: [],
          },
        ],
        lines: [
          [
            createText("Hello traveller."),
            [],
            createText("I see..."),
            [],
            createText("You have a report"),
            [...createText("from the "), ...createText("earth", colors.lime)],
            [...createUnitName("earthChief"), ...createText(".")],
            [],
            createText("Wow, great news!"),
            [],
            createText("We have a similar"),
            createText("problem, can you"),
            createText("help us too?"),
          ],
        ],
        questId: "fireGateGuard",
        tabs: ["quest"],
      });

      return true;
    },
    isCompleted: () => !hasPendingPopup(entity),
    onLeave: () => END_STEP,
  });

  return { finished: stage.finished, updated: stage.updated };
};

export const fireSmithNpc: Sequence<NpcSequence> = (world, entity, state) => {
  const stage: QuestStage<NpcSequence> = {
    world,
    entity,
    state,
    finished: false,
    updated: false,
  };

  step({
    stage,
    name: START_STEP,
    isCompleted: () => true,
    onLeave: () => "quest",
  });

  step({
    stage,
    name: "quest",
    onEnter: () => {
      const questTarget: Target = choice(
        {
          amount: 10,
          unit: "goldPrism",
        },
        {
          amount: 8,
          unit: "goldEye",
        },
        {
          amount: 6,
          unit: "goldOrb",
        }
      );
      createPopup(world, entity, {
        targets: [questTarget],
        deals: [
          {
            item: {
              stackable: "resource",
              material: "gold",
              amount: 1,
            },
            stock: 1,
            prices: [],
          },
          {
            item: {
              stat: "xp",
              amount: 5,
            },
            stock: 1,
            prices: [],
          },
        ],
        lines: [
          [
            createText("You came here all"),
            createText("the way through"),
            createText("the desert?"),
            [],
            createText("Then I'm sure you"),
            createText("are brave enough"),
            createText("for this quest!"),
            [],
            [
              ...createText("Kill "),
              ...createText(questTarget.amount.toString(), colors.maroon),
              ...createUnitName(questTarget.unit),
              ...createText(" and"),
            ],
            createText("claim the reward."),
          ],
        ],
        questId: "fireSmith",
        tabs: ["quest"],
      });

      return true;
    },
    isCompleted: () => !hasPendingPopup(entity),
    onLeave: () => END_STEP,
  });

  return { finished: stage.finished, updated: stage.updated };
};

export const fireDruidNpc: Sequence<NpcSequence> = (world, entity, state) => {
  const stage: QuestStage<NpcSequence> = {
    world,
    entity,
    state,
    finished: false,
    updated: false,
  };

  step({
    stage,
    name: START_STEP,
    isCompleted: () => true,
    onLeave: () => "quest",
  });

  step({
    stage,
    name: "quest",
    onEnter: () => {
      const [questItem, description]: [
        Omit<Item, "carrier" | "bound">,
        Sprite[][] | undefined
      ] = choice(
        [{ stackable: "juice", amount: 2 }, undefined],
        [{ stackable: "curry", amount: 2 }, undefined],
        [
          { stackable: "crystal", amount: 2 },
          [
            [
              ...createText("Break some "),
              rock2,
              ...createText("Stone", colors.grey),
            ],
            [
              ...createText("to get "),
              ...createItemText({ stackable: "crystal", amount: 2 }),
              ...createText("."),
            ],
          ],
        ],
        [
          { stackable: "mineral", amount: 2 },
          [
            [
              ...createText("Break some "),
              rock1,
              ...createText("Stone", colors.grey),
            ],
            [
              ...createText("to get "),
              ...createItemText({ stackable: "mineral", amount: 2 }),
              ...createText("."),
            ],
          ],
        ],
        [
          { stackable: "thorn", amount: 30 },
          [
            [
              ...createText("Cut some "),
              cactus1,
              ...createText("Cactus", colors.grey),
            ],
            [
              ...createText("to get "),
              ...createItemText({ stackable: "thorn", amount: 30 }),
              ...createText("."),
            ],
          ],
        ],
        [
          { consume: "potion", material: "iron", stat: "hp", amount: 5 },
          undefined,
        ],
        [
          { consume: "potion", material: "iron", stat: "mp", amount: 5 },
          undefined,
        ]
      );
      createPopup(world, entity, {
        deals: [
          {
            item: {
              stackable: "resource",
              material: "gold",
              amount: 1,
            },
            stock: 1,
            prices: [questItem],
          },
          {
            item: {
              stat: "xp",
              amount: 5,
            },
            stock: 1,
            prices: [],
          },
        ],
        lines: [
          [
            createText("Life gets boring"),
            createText("here sometimes."),
            [],
            createText("And some items"),
            createText("are hard to get."),
            [],
            ...(description
              ? description
              : [
                  [
                    ...createText("Could you "),
                    brew,
                    ...createText("Brew", colors.grey),
                  ],
                  [...createItemText(questItem), ...createText(" for me?")],
                ]),
          ],
        ],
        questId: "fireDruid",
        tabs: ["quest"],
      });

      return true;
    },
    isCompleted: () => !hasPendingPopup(entity),
    onLeave: () => END_STEP,
  });

  return { finished: stage.finished, updated: stage.updated };
};

export const fireNomadNpc: Sequence<NpcSequence, "BEHAVIOUR" | "MELEE" | "POSITION" | "TOOLTIP"> = (world, entity, state) => {
  const stage: QuestStage<NpcSequence> = {
    world,
    entity,
    state,
    finished: false,
    updated: false,
  };

  const size = world.metadata.gameEntity[LEVEL].size;
  const generation = world.metadata.gameEntity[RENDERABLE].generation;
  const nomadChest = getIdentifierAndComponents(world, "nomadChest", [STATS]);
  // A hostile or dead Nomad can no longer take deliveries. Leave his
  // original request at home, including a crop already chosen for this world.
  const memory = state.args.memory;
  if (world.metadata.warpPlayer && !memory.orders && (!nomadChest || isDead(world, entity))) {
    const orders = entities.createFloor(world, {
      FOG: { type: "object", visibility: "hidden" },
      LAYER: {},
      POSITION: copy(memory.origin),
      RENDERABLE: { generation: 0 },
      SPRITE: unitDefinitions.sign.sprite,
    });
    world.addComponentToEntity(orders, SEQUENCABLE, { states: {} });
    registerEntity(world, orders);
    writing(memory);
    memory.orders = world.getEntityId(orders);
    npcSequence(world, orders, "nomadOrdersNpc", {
      crop: memory.crop,
      previous: entity.POPUP?.previousQuests,
    });
    removePopup(world, entity);
  }
  const heroEntity = getScriptPlayer(world, entity, [POSITION]);
  const inArea =
    !!heroEntity &&
    !isDead(world, heroEntity) &&
    within(
      state.args.memory.topLeft,
      state.args.memory.bottomRight,
      heroEntity[POSITION],
      size
    );
  const farAway =
    !heroEntity ||
    getDistance(state.args.memory.origin, heroEntity[POSITION], size) > 15;
  const closeUp =
    !!heroEntity &&
    getDistance(entity[POSITION], heroEntity[POSITION], size) < 3;

  step({
    stage,
    name: START_STEP,
    isCompleted: () => true,
    onLeave: () => "watch",
  });

  step({
    stage,
    name: "warn",
    forceEnter: () =>
      !state.args.memory.warned &&
      !!nomadChest &&
      nomadChest[STATS].hp < nomadChest[STATS].maxHp,
    onEnter: () => {
      if (!heroEntity) return false;

      if (!world.metadata.warpPlayer && entity[POPUP]) {
        removePopup(world, entity);
      }
      writing(state.args.memory).warned = true;
      writing(entity[BEHAVIOUR]).patterns = [
        {
          name: "enrage",
          memory: {
            shout: "Don't touch!",
          },
        },
        {
          name: "unlock",
          memory: {
            target: world.getEntityId(state.args.memory.door),
          },
        },
        {
          name: "kill",
          memory: {
            target: world.getEntityId(heroEntity),
          },
        },
      ];
      return true;
    },
    isCompleted: () => entity[MELEE].hits > 0 || farAway,
    onLeave: () => {
      writing(state.args.memory).greetGeneration = generation;
      writing(entity[BEHAVIOUR]).patterns = [
        {
          name: "soothe",
          memory: {
            faction: "fire",
          },
        },
        {
          name: "move",
          memory: { targetPosition: state.args.memory.origin },
        },
      ];
      return state.args.memory.nextStep;
    },
  });

  step({
    stage,
    name: "rage",
    forceEnter: () =>
      !state.args.memory.chasing && (inArea || closeUp) && !nomadChest,
    onEnter: () => {
      if (!heroEntity) return false;

      if (!world.metadata.warpPlayer && entity[POPUP]) {
        removePopup(world, entity);
      }
      writing(state.args.memory).chasing = true;
      writing(entity[TOOLTIP]).dialogs = [];
      writing(entity[TOOLTIP]).override = undefined;
      writing(entity[TOOLTIP]).changed = true;
      writing(entity[BEHAVIOUR]).patterns = [
        {
          name: "enrage",
          memory: {
            shout: state.args.memory.raged ? undefined : "You thief\u0112",
          },
        },
        {
          name: "unlock",
          memory: {
            target: world.getEntityId(state.args.memory.door),
          },
        },
        {
          name: "kill",
          memory: {
            target: world.getEntityId(heroEntity),
          },
        },
      ];

      if (!state.args.memory.raged) {
        writing(state.args.memory).raged = true;
      }

      return true;
    },
    isCompleted: () =>
      !heroEntity || isDead(world, heroEntity) || (farAway && !closeUp),
    onLeave: () => {
      writing(state.args.memory).chasing = false;
      writing(entity[TOOLTIP]).override = undefined;
      writing(entity[TOOLTIP]).changed = true;
      writing(entity[BEHAVIOUR]).patterns = [
        {
          name: "move",
          memory: { targetPosition: state.args.memory.origin },
        },
      ];
      return "wait";
    },
  });

  step({
    stage,
    name: "watch",
    isCompleted: () => inArea,
    onLeave: () => {
      writing(state.args.memory).greetGeneration = generation;
      writing(entity[TOOLTIP]).dialogs = [createDialog("Who's there?")];
      writing(entity[TOOLTIP]).override = "visible";
      writing(entity[TOOLTIP]).changed = true;
      writing(state.args.memory).nextStep = "greet";
      return "greet";
    },
  });

  step({
    stage,
    name: "greet",
    isCompleted: () => generation > state.args.memory.greetGeneration + 8,
    onLeave: () => {
      writing(state.args.memory).greetGeneration = generation;
      writing(entity[TOOLTIP]).dialogs = [];
      writing(entity[TOOLTIP]).override = undefined;
      writing(entity[TOOLTIP]).changed = true;
      writing(state.args.memory).nextStep = "farm";
      return "farm";
    },
  });

  if (!memory.orders) nomadOrders(stage);

  step({
    stage,
    name: "wait",
  });

  return { finished: stage.finished, updated: stage.updated };
};

export const nomadOrdersNpc: Sequence<NpcSequence> = (world, entity, state) => {
  const stage = { world, entity, state, finished: false, updated: false };
  const previous = state.args.memory.previous;
  writing(state.args);
  if (state.args.step === START_STEP) state.args.step = previous?.length ? "schema" : "farm";
  nomadOrders(stage);
  if (previous && entity.POPUP) {
    writing(entity.POPUP).previousQuests = previous;
    delete writing(state.args.memory).previous;
  }
  return { finished: state.args.step === "wait", updated: stage.updated };
};

function nomadOrders(stage: QuestStage<NpcSequence>) {
  const { world, entity, state } = stage;
  step({
    stage,
    name: "farm",
    onEnter: () => {
      if (entity.POPUP?.questId === "farm") return true;
      const questItem: Omit<Item, "carrier" | "bound"> = writing(state.args.memory).crop ??= choice(
        { stackable: "berry", amount: 16 },
        { stackable: "flower", amount: 16 },
        { stackable: "spore", amount: 16 }
      );
      createPopup(world, entity, {
        deals: [
          {
            item: {
              stat: "xp",
              amount: 5,
            },
            stock: 1,
            prices: [questItem],
          },
        ],
        lines: [
          [
            createText("..."),
            [],
            createText("I don't like"),
            createText("visitors."),
            [],
            createText("So, what do you"),
            createText("want from me?"),
            [],
            createText("..."),
            [],
            createText("I see, you need"),
            [
              ...createText("the "),
              ...createItemName({ stackable: "schema" }),
              ...createText("."),
            ],
            [],
            createText("If you help me"),
            createText("with some things,"),
            createText("I will consider."),
            [],
            createText("Please bring me"),
            [...createItemText(questItem), ...createText(" for my")],
            createText("farm."),
          ],
        ],
        questId: "farm",
        tabs: ["quest"],
      });

      return true;
    },
    isCompleted: () => !hasPendingPopup(entity) && (!entity.BELONGABLE || !isEnemy(world, entity)),
    onLeave: () => {
      writing(state.args.memory).nextStep = "schema";
      return "schema";
    },
  });

  step({
    stage,
    name: "schema",
    onEnter: () => {
      if (entity.POPUP?.questId === "schema") return true;
      const nomadChest = getIdentifierAndComponents(world, "nomadChest", [STATS]);
      createPopup(world, entity, {
        deals: [
          {
            item: {
              stackable: "schema",
              amount: 1,
            },
            stock: 1,
            prices: [nomadSchemaPrice],
            carrier: !world.metadata.warpPlayer && nomadChest ? world.getEntityId(nomadChest) : undefined,
          },
          {
            item: {
              stat: "xp",
              amount: 3,
            },
            stock: 1,
            prices: [],
          },
        ],
        lines: [
          [
            createText("Only I have the"),
            [
              ...createItemName({ stackable: "schema" }),
              ...createText(" you want."),
            ],
            [],
            createText("It will cost you"),
            createText("a lot to get it."),
            [],
            ...nomadSchemaRequest(),
          ],
        ],
        questId: "schema",
        tabs: ["quest"],
      });

      return true;
    },
    isCompleted: () => !hasPendingPopup(entity),
    onLeave: () => {
      writing(state.args.memory).nextStep = "wait";
      return "wait";
    },
  });
}

export const worldNpc: Sequence<NpcSequence, "VIEWABLE"> = (world, entity, state) => {
  const stage: QuestStage<NpcSequence> = {
    world,
    entity,
    state,
    finished: false,
    updated: false,
  };
  const size = world.metadata.gameEntity[LEVEL].size;
  const { townPosition, townWidth, townHeight } = state.args.memory;

  const heroEntity = getScriptPlayer(world, entity, [
    POSITION,
    VIEWABLE,
    LIGHT,
    SPAWNABLE,
  ]);
  const soulEntity = world.getEntities([
    SOUL,
    INVENTORY,
    EQUIPPABLE,
    VIEWABLE,
    SPAWNABLE,
  ])[0];
  const bossEntity = getIdentifier(world, "chest_boss");
  const focusEntity = getIdentifier(world, "focus");
  const doorEntity = getIdentifier(world, "gate");
  const compassEntity = getIdentifierAndComponents(world, "compass", [ITEM]);

  if (!focusEntity || !doorEntity || !compassEntity) {
    return { finished: stage.finished, updated: stage.updated };
  }

  // clear area if player reached exit
  step({
    stage,
    name: START_STEP,
    isCompleted: () =>
      !!heroEntity &&
      heroEntity[POSITION].x === 0 &&
      heroEntity[POSITION].y === 5,
    onLeave: () => {
      if (!heroEntity) return "town";

      // set camera to player
      writing(entity[VIEWABLE]).active = false;
      writing(heroEntity[VIEWABLE]).active = true;

      // close door
      lockDoor(world, doorEntity);

      // set player light and spawn
      writing(heroEntity)[LIGHT] = { ...defaultLight };
      writing(heroEntity[SPAWNABLE]).position = { x: 0, y: 9 };
      writing(heroEntity[SPAWNABLE]).light = { ...defaultLight };

      const spawnEntity = getIdentifier(world, "spawn");
      if (spawnEntity) {
        moveEntity(world, spawnEntity, heroEntity[SPAWNABLE].position);
        setNeedle(world, spawnEntity);
      }

      // give player compass if not already done
      const compassCarrier = compassEntity[ITEM].carrier;
      if (compassCarrier !== world.getEntityId(heroEntity)) {
        const containerEntity = world.assertById(compassEntity[ITEM].carrier);
        collectItem(world, heroEntity, containerEntity);
      }

      // clear spawn area
      const menuRows = spawnArea.split("\n");
      const menuColumns = menuRows[0].split("");
      const size = world.metadata.gameEntity[LEVEL].size;
      for (
        let columnIndex = 0;
        columnIndex <= menuColumns.length;
        columnIndex += 1
      ) {
        for (let rowIndex = 0; rowIndex <= menuRows.length; rowIndex += 1) {
          const x = normalize(columnIndex - (menuColumns.length - 1) / 2, size);
          const y = normalize(rowIndex - (menuRows.length - 1) / 2, size);
          const cell = getCell(world, { x, y });
          const shouldDiscard = (y < 5 || y > 152) && (x < 11 || x > 149);
          forgetCell(world, x * size + y);
          let hasAir = false;
          Object.values(cell).forEach((cellEntity) => {
            // don't remove player and focus, and any unrelated entities
            if (
              cellEntity === heroEntity ||
              cellEntity === focusEntity ||
              cellEntity === entity ||
              cellEntity === spawnEntity ||
              hasComponent(cellEntity, VIEWABLE) ||
              !hasComponent(cellEntity, RENDERABLE) ||
              (hasComponent(cellEntity, CASTABLE) &&
                cellEntity[BELONGABLE]?.faction !== "nature")
            )
              return;

            if (!hasAir && cellEntity[FOG]?.type === "air") hasAir = true;

            if (shouldDiscard && cellEntity[FOG]?.type !== "air") {
              disposeEntity(world, cellEntity);
              return;
            }

            if (cellEntity[FOG]) writing(cellEntity[FOG]).visibility = "hidden";
            rerenderEntity(world, cellEntity);
          });

          // restore removed air particles
          if (!hasAir) {
            entities.createGround(world, {
              [FOG]: { visibility: "hidden", type: "air" },
              [POSITION]: { x, y },
              [RENDERABLE]: { generation: 0 },
              [SPRITE]: fog,
            });
          }
        }
      }

      // clear invisible walls
      for (let offset = 0; offset < 3; offset += 1) {
        const mountainEntity = getIdentifier(world, `mountain-${offset}`);
        disposeEntity(world, mountainEntity!);
      }

      // insert boss area
      insertArea(world, bossArea, 0, -2, true);

      return "town";
    },
  });

  step({
    stage,
    name: "town",
    isCompleted: () =>
      !!heroEntity &&
      Math.abs(signedDistance(heroEntity[POSITION].x, townPosition.x, size)) <
        townWidth / 2 &&
      Math.abs(signedDistance(heroEntity[POSITION].y, townPosition.y, size)) <
        townHeight / 2,
    onLeave: () => {
      if (!heroEntity) return "boss:wait";

      writing(heroEntity[SPAWNABLE]).position = add(townPosition, {
        x: 0,
        y: 1,
      });
      const spawnEntity = getIdentifier(world, "spawn");

      if (spawnEntity) {
        moveEntity(world, spawnEntity, heroEntity[SPAWNABLE].position);
        setNeedle(world, spawnEntity);
      }
      return "boss:wait";
    },
  });

  // initiate boss fight
  step({
    stage,
    name: "boss",
    forceEnter: () =>
      !!heroEntity &&
      heroEntity[POSITION].x === 0 &&
      heroEntity[POSITION].y === 3 &&
      state.args.step !== START_STEP,
    onEnter: () => {
      if (!heroEntity) return false;

      // set camera to room
      moveEntity(world, entity, { x: 0, y: -2 });
      writing(entity[VIEWABLE]).active = true;
      writing(entity[VIEWABLE]).fraction = undefined;
      writing(entity[VIEWABLE]).radius = 5.43;

      // lock door again
      lockDoor(world, doorEntity);

      // set player light
      writing(heroEntity[VIEWABLE]).active = false;
      writing(heroEntity)[LIGHT] = { ...spawnLight };
      rerenderEntity(world, heroEntity);

      return true;
    },
    isCompleted: () => !!heroEntity && isDead(world, heroEntity),
    onLeave: () => "soul",
  });

  // wait for player to respawn
  step({
    stage,
    name: "soul",
    isCompleted: () =>
      !!soulEntity && !!getSequence(world, soulEntity, "revive"),
    onLeave: () => {
      if (!soulEntity) return "reset";
      writing(entity[VIEWABLE]).active = false;
      writing(soulEntity[VIEWABLE]).active = true;
      writing(soulEntity[SPAWNABLE].viewable).active = true;
      return "reset";
    },
  });

  // reset boss and player after death
  step({
    stage,
    name: "reset",
    isCompleted: () => !!soulEntity && !!soulEntity[EQUIPPABLE].compass,
    onLeave: () => {
      // hide boss area again
      const bossRows = bossArea.split("\n");
      const bossWidth = bossRows[0].length;
      const bossHeight = bossRows.length;

      matrixFactory(bossWidth, bossHeight, (offsetX, offsetY) => {
        const x = normalize(offsetX - (bossWidth - 1) / 2, size);
        const y = normalize(offsetY - (bossHeight - 1) / 2 - 2, size);

        // leave entrance visible
        if (
          offsetY === bossHeight - 1 &&
          Math.abs(signedDistance(0, x, size)) <= 1
        )
          return;

        forgetCell(world, x * size + y);
        const cells = getCellEntities(world, { x, y });
        cells.forEach((cellEntity) => {
          if (!cellEntity[FOG]) return;

          writing(cellEntity[FOG]).visibility = "hidden";
          rerenderEntity(world, cellEntity);
        });

        if (cells.some(cell => cell.FOG?.type === "air")) return;
        entities.createGround(world, {
          [FOG]: { visibility: "hidden", type: "air" },
          [POSITION]: { x, y },
          [RENDERABLE]: { generation: 0 },
          [SPRITE]: fog,
        });
      });
      return "boss:wait";
    },
  });

  // boss defeated
  step({
    stage,
    name: "defeat",
    forceEnter: () => !!heroEntity && state.args.step === "boss" && !bossEntity,
    onEnter: () => {
      if (!heroEntity) return false;

      // create portal
      createCell(world, { x: 0, y: 155 }, "portal", "visible");

      return true;
    },
  });

  return { finished: stage.finished, updated: stage.updated };
};

export const tombstoneNpc: Sequence<NpcSequence, "TOOLTIP"> = (world, entity, state) => {
  const stage: QuestStage<NpcSequence> = {
    world,
    entity,
    state,
    finished: false,
    updated: false,
  };

  step({
    stage,
    name: START_STEP,
    isCompleted: () => !entity[SEQUENCABLE].states.vision,
    onLeave: () => "rip",
  });

  step({
    stage,
    name: "rip",
    onEnter: () => {
      writing(entity[TOOLTIP]).dialogs = [createDialog("RIP")];
      writing(entity[TOOLTIP]).override = "visible";
      writing(entity[TOOLTIP]).changed = true;

      return true;
    },
    isCompleted: () => true,
    onLeave: () => END_STEP,
  });

  return { updated: stage.updated, finished: stage.finished };
};

const oakBarriers = getCircleOrientations();

export const oakRoom: Sequence<NpcSequence, "POSITION"> = (world, entity, state) => {
  const stage: QuestStage<NpcSequence> = {
    world,
    entity,
    state,
    finished: false,
    updated: false,
  };

  const size = world.metadata.gameEntity[LEVEL].size;
  const roomEntity = assertIdentifierAndComponents(world, "oakRoom", [
    LIGHT,
    VIEWABLE,
  ]);
  const oakBoss = getIdentifierAndComponents(world, "oak_boss", [
    BELONGABLE,
    POSITION,
  ]);
  const heroEntity = getScriptPlayer(world, entity, [
    LIGHT,
    POSITION,
    EQUIPPABLE,
    STATS,
    SPAWNABLE,
    INVENTORY,
  ]);

  writing(roomEntity[VIEWABLE]).radius = 5.43;
  const dimmedPlayers: number[] = state.args.memory.dimmedPlayers || [];
  const insidePlayers: number[] = [];
  for (const player of world.getEntities([PLAYER, POSITION, LIGHT, STATS])) {
    const id = world.getEntityId(player);
    const inside =
      player[PLAYER].connected !== false &&
      !isDead(world, player) &&
      !player[PLAYER].ghost &&
      getDistance(entity[POSITION], player[POSITION], size) < 5.43;
    if (inside) insidePlayers.push(id);
    if (!inside && !dimmedPlayers.includes(id)) continue;
    const brightness = inside ? 0 : player[LIGHT].visibility;
    if (player[LIGHT].brightness !== brightness) {
      writing(player[LIGHT]).brightness = brightness;
      rerenderEntity(world, player);
    }
  }
  writing(state.args.memory).dimmedPlayers = insidePlayers;
  if (world.metadata.warpPlayer) writing(roomEntity[LIGHT]).viewers = insidePlayers;
  if (!heroEntity) {
    if (world.metadata.warpPlayer) {
      if (roomEntity[VIEWABLE].active || roomEntity[LIGHT].visibility > 0) {
        writing(roomEntity[VIEWABLE]).active = false;
        writing(roomEntity[LIGHT]).brightness = 0;
        writing(roomEntity[LIGHT]).visibility = 0;
        rerenderEntity(world, roomEntity);
      }
      for (const barrier of world.getEntities([IDENTIFIABLE]))
        if (barrier[IDENTIFIABLE].name === "oak:barrier")
          disposeEntity(world, barrier);
      writing(state.args);
      state.args.step = "wait";
    }
    return { finished: stage.finished, updated: stage.updated };
  }

  const inRoom =
    !isDead(world, heroEntity) &&
    getDistance(entity[POSITION], heroEntity[POSITION], size) < 5.43;

  step({
    stage,
    name: START_STEP,
    isCompleted: () => true,
    onLeave: () => "wait",
  });

  step({
    stage,
    name: "wait",
    isCompleted: () => inRoom,
    onLeave: () => "enter",
  });

  step({
    stage,
    name: "defeat",
    forceEnter: () =>
      state.args.step === "fight" && (!oakBoss || isDead(world, heroEntity)),
    isCompleted: () => true,
    onLeave: () => {
      // Open the room and clear any remaining towers after a victory.
      const defeated = !oakBoss || isDead(world, oakBoss);
      world
        .getEntities([IDENTIFIABLE])
        .filter((entity) => {
          const name = entity[IDENTIFIABLE].name;
          return name === "oak:barrier" || (defeated && name === "oak:tower");
        })
        .forEach((entity) => {
          disposeEntity(world, entity);
        });

      return "enter";
    },
  });

  step({
    stage,
    name: "leave",
    forceEnter: () => state.args.step !== "wait" && !inRoom,
    isCompleted: () => true,
    onLeave: () => {
      writing(roomEntity[LIGHT]).brightness = 0;
      writing(roomEntity[LIGHT]).visibility = 0;
      writing(roomEntity[VIEWABLE]).active = false;
      rerenderEntity(world, roomEntity);

      return "wait";
    },
  });

  step({
    stage,
    name: "enter",
    onEnter: () => {
      writing(roomEntity[LIGHT]).brightness = 7.2;
      writing(roomEntity[LIGHT]).visibility = 7;
      writing(roomEntity[VIEWABLE]).active = true;
      rerenderEntity(world, roomEntity);

      return true;
    },
    isCompleted: () =>
      !isDead(world, heroEntity) && oakBoss?.[BELONGABLE].faction === "wild",
    onLeave: () => "fight",
  });

  step({
    stage,
    name: "fight",
    onEnter: () => {
      const center = entity[POSITION];
      for (const oakBarrier of oakBarriers) {
        const target = combine(size, center, oakBarrier);
        const barrierEntity = entities.createBarrier(world, {
          [BLOCKABLE]: {},
          [COLLIDABLE]: {},
          [FOG]: { visibility: "visible", type: "float", fixed: true },
          [ORIENTABLE]: { facing: oakBarrier.orientation },
          [POSITION]: target,
          [SPRITE]: oakBarrier.corner ? barrierCorner : barrierSide,
          [RENDERABLE]: { generation: 0 },
        });
        setIdentifier(world, barrierEntity, "oak:barrier");
      }
      bringPetsToHero(world, center, oakBarriers.map(barrier => combine(size, center, barrier)));
      return true;
    },
  });

  return { updated: stage.updated, finished: stage.finished };
};

export const chestNpc: Sequence<NpcSequence, "BEHAVIOUR" | "BELONGABLE" | "POSITION" | "STATS"> = (world, entity, state) => {
  const stage: QuestStage<NpcSequence> = {
    world,
    entity,
    state,
    finished: false,
    updated: false,
  };

  const heroEntity = getScriptPlayer(world, entity, [
    POSITION,
    EQUIPPABLE,
    STATS,
    SPAWNABLE,
    INVENTORY,
  ]);

  if (!heroEntity) {
    return { finished: stage.finished, updated: stage.updated };
  }

  // remember initial chest and tower positions
  if (!state.args.memory.initialPosition) {
    writing(state.args.memory).initialPosition = copy(entity[POSITION]);
  }
  if (!state.args.memory.towerPositions) {
    writing(state.args.memory).towerPositions = world
      .getEntities([IDENTIFIABLE, SPRITE, POSITION, BEHAVIOUR, STATS])
      .filter((tower) => tower[IDENTIFIABLE].name === "chest_tower_statue")
      .map((tower) => copy(tower[POSITION]));
  }

  step({
    stage,
    name: START_STEP,
    onEnter: () => true,
    isCompleted: () => entity[STATS].hp < entity[STATS].maxHp,
    onLeave: () => "awaken",
  });

  step({
    stage,
    name: "awaken",
    onEnter: () => {
      writing(state.args.memory).awakened = state.elapsed;
      writing(entity[BEHAVIOUR]).patterns = [
        { name: "invincible", memory: {} },
        {
          name: "dialog",
          memory: {
            enemy: true,
            override: "visible",
            dialogs: [
              createShout(
                `${choice(
                  "Ouch",
                  "That hurt",
                  "My eyes",
                  "Don't touch me",
                  "Rude",
                  "How dare you"
                )}\u0112`
              ),
            ],
          },
        },
        {
          name: "chest_boss",
          memory: {
            phase: 1,
            position: state.args.memory.initialPosition,
          },
        },
        {
          name: "wait",
          memory: { ticks: 6 },
        },
        {
          name: "dialog",
          memory: {
            dialogs: [
              createShout(
                choice(
                  "Bad idea",
                  "Big mistake",
                  "Trouble ahead",
                  "Try harder",
                  "You will pay",
                  "That's your end",
                  "Prepare to die"
                )
              ),
            ],
          },
        },
        {
          name: "wait",
          memory: { ticks: 6 },
        },
        {
          name: "dialog",
          memory: {
            override: undefined,
            dialogs: [],
          },
        },
        {
          name: "wait",
          memory: { ticks: 3 },
        },
        { name: "vulnerable", memory: {} },
        {
          name: "chest_boss",
          memory: {
            phase: 2,
            position: state.args.memory.initialPosition,
          },
        },
      ];
      return true;
    },
    isCompleted: () => isDead(world, heroEntity),
    onLeave: () => "reset",
  });

  // reset boss after hero death
  step({
    stage,
    name: "reset",
    isCompleted: () => !isDead(world, heroEntity),
    onEnter: () => {
      // restore boss to normal state
      writing(entity[STATS]).hp = entity[STATS].maxHp;
      writing(entity);
      entity[SPRITE] = spriteRef(woodChest);
      writing(entity[BELONGABLE]).faction = "unit";
      writing(entity[BEHAVIOUR]).patterns = [
        { name: "vulnerable", memory: {} },
        {
          name: "dialog",
          memory: {
            idle: undefined,
            dialogs: [],
            override: undefined,
            enemy: undefined,
          },
        },
        {
          name: "move",
          memory: {
            targetPosition: state.args.memory.initialPosition,
          },
        },
      ];

      // restore statues
      state.args.memory.towerPositions.forEach((position: Position) => {
        getCellEntities(world, position).forEach((entity) =>
          disposeEntity(world, entity)
        );

        createCell(world, position, "chest_tower_statue", "hidden");
      });

      // remove any pending mobs or drops
      world
        .getEntities([IDENTIFIABLE])
        .filter(
          (drop) =>
            drop[IDENTIFIABLE].name === "chest_mob:drop" ||
            drop[IDENTIFIABLE].name === "chest_mob"
        )
        .forEach((entity) => {
          disposeEntity(
            world,
            entity[ITEM] ? world.assertById(entity[ITEM].carrier) : entity
          );
        });

      return true;
    },
    onLeave: () => START_STEP,
  });

  return { finished: stage.finished, updated: stage.updated };
};

export const oscillatingStormNpc: Sequence<NpcSequence> = (
  world,
  entity,
  state
) => {
  const stage: QuestStage<NpcSequence> = {
    world,
    entity,
    state,
    finished: false,
    updated: false,
  };

  const { center, degrees, amplitude, frequency, ratio } = state.args.memory;
  const weatherSequence = getSequence(world, entity, "weather");

  if (!weatherSequence) {
    return { finished: stage.finished, updated: stage.updated };
  }

  if (!weatherSequence.args.end) {
    writing(weatherSequence.args).end = Infinity;
  }

  const tick = world.metadata.gameEntity[REFERENCE].tick;
  const time = (state.elapsed / tick) * frequency;
  const oscillation = Math.sin(time) * amplitude;
  const radians = (degrees * Math.PI) / 180;
  const direction = {
    x: Math.cos(radians),
    y: Math.sin(radians),
  };
  const offset = {
    x: Math.round(direction.x * oscillation * ratio),
    y: Math.round(direction.y * oscillation),
  };
  const position = add(center, offset);

  if (
    weatherSequence.args.position.x !== position.x ||
    weatherSequence.args.position.y !== position.y
  ) {
    writing(weatherSequence.args).position = position;
  }

  return { finished: stage.finished, updated: stage.updated };
};

export const wanderingTornadoNpc: Sequence<NpcSequence, "POSITION"> = (
  world,
  entity,
  state
) => {
  const stage: QuestStage<NpcSequence> = {
    world,
    entity,
    state,
    finished: false,
    updated: false,
  };

  const {
    maximum,
    lastMove,
    lastGrow,
    center,
    angle,
    radius,
    ratio,
  } = state.args.memory;
  const tornadoSequence = getSequence(world, entity, "tornado");

  if (!tornadoSequence) {
    return { finished: stage.finished, updated: stage.updated };
  }

  const generation = world.metadata.gameEntity[RENDERABLE].generation;
  const size = world.metadata.gameEntity[LEVEL].size;
  const moveTicks = generation - lastMove;
  const growTicks = generation - lastGrow;

  // move or shrink tornado
  const route = state.args.memory;
  if (route.withinBiome === undefined)
    writing(route).withinBiome = tornadoRoute(world, entity[POSITION], route);
  const target = tornadoStep(world, entity[POSITION], route, generation);
  if (target !== undefined && tornadoSequence.args.radius > 0) {
    if (target) {
      moveEntity(world, entity, target);
      writing(route).withinBiome = tornadoRoute(world, target, route);
      writing(state.args.memory).growing = true;
    } else {
      writing(state.args.memory).growing = false;
      writing(tornadoSequence.args).radius -= 1;
    }
    writing(state.args.memory).lastMove = generation;
  }

  // grow tornado
  if (
    state.args.memory.growing &&
    growTicks >= 11 &&
    tornadoSequence.args.radius < maximum
  ) {
    writing(tornadoSequence.args).radius += 1;
    writing(state.args.memory).lastGrow = generation;
    writing(state.args.memory).lastMove = generation;
  }

  // reposition tornado
  if (
    !state.args.memory.growing &&
    tornadoSequence.args.radius === 0 &&
    moveTicks >= 11
  ) {
    const draw = actorRandom(world, entity, "tornado.spawn");
    const spawnPoint = angledOffset(
      size,
      center,
      angle + random(-90, 90, draw),
      random(10, Math.ceil(radius), draw),
      ratio
    );

    writing(state.args.memory).growing = true;
    writing(state.args.memory).orientation = relativeOrientations(
      world,
      spawnPoint,
      entity[POSITION]
    )[0];
    moveEntity(world, entity, spawnPoint);
    writing(route).withinBiome = tornadoRoute(world, spawnPoint, route);
  }

  return { finished: stage.finished, updated: stage.updated };
};

export const wormRoom: Sequence<NpcSequence, "VIEWABLE"> = (world, entity, state) => {
  const shot = state.args.artillery;
  let updated = false;
  if (shot && !world.metadata.headless) {
    const marker = world.getEntityByIdAndComponents(shot.marker, [SPRITE]);
    const blink = Math.floor((state.elapsed - shot.started) / (world.metadata.gameEntity[REFERENCE].tick / 2));
    const sprite = blink % 2 ? warnOff : warnOn;
    if (marker && (presentationSprites.get(marker) ?? marker[SPRITE]).id !== sprite.id) {
      if (world.metadata.presentation) presentationSprites.set(marker, spriteRef(sprite));
      else writing(marker)[SPRITE] = spriteRef(sprite);
      rerenderEntity(world, marker);
      updated = true;
    }
  }
  if (!world.metadata.headless && state.args.rising !== shot?.rising) {
    for (const id of Object.values(state.particles)) disposeEntity(world, world.assertById(id));
    writing(state);
    state.particles = {};
    writing(state.args);
    state.args.rising = shot?.rising;
    if (shot?.offset) {
      const launch = shot.started + (shot.rising ? 3 : 4) * world.metadata.gameEntity.REFERENCE.tick;
      drawArtilleryTrail(world, state.particles, shot.offset, !!shot.rising, Math.max(0, state.elapsed - launch));
    }
    updated = true;
  }
  if (world.metadata.presentation) return { finished: false, updated };
  const stage: QuestStage<NpcSequence> = {
    world,
    entity,
    state,
    finished: false,
    updated,
  };
  const hero = getScriptPlayer(world, entity, [POSITION, VIEWABLE]);
  if (!hero) return { finished: false, updated: false };
  const size = world.metadata.gameEntity[LEVEL].size;
  const center = requireComponent(entity, POSITION);
  const inRoom =
    Math.abs(signedDistance(center.x, hero[POSITION].x, size)) < wormSize.x &&
    Math.abs(signedDistance(center.y, hero[POSITION].y, size)) < wormSize.y;
  const boss = getIdentifier(world, "worm_boss");
  const bait = getIdentifier(world, "worm_bait");
  const cleanup = () => {
    writing(state.args);
    delete state.args.artillery;
    for (const candidate of world.getEntities([IDENTIFIABLE, POSITION])) {
      if (candidate[IDENTIFIABLE].name.startsWith("worm:"))
        disposeEntity(world, candidate);
    }
    for (const name of Object.keys(state.particles)) {
      const particle = world.getEntityById(state.particles[name]);
      if (particle) disposeEntity(world, particle);
      delete writing(state.particles)[name];
    }
    writing(hero[VIEWABLE]).quake = undefined;
  };
  step({
    stage,
    name: START_STEP,
    isCompleted: () => true,
    onLeave: () => "wait",
  });
  step({
    stage,
    name: "wait",
    onEnter: () => {
      writing(entity[VIEWABLE]).active = false;
      rerenderEntity(world, entity);
      rerenderEntity(world, hero);
      return true;
    },
    isCompleted: () => inRoom && !isDead(world, hero),
    onLeave: () => (state.args.memory.cleared ? "cleared" : "enter"),
  });
  step({
    stage,
    name: "enter",
    onEnter: () => {
      initializeArea(
        world,
        combine(size, center, { x: -wormSize.x, y: -wormSize.y }),
        combine(size, center, wormSize)
      );
      writing(entity[VIEWABLE]).active = false;
      rerenderEntity(world, entity);
      rerenderEntity(world, hero);
      return true;
    },
    isCompleted: () => !bait || isDead(world, bait),
    onLeave: () => "pause",
  });
  step({
    stage,
    name: "pause",
    onEnter: () => {
      writing(state.args.memory).start =
        world.metadata.gameEntity[RENDERABLE].generation;
      return true;
    },
    isCompleted: () =>
      world.metadata.gameEntity[RENDERABLE].generation >=
      state.args.memory.start + 3,
    onLeave: () => "block",
  });
  step({
    stage,
    name: "block",
    onEnter: () => {
      writing(entity[VIEWABLE]).active = false;
      rerenderEntity(world, entity);
      writing(state.args.memory).start =
        world.metadata.gameEntity[RENDERABLE].generation;
      const wormBarriers = getCircleOrientations(wormRadius);
      for (const barrier of wormBarriers) {
        const barrierEntity = entities.createBarrier(world, {
          [BLOCKABLE]: {},
          [COLLIDABLE]: {},
          [FOG]: { visibility: "visible", type: "float", fixed: true },
          [ORIENTABLE]: { facing: barrier.orientation },
          [POSITION]: combine(size, center, barrier),
          [SPRITE]: barrier.corner ? barrierCorner : barrierSide,
          [RENDERABLE]: { generation: 0 },
        });
        registerEntity(world, barrierEntity);
        setIdentifier(world, barrierEntity, "worm:barrier");
      }
      bringPetsToHero(world, center, wormBarriers.map(barrier => combine(size, center, barrier)));
      return true;
    },
    isCompleted: () =>
      world.metadata.gameEntity[RENDERABLE].generation >=
      state.args.memory.start + 2,
    onLeave: () => "quake",
  });
  step({
    stage,
    name: "quake",
    onEnter: () => {
      writing(state.args.memory).start =
        world.metadata.gameEntity[RENDERABLE].generation;
      writing(hero[VIEWABLE]).quake = state.args.memory.start + 8;
      if (world.metadata.warpPlayer)
        for (const player of world.getEntities([PLAYER, POSITION, VIEWABLE])) {
          if (
            Math.abs(signedDistance(center.x, player[POSITION].x, size)) <
              wormSize.x &&
            Math.abs(signedDistance(center.y, player[POSITION].y, size)) <
              wormSize.y
          )
            writing(player[VIEWABLE]).quake = state.args.memory.start + 8;
        }
      rerenderEntity(world, hero);
      return true;
    },
    isCompleted: () =>
      world.metadata.gameEntity[RENDERABLE].generation >=
      state.args.memory.start + 8,
    onLeave: () => {
      const created = createCell(
        world,
        combine(size, center, { x: 0, y: 1 }),
        "worm_boss",
        "visible"
      );
      for (const candidate of created.all)
        if (candidate[POSITION]) registerEntity(world, candidate);
      return "fight";
    },
  });
  step({
    stage,
    name: "fight",
    isCompleted: () => {
      const current = getIdentifier(world, "worm_boss");
      if (current && isDead(world, current)) cleanup();
      return !current;
    },
    onLeave: () => {
      cleanup();
      const reward = createCell(
        world,
        combine(size, center, { x: 0, y: 2 }),
        "wormChest",
        "visible"
      );
      for (const candidate of reward.all)
        if (candidate[POSITION]) registerEntity(world, candidate);
      setIdentifier(world, reward.cell, "worm_chest");
      writing(state.args.memory).cleared = true;
      return "cleared";
    },
  });
  step({
    stage,
    name: "leave",
    forceEnter: () =>
      ![START_STEP, "wait", "leave"].includes(state.args.step) &&
      (!inRoom || isDead(world, hero)),
    isCompleted: () => true,
    onLeave: () => {
      cleanup();
      if (boss && !isDead(world, boss)) {
        for (const limb of getLimbs(world, boss))
          if (limb !== boss) disposeEntity(world, limb);
        disposeEntity(world, boss);
        const created = createWormBait(
          world,
          combine(size, center, { x: 0, y: -4 })
        );
        registerEntity(world, created);
      }
      return "wait";
    },
  });
  return { finished: stage.finished, updated: stage.updated };
};

export { glacierRoomsNpc } from "../levels/glacier";

export { giantDemolition, giantRevival } from "../../engine/systems/giantRevival";

export { giantAscension } from "../../engine/systems/giantAscension";
export { largeGiantFight } from "../../engine/systems/giantFinal";
