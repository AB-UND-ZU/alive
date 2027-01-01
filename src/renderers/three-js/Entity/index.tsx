import { resolveSprite } from "../../../game/assets/spriteIds";
import React, { useContext, useState } from "react";
import { useSpring } from "@react-spring/three";
import { useDimensions } from "../../../components/Dimensions";
import { SPRITE } from "../../../engine/components/sprite";
import { getLocalPlayer } from "../../../engine/players";
import { PLAYER } from "../../../engine/components/player";
import { LIGHT } from "../../../engine/components/light";
import { MOVABLE } from "../../../engine/components/movable";
import { FOG } from "../../../engine/components/fog";
import { SWIMMABLE } from "../../../engine/components/swimmable";
import { colors } from "../../../game/assets/colors";
import { updateLocalMatrix } from "./matrixUpdates";
import Animated from "./Animated";
import CoveredLight, { LightingContext } from "./CoveredLight";
import { useWorld } from "../../interface/hooks";
import {
  getLayerCount,
  getRenderedLoot,
  getSegments,
  lootHeight,
  oreHeight,
  shadowFactor,
  wallHeight,
} from "../../interface/segments";
import Stack, { Segment } from "./Stack";
import { ORIENTABLE } from "../../../engine/components/orientable";
import Box from "./Box";
import { PARTICLE } from "../../../engine/components/particle";
import Swimming from "./Swimming";
import Bar from "./Bar";
import { LayerProps } from "./Layer";
import { getBrightness } from "../../../engine/presentation";
import { isCollecting, isLootable } from "../../../engine/systems/collect";
import { ITEM } from "../../../engine/components/item";
import { TypedEntity } from "../../../engine/entities";
import { getParticles, getSequence } from "../../../engine/systems/sequence";
import Dots from "./Dots";
import { hasHealthBar, SceneEntity } from "../../interface/scene";
import { getOpaqueOrientation } from "../../../game/math/tracing";
import { FOCUSABLE } from "../../../engine/components/focusable";
import { PROJECTILE } from "../../../engine/components/projectile";
import { renderedStructure } from "../../../engine/components/layer";
import FogOfWar from "./FogOfWar";
import { LIQUID } from "../../../engine/components/liquid";
import { BUMPABLE } from "../../../engine/components/bumpable";
import { BREWABLE } from "../../../engine/components/brewable";

