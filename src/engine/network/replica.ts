import createWorld from "../ecs";
import { createPlayerInput } from "../actorInput";
import { wakeInput } from "../localHost";
import { runActors } from "../nativePermits";
import { getLocalPlayer } from "../players";
import { navigatePopup } from "../systems/popup";
import { createPopupControl } from "../systems/popupInput";
import { CommandVerb, maxPendingAxes } from "../protocol";
import type { Orientation } from "../components/orientable";
import { mapView } from "../mapPresentation";
import { play } from "../../game/sound";
import { captureSounds, soundSessions, soundSource, withSoundSource, SoundEvent } from "../../game/sound/events";
import { notifyPresentations } from "../presentation";
import { InputAction, isNativeVerb } from "./input";
import { applyUpdate, Frame, project, Update } from "./protocol";
import { createRegion } from "./region";
import { Arrivals, Contact, collectChanges, confirmContacts, renderPresentations } from "./presentation";
import type { StateFrame, ViewSound } from "./views";

type Pending = {
  seq: number;
  at: number;
  verb: CommandVerb;
  before?: {
    region: ReturnType<ReturnType<typeof createRegion>["checkpoint"]>;
    input: () => void;
  };
  result?: boolean;
  confirmed?: () => void;
  scheduled?: AbortController;
  contact?: { start: number; target?: number };
};

