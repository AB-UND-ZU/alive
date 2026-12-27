import * as THREE from "three";
import { requireComponent, TypedEntity } from "../../../engine/entities";
import { animated, useSpring } from "@react-spring/three";
import { colors } from "../../../game/assets/colors";
import { particleHeight, stack, stackHeight } from "../../interface/segments";
import { useDimensions } from "../../../components/Dimensions";
import { pixels } from "../../../components/Dimensions/sizing";
import { predictedBarOffset, predictedHealth } from "../../../engine/presentation";
import { Countable, STATS } from "../../../engine/components/stats";
import { isEnemy, isNeutral } from "../../../engine/systems/damage";
import { World } from "../../../engine";
import { clamp } from "../../../game/math/std";
import { PLAYER } from "../../../engine/components/player";
import { getMaxCounter } from "../../../game/assets/ui";
import { BUILDABLE } from "../../../engine/components/buildable";
import { TAMEABLE } from "../../../engine/components/tameable";

const neutralColor = colors.silver;
const neutralBar = new THREE.Color(neutralColor).multiplyScalar(0.075);
const playerColor = colors.lime;
const playerBar = new THREE.Color(playerColor).multiplyScalar(0.075);
const enemyColor = colors.red;
const enemyBar = new THREE.Color(enemyColor).multiplyScalar(0.15);

export default function Bar({
  world,
  entity,
  isVisible,
  counter,
}: {
  world: World;
  entity: TypedEntity;
  isVisible: boolean;
  counter: keyof Countable;
}) {
  const dimensions = useDimensions();

  const maxCounter = getMaxCounter(counter);
  const stats = requireComponent(entity, STATS);
  const actualValue = counter === "hp" ? predictedHealth.get(entity) ?? stats.hp : stats[counter];
  const max = maxCounter ? stats[maxCounter] : actualValue;
  const value = actualValue <= 0 ? 0 : clamp(Math.floor(actualValue), 1, max);
  const enemy = isEnemy(world, entity);
  const neutral = entity[BUILDABLE] || isNeutral(world, entity);
  const player = entity[PLAYER];
  const scale = entity[STATS]?.scale ?? 1;
  const offsetX = entity[STATS]?.offsetX
    ? entity[STATS].offsetX * dimensions.aspectRatio
    : 0;
  const offsetY = -(predictedBarOffset.get(entity) ?? entity[STATS]?.offsetY ?? 0);
  const offsetZ = player ? 2 / stack : 0;
  const width = (dimensions.aspectRatio - 1 / pixels) * scale;
  const center = offsetX - (0.5 / pixels) * scale;
  const ratio = max > 0 ? value / max : 0;
  const spring = useSpring({
    scaleX: ratio,
    translateX: center - (1 - ratio) * width / 2,
    opacity: isVisible ? 1 : 0,
    config: { duration: 75 },
  });

  if (scale === 0 || (value === max && neutral && !entity[TAMEABLE])) return null;

  return (
    <>
      <animated.mesh
        position-x={spring.translateX}
        position-y={-5.5 / pixels + offsetY}
        position-z={stackHeight * particleHeight + 1 / stack + offsetZ}
        scale-x={spring.scaleX}
      >
        <boxGeometry args={[width, 1 / pixels, 1 / stack]} />
        <animated.meshBasicMaterial
          color={neutral ? neutralColor : enemy ? enemyColor : playerColor}
          opacity={spring.opacity}
          transparent
        />
      </animated.mesh>

      {max !== value && (
        <mesh
          position-x={center}
          position-y={-5.5 / pixels + offsetY}
          position-z={stackHeight * particleHeight + offsetZ}
        >
          <boxGeometry args={[width, 1 / pixels, 1 / stack]} />
          <animated.meshBasicMaterial
            color={neutral ? neutralBar : enemy ? enemyBar : playerBar}
            opacity={spring.opacity}
            transparent
          />
        </mesh>
      )}
    </>
  );
}
