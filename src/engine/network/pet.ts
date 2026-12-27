import { getDistance } from "../../game/math/std";
import { relativeOrientations } from "../../game/math/path";
import { systemsFrame } from "../../renderers/interface/clock";
import type { DialogSequence } from "../components/sequencable";
import type { Position } from "../components/position";
import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import { aim, previewBump, setPredictedPosition } from "../motion";
import { getLocalPlayer } from "../players";
import { completedPresentations, predictedHealth } from "../presentation";
import { getBurning } from "../systems/burn";
import { amountMessage } from "../systems/damage";
import { isControllable } from "../systems/freeze";
import { walkTarget } from "../systems/movement";
import { petTargets } from "../systems/petAI";
import { fedStat, getPetConsumption, petFavourite, petHeart } from "../systems/petCare";
import { followFetchRoute, petFood, petLoot, petMemory, planDelivery, planPetHarvest } from "../systems/petSkills";
import { advanceReference } from "../systems/tick";
import { previewDiscs } from "./discs";
import { previewMelee } from "./melee";
import { previewDrop, previewPickup } from "./pickup";
import { createTurnPreview, refresh } from "./turnPreview";

type Pet = TypedEntity<"POSITION" | "TAMEABLE" | "INVENTORY" | "STATS" | "MOVABLE" | "SEQUENCABLE">;
type Hero = TypedEntity<"POSITION" | "STATS">;
type Finish = (accepted: boolean) => void | Finish;

const previewPetTurn = (world: World, pet: Pet, hero: Hero, generation: number, delta: number): Finish | undefined => {
  const memory = petMemory(pet);
  const tame = pet.TAMEABLE;
  let move: Finish | undefined;
  const moveTo = (position: Position) => {
    const directions = relativeOrientations(world, pet.POSITION, position, 1);
    const step = walkTarget(world, pet, pet.POSITION, directions);
    if (!step || getBurning(world, step.target)) return false;
    setPredictedPosition(pet, step.target);
    aim(world, pet, step.target);
    move = () => {
      setPredictedPosition(pet);
      if (pet.POSITION) aim(world, pet, pet.POSITION);
    };
    return true;
  };
  if (tame.skills.includes("attack") || tame.skills.includes("disc")) {
    const { target, retreatAt, disc } = petTargets(world, pet, hero, memory);
    if (target) {
      if (target.FOG?.visibility !== "visible") return;
      const launch = disc && !(memory.nextDisc > generation)
        ? previewDiscs(world, pet, [pet.POSITION], "goldDisc", true) : undefined;
      if (!tame.skills.includes("attack") || pet.STATS.hp <= pet.STATS.maxHp * retreatAt ||
          generation < (memory.refuseUntil ?? 0) || memory.attacker || memory.heal) return launch;
      if (getDistance(pet.POSITION, target.POSITION, world.metadata.gameEntity.LEVEL.size, 1) !== 1) {
        moveTo(target.POSITION);
        return confirmed => { launch?.(); move?.(confirmed); };
      }
      const facing = relativeOrientations(world, pet.POSITION, target.POSITION, 1)[0];
      const strike = previewMelee(world, pet, pet.POSITION, facing, delta);
      if (strike?.target === target) {
        strike.replay(pet.POSITION);
        return confirmed => { launch?.(); strike.settle(confirmed); };
      }
      strike?.settle(false);
      return launch;
    }
  }
  if (memory.target || memory.opponent) return;
  const food = petFood(world, pet);
  const meal = food.carried.find(item => world.getEntityId(item) === memory.offering) || food.ownFood;
  if (meal) {
    const effect = getPetConsumption(meal);
    if (!effect || effect.amount <= 0 || effect.countable === "xp") return;
    const { hp, maxHp } = pet.STATS;
    const health = fedStat(hp, maxHp, effect, !!petFavourite(world, tame, meal.ITEM));
    const amount = Math.ceil(health - hp);
    if (!amount) return;
    const { local, start, settle, announce } = createTurnPreview(world);
    const marker = start(pet, "marker", "amountMarker", { amount, orientation: "up", type: "heal" });
    const message = announce(pet, amountMessage(amount, "up", "heal"));
    const previous = local.get(world.getEntityId(pet))?.dialog;
    const remaining = previous && !completedPresentations.has(previous) && !previous.args.isIdle
      ? (previous.args.visibleLength ?? 0) + 2 : 1;
    const heart = start<DialogSequence>(pet, "dialog", "dialogText", {
      text: [petHeart(tame)], active: true, isIdle: true, isDialog: false, isEnemy: false,
      timestamp: 0, lengthOffset: 0, overridden: true,
    }, -remaining * systemsFrame);
    predictedHealth.set(pet, health);
    refresh(pet);
    return confirmed => {
      const accepted = confirmed && pet.STATS.hp >= health;
      predictedHealth.delete(pet);
      settle(accepted)(pet, "marker", marker, pet.SEQUENCABLE.states.marker);
      message(accepted);
      // The tooltip can still be closing when the meal is confirmed.
      const adoptHeart: Finish = live => {
        const dialog = pet.SEQUENCABLE?.states.dialog;
        if (live && pet.TAMEABLE?.expressionUntil && !dialog?.args.isIdle &&
            pet.TAMEABLE.expressionUntil > world.metadata.gameEntity.RENDERABLE.generation)
          return adoptHeart;
        settle(live && !!dialog?.args.isIdle)(pet, "dialog", heart, dialog);
      };
      return adoptHeart(accepted);
    };
  }
  const sight = world.getEntities(["POSITION", "LOOTABLE", "FOG"])
    .filter(entity => entity.FOG.visibility === "visible")
    .map(entity => entity.POSITION);
  const { candidates, cargo } = petLoot(world, pet, hero, sight, food);
  const stick = memory.fetch && cargo.find(item => item.ITEM.stackable === "stick");
  if (stick && followFetchRoute(world, pet, hero, moveTo, { ...memory.fetch }, generation))
    return move;
  const candidate = !stick && candidates[0];
  if (candidate) {
    const target = candidate.carrier.POSITION;
    if (candidate.distance > 1) {
      moveTo(target);
      return move;
    }
    const facing = relativeOrientations(world, pet.POSITION, target, 1)[0];
    if (!facing) return;
    const pickup = previewPickup(world, pet, pet.POSITION, facing, candidate.id);
    if (pickup) return confirmed => pickup.settle(confirmed && pet.INVENTORY.items.includes(candidate.id));
    return;
  }
  const item = stick || cargo[0];
  if (item) {
    if (tame.attributes.hunger === false && getPetConsumption(item)) return;
    const destination = planDelivery(world, pet, hero, moveTo);
    if (!destination || destination === true) return move;
    return previewDrop(world, pet, pet.POSITION, destination, world.getEntityId(item));
  }
  if (!tame.skills.includes("harvest") || memory.nextHarvest > generation) return;
  const harvest = planPetHarvest(world, pet);
  if (!harvest) return;
  const bump = previewBump(world, pet, harvest.facing);
  const shake = harvest.target.BUMPABLE && previewBump(world, harvest.target, harvest.facing);
  return confirmed => {
    const rejected = !confirmed || petMemory(pet)?.nextHarvest === memory.nextHarvest;
    bump(rejected);
    shake?.(rejected);
  };
};

