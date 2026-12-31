import { customSprite, resolveSprite, spriteRef } from "../../game/assets/spriteIds";
import { ORIENTABLE } from "../../engine/components/orientable";
import { POSITION } from "../../engine/components/position";
import { Layer, Sprite, SPRITE } from "../../engine/components/sprite";
import { World } from "../../engine";
import { requireComponent, TypedEntity } from "../../engine/entities";
import { pendingPickups, presentationFacings, presentationSprites, riding } from "../../engine/presentation";
import { getSequence } from "../../engine/systems/sequence";
import { SEQUENCABLE } from "../../engine/components/sequencable";
import { EQUIPPABLE } from "../../engine/components/equippable";
import { LIGHT } from "../../engine/components/light";
import { FOG } from "../../engine/components/fog";
import { TAMEABLE } from "../../engine/components/tameable";
import { TRACKABLE } from "../../engine/components/trackable";
import { ENTERABLE } from "../../engine/components/enterable";
import { PLAYER } from "../../engine/components/player";
import { PROJECTILE } from "../../engine/components/projectile";
import { ITEM } from "../../engine/components/item";
import { getRenderedPosition } from "../../engine/motion";
import { getOverlappingCell } from "../../game/math/matrix";
import { isImmersible } from "../../engine/systems/immersion";
import { groundShadow, SHADOWABLE } from "../../engine/components/shadowable";
import { fogOfWar, none, shadow, snowCover, snowFogOfWar } from "../../game/assets/sprites";
import { LIQUID } from "../../engine/components/liquid";
import {
  unitBackdrops,
  unitSwimmingBackdrops,
} from "../../game/balancing/units";
import { NPC, NpcType } from "../../engine/components/npc";
import { SPAWNABLE } from "../../engine/components/spawnable";
import { ClassKey } from "../../game/balancing/classes";
import { isDead } from "../../engine/systems/damage";
import { colors } from "../../game/assets/colors";
import { HARVESTABLE } from "../../engine/components/harvestable";
import { getFacingLayers, slotShadow } from "../../game/assets/ui";

export const textSize = 18 / 25 + 0.001;

export const stack = 1000;
export const stackHeight = 1;

export const terrainHeight = 0 * stackHeight;
export const effectHeight = 0.3 * stackHeight;
export const objectHeight = 0.5 * stackHeight;
export const unitHeight = 1 * stackHeight;
export const playerHeight = 1.3 * stackHeight;
export const lootHeight = 1.5 * stackHeight;
export const decayHeight = 1.8 * stackHeight;
export const immersibleHeight = 2 * stackHeight;
export const wireHeight = 2.2 * stackHeight;
export const dotsHeight = 2.5 * stackHeight;
export const lightHeight = 3 * stackHeight;
export const wallHeight = 4 * stackHeight;
export const oreHeight = 4.5 * stackHeight;
export const floatHeight = 5 * stackHeight;
export const shadowHeight = 6 * stackHeight;
export const fogHeight = 7 * stackHeight;
export const fixedHeight = 7.5 * stackHeight;
export const idleHeight = 8 * stackHeight;
export const tooltipHeight = 8.5 * stackHeight;
export const focusHeight = 9 * stackHeight;
export const interactHeight = 9.1 * stackHeight;
export const particleHeight = 9.2 * stackHeight;
export const dialogHeight = 9.5 * stackHeight;
export const popupHeight = 10 * stackHeight;
export const overlayHeight = 10.2 * stackHeight;
export const selectionHeight = 10.5 * stackHeight;
export const transientHeight = 11 * stackHeight;
export const cameraHeight = 12 * stackHeight;

const defaultFog = { sprite: fogOfWar, offsetZ: fogHeight };
// Draw the snow dots just above the matching black dots on the underlying surface.
const snowFog = {
  sprite: snowFogOfWar,
  offsetZ: fogHeight + stackHeight / stack,
};
export const getFogOverlay = (sprite?: Pick<Sprite, "id">) =>
  sprite?.id === snowCover.id ? snowFog : defaultFog;

export type RenderLayerProps = {
  isTransparent: boolean;
  receiveShadow: boolean;
};

