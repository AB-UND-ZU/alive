import type { TypedEntity } from "../entities";
import { World } from "../ecs";

export type Pattern = {
  name:
    | "passive"
    | "chase"
    | "chase_slow"
    | "prism"
    | "eye"
    | "orb"
    | "fairy"
    | "archer"
    | "bandit_camp"
    | "bandit_priest"
    | "bandit_mage"
    | "bandit_knight"
    | "bandit_rogue"
    | "rose"
    | "violet"
    | "clover"
    | "tulip"
    | "ilex"
    | "tutorial_boss"
    | "giant_boss"
    | "giant_revived"
    | "oak_boss"
    | "oak_tower"
    | "giant_tower"
    | "oak_lily"
    | "golem"
    | "worm_boss"
    | "worm_tower"
    | "chest_boss"
    | "wave_tower"
    | "wait"
    | "action"
    | "invincible"
    | "vulnerable"
    | "move"
    | "kill"
    | "heal"
    | "dialog"
    | "shout"
    | "lock"
    | "unlock"
    | "collect"
    | "drop"
    | "sell"
    | "enrage"
    | "soothe"
    | "tumbleweed"
    | "worm"
    | "fish"
    | "pet"
    | "evil_pet"
    | "chick"
    | "spawner"
    | "habitat"
    | "dummy"
    | "defend"
    | "guard"
    | "gate"
    | "watch";
  memory: any;
};

export type Behaviour = {
  target?: number;
  pendingTarget?: number;
  switchAt?: number;
  patterns: Pattern[];
  biomeDirections?: import("./orientable").Orientation[];
  birth?: import("../simulation").Spawn;
  challenger?: { id: number; generation: number };
  // A null identity is outside this viewer's sight.
  targeting?: { active: number | null; pending?: number | null; effective?: number };
};

export const BEHAVIOUR = "BEHAVIOUR";

export default function addBehaviour(
  world: World,
  entity: TypedEntity,
  behaviour: Behaviour
) {
  world.addComponentToEntity(entity, BEHAVIOUR, behaviour);
}
