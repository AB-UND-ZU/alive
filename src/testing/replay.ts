import { isDeepStrictEqual } from "util";
import { createCommandLedger, CommandOutcome, CommandReceipt } from "../engine/network/commandLedger";
import type { createHost } from "../engine/network/host";
import type { CommandVerb } from "../engine/protocol";
import { Action, actionKey, effectKey, lifetime } from "../engine/simulation";

type Host = ReturnType<typeof createHost>;

// Drive the real mailbox and observe the committed result outside the game
// loop. No timestamps or connection IDs are taken from a player payload.
export const replaySeat = (host: Host, id: string, conn: number) => {
  const messages: (CommandReceipt | CommandOutcome)[] = [];
  const session = host.openCommands(id, conn, createCommandLedger(), message => messages.push(message));
  session.setReady(true);
  const openedAt = host.progress.commit;
  let seq = 0;
  const inputs: { seq: number; arrival: number; verb: CommandVerb }[] = [];
  return {
    send(verb: CommandVerb, arrival: number) {
      inputs.push({ seq, arrival, verb });
      if (!session.receive({ type: "cmd", seq: seq++, scope: session.scope, verb }, arrival))
        throw new Error("Invalid replay sequence");
    },
    sample() {
      const world = host.worldFor(id)!;
      const actorId = host.actorId(id)!;
      const player = world.assertByIdAndComponents(actorId, ["POSITION", "INVENTORY"]);
      const point = host.progress;
      const actor = lifetime(point, world.metadata.gameEntity.LEVEL.name, actorId);
      const motion = host.motion(id);
      const attempt = motion?.tick === host.tick ? motion : undefined;
      const committed = messages.find((m): m is CommandOutcome =>
        m.type === "outcome" && m.commitTick === host.tick);
      const sequence = attempt?.axisSeq ?? committed?.seq;
      // At most one contact per actor can resolve in a fixed update. Use
      // that commit as its turn ID, without counting empty updates as turns.
      const action: Action | undefined = (attempt || committed) && {
        actor,
        turn: point.commit,
        command: sequence === undefined ? undefined : { conn, scope: session.scope, seq: sequence, openedAt },
      };
      const frame = host.frame(id, host.tick - 1);
      const effects = frame.effects.filter(event => event.source === actorId);
      const occurrence = new Map<string, number>();
      return {
        ...point,
        actor,
        inputs: inputs.splice(0),
        messages: messages.splice(0),
        action: action && actionKey(action),
        turn: action?.turn,
        result: attempt?.result,
        effects: effects.map(({ effect, targets, cells }) => {
          const index = occurrence.get(effect) ?? 0;
          occurrence.set(effect, index + 1);
          return { key: action && effectKey(action, effect, index), effect, targets, cells };
        }),
        sounds: frame.sounds.map(sound => [sound.preset, sound.source?.entity]),
        position: { ...player.POSITION },
        items: [...player.INVENTORY.items],
      };
    },
  };
};

type Sample = ReturnType<ReturnType<typeof replaySeat>["sample"]>;

// Object insertion order is immaterial. The order of events and samples matters.
export const firstDivergence = (expected: Sample[], actual: Sample[]) => {
  for (let i = 0; i < Math.max(expected.length, actual.length); i++) {
    if (!isDeepStrictEqual(expected[i], actual[i]))
      return { index: i, expected: expected[i], actual: actual[i] };
  }
};
