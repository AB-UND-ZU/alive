import { maxPendingVerbs } from "./commandLedger";
import type { CommandOutcome, CommandReceipt, TerminalResult, createCommandLedger } from "./commandLedger";
import { ClientMessage, maxPendingAxes } from "../protocol";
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
type Envelope = { command: Command; ordinal: number; arrival: number };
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
  nextTick: () => number,
  onTransfer?: (scope: number) => void,
  committed?: (scope: number, seq: number, result: Extract<TerminalResult, { reason: "ok" }>) => void
) => {
  let scope = ++order.scope;
  let expected = 0;
  let paused = false;
  let ready = false;
  let closed = false;
  let pendingVerbs = 0;
  let pendingAxes = 0;
  let releaseAxes = false;
  let clock = 0;
  const queue: Envelope[] = [];
  const verbBudget = createBudget(20, 8);
  const axesBudget = createBudget(30, 8);
  const emit = (message?: CommandOutcome | CommandReceipt) => { if (message) send(message); };
  const finish = (seq: number, result: TerminalResult) => {
    if (result.reason === "ok") committed?.(scope, seq, result);
    emit(ledger.finish({ conn, seq }, result, clock));
  };
  const commandResult = (kind: Command["verb"]["kind"], seq: number) => (result: TerminalResult) => {
    if (kind === "axes") pendingAxes--;
    else pendingVerbs--;
    finish(seq, result);
  };
  const invalidate = (input: Input | undefined, reason: "disconnect" | "transfer", now: number) => {
    clock = now;
    input?.release(reason);
    queue.length = 0;
    pendingAxes = pendingVerbs = 0;
    ready = false;
    for (const outcome of ledger.cancelConnection(conn, reason, now)) emit(outcome);
    if (reason === "transfer") {
      paused = false;
      scope = ++order.scope;
      onTransfer?.(scope);
    } else closed = true;
  };
  return {
    get scope() { return scope; },
    setReady(next: boolean) {
      if (ready && !next) releaseAxes = true;
      ready = next;
    },
    invalidate,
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
      if (verb.kind !== "pause") {
        if (paused) return deny("paused");
        const axes = verb.kind === "axes";
        if (axes ? pendingAxes >= maxPendingAxes : pendingVerbs >= maxPendingVerbs) return deny("busy");
        if (!(axes ? axesBudget : verbBudget)(arrival)) return deny("rate");
      }
      const receipt = ledger.admit(key, scope, nextTick(), ordinal, arrival);
      if (!receipt) return deny("busy");
      // Admit following input in receipt order, even when both transitions
      // arrive between ticks. Only drain may release the actor's controls.
      if (verb.kind === "pause") paused = verb.paused;
      else if (verb.kind === "axes") pendingAxes++;
      else pendingVerbs++;
      queue.push({ command, ordinal, arrival });
      emit(receipt);
      return true;
    },
    drain(input: Input, tick: number, now: number, cutoff: number) {
      clock = now;
      if (releaseAxes) input.clearSteps();
      input.setClock(now, tick);
      while (queue.length && queue[0].ordinal <= cutoff) {
        const { command: { verb, seq }, ordinal, arrival } = queue.shift()!;
        if (verb.kind === "pause") {
          if (verb.paused) input.release("paused");
          finish(seq, applied(tick));
        } else {
          const resolve = commandResult(verb.kind, seq);
          if (verb.kind === "axes" && releaseAxes) resolve(failure("not-ready", tick));
          else if (verb.kind === "axes") input.enqueueStep(verb.dirs, ordinal, seq, arrival, resolve);
          else if (!input.enqueueCommand(verb, ordinal, arrival, resolve)) resolve(failure("invalid-target", tick));
        }
      }
      releaseAxes = false;
    },
  };
};
