import type { World } from "./ecs";
import type { NativeVerb } from "./network/input";
import type { TerminalResult } from "./network/commandLedger";
import { createPlayerInput } from "./actorInput";
import { grantNativePermits } from "./nativePermits";
import { prepareNativeOrder, withNativeOrder } from "./nativeOrder";
import { createRegion, Unresolved } from "./region";
import { getRenderedPosition } from "./motion";
import { getLocalPlayer, getPlayerInterface } from "./players";
import { advanceWorld } from "./localHost";
import setupTick from "./systems/tick";
import setupTrigger from "./systems/trigger";
import { getDashDistance } from "./systems/magic";
import { arrowShot } from "../game/assets/sequences";
import { moveEntity } from "./systems/map";

// The input scheduler has already selected this turn. Resolve its action
// slot with the same input admission, native permit and trigger as the host.
export function localTurn(view: World, verb: NativeVerb) {
  const hero = getLocalPlayer(view, ["POSITION", "MOVABLE", "ACTIONABLE"]);
  if (!hero) return;
  const id = view.getEntityId(hero);
  try {
    const fork = createRegion(view);
    return fork.run(world => {
      const actor = world.assertByIdAndComponents(id, ["POSITION", "MOVABLE", "ACTIONABLE", "PLAYER"]);
      const menu = getPlayerInterface(view, hero, "use", ["POPUP", "VIEWABLE"]);
      if (!menu) return;
      world.getEntityById(view.getEntityId(menu));
      const from = getRenderedPosition(hero);
      if (from.x !== actor.POSITION.x || from.y !== actor.POSITION.y)
        moveEntity(world, actor, { ...from });
      for (const effect of view.getEntities(["CASTABLE", "SEQUENCABLE"]))
        if (effect.CASTABLE.caster === id) world.getEntityById(view.getEntityId(effect));
      const clock = world.assertByIdAndComponents(actor.MOVABLE.reference, ["REFERENCE"]);
      const input = createPlayerInput(world, id);
      const at = world.metadata.elapsed;
      const tick = world.metadata.commit + 1;
      let outcome: TerminalResult | undefined;
      input.setClock(at, tick);
      if (!input.enqueueCommand(verb, 0, at, result => { outcome = result; })) return;
      input.onUpdate();
      clock.REFERENCE.delta = clock.REFERENCE.tick;
      world.addSystem(setupTick);
      world.addSystem(() => ({ onUpdate: () => prepareNativeOrder(world) }));
      world.addSystem(setupTrigger);
      withNativeOrder(world, () => grantNativePermits(world, [
        { actor, intents: input.nativeIntents(tick, 1) },
      ]), () => advanceWorld(world, at));
      input.finishNative();
      if (!outcome || outcome.commitTick === null) return;
      const effect = world.getEntityByIdAndComponents(outcome.effectId, ["SEQUENCABLE", "RENDERABLE"]);
      const spell = effect?.SEQUENCABLE.states.spell;
      if (effect && spell?.name === "castDash")
        spell.args.range = getDashDistance(world, effect, spell.args.range);
      const arrow = effect?.SEQUENCABLE.states.arrow;
      const path = [];
      let interval = 0;
      if (effect && arrow) {
        const shot = world.assertComponents(effect, ["MOVABLE", "ORIENTABLE", "POSITION", "PROJECTILE"]);
        interval = world.assertByIdAndComponents(shot.MOVABLE.reference, ["REFERENCE"]).REFERENCE.tick;
        for (let n = 0; n <= arrow.args.range; n++) {
          arrow.elapsed = n * interval;
          const { finished } = arrowShot(world, shot, arrow);
          path.push({ ...shot.POSITION });
          if (finished) break;
        }
      } else if (effect?.SEQUENCABLE.states.aura?.name === "totemAura" && effect.POSITION)
        path.push({ ...effect.POSITION });
      return { actor, effect, bytes: fork.bytes, path, interval };
    });
  } catch (error) {
    if (error instanceof Unresolved) return;
    throw error;
  }
}
