import { entities, World } from "../../../engine";
import { Position } from "../../../engine/components/position";
import { isDead } from "../../../engine/systems/damage";
import { moveEntity, registerEntity } from "../../../engine/systems/map";
import { rerenderEntity } from "../../../engine/systems/renderer";
import { barrierCorner, barrierSide } from "../../assets/sprites";
import { add } from "../../math/std";
import { iterations } from "../../math/tracing";
import { roomSize } from "./areas";

export function bringPetsToHero(world: World) {
  const hero = world.getEntity(["PLAYER", "POSITION"]);
  if (!hero || isDead(world, hero)) return;
  const owner = world.getEntityId(hero);
  for (const pet of world.getEntities(["TAMEABLE", "POSITION", "MOVABLE", "RENDERABLE"])) {
    if (pet.TAMEABLE.owner !== owner) continue;
    pet.MOVABLE.orientations = [];
    delete pet.MOVABLE.pendingOrientation;
    moveEntity(world, pet, hero.POSITION, false);
    rerenderEntity(world, pet);
  }
}

export function createRoomBarrier(world: World, center: Position, size = roomSize) {
  const barriers = [];
  for (const { direction, normal, orientation } of iterations) {
    const corner = add(center, {
      x: ((direction.x - normal.x) * size.x) / 2,
      y: ((direction.y - normal.y) * size.y) / 2,
    });
    const length = Math.abs(size.x * normal.x + size.y * normal.y);
    for (let i = 0; i < length; i++) {
      const barrier = entities.createBarrier(world, {
        BLOCKABLE: {},
        COLLIDABLE: {},
        FOG: { visibility: "visible", type: "float", fixed: true },
        ORIENTABLE: { facing: orientation },
        POSITION: add(corner, { x: i * normal.x, y: i * normal.y }),
        SPRITE: i === 0 ? barrierCorner : barrierSide,
        RENDERABLE: { generation: 0 },
      });
      registerEntity(world, barrier);
      barriers.push(barrier);
    }
  }
  bringPetsToHero(world);
  return barriers;
}
