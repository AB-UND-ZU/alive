import { getPopupPlayer } from "../../engine/players";
import { requireComponent, TypedEntity } from "../../engine/entities";
import { customSprite } from "./spriteIds";
import { World } from "../../engine";
import { Sprite } from "../../engine/components/sprite";
import { Popup, POPUP } from "../../engine/components/popup";
import { displayTurn } from "../../engine/presentation";
import { LEVEL, LevelName } from "../../engine/components/level";
import { canWarp } from "../../engine/systems/trigger";
import { getSelectedLevel, levelConfig } from "../levels";
import { colors } from "./colors";
import { none, blocked, shadow } from "./sprites";
import { createText, mergeSprites } from "./ui";
import { repeat } from "../math/std";
import { pixelFrame, centerSprites, overlay } from "./pixels";
import { frameWidth } from "./utils";

const warpHeight = 5;
const warpWidth = 11;
export const warpBlink = 2;
export const portalDuration = 3000;
export const portalLight = { visibility: 1.5, brightness: 1.5, darkness: 0 };

export const getWarpMap = (world: World, entity: TypedEntity) => {
  const generation = displayTurn(world);
  const showPlayer = generation % (warpBlink * 2) < warpBlink;
  const map: Sprite[][] = [
    ...(
      (entity[POPUP] as Popup).lines[requireComponent(entity, POPUP).horizontalIndex] || []
    ).map((line) => [...line, ...repeat(none, frameWidth - 4 - line.length)]),
  ];
  const selectedLevel = getSelectedLevel(world, entity);
  const level = selectedLevel && levelConfig[selectedLevel];
  const currentLevel = selectedLevel === world.metadata.gameEntity[LEVEL].name;
  const lockedLevel = !currentLevel && !canWarp(world, getPopupPlayer(world, entity, ["PLAYER"]) || {}, entity);

  const warpColor = lockedLevel
    ? colors.red
    : currentLevel
    ? colors.white
    : colors.lime;

  const player = createText("\u010b", warpColor)[0];
  const selection = selectedLevel
    ? getWarpSelection(
        selectedLevel,
        warpColor,
        lockedLevel || currentLevel ? "dashed" : "thick",
        lockedLevel
          ? customSprite({ ...blocked, terminal: { layers: player.layers } })
          : showPlayer
          ? mergeSprites(shadow, player)
          : none
      )
    : [];
  const content = level
    ? overlay(
        map,
        selection.map((line) =>
          line.map((sprite) =>
            sprite.layers.every((layer) => layer.char === " ") ? none : sprite
          )
        )
      )
    : map;

  return {
    content,
    background: map,
    selection,
    level,
    lockedLevel,
    currentLevel,
  };
};

export function getWarpSelection(
  name: LevelName,
  warpColor: string,
  style: "dashed" | "thick" = "thick",
  marker: Sprite = none
) {
  const level = levelConfig[name];
  return overlay(
    ...[
      [
        ...repeat([], level.mapOffsetY),
        ...pixelFrame(
          warpWidth,
          warpHeight,
          warpColor,
          style,
          [],
          createText(level.name, colors.black, warpColor)
        ),
      ],
      [...repeat([], level.mapOffsetY + (warpHeight - 1) / 2), [marker]],
    ].map((layer) =>
      layer.map((line) =>
        centerSprites(
          [
            ...repeat(none, level.mapOffsetX * 2),
            ...line,
            ...repeat(none, level.mapOffsetX * -2),
          ],
          frameWidth - 2
        )
      )
    )
  );
}