export function createReplica(
  send?: (view: number, verb: CommandVerb) => number,
  arrival?: () => number | undefined
) {
  const world = createWorld("speculative");
  const { metadata } = world;
  const region = createRegion(world);
  const stats = { ping: 0, rollbacks: 0 };
  const popup = createPopupControl(world);
  const sounds = new AbortController();
  soundSessions.set(world, sounds.signal);
  let base: Frame | undefined;
  let time = 0;
  let pending: Pending[] = [];
  let input: ReturnType<typeof createPlayerInput>;
  let held: Orientation[] = [];
  let tap: Orientation[] | undefined;
  let paused = false;
  let live = true;
  let redraw = false;

  const actor = () => getLocalPlayer(world, ["POSITION", "PLAYER"]);
  const reference = () => world.getEntityById(actor()?.MOVABLE?.reference)?.REFERENCE;
  // Predicted cues survive rollback. Match each confirmation once, including
  // impacts that happen on a later simulation step than the original input.
  const predictedSounds: {
    key: string; actor?: number; phase?: string; seq?: number; at: number; start: number; deferred?: boolean;
  }[] = [];
  const soundKey = (sound: SoundEvent) => [
    sound.source?.entity ?? sound.source?.owner, sound.preset, sound.options.variant,
  ].join("/");
  const audio = (sound: SoundEvent, own: boolean, age = 0, entry?: Pending) => {
    const player = actor();
    const id = metadata.localPlayerId;
    if (!player || (sound.source?.owner !== undefined && sound.source.owner !== id)) return;
    const source = sound.source?.entity ?? sound.source?.owner;
    const origin = world.getEntityByIdAndComponents(source, ["POSITION"]) ??
      (sound.source?.position && { POSITION: sound.source.position });
    const signal = entry && sound.options.delay
      ? (entry.scheduled ??= new AbortController()).signal : undefined;
    play(world, origin, sound.preset, {
      ...sound.options, actor: sound.direct && own ? player : origin,
      delay: Math.max(0, (sound.options.delay || 0) - age),
    }, signal);
  };

  function step(at: number, entry?: Pending) {
    const tick = metadata.commit + 1;
    const delta = Math.max(0, at - metadata.elapsed);
    const id = metadata.localPlayerId!;
    input.setClock(at, tick);
    if (entry) {
      entry.before = { region: region.checkpoint(), input: input.checkpoint() };
      entry.result = undefined;
      const { verb, seq } = entry;
      const settle = (outcome: { reason: string }) => { entry.result = outcome.reason === "ok"; };
      if (verb.kind === "axes") input.enqueueStep(verb.dirs, seq, seq, at, settle);
      else if (verb.kind === "pause") input.release("paused");
      else if (!input.enqueueCommand(verb, seq, at, settle)) entry.result = false;
    }
    const cues: { sound: SoundEvent; actor?: number; phase?: string }[] = [];
    metadata.headless = true;
    metadata.warpPlayer = () => {};
    try {
      captureSounds((sound, cause, phase) => {
        if (metadata.reconciling || sound.preset === "pickup") return;
        const source = cause?.CASTABLE?.caster ?? (cause && world.getEntityId(cause));
        cues.push({ sound, actor: source, phase });
      }, () => {
        wakeInput(reference(), delta, () =>
          withSoundSource(soundSource(world, actor(), true), input.onUpdate));
        runActors(world, [{ world, id, seat: 0, input }], tick, tick, delta);
      });
    } finally {
      metadata.headless = false;
      metadata.warpPlayer = undefined;
    }
    // Play after capture ends. Otherwise play() feeds its own sink.
    for (const { sound, actor, phase } of cues) {
      const own = actor === id;
      const key = soundKey(sound);
      // The move can commit after its enqueue step, including after a correction.
      const seq = own ? entry?.seq ?? input.motion?.axisSeq ?? undefined : undefined;
      if (seq !== undefined && predictedSounds.some(cue =>
          cue.seq === seq && cue.key === key && cue.phase === phase)) continue;
      let deferred = false;
      if (phase === "contact" && seq !== undefined) {
        const command = pending.find(p => p.seq === seq);
        if (command) command.contact = { start: time, target: sound.source?.entity };
        // A moving enemy can leave the cell before the swing reaches the
        // server. Show the swing now but wait for that uncertain impact.
        const target = world.getEntityByIdAndComponents(sound.source?.entity, ["MOVABLE", "BEHAVIOUR"]);
        const clock = target && world.getEntityById(target.MOVABLE.reference)?.REFERENCE;
        deferred = !!clock && !!base &&
          (clock.tick - clock.delta <= stats.ping / 2 || at - base.t >= clock.tick);
      }
      predictedSounds.push({ key, actor, phase, seq, at, start: time, deferred });
      if (!deferred) audio(sound, own, 0, own ? entry : undefined);
    }
    redraw = true;
  }

  function advance(through: number) {
    // The host can sleep for a whole turn. Only run the intervening deadlines,
    // leaving fractional frame time for rendering and the next input.
    while (metadata.elapsed < through) {
      const due = Math.round((metadata.elapsed + world.nextDelay()) * 1000) / 1000;
      if (due > through + 0.0005) break;
      step(due);
    }
    metadata.renderTime = through;
  }

  // The opening key is private. A chat requested during cooldown may
  // become active on a later predicted turn or in the next server view.
  let openingKey: { seq: number; action: InputAction } | undefined;
  function typeOpeningKey() {
    if (!openingKey) return;
    const hero = actor();
    const view = world.getEntityByIdAndComponents(hero?.PLAYER.popup, ["POPUP"]);
    if (!hero || !view || view.POPUP.tabs[view.POPUP.horizontalIndex] !== "chat") return;
    navigatePopup(world, hero, view, { ...openingKey.action, kind: "type" });
    openingKey = undefined;
  }

  function runPending(entry: Pending) {
    const ref = reference();
    // A held step may already be queued on the server. Put it before the
    // tick that admitted it, even if the local render was a few ms late.
    const deadline = ref && entry.verb.kind === "axes" && ref.delta < ref.tick
      ? metadata.elapsed + ref.tick - ref.delta : entry.at;
    const at = Math.max(metadata.elapsed, Math.min(entry.at, deadline));
    advance(at - 0.001);
    step(at, entry);
  }

  function submit(verb: CommandVerb) {
    if (!base || !live || !send || (paused && verb.kind !== "pause")) return;
    const seq = send(base.reset.view, verb);
    if (seq < 0 || verb.kind === "pause") return;
    const entry: Pending = { seq, at: time, verb };
    pending.push(entry);
    // Treat a server command as private text until the authority answers.
    if (verb.kind === "right" && verb.indices) return;
    runPending(entry);
    metadata.renderTime = time;
    return entry;
  }

  function sample() {
    const ref = reference();
    const dirs = tap ?? held;
    if (!ref || !dirs.length || paused ||
        pending.some(item => item.verb.kind === "axes" && item.result === undefined) ||
        pending.filter(item => item.verb.kind === "axes").length >= maxPendingAxes ||
        ref.tick - ref.delta > time - metadata.elapsed + 0.0005) return;
    tap = undefined;
    submit({ kind: "axes", dirs });
  }

  function draw() {
    typeOpeningKey();
    let contact;
    for (const command of pending)
      if (command.contact) contact = { ...command.contact, waiting: command.result === undefined };
    if (!renderPresentations(world, contact) && redraw) notifyPresentations(world);
    redraw = false;
  }
  const controls: NonNullable<typeof metadata.network> = {
    stats,
    move(directions) {
      if (paused || !live || !base) return;
      const next = directions.slice(0, 2);
      if (popup.move(next[0])) { held = []; tap = undefined; return; }
      const changed = next[0] !== held[0] || next[1] !== held[1];
      held = next;
      if (changed && held.length) {
        tap = held;
        sample();
      } else if (!held.length && tap) {
        const ref = reference();
        if (!ref || ref.tick - ref.delta - (time - metadata.elapsed) >= 50) tap = undefined;
      }
    },
    action(action) {
      if (pending.length >= 12) return;
      if (action.kind === "chat") {
        const entry = submit({ kind: "chat" });
        if (entry && action.index !== undefined) {
          openingKey = { seq: entry.seq, action };
          typeOpeningKey();
        }
        return;
      }
      const { target } = action;
      if (target && (target.reference < 0 || target.popup < 0)) {
        // A quick click can precede the opening acknowledgement. Bind it
        // to that command and source, keeping the original row and items.
        const opening = pending[pending.length - 1];
        const source = world.getEntityById(target.popup)?.POPUP?.source ?? target.popup;
        if (opening && !opening.confirmed) opening.confirmed = () => {
          const popup = actor()?.PLAYER.popup;
          const reader = world.getEntityById(popup);
          const reference = reader?.SEQUENCABLE?.states.popup?.reference;
          if (popup && reference && reference > 0 && (reader?.POPUP?.source ?? popup) === source)
            controls.action({ ...action, target: { ...target, popup, reference } });
        };
        return;
      }
      if (!isNativeVerb(action)) return;
      if (action.kind === "spell" || action.kind === "skill")
        submit({ ...action, direction: held[0] ?? actor()?.ORIENTABLE?.facing });
      else submit(action);
    },
    pause(value) {
      if (paused === value) return;
      paused = value;
      held = [];
      tap = undefined;
      popup.stop();
      submit({ kind: "pause", paused });
    },
    render(delta) {
      if (!base || !live) return;
      flush();
      time = Math.min(Math.max(time, arrival?.() ?? time + Math.max(0, delta)), base.t + 1400);
      if (!paused) popup.render(delta);
      sample();
      advance(time);
      draw();
      while (predictedSounds.length && time - predictedSounds[0].start > 1800) predictedSounds.shift();
    },
  };
  metadata.network = controls;

  function install(frame: Frame, ok: number[] = [], reject: number[] = [], edits?: Set<number>) {
    const reset = !base || frame.reset.view !== base.reset.view;
    const old = base && actor();
    const shown = !reset && pending.length && old?.POSITION && { ...old.POSITION };
    const settled = new Set([...ok, ...reject]);
    for (const entry of pending)
      if (reset || reject.includes(entry.seq)) entry.scheduled?.abort();
    if (reset || (openingKey && reject.includes(openingKey.seq))) openingKey = undefined;
    const confirmed = !reset && pending.find(e => e.confirmed && ok.includes(e.seq))?.confirmed;
    const mismatch = pending.some(e => e.before && settled.has(e.seq) &&
      (e.result === true ? reject.includes(e.seq) : ok.includes(e.seq)));
    // A refusal without intervening facts can resume directly before the
    // first affected input. A newer authority point supersedes all pins.
    const refused = !reset && !ok.length && edits?.size === 0 &&
      frame.t === base?.t && frame.cells === base.cells && frame.visible === base.visible
      ? pending.find(e => reject.includes(e.seq) && e.before) : undefined;
    if (reset) {
      predictedSounds.length = 0;
      mapView.delete(world);
      pending = [];
      held = [];
      tap = undefined;
      popup.stop();
      time = frame.t;
    } else pending = pending.filter(e => !settled.has(e.seq));
    base = frame;
    time = Math.max(time, frame.t, Math.min(frame.t + 1400, arrival?.() ?? 0));
    region.reconcile(frame, () => {
      if (refused?.before) refused.before.input();
      else input = createPlayerInput(world, frame.reset.player);
      for (const entry of pending) {
        if (!entry.before || (refused && entry.seq < refused.seq)) continue;
        runPending(entry);
      }
      advance(time);
    }, reset ? undefined : edits, refused?.before?.region, arrivals);
    if (openingKey && settled.has(openingKey.seq)) {
      typeOpeningKey();
      openingKey = undefined;
    }
    const now = actor()?.POSITION;
    if (confirmed && !paused) confirmed();
    if (mismatch || (shown && now && (now.x !== shown.x || now.y !== shown.y))) stats.rollbacks++;
    redraw = true;
  }
  // Apply deltas in wire order. When several arrive between paints we
  // only need to reconcile the ECS once, including all command outcomes.
  let incoming: Frame | undefined;
  const inbox: Update[] = [];
  const contacts: Contact[] = [];
  const edits = new Set<number>();
  // A paint can cover several packets. Start each observed movement and
  // short contact when the packet arrived, even if drawing was stalled.
  const arrivals: Arrivals = new Map();
  function receive(update: Update, defer = false) {
    const prior = incoming ?? base;
    if (update.reset) {
      inbox.length = contacts.length = 0;
      edits.clear();
      arrivals.clear();
    }
    incoming = applyUpdate(update, prior);
    if (!update.reset && prior) {
      for (const id of incoming.edited!.keys) edits.add(id);
      for (const id of incoming.edited!.leave) edits.add(id);
      collectChanges(prior, incoming, contacts, arrivals, arrival?.());
    }
    inbox.push(update);
    if (!defer || update.reset) flush();
  }
  function flush() {
    if (!incoming) return;
    const frame = incoming;
    incoming = undefined;
    const batch = inbox.splice(0);
    const unheard: ViewSound[] = [];
    for (const update of batch) {
      if (update.reset) continue;
      for (const sound of update.sounds ?? []) {
        const cue = sound.cue;
        const key = soundKey(sound);
        const seq = cue?.action.command?.seq;
        const index = predictedSounds.findIndex(item => {
          if (item.key !== key) return false;
          if (cue && (item.phase !== cue.phase ||
              (item.actor !== undefined && item.actor !== cue.action.actor[2]))) return false;
          if (item.seq !== undefined && seq !== undefined) return item.seq === seq;
          return Math.abs(item.at - sound.time) < 135;
        });
        if (index < 0) {
          unheard.push(sound);
          continue;
        }
        const [{ start, deferred }] = predictedSounds.splice(index, 1);
        if (deferred) unheard.push(sound);
        if (cue?.phase !== "contact" || cue.action.actor[2] !== frame.reset.player) continue;
        for (const contact of contacts)
          if (contact.state.commit === cue.commit &&
              contact.id === (contact.slot === "melee" ? frame.reset.player : sound.source?.entity))
            contact.arrival = start;
      }
    }
    install(frame, batch.flatMap(u => u.ok ?? []), batch.flatMap(u => u.reject ?? []), edits);
    edits.clear();
    arrivals.clear();
    confirmContacts(world, contacts);
    contacts.length = 0;
    for (const update of batch) {
      if (update.map) mapView.set(world, { ...update.map, revision: update.tick });
    }
    for (const sound of unheard)
      audio(sound, sound.cue?.action.actor[2] === metadata.localPlayerId, Math.max(0, frame.t - sound.time));
    if (batch[0].reset) draw();
  }
  return {
    world, stats, receive,
    get sequence() { return base?.tick ?? -1; },
    get pending() { return pending; },
    render: controls.render,
    pause: controls.pause,
    install(state: StateFrame, ok?: number[], reject?: number[]) { install(project(state, 1), ok, reject); },
    close() {
      live = false;
      incoming = undefined;
      inbox.length = contacts.length = 0;
      sounds.abort();
      for (const entry of pending) entry.scheduled?.abort();
      if (base && pending.length) {
        pending = [];
        time = base.t;
        region.reconcile(base, () => advance(time));
        draw();
      }
      held = [];
    },
  };
}