function Entity({
  entity,
  x,
  y,
  inRadius,
  inside,
  outside,
  castShadow,
  inWater,
  revealCell,
  health,
}: {
  entity: TypedEntity<"POSITION" | "SPRITE" | "RENDERABLE">;
  generation: number;
  x: number;
  y: number;
  inRadius: boolean;
  inside: boolean;
  outside: boolean;
  castShadow?: boolean;
  inWater?: boolean;
  revealCell?: boolean;
  health?: SceneEntity[5];
}) {
  const dimensions = useDimensions();
  const shadows = useContext(LightingContext);
  const { ecs, paused } = useWorld();
  const config = entity[MOVABLE]?.spring;
  const isBumpable = !!entity[BUMPABLE];
  const Container = config || isBumpable ? Animated : "group";

  const visibility = revealCell ? "visible" : entity[FOG]?.visibility;
  const isAir = entity[FOG]?.type === "air";
  const isFloat = entity[FOG]?.type === "float";
  const isObject = entity[FOG]?.type === "object";
  const isUnit = entity[FOG]?.type === "unit" || !!entity[PROJECTILE];
  const isInside = !!renderedStructure(entity);
  const isFocusable = !!entity[FOCUSABLE];
  const isFixed = !!entity[FOG]?.fixed && visibility === "visible";
  const isVisible = visibility === "visible" || !!entity[PROJECTILE];
  const isHidden = visibility === "hidden";
  const isFog = visibility === "fog";
  const isOpaque = !!entity[LIGHT] && entity[LIGHT].darkness > 0;
  const opaqueOrientation =
    isOpaque && ecs ? getOpaqueOrientation(ecs, entity) : undefined;
  // Each player has a personal light and darkness mask.
  const brightness = getBrightness(ecs, entity) ?? 0;
  const isBright = brightness > 0 &&
    (!entity[PLAYER] || (ecs && entity === getLocalPlayer(ecs, [])));
  const isSwimming = inWater ?? !!entity[SWIMMABLE]?.swimming;
  const isLiquid = !!entity[LIQUID];
  const isFlying = !!entity[MOVABLE]?.flying;

  const isTransparent =
    (isHidden && !isAir) ||
    (!isHidden && isAir) ||
    (isUnit && !isVisible) ||
    (outside && !isFixed);

  const hasLoot = ecs && (isLootable(ecs, entity) || isCollecting(ecs, entity));
  const isDotsTransparent =
    !hasLoot || (isOpaque ? !inRadius : !isVisible) || outside;

  const spring = useSpring({
    opacity: isTransparent ? 0 : 1,
    dotsOpacity: isDotsTransparent ? 0 : 1,
    immediate: !!revealCell,
    config: { duration: 200 },
    onRest: (result) => {
      setOpacity(result.value.opacity);
    },
    pause: paused,
  });

  const layerProps: LayerProps = {
    isTransparent,
    darkness: spring.opacity,
    opacity: isUnit ? spring.opacity : undefined,
    receiveShadow: shadows && !isAir && !isOpaque && !isFloat && !inside,
    colorFactor: outside && !(isFloat && isFixed) ? shadowFactor : undefined,
  };

  const [opacity, setOpacity] = useState(layerProps.isTransparent ? 0 : 1);

  if (!ecs || (isAir && revealCell)) return null;

  const containerProps = Container === Animated
    ? { entity }
    : { matrixAutoUpdate: false, onUpdate: updateLocalMatrix };
  const bar = hasHealthBar(entity) && (
    <Bar world={ecs} counter="hp" entity={entity} isVisible={!!health || isVisible} />
  );
  if (health === "only") return (
    <Container position={[x * dimensions.aspectRatio, -y, 0]} {...containerProps}>
      {bar}
    </Container>
  );

  const castsShadow = shadows && isOpaque && (castShadow ?? isVisible);
  const occluder = isOpaque && (isVisible || castsShadow) && (
    <Box
      height={wallHeight}
      castShadow={castsShadow}
      orientation={opaqueOrientation}
    >
      <meshBasicMaterial color={colors.black} />
    </Box>
  );

  if (
    opacity === 0 &&
    layerProps.isTransparent &&
    !isUnit &&
    !isObject &&
    !isFocusable &&
    // Weather is drawn at the falling drop, not at the invisible anchor.
    !getSequence(ecs, entity, "weather") &&
    !health
  )
    return castsShadow ? (
      <group
        matrixAutoUpdate={false}
        onUpdate={updateLocalMatrix}
        position={[x * dimensions.aspectRatio, -y, 0]}
      >
        {occluder}
      </group>
    ) : null;

  const orderedSegments = getSegments(ecs, entity, layerProps, inside, inWater);
  const orderedLayers = getLayerCount(orderedSegments) + 1;

  // add loot between entity and particles
  const lootSegments: Segment[] = [];
  let lootAmountOverride: number | undefined;
  if (hasLoot) {
    for (const itemId of getRenderedLoot(ecs, entity)) {
      const item = ecs.getEntityByIdAndComponents(itemId, [SPRITE, ITEM]);

      // skip if item has just been collected
      if (!item) continue;

      if (!lootSegments.length && item[SPRITE].amount !== undefined)
        lootAmountOverride = item[ITEM].amount;

      lootSegments.push({
        id: itemId,
        sprite: resolveSprite(item[SPRITE]),
        facing: item[ORIENTABLE]?.facing,
        amount: item[SPRITE].amount ?? item[ITEM].amount,
        offsetX: 0,
        offsetY: 0,
        offsetZ: isOpaque ? oreHeight : lootHeight,
        layerProps: {
          isTransparent,
          opacity: spring.dotsOpacity,
          receiveShadow: shadows && !isOpaque && inRadius && !inside,
          colorFactor: outside ? shadowFactor : undefined,
        },
      });
    }
  }
  const lootLayers = orderedLayers + getLayerCount(lootSegments) + 1;

  // particles are rendered in their own stack
  const particleSegments: Segment[] = getParticles(ecs, entity, revealCell).map(
    (particle, index) => ({
      id: ecs.getEntityId(particle) || index,
      sprite: resolveSprite(particle[SPRITE]),
      facing: particle[ORIENTABLE]?.facing,
      offsetX: particle[PARTICLE].offsetX,
      offsetY: particle[PARTICLE].offsetY,
      offsetZ: particle[PARTICLE].offsetZ,
      amount: particle[PARTICLE].amount,
      layerProps: {
        isTransparent: false,
        animatedOrigin: particle[PARTICLE].animatedOrigin,
        receiveShadow: false,
        duration: particle[PARTICLE].duration,
        particle,
      },
    })
  );

  const visibleLoot = lootSegments[0];

  return (
    <Container
      position={[x * dimensions.aspectRatio, -y, 0]}
      {...containerProps}
    >
      {occluder}
      {orderedSegments.length > 0 && (
        <Stack segments={orderedSegments} layerCount={0} />
      )}
      {lootSegments.length > 0 && (
        <Stack segments={lootSegments} layerCount={orderedLayers} />
      )}
      {particleSegments.length > 0 && (
        <Stack segments={particleSegments} layerCount={lootLayers} />
      )}

      {shadows && isBright && (
        <CoveredLight brightness={brightness} inside={inside} />
      )}

      {!!entity[SWIMMABLE] && !isFlying && (
        <Swimming
          entity={entity}
          active={isSwimming}
          isVisible={!isTransparent}
        />
      )}

      {bar}

      {visibleLoot && (
        <Dots
          segment={visibleLoot}
          entity={entity}
          isVisible={isVisible}
          amountOverride={entity[BREWABLE] ? lootSegments.length : lootAmountOverride}
        />
      )}

      {isFog &&
        !isLiquid &&
        !(isInside && !isFloat && inRadius) &&
        !((isOpaque || isFloat) && inRadius) &&
        !(isTransparent || (hasLoot && !isDotsTransparent)) && (
          <FogOfWar surface={resolveSprite(entity[SPRITE])} />
        )}
    </Container>
  );
}

// Systems passes fresh props for every visible entity on each scene update.
export default React.memo(
  Entity,
  (prev, next) =>
    prev.generation === next.generation &&
    prev.x === next.x &&
    prev.y === next.y &&
    prev.entity === next.entity &&
    prev.inRadius === next.inRadius &&
    prev.inside === next.inside &&
    prev.inWater === next.inWater &&
    prev.revealCell === next.revealCell &&
    prev.castShadow === next.castShadow &&
    prev.health === next.health &&
    prev.outside === next.outside
);
