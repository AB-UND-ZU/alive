import { protocolVersion } from "../protocol";

export type CommandKey = { conn: number; seq: number };
type NoCommitReason =
  | "native-block" | "not-ready" | "stale-scope" | "paused" | "busy"
  | "cooldown" | "invalid-target" | "rate" | "coalesced" | "lease"
  | "disconnect" | "transfer";

type Commit = {
  status: "applied" | "started";
  reason: "ok";
  attemptTick: number;
  commitTick: number;
  effectId?: number;
};
type NoCommit = {
  status: "blocked" | "rejected" | "superseded" | "expired" | "canceled";
  reason: NoCommitReason;
  attemptTick: number | null;
  commitTick: null;
};
export type TerminalResult = Commit | NoCommit;
export type CommandReceipt = CommandKey & {
  v: typeof protocolVersion;
  type: "receipt";
  assignedTick: number;
  ordinal: number;
};
export type CommandOutcome = CommandKey & {
  v: typeof protocolVersion;
  type: "outcome";
} & (
  | ({ scope: number } & TerminalResult)
  | { scope: null; status: "unknown"; reason: "unknown"; attemptTick: null; commitTick: null }
);

const retentionMs = 60_000;
const terminalLimit = 256;
export const maxPendingVerbs = 16;
export const maxPendingAxes = 8;
export const maxPendingReleases = maxPendingAxes + 1; // A standalone release and one per queued edge.
const pendingLimit = maxPendingVerbs + maxPendingAxes + maxPendingReleases + 1; // Includes one pause/resume.
const index = ({ conn, seq }: CommandKey) => `${conn}:${seq}`;

/** One ledger per authenticated seat, never keyed by an unvalidated claim. */
export const createCommandLedger = () => {
  const pending = new Map<string, { receipt: CommandReceipt; scope: number }>();
  const terminal = new Map<string, { outcome: CommandOutcome; at: number }>();
  const clean = (now: number) => {
    for (const [id, entry] of terminal) {
      if (terminal.size <= terminalLimit && now - entry.at < retentionMs) break;
      terminal.delete(id);
    }
  };
  const record = (key: CommandKey, scope: number, result: TerminalResult, now: number) => {
    const outcome: CommandOutcome = {
      v: protocolVersion, type: "outcome", conn: key.conn, seq: key.seq, scope, ...result,
    };
    terminal.set(index(key), { outcome, at: now });
    clean(now);
    return outcome;
  };
  const finish = (key: CommandKey, result: TerminalResult, now: number) => {
    const id = index(key);
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    return record(key, entry.scope, result, now);
  };
  return {
    admit(key: CommandKey, scope: number, assignedTick: number, ordinal: number, now: number) {
      clean(now);
      const id = index(key);
      if (pending.size >= pendingLimit || pending.has(id) || terminal.has(id)) return;
      const receipt: CommandReceipt = {
        v: protocolVersion, type: "receipt", conn: key.conn, seq: key.seq, assignedTick, ordinal,
      };
      pending.set(id, { receipt, scope });
      return receipt;
    },
    deny(key: CommandKey, scope: number, result: NoCommit, now: number) {
      clean(now);
      const id = index(key);
      if (pending.has(id) || terminal.has(id)) return;
      return record(key, scope, result, now);
    },
    finish,
    lookup(key: CommandKey, now: number): CommandReceipt | CommandOutcome {
      clean(now);
      const id = index(key);
      return pending.get(id)?.receipt ?? terminal.get(id)?.outcome ?? {
        v: protocolVersion, type: "outcome", conn: key.conn, seq: key.seq,
        scope: null, status: "unknown", reason: "unknown", attemptTick: null, commitTick: null,
      };
    },
    cancelConnection(conn: number, reason: "disconnect" | "transfer" | "paused", now: number) {
      const outcomes: CommandOutcome[] = [];
      for (const { receipt } of pending.values()) {
        if (receipt.conn !== conn) continue;
        const outcome = finish(receipt, {
          status: "canceled", reason, attemptTick: null, commitTick: null,
        }, now);
        if (outcome) outcomes.push(outcome);
      }
      return outcomes;
    },
  };
};