// Use the owner's visible cells and predict only the next pet turn. Path
// finding through unseen terrain and changes to either bag stay on the host.
export const createPetTurns = (world: World) => {
  const pending = new Map<TypedEntity, { at: number; finish?: Finish }>();
  const hearts = new Map<TypedEntity, Finish>();
  return {
    owns: (actor: TypedEntity) => !!pending.get(actor)?.finish,
    receive(time: number, reset: boolean) {
      const live = (pet: TypedEntity) => !reset && world.getEntityById(world.getEntityId(pet)) === pet;
      for (const [pet, finish] of hearts)
        if (!finish(live(pet))) hearts.delete(pet);
      for (const [pet, { at, finish }] of pending) {
        if (!reset && time + 0.001 < at) continue;
        pending.delete(pet);
        const heart = finish?.(live(pet));
        if (heart) hearts.set(pet, heart);
      }
    },
    render(time: number, through: number, delta: number) {
      const hero = getLocalPlayer(world, ["POSITION", "STATS"]);
      if (!hero || hero.STATS.hp <= 0 || through <= time) return;
      for (const pet of world.getEntities(["TAMEABLE", "MOVABLE", "POSITION", "INVENTORY", "STATS", "SEQUENCABLE"])) {
        if (pending.has(pet) || pet.TAMEABLE.owner !== world.metadata.localPlayerId ||
            pet.FOG?.visibility !== "visible" || pet.TAMEABLE.ghost || pet.STATS.hp <= 0 ||
            !isControllable(world, pet) || hero.PLAYER?.interact?.active === world.getEntityId(pet) ||
            pet.BEHAVIOUR?.patterns.find(p => p.name !== "wait" || p.memory.ticks !== 0)?.name !== "pet" || petMemory(pet)?.sleeping !== undefined) continue;
        const clock = world.getEntityById(pet.MOVABLE.reference)?.REFERENCE;
        if (!clock || clock.suspended) continue;
        const reference = { ...clock };
        // A later world tick cannot release a stick on an earlier pet turn.
        const game = world.metadata.gameEntity;
        const worldClock = { ...game.REFERENCE };
        let generation = game.RENDERABLE.generation;
        for (let at = time + systemsFrame; at <= through + 0.001; at += systemsFrame) {
          if (advanceReference(worldClock, systemsFrame)) generation++;
          if (!advanceReference(reference, systemsFrame)) continue;
          const finish = previewPetTurn(world, pet, hero, generation, delta);
          pending.set(pet, { at, finish });
          break;
        }
      }
    },
  };
};
