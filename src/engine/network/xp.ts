import { getDistance } from "../../game/math/std";
import { getLootDelay } from "../../game/assets/utils";
import { systemsFrame } from "../../renderers/interface/clock";
import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import type { SequenceState, XpSequence } from "../components/sequencable";
import { getClosestPlayer, getLocalPlayer } from "../players";
import { getPresentations, pendingPickups, pendingXp, xpRecipients } from "../presentation";
import { advanceReference } from "../systems/tick";
import { getSequence } from "../systems/sequence";
import { disposeParticles } from "../systems/map";
import { createTurnPreview, refresh } from "./turnPreview";

// A landed XP item bursts on the next world turn. Use the existing ground
// anchor until the host publishes its spell, then move the same four dots.
export const createXpPrediction = (world: World) => {
  const pending = new Map<TypedEntity<"POSITION">, { time: number; state: SequenceState<XpSequence> }>();
  let last = -Infinity;
  return {
    render(serverTime: number, through: number, delta: number) {
      if (through <= last || !delta) return;
      const clock = { ...world.metadata.gameEntity.REFERENCE };
      for (let time = serverTime + systemsFrame; time <= through + 0.001; time += systemsFrame) {
        if (!advanceReference(clock, systemsFrame) || time <= last + 0.001) continue;
        last = time;
        const size = world.metadata.gameEntity.LEVEL.size;
        for (const drop of world.getEntities(["LOOTABLE", "INVENTORY", "POSITION", "SEQUENCABLE", "FOG"])) {
          if (drop.FOG.visibility !== "visible" || pendingPickups.has(drop) || drop.LOOTABLE.offering) continue;
          const collect = getSequence(world, drop, "collect");
          const itemId = drop.INVENTORY.items.find(id => world.getEntityById(id)?.ITEM?.stat === "xp")
            ?? (collect?.args.drop ? collect.args.itemId : undefined);
          if (!itemId) continue;
          const item = world.getEntityById(itemId)?.ITEM;
          if (item?.stat !== "xp" || item.amount !== 1) continue;
          if (collect && time - (collect.started ?? serverTime) < (collect.args.delay ?? 0) +
              getLootDelay(world, drop, getDistance(drop.POSITION, collect.args.origin, size))) continue;
          const player = getClosestPlayer(world, drop.POSITION, []);
          if (!player || getDistance(player.POSITION, drop.POSITION, size, 1) > 4) continue;
          const state = createTurnPreview(world).start<XpSequence>(
            drop, "xp", "acquireXp", { generation: 0 }, through - time - delta
          );
          pending.set(drop, { time, state });
          pendingPickups.set(drop, itemId);
          refresh(drop);
        }
      }
    },
    receive(time: number, reset: boolean) {
      if (reset) last = -Infinity;
      for (const [drop, preview] of pending) {
        if (!reset && time + 0.001 < preview.time) continue;
        pending.delete(drop);
        pendingPickups.delete(drop);
        if (reset) continue;
        const local = getPresentations(world);
        const states = local.get(preview.state.reference);
        if (states?.xp !== preview.state) continue;
        delete states.xp;
        refresh(drop);
        const spell = world.getEntities(["SEQUENCABLE", "POSITION", "CASTABLE"]).find(entity =>
          entity.SEQUENCABLE.states.xp && !entity.SEQUENCABLE.states.xp.args.offering &&
          entity.POSITION.x === drop.POSITION.x && entity.POSITION.y === drop.POSITION.y &&
          Math.abs((entity.SEQUENCABLE.states.xp.started ?? 0) - preview.time) < 1
        );
        const playing = spell?.SEQUENCABLE.states.xp;
        if (!spell || !playing) {
          disposeParticles(world, preview.state);
          continue;
        }
        const id = world.getEntityId(spell);
        preview.state.args.recipient = playing.args.recipient;
        preview.state.reference = playing.reference;
        preview.state.started = playing.started;
        local.set(id, { ...local.get(id), xp: preview.state });
        refresh(spell);
      }
    },
  };
};

// Count only dots still present on the host. A snapshot that credits a
// quarter removes the matching visual credit at the same time.
export const displayXp = (world: World) => {
  const hero = getLocalPlayer(world, ["STATS", "POSITION"]);
  if (!hero) return false;
  let amount = 0;
  for (const [id, states] of getPresentations(world)) {
    if (!states.xp?.args.dots || states.xp.args.offering || xpRecipients.get(states.xp) !== hero) continue;
    const spell = world.getEntityByIdAndComponents(id, ["SEQUENCABLE", "POSITION"]);
    const dots = spell?.SEQUENCABLE.states.xp?.args.dots;
    if (!spell || !dots || spell.SEQUENCABLE.states.xp?.started !== states.xp.started ||
        (states.xp.args.recipient !== undefined
          ? states.xp.args.recipient !== world.getEntityId(hero)
          : getClosestPlayer(world, spell.POSITION, []) !== hero)) continue;
    amount += Object.keys(dots).filter(key => !states.xp.args.dots[key]).length / 4;
  }
  if (amount === (pendingXp.get(hero) ?? 0)) return false;
  pendingXp.set(hero, amount);
  refresh(hero);
  return true;
};
