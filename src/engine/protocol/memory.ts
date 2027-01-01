import type { Channel, Receiver, ReplyChannel } from ".";
import { createMessageReader, createPeer } from "./peer";
import { createClient } from "./client";
import { createHost } from "../network/host";
import { createCommandLedger } from "../network/commandLedger";
import { createTimeline } from "../timeline";
import { resumePresentations } from "../systems/sequence";
import type { World } from "../ecs";

type Observe = (direction: "client" | "server", message: string) => void;

// Queue replies in order. Never deliver a reply inside send(), before the
// sender has recorded its pending command or published revision.
export const createMemoryChannel = (
  receive: (data: string) => void,
  disconnect: () => void,
  observe?: Observe
) => {
  let receiver: Receiver;
  let open = true;
  const replies: (() => void)[] = [];
  const close = (code = 1000) => {
    if (!open) return;
    open = false;
    disconnect();
    replies.length = 0;
    receiver.close(code);
  };
  const client: Channel = {
    get open() { return open; },
    bufferedAmount: 0,
    listen(next) { receiver = next; },
    send(data) {
      if (!open) return;
      observe?.("client", data);
      receive(data);
    },
    close,
  };
  const server: ReplyChannel = {
    // A protocol trace needs the actual JSON envelopes for playback.
    state: observe ? undefined : (view, rev, tick, body) => {
      replies.push(() => receiver.state!(view, rev, tick, body));
    },
    get open() { return open; },
    bufferedAmount: 0,
    send(data, compress, done) {
      replies.push(() => {
        observe?.("server", data);
        receiver.message(data);
        done();
      });
    },
    close,
  };
  return {
    client, server,
    start() { receiver.open(); },
    flush() { while (open && replies.length) replies.shift()!(); },
  };
};

export const connectLocal = (authority: World, observe?: Observe) => {
  resumePresentations(authority);
  const simulation = createHost(undefined, authority);
  const ledger = createCommandLedger();
  let time = simulation.serverTime;
  const clock = () => time;
  const timeline = createTimeline(time, () => simulation.nextEvent(), at => simulation.step(at, Math.max(at, simulation.serverTime)));
  const id = "local";
  // This private channel has exactly one seat. Its protocol identifier is
  // never accepted by a server or persisted as a credential.
  const token = id.padEnd(43, "_");
  let conn = 0, view = 0;
  let channel: ReturnType<typeof createMemoryChannel>;
  let peer: ReturnType<typeof createPeer> | undefined;
  const transport = () => {
    const read = createMessageReader();
    channel = createMemoryChannel(data => {
      const now = clock();
      const message = read(data, now);
      if (typeof message === "string") return channel.server.close(message === "busy" ? 1013 : 1008, message);
      if (message.type !== "join") {
        if (!peer) return channel.server.close(1008, "join");
        if (message.type === "cmd") {
          const sender = peer;
          timeline.enqueue(now, () => sender.receive(message, now));
        } else peer.receive(message, now);
        return;
      }
      if (peer || (message.claim && (message.claim.id !== id || message.claim.token !== token)))
        return channel.server.close(1008, "join");
      simulation.join(id);
      peer = createPeer({
        channel: channel.server, simulation, id, conn: ++conn, ledger, clock,
        nextView: () => ++view,
        reason: message.claim ? "resume" : "join",
      });
      peer.welcome(message.claim ? undefined : token);
    }, () => {
      simulation.closeCommands(id, clock());
      peer = undefined;
    }, observe);
    return channel.client;
  };
  const client = createClient(transport, { local: true });
  const world = client.world;
  // Device services stay on this machine. Only the authority owns a save.
  const source = authority.metadata;
  Object.assign(world.metadata, {
    dimensions: source.dimensions,
    readOnlySaves: source.readOnlySaves,
    generateLevel: source.generateLevel,
    loadGame: source.loadGame,
    eraseGame: source.eraseGame,
    connectServer: source.connectServer,
    cancelServerJoin: source.cancelServerJoin,
    listServers: source.listServers,
    hasServerPlayer: source.hasServerPlayer,
    eraseServer: source.eraseServer,
    setFlipped: source.setFlipped,
  });
  for (const key of ["saveId", "serverError"] as const)
    Object.defineProperty(world.metadata, key, {
      get: () => source[key],
      set: (value: string) => { source[key] = value; },
    });
  const publish = () => {
    if (!peer && channel.client.open) channel.start();
    if (!peer) return;
    const finish = simulation.beginPublication();
    try { peer.publish(undefined, source.gameEntity.REFERENCE.tick); } finally { finish(); }
    channel.flush();
  };
  const connection = {
    ...client,
    local: true,
    // Out-of-band changes to the authority join the same queue as controls.
    change(apply: () => void) { timeline.enqueue(time, apply); },
    pause(paused: boolean) {
      client.pause(paused);
      simulation.drainControls(id, clock());
      channel.flush();
      timeline.drain(time);
    },
    render(delta: number) {
      source.dimensions = world.metadata.dimensions;
      const before = simulation.tick;
      client.render(delta);
      time += delta;
      timeline.drain(time);
      if (before !== simulation.tick || !peer) publish();
    },
  };
  world.metadata.network = connection;
  publish();
  return connection;
};