export type Segment<Props extends RenderLayerProps = RenderLayerProps> = {
  id: number;
  sprite: Sprite;
  facing?: import("../../engine/components/orientable").Orientation;
  amount?: number;
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  layerProps: Props;
};

export const dotCount = 5;

export const getLayerCount = (segments: Segment[]) =>
  segments.reduce(
    (total, segment) =>
      total +
      getFacingLayers(segment.sprite, segment.facing, segment.amount).length,
    0
  );

// Show a landed drop through the same loot layers as its confirmation.
export const getRenderedLoot = (world: World, entity: TypedEntity) => {
  const items = entity.INVENTORY?.items || [];
  const flight = getSequence(world, entity, "collect")?.args;
  const ids = !items.length && flight?.landed ? [flight.itemId] : items;
  return ids.filter(id => id !== pendingPickups.get(entity));
};

export const getRenderedWater = (world: World, entity: TypedEntity) => {
  if (!entity[POSITION] || (!entity.SWIMMABLE && !entity[SHADOWABLE])) return false;
  const flight = entity.LOOTABLE && getSequence(world, entity, "collect")?.args;
  if (flight?.drop && !flight.landed) return false;
  const position = getRenderedPosition(world.assertComponents(entity, [POSITION]));
  if (!getOverlappingCell(world.metadata.gameEntity.LEVEL.initialized, position.x, position.y))
    return !!entity.SWIMMABLE?.swimming;
  // A native move can reach water before the immersion system updates its flag.
  return isImmersible(world, position) ||
    (!world.metadata.network && position === entity[POSITION] && !!entity.SWIMMABLE?.swimming);
};

