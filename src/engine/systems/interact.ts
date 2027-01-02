import { writing } from "../changes";
import { playerPopup } from "./cooperation";
import { World } from "../ecs";
import { POSITION } from "../components/position";
import { RENDERABLE } from "../components/renderable";
import {
  combine,
  copy,
  getDistance,
  signedDistance,
} from "../../game/math/std";
import { PLAYER } from "../components/player";
import { REFERENCE } from "../components/reference";
import { createSequence, getSequence } from "./sequence";
import { POPUP } from "../components/popup";
import { LEVEL } from "../components/level";
import { InteractSequence, SEQUENCABLE } from "../components/sequencable";
import { VIEWABLE } from "../components/viewable";
import { getInteraction, selectViewable } from "../players";
import { entities } from "..";
import { FOG } from "../components/fog";
import { SPRITE } from "../components/sprite";
import { disposeEntity, registerEntity, moveEntity } from "./map";
import {
  getDiscoveryTab,
  isInPopup,
  isPopupAvailable,
  getPopupAction,
  popupIdles,
} from "./popup";
import { rerenderEntity } from "./renderer";
import { isControllable } from "./freeze";
import { IDENTIFIABLE } from "../components/identifiable";
import { LOCKABLE } from "../components/lockable";
import { farming, none, spawn } from "../../game/assets/sprites";
import { colors } from "../../game/assets/colors";
import { getUnlockSprite, isUnlockable } from "./action";
import { ORIENTABLE, orientationPoints } from "../components/orientable";
import { canRevive } from "./fate";
import { REVIVABLE } from "../components/revivable";
import { FARMABLE } from "../components/farmable";
import { MOUNTABLE } from "../components/mountable";
import { canMount, isMounting } from "./vessel";
import { canPlant } from "./harvest";
import { addBackground } from "../../game/assets/ui";
import { CONDITIONABLE } from "../components/conditionable";
import { TypedEntity } from "../entities";
import { canPlot } from "./build";
import { isCooperating } from "./damage";

