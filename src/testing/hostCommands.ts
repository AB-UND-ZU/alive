import type { createHost } from "../engine/network/host";
import type { Orientation } from "../engine/components/orientable";
import type { NativeVerb } from "../engine/network/protocol";
import { createCommandLedger } from "../engine/network/commandLedger";
import { protocolVersion } from "../engine/network/protocol";

type Host = ReturnType<typeof createHost>;

const drivers = new WeakMap<Host, ReturnType<typeof hostCommands>>();
export const sendHostCommand = (host: Host, ...args: Parameters<ReturnType<typeof hostCommands>>) => {
  let send = drivers.get(host);
  if (!send) {
    send = hostCommands(host);
    drivers.set(host, send);
  }
  return send(...args);
};

/** Drive the same command session as a socket without running a transport. */
const hostCommands = (host: Host) => {
  const seats = new Map<string, { session: ReturnType<Host["openCommands"]>; seq: number }>();
  let ordinal = 0;
  const command = (account: string, verb: NativeVerb | Orientation[], release = false, now = performance.now()) => {
    if (host.actorId(account) === undefined) return false;
    let seat = seats.get(account);
    if (!seat) {
      const session = host.openCommands(account, seats.size + 1, createCommandLedger(), () => {});
      session.setReady(true);
      seat = { session, seq: 0 };
      seats.set(account, seat);
    }
    const current = seat;
    const { session } = current;
    const send = (verb: Parameters<typeof session.receive>[0]["verb"]) => session.receive({
      v: protocolVersion, type: "cmd", scope: session.scope, seq: current.seq++, verb,
    }, ++ordinal, now);
    if (!Array.isArray(verb)) return send(verb);
    const axes = (dirs: Orientation[]) => send({
      kind: "axes", axesEpoch: session.axesEpoch, mode: dirs.length ? "edge" : "neutral", dirs,
    });
    return axes(verb) && (!release || axes([]));
  };
  return command;
};
