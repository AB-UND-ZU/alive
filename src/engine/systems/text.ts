import { writing } from "../changes";
import { shoutStart } from "../../game/assets/sprites";
import { resolveSprite } from "../../game/assets/spriteIds";
import { getInteraction } from "../players";
import { World } from "../ecs";
import { Position, POSITION } from "../components/position";
import { LEVEL } from "../components/level";
import { RENDERABLE } from "../components/renderable";
import { add, getDistance, signedDistance } from "../../game/math/std";
import { PLAYER } from "../components/player";
import { REFERENCE } from "../components/reference";
import { getCellEntities } from "./map";
import { rerenderEntity } from "./renderer";
import { TAMEABLE } from "../components/tameable";
import { TOOLTIP } from "../components/tooltip";
import { SPRITE } from "../components/sprite";
import { isDead, isFriendlyFire, isNeutral } from "./damage";
import { isUnlocked } from "./action";
import { DialogSequence, SEQUENCABLE } from "../components/sequencable";
import { createSequence, getSequence } from "./sequence";
import { hasComponent, TypedEntity } from "../entities";
import { LIGHT } from "../components/light";
import { SPAWNABLE } from "../components/spawnable";
import { isInPopup, isShowingPopup } from "./popup";
import { play } from "../../game/sound";
import { createTooltip } from "./damage";
import { NPC } from "../components/npc";

export const getTooltip = (world: World, position: Position) =>
  getCellEntities(world, position).find((entity) => hasComponent(entity, TOOLTIP)) as
    | TypedEntity
    | undefined;

export const tooltipCooldown = (persistent: boolean) => persistent ? 30 : 15;