type PromptTarget = TypedEntity<"POSITION" | "RENDERABLE" | "SEQUENCABLE">;
export default function setupInteract(world: World) {
  let referenceGenerations = -1;
  if (world.metadata.regional) world.metadata.restoreClocks.push(() => { referenceGenerations = -1; });

  const updatePlayer = (
    heroEntity: TypedEntity<
      "PLAYER" | "POSITION" | "RENDERABLE" | "SEQUENCABLE"
    >,
    interactEntities: PromptTarget[]
  ) => {
    const size = world.metadata.gameEntity[LEVEL].size;
    const interaction = getInteraction(world, heroEntity);
    const position = heroEntity[POSITION];
    const owner = heroEntity[PLAYER].accountId
      ? world.getEntityId(heroEntity)
      : undefined;
    const personal = heroEntity[PLAYER].interface;
    if (personal) writing(personal).prompts ||= {};

    let activated = false;
    if (interaction.active) {
      const target = world.getEntityByIdAndComponents(interaction.active, [
        POSITION, RENDERABLE, SEQUENCABLE,
      ]);
      if (!target || (target !== heroEntity && !interactEntities.includes(target)))
        writing(interaction).active = undefined;
    }

    // The hero's build action takes precedence over nearby interactions.
    for (let index = -1; index < interactEntities.length; index++) {
      const entity = index < 0 ? heroEntity : interactEntities[index];
      const entityId = world.getEntityId(entity);
      const distance = getDistance(
        entity[POSITION], position, size, 1, false
      );
      // A departing prompt still needs to finish its sequence.
      if (
        distance > 1 &&
        interaction.last !== entityId &&
        !(personal ? personal.prompts![entityId] : entity[SEQUENCABLE].states.interact)
      )
        continue;

      const buildCondition = entity[CONDITIONABLE]?.build;
      const buildOrientation = entity[ORIENTABLE]?.facing || "up";
      let prompt =
        personal &&
        world.getEntityByIdAndComponents(personal.prompts![entityId], [
          POSITION,
          RENDERABLE,
          SEQUENCABLE,
        ]);
      const interactSequence = personal
        ? prompt && getSequence(world, prompt, "interact")
        : getSequence(world, entity, "interact");
      const isAdjacent =
        !isMounting(world, heroEntity) &&
        (!entity[POPUP] ||
          (entity[POPUP] && (!world.metadata.warpPlayer || !!playerPopup(entity[POPUP], heroEntity)) && isCooperating(world, heroEntity, entity))) &&
        (!entity[MOUNTABLE] ||
          (entity[MOUNTABLE] && canMount(world, heroEntity, entity))) &&
        (entity[REVIVABLE]
          ? canRevive(world, entity, heroEntity)
          : isControllable(world, heroEntity)) &&
        !isInPopup(world, heroEntity) &&
        !(entity[LOCKABLE] && !isUnlockable(world, entity)) &&
        ((entity !== heroEntity && !buildCondition) ||
          (buildCondition &&
            canPlot(
              world,
              heroEntity,
              combine(
                size,
                entity[POSITION],
                orientationPoints[buildOrientation]
              )
            ) &&
            (!interactSequence ||
              interactSequence.args.orientation === buildOrientation))) &&
        entity[IDENTIFIABLE]?.name !== "use" &&
        ((entity[FARMABLE] && distance === 0 && canPlant(world, heroEntity)) ||
          (!entity[FARMABLE] && distance <= 1));

      // reset last viewed popup
      if (
        interaction.last === entityId &&
        ((!isAdjacent && !isInPopup(world, heroEntity)) ||
          getDistance(position, interaction.origin, size) !== 0)
      ) {
        writing(interaction).last = undefined;
      }

      if (isAdjacent) {
        const viewables = world.getEntities([VIEWABLE, POSITION]);
        const viewable = selectViewable(viewables, world, owner)!;
        const offset = buildCondition
          ? orientationPoints[buildOrientation]
          : {
              x: signedDistance(viewable[POSITION].x, entity[POSITION].x, size),
              y: signedDistance(viewable[POSITION].y, entity[POSITION].y, size),
            };
        const orientation = buildCondition
          ? buildOrientation
          : offset.y <= -2
          ? "down"
          : offset.x <= -7
          ? "right"
          : offset.x >= 7
          ? "left"
          : "up";
        const delta = orientationPoints[orientation];
        const horizontal = orientation === "left" || orientation === "right";
        const text = buildCondition
          ? "PLOT"
          : entity[LOCKABLE]
          ? "OPEN"
          : entity[FARMABLE]
          ? "PLANT"
          : entity[REVIVABLE]
          ? "SPAWN"
          : entity[MOUNTABLE]
          ? "BOAT"
          : getPopupAction(world, entity, heroEntity);
        const targetPosition = combine(
          size,
          entity[POSITION],
          {
            x:
              orientation === "left"
                ? delta.x * text.length
                : orientation === "right"
                ? delta.x * (text.length + 1)
                : 0,
            y: horizontal ? 0 : delta.y * 2,
          },
          buildCondition ? delta : { x: 0, y: 0 }
        );

        const available = !interaction.active && interaction.last !== entityId;
        if (available && !interactSequence) {
          if (personal && !prompt) {
            const viewpoint = entities.createViewpoint(world, {
              [POSITION]: copy(entity[POSITION]),
              [RENDERABLE]: { generation: 0 },
              [VIEWABLE]: { active: false, priority: 0, owner },
            });
            world.addComponentToEntity(viewpoint, FOG, {
              type: "terrain",
              visibility: "visible",
              fixed: true,
            });
            world.addComponentToEntity(viewpoint, SPRITE, none);
            world.addComponentToEntity(viewpoint, SEQUENCABLE, { states: {} });
            prompt = world.assertComponents(viewpoint, [
              POSITION,
              RENDERABLE,
              SEQUENCABLE,
            ]);
            writing(personal.prompts!)[entityId] = world.getEntityId(prompt);
            registerEntity(world, prompt);
          }
          if (prompt) moveEntity(world, prompt, entity[POSITION]);
          // show new interact
          const sprite = buildCondition
            ? none
            : entity[LOCKABLE]
            ? getUnlockSprite(world, entity)
            : entity[REVIVABLE]
            ? spawn
            : entity[FARMABLE]
            ? farming
            : entity[MOUNTABLE]
            ? none
            : popupIdles[getDiscoveryTab(world, entity, heroEntity)];
          const args: InteractSequence = {
            owner,
            active: true,
            orientation,
            generation: 0,
            text,
            sprite:
              !sprite || sprite.id === none.id
                ? none
                : addBackground([sprite], colors.black)[0],
            offset: buildCondition ? delta : { x: 0, y: 0 },
          };
          createSequence<"interact", InteractSequence>(
            world, prompt || entity, "interact", "popupInteract", args
          );
        }
        // A save retains the prompt sequence, but the input target is session state.
        if (available && (!interactSequence || interactSequence.args.active)) {
          Object.assign(writing(interaction), {
            position: targetPosition,
            size: { x: horizontal ? text.length + 2 : text.length, y: 1 },
            active: entityId,
            last: undefined,
            origin: copy(position),
          });
          activated = true;
          rerenderEntity(world, heroEntity);
        } else if (
          interactSequence?.args.active &&
          interaction?.active === entityId &&
          (targetPosition.x !== interaction.position.x ||
            targetPosition.y !== interaction.position.y)
        ) {
          // update position while building
          writing(interaction).position = targetPosition;
          rerenderEntity(world, heroEntity);
        }
      } else if (!isAdjacent && interactSequence?.args.active) {
        // abort sequence
        writing(interactSequence.args).active = false;
        if (!activated) {
          writing(interaction).active = undefined;
        }
      }
    }

    // A harvested sign or broken door no longer participates in the loop.
    // Its private prompt lives on a separate entity and must go away too.
    if (personal) for (const [target, id] of Object.entries(personal.prompts!)) {
      if (Number(target) === interaction.active) continue;
      const prompt = world.getEntityById(id);
      if (prompt) disposeEntity(world, prompt);
      delete writing(personal.prompts!)[Number(target)];
    }
  };

  const onUpdate = () => {
    const generation = world
      .getEntities([RENDERABLE, REFERENCE])
      .reduce((sum, entity) => sum + entity[RENDERABLE].generation, 0);
    if (referenceGenerations === generation) return;
    referenceGenerations = generation;
    const interactEntities: TypedEntity<
      "POSITION" | "RENDERABLE" | "SEQUENCABLE"
    >[] = [
      ...world
        .getEntities([POSITION, POPUP, RENDERABLE, SEQUENCABLE])
        .filter((entity) => isPopupAvailable(world, entity)),
      ...world.getEntities([POSITION, LOCKABLE, RENDERABLE, SEQUENCABLE]),
      ...world.getEntities([POSITION, REVIVABLE, RENDERABLE, SEQUENCABLE]),
      ...world.getEntities([POSITION, FARMABLE, RENDERABLE, SEQUENCABLE]),
      ...world.getEntities([POSITION, MOUNTABLE, RENDERABLE, SEQUENCABLE]),
    ];

    for (const player of world.getEntities([
      PLAYER,
      POSITION,
      RENDERABLE,
      SEQUENCABLE,
    ]))
      if (!world.metadata.regional || world.getEntityId(player) === world.metadata.localPlayerId)
        updatePlayer(player, interactEntities);
  };

  return { onUpdate };
}
