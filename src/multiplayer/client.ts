import { moveMotion, updateCameraMotion } from "../engine/motion";
import { getDistance } from "../game/math/std";
import { queueMessage } from "../game/assets/utils";
import createWorld, { World } from "../engine/ecs";
import { buildVersion } from "../game/assets/version";
import { createRoom, joinRoom, prepareRoom } from "./room";
import { applyUpdate, checkpoint, Frame, restore, Update } from "./protocol";
import {
  advanceTo,
  choiceOf,
  Command,
  Controller,
  Input,
  nextDeadline,
  perform,
  pickupAt,
  readyIn,
  targetOf,
} from "./simulation";
import { Orientation } from "../engine/components/orientable";

type Pending = { command: Command; before: Frame; accepted: boolean };

// The solo room and the browser use the same turn gate. Only the online
// version keeps a log or consults an external clock.
function controls(
  world: World,
  player: number,
  act: (input: Input) => void,
  networkTime?: () => number
) {
  let held: Orientation[] = [];
  let queued: Input | undefined;
  let local = world.metadata.elapsed;

  const now = () => Math.max(world.metadata.elapsed, Math.floor(networkTime?.() ?? local));
  function advance(delta = 0, paused = false) {
    if (!paused) local += delta;
    const time = now();
    const input = queued ?? (held.length ? { move: held[0] } : undefined);
    const due = world.metadata.elapsed + readyIn(world, player);
    if (input && due <= time) {
      advanceTo(world, queued ? time : due);
      act(input);
      queued = undefined;
    }
    while (world.metadata.elapsed + nextDeadline(world) <= time) {
      advanceTo(world, world.metadata.elapsed + nextDeadline(world));
    }
    world.metadata.renderTime = time;
    return time;
  }

  const controller: Controller = {
    replaying: false,
    move(directions) {
      held = directions;
      if (directions.length && (!queued || "move" in queued)) queued = { move: directions[0] };
      else if (
        queued &&
        "move" in queued &&
        !directions.length &&
        world.metadata.elapsed + readyIn(world, player) > now() + 50
      )
        queued = undefined;
      advance();
    },
    act(input) {
      queued =
        "action" in input
          ? {
              ...input,
              target: targetOf(world, player, input.action),
              choice: choiceOf(world, player, input.action),
            }
          : input;
      advance();
    },
    advance,
  };
  world.metadata.controller = controller;
  return controller;
}

export function solo(world: World, player: number) {
  return controls(world, player, (input) => perform(world, player, input));
}

export function simulate(
  world: World,
  initial: Frame,
  view: number,
  send: (command: Command) => void,
  clock: () => number
) {
  let base = initial;
  let pending: Pending[] = [];
  let seq = 0;
  const player = initial.player;
  restore(world, base);

  function execute(command: Command) {
    const before = checkpoint(world, pending.at(-1)?.before ?? base);
    const accepted = perform(world, player, command);
    pending.push({ before, command, accepted });
  }

  const controller = controls(
    world,
    player,
    (input) => {
      if (pending.length >= 6) return;
      if ("move" in input) input.take = pickupAt(world, player, input.move);
      const command = { ...input, seq: ++seq, view };
      execute(command);
      send(command);
    },
    () => Math.min(base.t + 1400, clock())
  );

  function receive(...updates: Update[]) {
    // Several ordered packets can arrive together after a network stall.
    // Validate every delta, but install the result and replay inputs just once.
    const confirmed = updates.reduce((frame, update) => applyUpdate(update, frame), base);
    const rejected = new Set(updates.flatMap((update) => update.reject ?? []));
    const resolved = new Set([...rejected, ...updates.flatMap((update) => update.ok ?? [])]);
    const replay = pending.filter((p) => !resolved.has(p.command.seq));
    const positions = world
      .getEntities(["MOVABLE", "POSITION"])
      .map((entity) => ({ entity, from: { ...entity.POSITION } }));
    const time = Math.max(confirmed.t, world.metadata.elapsed);
    controller.replaying = true;
    try {
      // A server result includes the complete corrected region at its time.
      // It supersedes older restore points, including speculative creations.
      base = confirmed;
      pending = [];
      restore(world, base);
      for (const { command, before } of replay) {
        const at = Math.max(before.t, world.metadata.elapsed + readyIn(world, player));
        if (!Number.isFinite(at)) break;
        advanceTo(world, at);
        execute(command);
      }
      advanceTo(world, time);
    } finally {
      controller.replaying = false;
    }
    // Do not retarget a spring at every intermediate position of a replay.
    const size = world.metadata.gameEntity.LEVEL.size;
    for (const { entity, from } of positions) {
      const to = entity.POSITION;
      if (to && (from.x !== to.x || from.y !== to.y))
        moveMotion(
          world,
          entity,
          to.x,
          to.y,
          size,
          getDistance(from, to, size, 1, false) <= 1,
          from
        );
    }
    // These are private notifications. A late confirmation still gets its
    // full display time, and an early one waits for the local flight to land.
    for (const { at, message } of updates.flatMap((update) => update.events ?? [])) {
      queueMessage(
        world,
        world.assertById(player),
        { ...message, delay: Math.max(0, at - world.metadata.elapsed) },
        true
      );
    }
    updateCameraMotion(world);
    for (const listener of Object.values(world.metadata.listeners)) listener(true);
  }
  function disconnect() {
    // No result arrived. Rewind to the first unresolved action and never
    // send the uncertain inputs into the next view.
    const first = pending.find((entry) => entry.accepted);
    if (first) restore(world, first.before);
    pending = [];
  }
  return { controller, receive, disconnect, pending: () => pending };
}

