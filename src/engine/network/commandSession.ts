import { createAxesLease, sameDirections } from "./axes";
import { maxPendingAxes, maxPendingReleases, maxPendingVerbs } from "./commandLedger";
import type { CommandOutcome, CommandReceipt, TerminalResult, createCommandLedger } from "./commandLedger";
import type { ClientMessage } from "../protocol";
import type { createPlayerInput } from "../actorInput";

export const createBudget = (rate: number, burst: number) => {
  let tokens = burst;
  let last: number | undefined;
  return (now: number, reserve = 0) => {
    tokens = Math.min(burst, tokens + (now - (last ?? now)) * rate / 1000);
    last = now;
    if (tokens < 1 + reserve) return false;
    tokens--;
    return true;
  };
};

type Command = Extract<ClientMessage, { type: "cmd" }>;
type Envelope = { command: Command; ordinal: number; arrival: number; changed?: boolean };
type Failure = Extract<TerminalResult, { commitTick: null }>;
const failure = (reason: Failure["reason"], attemptTick: number | null = null,
  status: Failure["status"] = "rejected"): Failure => ({ status, reason, attemptTick, commitTick: null });
const applied = (tick: number): TerminalResult => ({ status: "applied", reason: "ok", attemptTick: tick, commitTick: tick });

type Input = ReturnType<typeof createPlayerInput>;

