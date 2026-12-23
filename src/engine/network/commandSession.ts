import { createAxesLease } from "./axes";
import type { CommandOutcome, CommandReceipt, TerminalResult, createCommandLedger } from "./commandLedger";
import type { ClientMessage } from "./protocol";
import type { createPlayerInput } from "./input";

export const createBudget = (rate: number, burst: number) => {
  let tokens = burst;
  let last: number | undefined;
  return (now: number) => {
    tokens = Math.min(burst, tokens + (now - (last ?? now)) * rate / 1000);
    last = now;
    if (tokens < 1) return false;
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
  issueScope: () => number,
  ledger: ReturnType<typeof createCommandLedger>,
  send: (message: CommandOutcome | CommandReceipt) => void,
  nextTick: () => number
) => {
  let scope = issueScope();
  let expected = 0;
  let paused = false;
  let ready = false;
  let closed = false;
  let pendingVerbs = 0;
  let pendingAxes = 0;
  let reserved: "neutral" | "pause" | "resume" | undefined;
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
    pendingAxes = pendingVerbs = 0;
    reserved = undefined;
    ready = false;
    for (const outcome of ledger.cancelConnection(conn, reason, now)) emit(outcome);
    if (reason === "transfer") scope = issueScope();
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
    receive(command: Command, ordinal: number, arrival: number) {
      if (closed || command.seq > expected || expected === Number.MAX_SAFE_INTEGER) return false;
      const key = { conn, seq: command.seq };
      if (command.seq < expected) {
        emit(ledger.lookup(key, arrival));
        return true;
      }
      expected++;
      const deny = (reason: Failure["reason"]) => {
        emit(ledger.deny(key, command.scope, failure(reason), arrival));
        return true;
      };
      const { verb } = command;
      if (command.scope !== scope) return deny("stale-scope");
      if (!ready) return deny("not-ready");
      const control = verb.kind === "pause" || (verb.kind === "axes" && verb.mode === "neutral");
      // Check commands following an admitted resume at the boundary, not
      // against the paused state from the previous tick.
      if (paused && !control && reserved !== "resume") return deny("paused");
      if (control ? reserved : verb.kind === "axes" ? pendingAxes >= 8 : pendingVerbs >= 16) return deny("busy");
      if (!control && !(verb.kind === "axes" ? axesBudget(arrival) : verbBudget(arrival))) return deny("rate");
      const receipt = ledger.admit(key, scope, nextTick(), ordinal, arrival);
      if (!receipt) return deny("busy");
      if (control) reserved = verb.kind === "pause" ? (verb.paused ? "pause" : "resume") : "neutral";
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
      axes.expire(now);
      while (queue.length && queue[0].ordinal <= cutoff) {
        const { command: { verb, seq }, ordinal, arrival } = queue.shift()!;
        if (verb.kind === "pause") {
          reserved = undefined;
          paused = verb.paused;
          if (paused) invalidate(input, "paused", now);
          finish(seq, applied(tick));
        } else if (verb.kind === "axes") {
          if (verb.mode === "neutral") reserved = undefined;
          else pendingAxes--;
          if (paused) finish(seq, failure("paused", tick));
          else if (verb.mode !== "neutral" && !input.allowsAxes()) finish(seq, failure("invalid-target", tick));
          else {
            const result = axes.apply(verb, ordinal, arrival, now, seq);
            finish(seq, result === "ok" ? applied(tick) : failure(result, tick, result === "lease" ? "expired" : "rejected"));
          }
        } else {
          const resolve = verbResult(seq);
          if (paused) resolve(failure("paused", tick));
          else if (now >= arrival + 750) resolve(failure("cooldown", null, "expired"));
          else if (!input.enqueueCommand(verb, ordinal, arrival + 750, resolve)) resolve(failure("invalid-target", tick));
        }
      }
      input.setAxes(axes, now, tick);
    },
  };
};
