import { buildVersion } from "../../game/assets/version";
import type { World } from "../ecs";
import { Claim, encodeCommand, isClaim, maxPacketBytes } from "../protocol";
import { deserialize, Update } from "./protocol";
import { createReplica } from "./replica";
import { serverKey, serverUrl } from "./url";

export { serverUrl } from "./url";
export type ConnectionStatus = "connecting" | "connected" | "reconnecting" | "rejected" | "closed";

type Options = {
  storage?: Pick<Storage, "getItem" | "setItem">;
  username?: string;
  socket?: (url: string) => WebSocket;
  onStatus?: (status: ConnectionStatus) => void;
  onReady?: (world: World) => void;
};

// Aim inputs at the level time when the server will receive them. Ignore
// queued pongs (including a slow first paint) when adjusting that estimate.
export function levelClock() {
  const samples: number[] = [];
  let origin: number | undefined;
  return {
    sample(sent: number, rtt: number, level: number) {
      samples.push(rtt);
      if (samples.length > 5) samples.shift();
      if (rtt > Math.min(1400, Math.min(...samples) * 1.5 + 10)) return;
      const estimate = sent - level;
      origin = origin === undefined ? estimate : origin + (estimate - origin) / 4;
    },
    at: (now: number) => origin === undefined ? undefined : now - origin,
  };
}

export function connectServer(address: string, options: Options = {}) {
  const url = serverUrl(address);
  const key = serverKey(url);
  const storage = options.storage ?? globalThis.localStorage;
  let claim: Claim | undefined;
  try {
    const saved = JSON.parse(storage?.getItem(key) ?? "null");
    if (isClaim(saved)) claim = saved;
  } catch { /* no usable credential */ }
  let active: ReturnType<typeof createReplica> | undefined;
  let stopped = false;
  let attempts = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let detach: () => void;

  function connect() {
    options.onStatus?.(active ? "reconnecting" : "connecting");
    const socket = options.socket?.(url) ?? new WebSocket(url);
    let done = false, welcomed = false, seq = 0;
    let seen = performance.now();
    let ping = 0;
    let clock = levelClock();
    let view: Update["reset"];
    const send = (value: unknown) => {
      if (done || socket.readyState !== 1) return false;
      socket.send(JSON.stringify(value));
      return true;
    };
    const sample = () => send({ ping: Math.floor(performance.now()) });
    const heartbeat = setInterval(() => {
      if (performance.now() - seen >= 5000) end();
      else if (welcomed) sample();
    }, 1000);
    function end(rejected = false) {
      if (done) return;
      done = true;
      clearInterval(heartbeat);
      active?.close();
      socket.close();
      if (stopped) return;
      if (rejected || !active) {
        stopped = true;
        options.onStatus?.("rejected");
        return;
      }
      options.onStatus?.("reconnecting");
      retry = setTimeout(connect, Math.min(250 * 2 ** attempts++, 4000));
    }
    detach = () => end();
    socket.onopen = () => {
      send({ join: buildVersion, claim, username: claim ? undefined : options.username || undefined });
    };
    socket.onerror = () => end();
    socket.onclose = event => end(event.code === 1008 || event.code === 1002);
    socket.onmessage = event => {
      if (done || stopped) return;
      seen = performance.now();
      try {
        if (typeof event.data !== "string" || event.data.length > maxPacketBytes)
          throw Error("Invalid packet");
        const message = deserialize(event.data);
        if ("pong" in message && typeof message.pong === "number") {
          const rtt = Math.max(0, Math.round(seen - message.pong));
          ping = !ping ? rtt : Math.round(0.75 * ping + 0.25 * rtt);
          if (active && "view" in message && message.view === view?.view && Number.isFinite(message.t)) {
            active.stats.ping = ping;
            clock.sample(message.pong, rtt, message.t);
          }
          return;
        }
        if ("welcome" in message) {
          if (welcomed) throw Error("Duplicate greeting");
          if ("token" in message) {
            const credentials = { id: message.welcome, token: message.token };
            if (claim || !isClaim(credentials)) throw Error("Invalid registration");
            claim = credentials;
            storage?.setItem(key, JSON.stringify(claim));
          }
          if (!claim || claim.id !== message.welcome) throw Error("Invalid account");
          welcomed = true;
          return;
        }
        if (!welcomed) throw Error("Missing greeting");
        const next = message.reset;
        // Death and revival change the controlled entity, not the level.
        // Apply a fresh region to the same scene so camera and sprites survive.
        const replace = next && (!view || next.level !== view.level || next.epoch !== view.epoch);
        if (next) view = next;
        if (replace) {
          active?.close();
          clock = levelClock();
          active = createReplica(
            (view, verb) => send(encodeCommand(view, seq, verb)) ? seq++ : -1,
            () => clock.at(performance.now())
          );
          active.stats.ping = ping;
          active.world.metadata.network!.reconnect = detach;
        }
        if (!active) throw Error("Missing initial view");
        active.receive(message, !message.reset);
        if (replace) {
          attempts = 0;
          options.onStatus?.("connected");
          options.onReady?.(active.world);
          sample();
        }
      } catch (error) {
        console.error("Installing multiplayer update failed", error);
        end();
      }
    };
  }

  connect();
  return {
    pause(value: boolean) {
      active?.pause(value);
    },
    close() {
      stopped = true;
      clearTimeout(retry);
      detach();
      options.onStatus?.("closed");
    },
  };
}