/** A connection's admission cursor and bounded queue. No writes to ECS until drain. */
export const createCommandSession = (
  conn: number,
  order: { scope: number; ordinal: number },
  ledger: ReturnType<typeof createCommandLedger>,
  send: (message: CommandOutcome | CommandReceipt) => void,
  nextTick: () => number
) => {
  let scope = ++order.scope;
  let expected = 0;
  let paused = false;
  let ready = false;
  let closed = false;
  let pendingVerbs = 0;
  let pendingAxes = 0;
  let pendingReleases = 0;
  let pendingPause: "pause" | "resume" | undefined;
  let releaseAxes = false;
  let clock = 0;
  const queue: Envelope[] = [];
  const axes = createAxesLease();
  const verbBudget = createBudget(20, 8);
  const axesBudget = createBudget(30, 8);
  const emit = (message?: CommandOutcome | CommandReceipt) => { if (message) send(message); };
  const finish = (seq: number, result: TerminalResult) => emit(ledger.finish({ conn, seq }, result, clock));
  const verbResult = (seq: number) => (result: TerminalResult) => {
    pendingVerbs--;
    finish(seq, result);
  };
  const invalidate = (input: Input | undefined, reason: "disconnect" | "transfer" | "paused", now: number) => {
    clock = now;
    axes.revoke();
    input?.release(reason);
    if (reason === "paused") return;
    queue.length = 0;
    pendingAxes = pendingVerbs = pendingReleases = 0;
    pendingPause = undefined;
    ready = false;
    for (const outcome of ledger.cancelConnection(conn, reason, now)) emit(outcome);
    if (reason === "transfer") scope = ++order.scope;
    else closed = true;
  };
  return {
    get scope() { return scope; },
    get axesEpoch() { return axes.epoch; },
    setReady(next: boolean) {
      if (ready && !next) releaseAxes = true;
      ready = next;
    },
    invalidate,
    renew(message: Extract<ClientMessage, { type: "hold" }>, arrival: number) {
      if (!closed && ready && !paused && message.scope === scope && message.axesEpoch === axes.epoch)
        axes.renew(message.seq, arrival);
    },
    receive(command: Command, arrival: number) {
      if (closed || order.ordinal === Number.MAX_SAFE_INTEGER || command.seq > expected || expected === Number.MAX_SAFE_INTEGER) return false;
      const key = { conn, seq: command.seq };
      if (command.seq < expected) {
        emit(ledger.lookup(key, arrival));
        return true;
      }
      expected++;
      const ordinal = ++order.ordinal;
      const deny = (reason: Failure["reason"]) => {
        emit(ledger.deny(key, command.scope, failure(reason), arrival));
        return true;
      };
      const { verb } = command;
      if (command.scope !== scope) return deny("stale-scope");
      if (!ready) return deny("not-ready");
      const release = verb.kind === "axes" && verb.mode === "neutral";
      const control = verb.kind === "pause" || release;
      const reserved = pendingPause || pendingReleases > 0;
      // Check commands following an admitted resume at the boundary, not
      // against the paused state from the previous tick.
      if (paused && !control && pendingPause !== "resume") return deny("paused");
      // The old release cannot affect the current grant. Report its fence
      // even when an earlier control is still waiting for the host tick.
      if (reserved && release && verb.axesEpoch < axes.epoch)
        return deny("lease");
      // Only the last turn can be sampled. Keep a release before a fresh
      // press, so even an expired press cannot leave the old hold running.
      if (verb.kind === "axes" && verb.mode === "edge" && verb.axesEpoch === axes.epoch) {
        const mode = (index: number) => {
          const prior = queue.at(index)?.command.verb;
          return prior?.kind === "axes" && prior.axesEpoch === axes.epoch ? prior.mode : undefined;
        };
        const last = queue.at(-1)?.command.verb;
        const turn = last?.kind === "axes" && mode(-1) === "edge" &&
          !sameDirections(last.dirs, verb.dirs);
        const tap = mode(-1) === "neutral" && mode(-2) === "edge" && mode(-3) === "neutral";
        if (turn || tap) {
          if (tap) pendingReleases--;
          for (const prior of queue.splice(tap ? -2 : -1))
            emit(ledger.finish({ conn, seq: prior.command.seq }, failure("coalesced", null, "superseded"), arrival));
          queue.push({ command, ordinal, arrival, changed: true });
          emit(ledger.admit(key, scope, nextTick(), ordinal, arrival));
          return true;
        }
      }
      if (release) {
        // A release of the current grant must be allowed to stop it even if
        // earlier input was refused or belongs to a stale grant. The existing
        // bounded release queue still drains in arrival order.
        if (pendingReleases >= maxPendingReleases || (reserved && verb.axesEpoch > axes.epoch))
          return deny("busy");
      } else if (verb.kind === "pause" ? reserved : verb.kind === "axes" ? pendingAxes >= maxPendingAxes : pendingVerbs >= maxPendingVerbs)
        return deny("busy");
      if (!control && !(verb.kind === "axes" ? axesBudget(arrival) : verbBudget(arrival))) return deny("rate");
      const receipt = ledger.admit(key, scope, nextTick(), ordinal, arrival);
      if (!receipt) return deny("busy");
      if (release) pendingReleases++;
      else if (verb.kind === "pause") pendingPause = verb.paused ? "pause" : "resume";
      else if (verb.kind === "axes") pendingAxes++;
      else pendingVerbs++;
      queue.push({ command, ordinal, arrival });
      emit(receipt);
      return true;
    },
    drain(input: Input, tick: number, now: number, cutoff: number) {
      clock = now;
      if (releaseAxes) {
        axes.revoke();
        releaseAxes = false;
      }
      axes.interval(input.actorTick());
      axes.expire(now);
      while (queue.length && queue[0].ordinal <= cutoff) {
        const { command: { verb, seq }, ordinal, arrival, changed } = queue.shift()!;
        if (verb.kind === "pause") {
          pendingPause = undefined;
          paused = verb.paused;
          if (paused) invalidate(input, "paused", now);
          finish(seq, applied(tick));
        } else if (verb.kind === "axes") {
          if (verb.mode === "neutral") pendingReleases--;
          else pendingAxes--;
          if (paused) finish(seq, failure("paused", tick));
          else if (verb.mode !== "neutral" && !input.allowsAxes()) finish(seq, failure("invalid-target", tick));
          else {
            const result = axes.apply(verb, ordinal, arrival, now, seq, changed);
            finish(seq, result === "ok" ? applied(tick) : failure(result, tick, result === "lease" ? "expired" : "rejected"));
          }
        } else {
          const resolve = verbResult(seq);
          if (paused) resolve(failure("paused", tick));
          else if (!input.enqueueCommand(verb, ordinal, arrival, resolve)) resolve(failure("invalid-target", tick));
        }
      }
      input.setAxes(axes, now, tick);
    },
  };
};