export default function setupText(world: World) {
  let referencesGeneration = -1;

  const updateTooltips = (
    hero: TypedEntity<"PLAYER" | "POSITION" | "LIGHT" | "SPAWNABLE"> | undefined,
    globalTooltips: TypedEntity<"TOOLTIP" | "SEQUENCABLE" | "POSITION">[]
  ) => {
    const size = world.metadata.gameEntity[LEVEL].size;
    const worldGeneration = world.metadata.gameEntity[RENDERABLE].generation;

    let pendingTooltip: TypedEntity | undefined = undefined;
    let activeTooltips: TypedEntity<
      "TOOLTIP" | "POSITION" | "SPRITE" | "SEQUENCABLE"
    >[] = [];

    // check any adjacent tooltips
    if (hero && !isDead(world, hero) && !isInPopup(world, hero)) {
      for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
        for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
          const delta = { x: offsetX, y: offsetY };
          const targetPosition = add(hero[POSITION], delta);
          const tooltip = getTooltip(world, targetPosition);
          const tooltipEntity =
            tooltip &&
            world.assertComponents(tooltip, [
              POSITION,
              SPRITE,
              TOOLTIP,
              SEQUENCABLE,
            ]);

          // handle overrides in next step and ignore self
          if (
            (tooltipEntity === hero && hero[TOOLTIP]?.override !== "visible") ||
            !tooltipEntity?.[SEQUENCABLE] ||
            tooltipEntity?.[TOOLTIP].override
          )
            continue;

          if (getSequence(world, tooltipEntity, "dialog")) {
            pendingTooltip = tooltipEntity;
            activeTooltips = [tooltipEntity];
          } else if (!pendingTooltip) {
            activeTooltips = [tooltipEntity];
          }
        }
      }
    }

    // add global tooltips
    for (const tooltipEntity of globalTooltips) {
      const pending = getSequence(world, tooltipEntity, "dialog");
      if (pending && (!pending.args.isIdle || tooltipEntity[TOOLTIP].idle))
        continue;
      const inRange =
        !hero ||
        getDistance(hero[POSITION], tooltipEntity[POSITION], size) <
          hero[SPAWNABLE].light.visibility + 4;

      // ignore self and out of range
      if (
        (tooltipEntity === hero && hero[TOOLTIP]?.override !== "visible") ||
        !inRange
      )
        continue;

      if (activeTooltips[0] === tooltipEntity) continue;
      activeTooltips.push(
        world.assertComponents(tooltipEntity, [
          POSITION,
          SPRITE,
          TOOLTIP,
          SEQUENCABLE,
        ])
      );
    }

    // create or update tooltips
    const updatedTooltips = activeTooltips.filter((tooltipEntity) => {
      const delta = hero &&
        !isDead(world, hero) && {
          x: signedDistance(hero[POSITION].x, tooltipEntity[POSITION].x, size),
          y: signedDistance(hero[POSITION].y, tooltipEntity[POSITION].y, size),
        };
      const isAdjacent =
        delta && Math.abs(delta.x) <= 1 && Math.abs(delta.y) <= 1;
      const isIdle = getSequence(world, tooltipEntity, "dialog")?.args.isIdle;
      const isPending = !!getSequence(world, tooltipEntity, "dialog");
      const isChanged = isIdle && isAdjacent;
      const needsUpdate =
        !isPending || (!tooltipEntity[TOOLTIP].changed && isChanged);
      if (!needsUpdate) return false;
      const showingPopup = isShowingPopup(world, tooltipEntity);
      const interactSequence = getSequence(world, tooltipEntity, "interact");

      const interaction = hero ? getInteraction(world, hero) : world.metadata.interact;
      const id = world.getEntityId(tooltipEntity);
      const isDone =
        interactSequence ||
        interaction.active === id ||
        interaction.last === id ||
        (tooltipEntity[TOOLTIP].override !== "idle" &&
          tooltipEntity[TOOLTIP].lastTooltip &&
          !isIdle &&
          !(
            tooltipEntity[TOOLTIP].idle &&
            tooltipEntity[TOOLTIP].dialogs.length === 0
          ) &&
          tooltipEntity[TOOLTIP].lastTooltip +
            tooltipCooldown(tooltipEntity[TOOLTIP].persistent) >
            worldGeneration) ||
        (isDead(world, tooltipEntity) && !tooltipEntity[TAMEABLE]?.ghost) ||
        (hero && isInPopup(world, hero)) ||
        isUnlocked(world, tooltipEntity) ||
        showingPopup;

      return !isDone;
    });

    for (const tooltipEntity of updatedTooltips) {
      const delta = hero && {
        x: signedDistance(hero[POSITION].x, tooltipEntity[POSITION].x, size),
        y: signedDistance(hero[POSITION].y, tooltipEntity[POSITION].y, size),
      };

      const isAdjacent =
        delta && Math.abs(delta.x) <= 1 && Math.abs(delta.y) <= 1;
      const isVisible = tooltipEntity[TOOLTIP].override === "visible";

      const idle = tooltipEntity[TOOLTIP].idle;
      const dialogs = tooltipEntity[TOOLTIP].dialogs;
      const spriteText = resolveSprite(tooltipEntity[SPRITE]).name;
      const spriteTooltip = spriteText
        ? createTooltip(world, tooltipEntity)
        : [];
      const isIdle =
        tooltipEntity[TOOLTIP].override === "idle" ||
        (!isVisible &&
          (!isAdjacent ||
            (isAdjacent &&
              dialogs.length === 0 &&
              spriteTooltip.length === 0)));
      const dialog = dialogs[tooltipEntity[TOOLTIP].nextDialog] || dialogs[0];
      const text = isIdle && idle ? [idle] : dialog || spriteTooltip;
      const isTooltip = !(isIdle && idle) && !dialog;
      const isEnemy =
        !!tooltipEntity[TOOLTIP].enemy ||
        text[0]?.id === shoutStart.id ||
        (isTooltip &&
          hero &&
          !isNeutral(world, tooltipEntity) &&
          !isFriendlyFire(world, hero, tooltipEntity));

      if (text.length === 0) continue;

      if (isTooltip) {
        writing(tooltipEntity[TOOLTIP]).lastTooltip = worldGeneration;
      }

      const textSequence = getSequence(world, tooltipEntity, "dialog");
      if (textSequence) {
        // let idle dialog disappear
        if (!textSequence.args.isIdle || !isIdle) {
          writing(tooltipEntity[TOOLTIP]).changed = true;
        }
      } else {
        if (isIdle || isVisible) {
          writing(tooltipEntity[TOOLTIP]).nextDialog = 0;
        }
        writing(tooltipEntity[TOOLTIP]).changed = false;

        // create tooltip animation
        createSequence<"dialog", DialogSequence>(
          world,
          tooltipEntity,
          "dialog",
          "dialogText",
          {
            text,
            timestamp: 0,
            active: true,
            isDialog: !isIdle && !!dialog,
            isEnemy,
            isIdle,
            lengthOffset: 0,
            overridden: isVisible || tooltipEntity[TOOLTIP].override === "idle",
          }
        );

        // play sound
        if (!isIdle && !!dialog) {
          play(world, tooltipEntity, "talk", {
            variant: tooltipEntity[NPC]?.type === "giantBoss" && (tooltipEntity.STATS?.scale ?? 1) === 1
              ? 1
              : tooltipEntity[TOOLTIP].enemy || tooltipEntity[NPC]?.type === "rooster"
              ? 2
              : tooltipEntity[NPC]?.type === "chick"
              ? 0.5
              : 1,
          });
        }
      }

      rerenderEntity(world, tooltipEntity);
    }
  };

  const onUpdate = () => {
    if (!world.metadata.gameEntity[LEVEL].initialized) return;
    const generation = world
      .getEntities([RENDERABLE, REFERENCE])
      .reduce((total, entity) => entity[RENDERABLE].generation + total, 0);
    if (
      referencesGeneration === generation &&
      !world
        .getEntities([PLAYER, TOOLTIP])
        .some(
          (player) =>
            player[TOOLTIP].override === "visible" && player[TOOLTIP].changed
        )
    )
      return;
    referencesGeneration = generation;
    const players = world.metadata.warpPlayer
      ? world
          .getEntities([PLAYER, POSITION, LIGHT, SPAWNABLE])
          .filter(
            (player) =>
              (!world.metadata.regional || world.getEntityId(player) === world.metadata.localPlayerId) &&
              player[PLAYER].connected !== false &&
              !player[PLAYER].ghost &&
              !isDead(world, player)
          )
      : [world.getEntity([PLAYER, POSITION, LIGHT, SPAWNABLE])];
    const globalTooltips = world
      .getEntities([TOOLTIP, SEQUENCABLE, POSITION])
      .filter((entity) => entity[TOOLTIP].override === "visible" || entity[TOOLTIP].idle);
    for (const player of players) updateTooltips(player, globalTooltips);
  };

  return { onUpdate };
}
