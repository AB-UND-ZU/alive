import { forecastPet } from "../forecast";
import { relativeOrientations } from "../../game/math/path";
import { systemsFrame } from "../../renderers/interface/clock";
import type { DialogSequence } from "../components/sequencable";
import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import { aim, previewBump } from "../motion";
import { getLocalPlayer } from "../players";
import { completedPresentations, predictedHealth } from "../presentation";
import { amountMessage } from "../systems/damage";
import { isControllable } from "../systems/freeze";
import { petHeart } from "../systems/petCare";
import { petMemory, planPetHarvest } from "../systems/petSkills";
import { turnDelay } from "../systems/tick";
import { previewDiscs } from "./discs";
import { previewMelee } from "./melee";
import { previewDrop, previewPickup } from "./pickup";
import { createTurnPreview, previewPosition, refresh } from "./turnPreview";

type Pet = TypedEntity<"POSITION" | "TAMEABLE" | "INVENTORY" | "STATS" | "MOVABLE" | "SEQUENCABLE">;
type Hero = TypedEntity<"POSITION" | "STATS">;
type Finish = (accepted: boolean) => void | Finish;

const previewPetTurn = (world: World, pet: Pet, hero: Hero, delay: number, delta: number): Finish | undefined => {
  const turn = forecastPet(world, pet, hero, delay);
  if (!turn) return;
  const { actor, dropped } = turn;
  const memory = petMemory(pet);
  const next = petMemory(actor);
  if (!next || !memory) return;
  const tame = pet.TAMEABLE;
  const launch = next.nextDisc !== memory.nextDisc && next.nextDisc !== undefined
    ? previewDiscs(world, pet, [pet.POSITION], "goldDisc", true) : undefined;
  if (actor.MELEE?.facing && actor.MELEE.hits > (pet.MELEE?.hits ?? 0)) {
    const strike = previewMelee(world, pet, pet.POSITION, actor.MELEE.facing, delta);
    strike?.replay(pet.POSITION);
    return confirmed => { launch?.(); strike?.settle(confirmed); };
  }
  if (actor.POSITION.x !== pet.POSITION.x || actor.POSITION.y !== pet.POSITION.y) {
    previewPosition(world, pet, actor.POSITION);
    aim(world, pet, actor.POSITION);
    return () => {
      launch?.();
      previewPosition(world, pet);
      aim(world, pet, pet.POSITION);
    };
  }
  if (launch) return launch;
  const hp = pet.STATS.hp;
  const health = actor.STATS.hp;
  if (health > hp) {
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
  const collection = actor.SEQUENCABLE.states.collect?.args;
  if (collection && !collection.drop && !pet.SEQUENCABLE.states.collect) {
    const facing = relativeOrientations(world, pet.POSITION, collection.origin, 1)[0];
    if (!facing) return;
    const pickup = previewPickup(world, pet, pet.POSITION, facing, collection.itemId);
    if (pickup) return confirmed => pickup.settle(confirmed && pet.INVENTORY.items.includes(collection.itemId));
  }
  const item = dropped?.SEQUENCABLE.states.collect?.args.itemId;
  if (dropped && item && pet.INVENTORY.items.includes(item))
    return previewDrop(world, pet, pet.POSITION, dropped.POSITION, item);
  if (next.nextHarvest === memory.nextHarvest) return;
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

// Only the next pet turn can own a presentation. Inventory stays confirmed.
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
        const dt = turnDelay(clock);
        const at = time + dt;
        if (at <= through + 0.0005 && clock.suspensionCounter !== 0) {
          const finish = previewPetTurn(world, pet, hero, dt, delta);
          pending.set(pet, { at, finish });
        }
      }
    },
  };
};
