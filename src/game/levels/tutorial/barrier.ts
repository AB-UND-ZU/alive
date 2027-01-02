import { writing } from "../../../engine/changes";
import { entities, World } from "../../../engine";
import { Position } from "../../../engine/components/position";
import { isDead } from "../../../engine/systems/damage";
import { moveEntity, registerEntity } from "../../../engine/systems/map";
import { rerenderEntity } from "../../../engine/systems/renderer";
import { barrierCorner, barrierSide } from "../../assets/sprites";
import { add, signedDistance } from "../../math/std";
import { iterations } from "../../math/tracing";
import { roomSize } from "./areas";

export function bringPetsToHero(world: World, center: Position, border?: Position[], owner?: number) {
  const size = world.metadata.gameEntity.LEVEL.size;
  const inside = (position: Position, border: Position[]) => {
    const y = signedDistance(center.y, position.y, size);
    const x = signedDistance(center.x, position.x, size);
    const row = border
      .filter(point => signedDistance(center.y, point.y, size) === y)
      .map(point => signedDistance(center.x, point.x, size));
    return Math.min(...row) < x && x < Math.max(...row) && !row.includes(x);
  };
  for (const pet of world.getEntities(["TAMEABLE", "POSITION", "MOVABLE", "RENDERABLE"])) {
    if (owner !== undefined && pet.TAMEABLE.owner !== owner) continue;
    const hero = world.getEntityByIdAndComponents(pet.TAMEABLE.owner, ["PLAYER", "POSITION"]);
    if (!hero || hero.PLAYER.connected === false || isDead(world, hero)) continue;
    if (border && (inside(pet.POSITION, border) || !inside(hero.POSITION, border))) continue;
    writing(pet.MOVABLE).orientations = [];
    delete writing(pet.MOVABLE).pendingOrientation;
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
  bringPetsToHero(world, center, barriers.map(barrier => barrier.POSITION));
  return barriers;
}
