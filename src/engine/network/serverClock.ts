type Sample = { at: number; offset: number; trip: number };
export type ServerTiming = { time: number; arrival: number; margin: number };

export const createServerClock = () => {
  let samples: Sample[] = [];
  let best: Sample | undefined;
  let median = 0, margin = 0;
  const refresh = (at: number) => {
    samples = samples.filter(sample => at - sample.at < 3000).slice(-8);
    best = undefined;
    if (!samples.length) return;
    for (const sample of samples)
      if (!best || sample.trip <= best.trip) best = sample;
    const offsets = samples.map(sample => sample.offset).sort((a, b) => a - b);
    const mid = Math.floor(offsets.length / 2);
    median = offsets.length % 2 ? offsets[mid] : (offsets[mid - 1] + offsets[mid]) / 2;
    // Include timer variation and the observed spread on both sides.
    margin = 9 + Math.max(median - offsets[0], offsets[offsets.length - 1] - median);
  };
  return {
    clear() { samples = []; best = undefined; },
    sample(sent: number, at: number, time: unknown, backlog: unknown) {
      const trip = at - sent;
      if (trip < 0 || trip > 1000 || typeof time !== "number" || !Number.isFinite(time) || time < 0 ||
          typeof backlog !== "number" || !Number.isFinite(backlog) || backlog < 0) return;
      // The socket records receipt before parsing. During catch-up cap
      // speculation separately from the estimate of the physical path.
      if (backlog > 0) {
        samples = [];
        best = undefined;
        return;
      }
      const offset = time - sent;
      if (best && offset < best.offset - best.trip - margin) samples = [];
      samples.push({ at, offset, trip });
      refresh(at);
    },
    read(now: number, confirmed: number): ServerTiming | undefined {
      if (samples.length && now - samples[0].at >= 3000) refresh(now);
      if (!best) return;
      // The outbound delay is already in serverTime - sent. Only estimating
      // the present needs the symmetric-path approximation.
      const time = Math.max(confirmed, now + best.offset - best.trip / 2);
      const arrival = now + median;
      if (arrival < confirmed - margin || Math.max(time, arrival) > confirmed + 1000) return;
      return { time, arrival: Math.max(time, arrival), margin };
    },
  };
};
