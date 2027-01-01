import type { World } from "./ecs";
import type { CommandVerb } from "./protocol";
import { maxPendingAxes } from "./protocol";
import { maxPendingVerbs } from "./network/commandLedger";
import type { Reset } from "./network/networkState";
import { stepWindow } from "./network/axes";
import { usesMovementTurn } from "./systems/trigger";

type Entry = {
  verb: CommandVerb;
  sent: number;
  at: number;
  order?: number;
  assigned?: number;
  commit?: number;
  due?: number;
  launch?: () => void;
};

// The replica owns the last complete baseline. Only outstanding inputs need
// replay. A receipt refines ordering and time but cannot retire an input.
export function createReplay(view: World) {
  const log = new Map<number, Entry>();
  let base: Reset | undefined;
  let confirmed = -1;
  let axes = 0;
  function remove(seq: number) {
    if (log.get(seq)?.verb.kind === "axes") axes--;
    log.delete(seq);
  }
  function clear() {
    log.clear();
    axes = 0;
  }
  function advance(time: number) {
    if (![...log.values()].some(entry => entry.launch)) return;
    const turns = [];
    const ordered = [...log.values()].sort((a, b) =>
      (a.assigned ?? Infinity) - (b.assigned ?? Infinity) ||
      (a.order ?? Infinity) - (b.order ?? Infinity) || a.sent - b.sent);
    for (const entry of ordered) {
      if (entry.verb.kind === "axes" ? !entry.verb.dirs.length : !usesMovementTurn(entry.verb.kind))
        continue;
      turns.push({ arrival: { early: entry.at, late: entry.at } });
      if (!entry.launch) continue;
      entry.due = stepWindow(view, view.metadata.elapsed, turns)?.earliest;
      if (entry.due === undefined || entry.due > time + 0.0005) continue;
      const launch = entry.launch;
      delete entry.launch;
      launch();
    }
  }
  return {
    clear, advance,
    get size() { return log.size; },
    install(reset: Reset, tick: number, axisSeq = -1) {
      if (base !== reset) {
        clear();
        base = reset;
      } else if (tick <= confirmed) return;
      confirmed = tick;
      for (const [seq, entry] of log)
        if ((entry.verb.kind === "axes" && seq <= axisSeq) ||
            (entry.commit !== undefined && entry.commit <= tick)) remove(seq);
    },
    record(seq: number, verb: CommandVerb, sent: number, at: number) {
      if (!base || log.has(seq) || verb.kind === "pause" ||
          (verb.kind === "axes" ? axes >= maxPendingAxes : log.size - axes >= maxPendingVerbs)) return;
      if (verb.kind === "axes") axes++;
      const entry: Entry = { verb, sent, at };
      log.set(seq, entry);
      return entry;
    },
    receipt(seq: number, assigned: number, order: number, at: number) {
      const entry = log.get(seq);
      if (!entry || entry.assigned !== undefined || entry.commit !== undefined) return;
      Object.assign(entry, { assigned, order, at });
    },
    settle(seq: number, scope: number, commit: number | null) {
      const entry = log.get(seq);
      if (!entry || base?.scope !== scope || entry.commit !== undefined) return;
      if (commit !== null && commit > confirmed) entry.commit = commit;
      else remove(seq);
      return entry;
    },
    queue(seq: number, launch: () => void) {
      const entry = log.get(seq);
      if (!entry) return;
      entry.launch = launch;
      advance(entry.at);
      // Cancel only the local launch. The command still needs its own
      // decision even if a prerequisite was rejected.
      return () => { delete entry.launch; };
    },
  };
}
