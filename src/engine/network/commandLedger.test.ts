import { maxPendingAxes, protocolVersion } from "../protocol";
import { createCommandLedger, maxPendingVerbs } from "./commandLedger";

it("distinguishes a receipt from the one terminal result for a native commit", () => {
  const ledger = createCommandLedger();
  const key = { conn: 1, seq: 0 };
  const receipt = ledger.admit(key, 2, 15, 30, 100);
  expect(receipt).toEqual({ v: protocolVersion, type: "receipt", ...key, assignedTick: 15, ordinal: 30 });
  expect(ledger.lookup(key, 101)).toEqual(receipt);
  const applied = ledger.finish(key, { status: "applied", reason: "ok", attemptTick: 16, commitTick: 16 }, 120);
  expect(applied).toEqual({ v: protocolVersion, type: "outcome", ...key, scope: 2, status: "applied", reason: "ok", attemptTick: 16, commitTick: 16 });
  expect(ledger.finish(key, { status: "blocked", reason: "native-block", attemptTick: 17, commitTick: null }, 121)).toBeUndefined();
  expect(ledger.lookup(key, 122)).toEqual(applied);
});

it("retains canceled results and never alters committed outcomes on detach", () => {
  const ledger = createCommandLedger();
  const committed = { conn: 4, seq: 0 };
  const waiting = { conn: 4, seq: 1 };
  const other = { conn: 5, seq: 0 };
  ledger.admit(committed, 4, 18, 19, 800);
  ledger.admit(waiting, 4, 18, 20, 800);
  ledger.admit(other, 4, 19, 21, 850);
  const started = ledger.finish(committed, { status: "started", reason: "ok", attemptTick: 18, commitTick: 18, effectId: 31 }, 810);
  expect(ledger.cancelConnection(4, "disconnect", 860)).toEqual([
    { v: protocolVersion, type: "outcome", ...waiting, scope: 4, status: "canceled", reason: "disconnect", attemptTick: null, commitTick: null },
  ]);
  expect(ledger.lookup(committed, 861)).toEqual(started);
  expect(ledger.lookup(other, 861).type).toBe("receipt");
  expect(createCommandLedger().lookup(waiting, 861)).toMatchObject({ status: "unknown", scope: null });
});

it("bounds unanswered admissions and rejects re-admitting a pending key", () => {
  const ledger = createCommandLedger();
  const pending = { conn: 1, seq: 0 };
  const receipt = ledger.admit(pending, 1, 1, 1, 0);
  expect(ledger.admit(pending, 2, 2, 2, 1)).toBeUndefined();
  expect(ledger.lookup(pending, 1)).toEqual(receipt);
  const limit = maxPendingAxes + maxPendingVerbs + 1;
  for (let seq = 1; seq < limit; seq++)
    expect(ledger.admit({ conn: 1, seq }, 1, 1, seq + 1, 2)).toBeDefined();
  expect(ledger.admit({ conn: 1, seq: limit }, 1, 1, limit + 1, 2)).toBeUndefined();
  expect(ledger.cancelConnection(1, "transfer", 3)).toHaveLength(limit);
});

it("returns unknown for terminal keys evicted by either the count or time bound", () => {
  const ledger = createCommandLedger();
  const result = { status: "rejected", reason: "stale-scope", attemptTick: null, commitTick: null } as const;
  for (let seq = 0; seq < 257; seq++) {
    const key = { conn: 1, seq };
    expect(ledger.deny(key, 1, result, seq)?.status).toBe("rejected");
  }
  expect(ledger.lookup({ conn: 1, seq: 0 }, 256)).toMatchObject({ status: "unknown" });
  expect(ledger.lookup({ conn: 1, seq: 1 }, 60000)).toMatchObject({ status: "rejected" });
  expect(ledger.lookup({ conn: 1, seq: 1 }, 60001)).toMatchObject({ status: "unknown" });
  expect(ledger.lookup({ conn: 1, seq: 256 }, 60255)).toMatchObject({ status: "rejected" });
  expect(ledger.lookup({ conn: 1, seq: 256 }, 60256)).toMatchObject({ status: "unknown" });
});
