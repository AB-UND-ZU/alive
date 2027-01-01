// A microsecond is the ordering unit. Round absolute deadlines so fractional
// periods retain their remainder instead of accumulating timer error.
const units = (ms: number) => Math.round(ms * 1000);

export function createTimeline(start: number, next: () => number, commit: (at: number) => void) {
  type Event = { at: number; dispatch: () => void; changes: boolean };
  const events: Event[] = [];
  let through = units(start);
  let deadline = units(next());
  const first = () => Math.min(deadline, events[0]?.at ?? Infinity);
  return {
    get next() { return first() / 1000; },
    enqueue(time: number, dispatch: () => void, changes = true) {
      if (!Number.isFinite(time)) throw Error("Invalid receipt time");
      const at = Math.max(through, units(time));
      // Socket messages arrive in order. A local completion can interleave
      // with the socket FIFO while its cutoff is still in transit.
      let i = events.length;
      while (i && events[i - 1].at > at) i--;
      events.splice(i, 0, { at, dispatch, changes });
    },
    drain(cutoff: number, shouldYield?: () => boolean) {
      const limit = units(cutoff);
      if (!Number.isSafeInteger(limit)) throw Error("Invalid simulation cutoff");
      while (first() <= limit) {
        const at = first();
        through = at;
        let count = 0, changed = deadline === at;
        while (events[0]?.at === at) {
          if (++count > 16384) throw Error("Unbounded input at one instant");
          const event = events.shift()!;
          event.dispatch();
          changed ||= event.changes;
        }
        if (!changed) continue;
        commit(at / 1000);
        deadline = units(next());
        if (!(deadline > at)) throw Error("Simulation deadline did not advance");
        if (first() <= limit && shouldYield?.()) return false;
      }
      through = Math.max(through, limit);
      return true;
    },
  };
}