export function startRoom(
  query: URLSearchParams,
  show: (world: World) => void,
  status: (text: string) => void
) {
  const port = query.get("room");
  if (port === "solo") {
    const room = createRoom();
    solo(room.world, joinRoom(room, 0));
    show(room.world);
    return () => {};
  }
  if (!port || !/^\d+$/.test(port) || Number(port) > 65535) {
    status("Invalid port");
    return () => {};
  }
  let closed = false;
  let socket: WebSocket;
  let reconnect: ReturnType<typeof setTimeout>;
  const sessionKey = "room-" + port;
  let resume = sessionStorage.getItem(sessionKey) ?? undefined;
  const latency = Math.max(0, Math.min(Number(query.get("rtt")) || 0, 1500)) / 2;

  function connect() {
    const host = window.location.hostname;
    const ws = new WebSocket("ws://" + (host === "localhost" ? "127.0.0.1" : host) + ":" + port);
    socket = ws;
    let simulation: ReturnType<typeof simulate> | undefined;
    let origin = 0;
    const inbox: Update[] = [];
    let paint = 0;
    function flush() {
      paint = 0;
      if (ws !== socket || closed || !inbox.length) return;
      try {
        simulation?.receive(...inbox);
        inbox.length = 0;
      } catch (error) {
        console.error("Installing room state failed", error);
        ws.close();
      }
    }
    const send = (message: unknown) => {
      const data = JSON.stringify(message);
      const transmit = () => {
        if (ws.readyState === WebSocket.OPEN) ws.send(data);
      };
      if (latency) setTimeout(transmit, latency);
      else transmit();
    };
    const ping = setInterval(() => send({ ping: performance.now() }), 3000);
    ws.onopen = () => send({ join: buildVersion, resume });
    ws.onmessage = (event) => {
      const process = () => {
        if (ws !== socket || closed || ws.readyState !== WebSocket.OPEN) return;
        try {
          const update = JSON.parse(event.data);
          if (update.resume) {
            resume = update.resume;
            sessionStorage.setItem(sessionKey, update.resume);
            return;
          }
          if (update.pong !== undefined) {
            // Predict at the estimated arrival of the next intent. Otherwise
            // every accepted turn adds one uplink delay to held movement.
            origin = update.pong - update.t;
            return;
          }
          if (update.reset) {
            origin = performance.now() - update.t - latency * 2;
            const world = createWorld();
            world.metadata.controlled = update.reset.player;
            prepareRoom(world, false);
            simulation = simulate(
              world,
              applyUpdate(update),
              update.reset.view,
              send,
              () => performance.now() - origin
            );
            show(world);
            send({ ping: performance.now() });
          } else {
            inbox.push(update);
            if (inbox.length >= 16) {
              cancelAnimationFrame(paint);
              flush();
            } else if (!paint) paint = requestAnimationFrame(flush);
          }
        } catch (error) {
          console.error("Installing room state failed", error);
          ws.close();
        }
      };
      if (latency) setTimeout(process, latency);
      else process();
    };
    ws.onclose = (event) => {
      clearInterval(ping);
      cancelAnimationFrame(paint);
      if (closed) return;
      simulation?.disconnect();
      if ([4001, 4002, 4003].includes(event.code)) return status(event.reason || "Room closed");
      status("Reconnecting...");
      reconnect = setTimeout(connect, 500);
    };
  }
  connect();
  return () => {
    closed = true;
    clearTimeout(reconnect);
    socket.close();
  };
}