export const getSegments = <Props extends RenderLayerProps>(
  world: World,
  entity: TypedEntity,
  layerProps: Props,
  inside?: boolean,
  inWater = getRenderedWater(world, entity)
) => {
  const isPlayer = !!entity[PLAYER];
  const isAir = entity[FOG]?.type === "air";
  const isFloat = entity[FOG]?.type === "float";
  const isUnit = entity[FOG]?.type === "unit";
  const isObject = entity[FOG]?.type === "object";
  const isLiquid = !!entity[LIQUID];
  const isHarvestable = !!entity[HARVESTABLE];
  const isOpaque = !!entity[LIGHT] && entity[LIGHT].darkness > 0;
  const isFixed = isFloat && requireComponent(entity, FOG).fixed;
  const swimming = !!entity.SWIMMABLE && inWater;

  const offsetZ = isFixed
    ? fixedHeight
    : isOpaque
    ? wallHeight
    : isPlayer
    ? playerHeight
    : isUnit || entity[PROJECTILE] || (entity[TAMEABLE] && swimming && !entity.MOVABLE?.flying)
    ? unitHeight
    : isAir
    ? fogHeight
    : isFloat
    ? floatHeight
    : isObject
    ? entity[SPRITE]?.id === snowCover.id
      ? objectHeight + 0.05
      : objectHeight
    : terrainHeight;

  const visibleProps = isFixed
    ? { ...layerProps, receiveShadow: false, isTransparent: false }
    : layerProps;

  // from back to front: shadow, backdrop, offhand, body, weapon
  const orderedSegments: Segment<Props>[] = [];

  const footprint = entity[SHADOWABLE] ??
    (entity.LOOTABLE && getSequence(world, entity, "collect")?.args.landed ? groundShadow : undefined);
  const showFootprint =
    footprint &&
    !swimming &&
    !(entity[NPC]?.type === "wormBoss" && entity[SPRITE]?.id === none.id) &&
    !inWater;
  const addFootprint = (id: number, sprite: Sprite) => orderedSegments.push({
    id,
    sprite,
    offsetX: 0,
    offsetY: 0,
    offsetZ,
    layerProps: { ...visibleProps, isTransparent: false },
  });

  // 1. Ground shadow sits under the unit and any equipment.
  if (showFootprint && footprint.shape !== "slot") addFootprint(-2, shadow);

  // 2. backdrop
  const unitKey = (entity[NPC]?.type || entity[SPAWNABLE]?.classKey) as
    | NpcType
    | ClassKey;
  const hairColor = (entity[SPAWNABLE]?.hairColor || colors.white) as string;
  const backdrop = swimming
    ? unitSwimmingBackdrops[unitKey]?.[hairColor]
    : unitBackdrops[unitKey]?.[hairColor];
  if (backdrop && !isDead(world, entity)) {
    orderedSegments.push({
      id: -1,
      sprite: backdrop,
      offsetX: 0,
      offsetY: 0,
      offsetZ,
      layerProps: visibleProps,
    });
  }

  // Stow hand gear while sailing, wielding a tool or placing a building.
  const particles = entity[EQUIPPABLE] && getSequence(world, entity, "condition")?.particles;
  const hands = (riding.get(entity) ?? entity[PLAYER]?.mount) || particles?.tool || particles?.preview
    ? undefined
    : entity[EQUIPPABLE];

  // 3. offhand
  const offhandEntity = world.getEntityByIdAndComponents(
    hands?.offhand,
    [ITEM, SPRITE]
  );
  if (offhandEntity && offhandEntity[ITEM].amount > 0) {
    orderedSegments.push({
      id: world.getEntityId(offhandEntity),
      sprite: resolveSprite(offhandEntity[SPRITE]),
      offsetX: 0,
      offsetY: 0,
      offsetZ,
      layerProps: {
        ...visibleProps,
        isTransparent: false,
      },
    });
  }

  // 4. The slot silhouette sits directly behind the body.
  if (showFootprint && footprint.shape !== "ground") addFootprint(-3, slotShadow);
  const warning = entity[SEQUENCABLE]?.states.dispose && getSequence(world, entity, "dispose")?.args.warning;
  const alternate = entity.SWIMMABLE?.sprite && swimming !== entity.SWIMMABLE.swimming
    ? spriteRef(entity.SWIMMABLE.sprite) : undefined;
  const pose = warning ?? presentationSprites.get(entity) ?? alternate ?? requireComponent(entity, SPRITE);
  const sprite = (inside && entity[ENTERABLE]?.sprite) || resolveSprite(pose);
  orderedSegments.push({
    id: world.getEntityId(entity),
    sprite,
    facing: presentationFacings.get(entity) ?? entity[ORIENTABLE]?.facing,
    amount: isLiquid
      ? requireComponent(entity, LIQUID).amount
      : isHarvestable &&
        sprite.amounts &&
        requireComponent(entity, HARVESTABLE).amount < requireComponent(entity, HARVESTABLE).maximum
      ? 1 +
        Math.floor(
          (requireComponent(entity, HARVESTABLE).amount / (requireComponent(entity, HARVESTABLE).maximum || 1)) * 3
        )
      : pose.amount,
    offsetX: 0,
    offsetY: 0,
    offsetZ,
    layerProps: visibleProps,
  });

  // 5. weapon
  const swordEntity = world.getEntityByIdAndComponents(
    hands?.weapon,
    [ITEM, SPRITE, ORIENTABLE]
  );
  if (swordEntity && swordEntity[ITEM].amount > 0) {
    orderedSegments.push({
      id: world.getEntityId(swordEntity),
      sprite: resolveSprite(swordEntity[SPRITE]),
      facing: getSequence(world, entity, "melee")?.args.pose ?? swordEntity[ORIENTABLE].facing,
      offsetX: 0,
      offsetY: 0,
      offsetZ,
      layerProps: {
        ...visibleProps,
        isTransparent: false,
      },
    });
  }

  return orderedSegments;
};

export const createSprite = (world: World, entityId: number) => {
  const layers: Layer[] = [];
  const entity = world.assertById(entityId);
  const segments = getSegments(world, entity, {
    isTransparent: false,
    receiveShadow: false,
  });

  segments.forEach((segment) => {
    layers.push(
      ...getFacingLayers(
        segment.sprite,
        entity[TRACKABLE] || entity[PLAYER] ? segment.facing : undefined
      )
    );
  });

  return customSprite({
    name: resolveSprite(requireComponent(entity, SPRITE)).name || "sprite_generic",
    layers,
  });
};

// scalar value factor for colors in shadow
export const shadowFactor = 0.125;
