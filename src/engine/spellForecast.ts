import type { World } from "./ecs";
import type { TypedEntity } from "./entities";
import type { Sequence, SequenceState } from "./components/sequencable";
import type { localTurn } from "./localTurn";
import * as sequences from "../game/assets/sequences";
import { previewDeath } from "./network/death";
import { actorTick } from "./network/axes";
import { createTurnPreview, refresh } from "./network/turnPreview";
import { predictedHealth, previewImpacts } from "./presentation";
import { amountMessage } from "./systems/damage";
import { isDecaying, playDeath } from "./systems/drop";
import { advanceReference } from "./systems/tick";
import setupMagic from "./systems/magic";
import { Unresolved } from "./region";

type Target = TypedEntity<"POSITION" | "STATS">;

// Presentation advances independently of the host. Only visit the cast's
// native deadlines while waiting for the authoritative effect ID.
export function forecastCast(view: World, turn: Pick<NonNullable<ReturnType<typeof localTurn>>, "fork" | "sounds">,
  effect: TypedEntity<"SEQUENCABLE" | "RENDERABLE">, launch: SequenceState<unknown>, seq?: number, contact = false) {
  const { fork } = turn;
  const world = fork.world;
  const start = world.metadata.elapsed;
  const launched = view.metadata.renderTime;
  const game = world.metadata.gameEntity;
  const end = actorTick(view) * 3;
  const feedback = createTurnPreview(view);
  const hits = new Map<Target, {
    id: number; hp: number; before: number; at: number;
    finish?: (accepted: boolean) => void;
  }>();
  const sequence = sequences[launch.name] as Sequence<unknown>;
  let state: SequenceState<unknown>;
  try {
    state = fork.detach(launch);
  } catch (error) {
    if (error instanceof Unresolved) return;
    throw error;
  }
  for (const [slot, active] of Object.entries(effect.SEQUENCABLE.states)) {
    if (active === launch) Object.assign(effect.SEQUENCABLE.states, { [slot]: state });
  }
  const magic = setupMagic(world);
  let due = 0;
  function release(target: Target, hp: number, accepted = false) {
    hits.get(target)?.finish?.(accepted);
    if (predictedHealth.get(target) === hp) predictedHealth.delete(target);
    hits.delete(target);
    refresh(target);
  }
  function clear() {
    for (const [target, { hp }] of hits) release(target, hp);
    previewImpacts.delete(launch);
    due = Infinity;
  }
  const struck = new Set<number>();
  function impact() {
    magic.onUpdate(0);
    if (contact || due > end) return;
    for (const key in effect.CASTABLE!.affected) {
      const id = Number(key);
      // Only the first strike creates provisional health and particles.
      if (struck.has(id)) continue;
      const target = view.getEntityByIdAndComponents(id, ["POSITION", "STATS"]);
      const hit = world.getEntityByIdAndComponents(id, ["POSITION", "STATS"]);
      if (!target || !hit || target.PLAYER || target.FOG?.visibility !== "visible" ||
          target.POSITION.x !== hit.POSITION.x || target.POSITION.y !== hit.POSITION.y ||
          hit.STATS.hp >= target.STATS.hp) continue;
      if (launch.started !== undefined && view.metadata.elapsed >= launch.started + due + 0.001) continue;
      struck.add(id);
      const previous = hits.get(target);
      if (previous && previous.hp === hit.STATS.hp) continue;
      let finish = previous?.finish;
      const marker = hit.SEQUENCABLE?.states.marker;
      if (!finish && marker && !target.SEQUENCABLE?.states.marker && !feedback.local.get(id)?.marker) {
        const { amount, orientation, type } = marker.args;
        const scratch = feedback.start(target, "marker", "amountMarker", { ...marker.args });
        const text = feedback.announce(target, amountMessage(amount, orientation ?? "up", type));
        finish = accepted => {
          feedback.settle(accepted)(target, "marker", scratch, target.SEQUENCABLE?.states.marker);
          text(accepted);
        };
      }
      if (hit.STATS.hp === 0) {
        if (hit.DROPPABLE && hit.TAMEABLE?.owner === undefined && !hit.BURNABLE?.burning &&
            !hit.BURNABLE?.combusted && isDecaying(world, hit)) playDeath(world, hit);
        const death = previewDeath(view, target, target.POSITION, 0);
        const markerDone = finish;
        finish = accepted => {
          markerDone?.(accepted);
          death?.(accepted);
        };
      }
      hits.set(target, { id, hp: hit.STATS.hp, before: target.STATS.hp, at: due + 0.001, finish });
      predictedHealth.set(target, hit.STATS.hp);
      refresh(target);
    }
  }
  return {
    clear,
    advance(age: number) {
      // The launch can be confirmed a commit before Magic consumes its
      // new cells. Keep each impact until that deadline is in the baseline.
      for (const [target, hit] of hits) {
        const current = view.getEntityById(hit.id) === target;
        if (!current || target.STATS?.hp !== hit.before ||
            (launch.started !== undefined && view.metadata.elapsed >= launch.started + hit.at))
          release(target, hit.hp, current && target.STATS?.hp === hit.hp);
      }
      // Keep the launch clock through adoption. A beam can pulse again
      // beyond the health preview window while its sequence is still live.
      const beam = launch.name === "castBeam1" && launch.started !== undefined;
      const limit = beam ? Math.max(age, view.metadata.renderTime - launched) : Math.min(age, end);
      if (((!beam && due > end) || due === Infinity) && !hits.size) return clear();
      if (due > limit) return;
      try {
        fork.run(() => {
          while (due <= limit) {
            const delta = start + due - world.metadata.elapsed;
            if (advanceReference(game.REFERENCE, delta)) game.RENDERABLE.generation++;
            world.metadata.elapsed = start + due;
            state.elapsed = due;
            const { finished } = sequence(world, effect, state);
            // Sequence disposal is deferred until the end of each update.
            // Retired beam cells must not participate in the next pulse.
            world.cleanup();
            if (world.metadata.pendingMagic || beam) impact();
            if (finished) {
              due = Infinity;
              break;
            }
            const delay = sequences.sequenceDelay(world, effect, state);
            due = delay > 0 ? Math.max(due + 0.001, Math.round((due + delay) * 1000) / 1000) : Infinity;
          }
        }, (sound, cause, phase) => {
          const id = sound.source?.entity;
          if (sound.preset === "magic") {
            const target = view.getEntityByIdAndComponents(id, ["POSITION", "FOG"]);
            if (limit - due > 500 || !target || target.FOG.visibility !== "visible" ||
                !target.STATS?.hp ||
                target.POSITION.x !== sound.source?.position?.x ||
                target.POSITION.y !== sound.source.position.y) return;
          }
          if (cause === effect || id === world.getEntityId(effect))
            turn.sounds.collect(sound, cause, phase);
        });
        if (seq !== undefined) turn.sounds.flush(view, seq);
      } catch (error) {
        if (!(error instanceof Unresolved)) throw error;
        due = Infinity;
      }
    },
  };
}
