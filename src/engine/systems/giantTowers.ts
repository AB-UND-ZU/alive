import { rage2 } from "../../game/assets/ui";
import { beamSpeed, beamSpacing } from "../../game/balancing/abilities";
import { invertOrientation, relativeOrientations } from "../../game/math/path";
import { combine, getDistance, shuffle } from "../../game/math/std";
import { play } from "../../game/sound";
import { BEHAVIOUR, Pattern } from "../components/behaviour";
import { IDENTIFIABLE } from "../components/identifiable";
import { ITEM } from "../components/item";
import { LEVEL } from "../components/level";
import { orientations } from "../components/orientable";
import { POSITION } from "../components/position";
import { REFERENCE } from "../components/reference";
import { TOOLTIP } from "../components/tooltip";
import { World } from "../ecs";
import { TypedEntity } from "../entities";
import { getIdentifier, getIdentifierAndComponents, getIdentifiersAndComponents } from "../utils";
import { isDead } from "./damage";
import { getSequence } from "./sequence";
import { castSpell } from "./trigger";

export function startGiantTowers(world: World) {
  for (const side of orientations) {
    const spawner = getIdentifierAndComponents(world, `giant_spawner_${side}`, [BEHAVIOUR, IDENTIFIABLE]);
    if (!spawner) continue;
    spawner[IDENTIFIABLE].name = "giant:spawner";
    spawner[BEHAVIOUR].patterns = [{
      name: "spawner",
      memory: { name: "giant", types: ["giantTower", "giantTower"] },
    }];
  }
}

// Native spawners remain until their last group has fallen.
export const giantTowersDefeated = (world: World) => !getIdentifier(world, "giant:spawner");

export function updateGiantTower(
  world: World, tower: TypedEntity<"POSITION">, pattern: Pattern, generation: number
) {
  const memory = pattern.memory;
  const beamInterval = 8;
  const beamTicks = 3 * beamInterval;
  if (memory.nextRound === undefined || generation >= memory.nextRound) {
    const towers = shuffle(getIdentifiersAndComponents(world, "giant:mob", [BEHAVIOUR])
      .filter(unit => !isDead(world, unit)));
    // Assign all wave slots together so a tower's death cannot reorder pending casts.
    towers.forEach((unit, index) => {
      const attack = unit[BEHAVIOUR].patterns.find(p => p.name === "giant_tower");
      if (!attack) return;
      attack.memory = {
        start: generation,
        wave: generation + beamTicks + 3 + index * 6,
        nextRound: generation + beamTicks + 3 + towers.length * 6,
      };
    });
  }
  const { start, wave, nextRound } = pattern.memory;
  if (nextRound === undefined) return;
  const elapsed = generation - start;
  const beam = elapsed < beamTicks && elapsed % beamInterval === 0;
  if (tower[TOOLTIP]) {
    const warning = generation >= wave - 3 && generation < wave ? rage2 : undefined;
    if (tower[TOOLTIP].idle?.id !== warning?.id) {
      tower[TOOLTIP].idle = warning;
      tower[TOOLTIP].changed = true;
      if (warning) play(world, tower, "danger", { intensity: 2 });
    }
  }
  if (!beam && generation !== wave) return;

  const door = getIdentifierAndComponents(world, "giant_door", [POSITION]);
  if (!door) return;
  const size = world.metadata.gameEntity[LEVEL].size;
  const center = combine(size, door[POSITION], { x: 0, y: -1 });
  const inward = relativeOrientations(world, tower[POSITION], center, 1)[0];
  for (const direction of beam ? [inward, invertOrientation(inward)] : [inward]) {
    const spell = castSpell(world, tower, {
      [ITEM]: { spell: beam ? "beam" : "wave", material: "iron", element: "water", carrier: -1, amount: 1, bound: true },
    }, direction);
    if (!beam || !spell) continue;
    const sequence = getSequence(world, spell, "spell")!;
    sequence.args.range = getDistance(tower[POSITION], center, size, 1, false);
    // Its trailing edge starts on cell 1. Leave one bolt spacing before the next leading edge.
    sequence.args.duration = sequence.args.range +
      Math.round(beamInterval * world.metadata.gameEntity[REFERENCE].tick / beamSpeed) - (beamSpacing - 1);
  }
}
