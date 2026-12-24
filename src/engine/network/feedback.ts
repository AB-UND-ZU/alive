import { entities } from "..";
import { colors } from "../../game/assets/colors";
import { createText } from "../../game/assets/ui";
import { transientHeight } from "../../renderers/interface/segments";
import type { World } from "../ecs";
import { inputFeedback, presentationGenerations } from "../presentation";
import type { CommandOutcome } from "./commandLedger";
import type { InputAction } from "./input";

const prompt = new Set<InputAction["kind"]>([
  "stats", "gear", "map", "chat", "inspect", "interact", "equip", "use",
]);

/** A short owner-only label, never a popup or an interactive target. */
export const createInputFeedback = (world: World) => {
  let pending: { seq: number; commit?: number } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const paint = (text?: string) => {
    const previous = inputFeedback.get(world);
    inputFeedback.delete(world);
    for (const id of previous?.particles ?? []) {
      const entity = world.getEntityById(id);
      if (entity) world.removeEntity(entity, false);
    }
    const actor = world.metadata.localPlayerId;
    if (text && actor !== undefined) {
      const line = createText(text, colors.silver, colors.black);
      const wasPresenting = world.metadata.presentation;
      world.metadata.presentation = true;
      try {
        const particles = line.map((SPRITE, index) => world.getEntityId(entities.createParticle(world, {
          PARTICLE: { owner: actor, offsetX: index - Math.floor(line.length / 2), offsetY: -2, offsetZ: transientHeight },
          RENDERABLE: { generation: 0 },
          SPRITE,
        })));
        inputFeedback.set(world, { actor, particles });
      } finally {
        world.metadata.presentation = wasPresenting;
      }
    }
    if (!previous && !inputFeedback.has(world)) return;
    const owner = world.getEntityById(actor ?? previous?.actor);
    const render = world.metadata.renderEntity;
    for (const entity of [owner, render]) {
      if (entity) presentationGenerations.set(entity, (presentationGenerations.get(entity) || 0) + 1);
    }
    world.cleanup();
    for (const listener of Object.values(world.metadata.listeners)) listener();
  };
  const clear = () => {
    clearTimeout(timer);
    pending = undefined;
    paint();
  };
  const show = (text: string, duration: number) => {
    clearTimeout(timer);
    paint(text);
    timer = setTimeout(clear, duration);
  };
  return {
    start(kind: InputAction["kind"], seq?: number) {
      if (!prompt.has(kind) && seq !== undefined) return;
      pending = seq === undefined ? undefined : { seq };
      show(seq === undefined ? "Not sent" : "Waiting...", seq === undefined ? 750 : 1500);
    },
    outcome(outcome: CommandOutcome, tick: number) {
      if (!pending || pending.seq !== outcome.seq) return;
      if ((outcome.status === "applied" || outcome.status === "started") && outcome.commitTick !== null) {
        if (tick >= outcome.commitTick) clear();
        else pending.commit = outcome.commitTick;
      } else {
        pending = undefined;
        show("Not available", 750);
      }
    },
    applied(tick: number) {
      if (pending?.commit !== undefined && tick >= pending.commit) clear();
    },
    clear,
  };
};
