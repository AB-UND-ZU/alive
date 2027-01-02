import { randomUUID } from "node:crypto";
import { networkInterfaces } from "node:os";
import WebSocket from "ws";
import { buildVersion } from "../game/assets/version";
import { registerEntity, unregisterEntity } from "../engine/systems/map";
import { closePopup } from "../engine/systems/popup";
import { connectionTimeout, isUsername } from "./servers";
import { createRoom, joinRoom, roomLevel } from "./room";
import { difference, Frame, project } from "./protocol";
import { advanceTo, Command, nextDeadline, perform, readyIn, validInput } from "./simulation";

const room = createRoom();
const { world } = room;
const host = process.env.HOST || "0.0.0.0";
const port = Number(process.env.PORT ?? 3001);
const clientPort = process.env.CLIENT_PORT ?? 3000;
const server = new WebSocket.Server({
  host,
  port,
  maxPayload: 2048,
  perMessageDeflate: { threshold: 512 },
});

type Character = { uuid: string; player: number; username: string };

type Peer = Character & {
  socket: WebSocket;
  view: number;
  seq: number;
  queue: { command: Command; order: number }[];
  frame?: Frame;
};
const connected = new Set<Peer>();
const characters = new Map<string, Character>();
let order = 0;
let view = 0;
let origin = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const now = () => Math.floor(performance.now() - origin);

function publish(peer: Peer, result?: { ok: number[] } | { reject: number[] }) {
  const { socket, player, view } = peer;
  if (socket.readyState !== WebSocket.OPEN) return;
  if (socket.bufferedAmount > 512 * 1024) return socket.terminate();
  const frame = project(world, player);
  const update = difference(frame, peer.frame);
  if (!peer.frame) update.reset = { player, view, level: 1 };
  socket.send(JSON.stringify({ ...update, ...result }));
  peer.frame = frame;
}

// Sleep between actual deadlines. A socket arrival can wake the simulation
// immediately, independently of the next autonomous turn.
function run() {
  clearTimeout(timer);
  if (!connected.size) return;
  const generation = world.metadata.gameEntity.RENDERABLE.generation;
  const results = new Map<Peer, { ok: number[] } | { reject: number[] }>();
  const time = now();
  advanceTo(world, time);
  const ready = Array.from(connected).filter(
    (p) => p.queue.length && readyIn(world, p.player) === 0
  );
  ready.sort((a, b) => a.queue[0].order - b.queue[0].order);
  for (const peer of ready) {
    const { command } = peer.queue.shift()!;
    const accepted = perform(world, peer.player, command);
    results.set(peer, accepted ? { ok: [command.seq] } : { reject: [command.seq] });
  }
  if (results.size || generation !== world.metadata.gameEntity.RENDERABLE.generation ||
      Array.from(connected).some((peer) => world.metadata.effects?.readers.get(peer.player)?.length)) {
    for (const peer of connected) publish(peer, results.get(peer));
  }
  let wait = nextDeadline(world);
  for (const peer of connected)
    if (peer.queue.length) wait = Math.min(wait, readyIn(world, peer.player));
  timer = setTimeout(run, Math.max(1, time + wait - now()));
}

function leave(peer: Peer) {
  if (!connected.delete(peer)) return;
  world.metadata.effects?.readers.delete(peer.player);
  console.log(peer.uuid, peer.username, "left");
  const hero = world.assertByIdAndComponents(peer.player, ["PLAYER", roomLevel]);
  const popup = world.getEntityById(hero.PLAYER.popup);
  if (popup) closePopup(world, hero, popup);
  unregisterEntity(world, hero);
  world.removeComponentFromEntity(hero, roomLevel, false);
}

server.on("connection", (socket) => {
  const timeout = setTimeout(() => socket.terminate(), connectionTimeout);
  let peer: Peer | undefined;
  socket.on("error", () => socket.terminate());
  socket.on("message", (data) => {
    timeout.refresh();
    let input;
    try {
      input = JSON.parse(data.toString());
    } catch {
      return socket.close(1003);
    }
    if (!peer) {
      if (input?.join !== buildVersion) return socket.close(4001, "Reload game");
      const token = characters.has(input.resume) ? input.resume : randomUUID();
      if (!connected.size) origin = performance.now() - world.metadata.elapsed;
      else run();
      let character = characters.get(token);
      if (!character) {
        const { username } = input;
        if (!isUsername(username)) return socket.close(4005);
        for (const other of characters.values()) {
          if (other.username.toLowerCase() === username.toLowerCase())
            return socket.close(4003, "Name in use!");
        }
        if (characters.size >= 2) return socket.close(4002, "Room full");
        const player = joinRoom(room, characters.size);
        world.assertByIdAndComponents(player, ["PLAYER"]).PLAYER.username = username;
        character = { uuid: randomUUID(), player, username };
        characters.set(token, character);
      } else {
        for (const current of connected) {
          if (current.player !== character.player) continue;
          leave(current);
          current.socket.close(4003);
        }
        const hero = world.assertById(character.player);
        world.addComponentToEntity(hero, roomLevel, {});
        registerEntity(world, hero);
      }
      for (const current of connected) publish(current);
      peer = { socket, ...character, view: ++view, seq: 0, queue: [] };
      connected.add(peer);
      socket.send(JSON.stringify({ resume: token }));
      publish(peer);
      run();
      console.log(peer.uuid, peer.username, "joined");
      return;
    }
    if (!connected.has(peer)) return;
    if (typeof input?.ping === "number") {
      socket.send(JSON.stringify({ pong: input.ping, t: now() }));
      return;
    }
    if (
      !validInput(input) ||
      input.view !== peer.view ||
      input.seq !== peer.seq + 1 ||
      peer.queue.length >= 8
    )
      return socket.close(4004, "Reset view");
    peer.seq = input.seq;
    peer.queue.push({ command: input, order: ++order });
    run();
  });
  socket.on("close", () => {
    clearTimeout(timeout);
    if (!peer || !connected.has(peer)) return;
    leave(peer);
    for (const current of connected) publish(current);
    if (!connected.size) {
      clearTimeout(timer);
      advanceTo(world, now());
    }
  });
});

server.on("listening", () => {
  const address = server.address();
  if (typeof address === "string") return;
  const hosts = host === "0.0.0.0"
    ? Object.values(networkInterfaces()).flatMap((entries) =>
        (entries ?? []).filter((entry) => entry.family === "IPv4").map((entry) => entry.address)
      )
    : [host];
  for (const ip of hosts) {
    console.log("Open http://" + ip + ":" + clientPort + " and enter " + ip + ":" + address.port + " in Servers.");
  }
});
