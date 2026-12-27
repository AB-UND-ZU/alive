import { frameHeight, frameWidth } from "../../game/assets/utils";
import { keyboardColumns, keyboardPages, keyboardRows } from "../../game/assets/keyboard";
import { parseClientMessage, protocolVersion } from ".";

const target = { popup: 1, reference: 2, revision: 1, row: 0, tab: 1, path: [], items: [] };
const cmd = (verb: unknown) => ({ v: protocolVersion, type: "cmd", scope: 1, seq: 0, verb });

it.each([
  { v: protocolVersion, type: "join" },
  { v: protocolVersion, type: "join", claim: { id: "fixture", token: "x".repeat(43) }, username: "User_1" },
  { v: protocolVersion, type: "ping" },
  { v: protocolVersion, type: "applied", view: 1, rev: 0 },
  { v: protocolVersion, type: "resync", view: 1, rev: null },
  { v: protocolVersion, type: "status", keys: [{ conn: 1, seq: 4 }] },
  cmd({ kind: "axes", dirs: ["right", "up"] }),
  cmd({ kind: "skill", direction: "left" }),
  cmd({ kind: "pause", paused: true }),
  cmd({ kind: "stats" }),
  cmd({ kind: "map" }),
  cmd({ kind: "right", target, indices: Array(128).fill(0) }),
  cmd({ kind: "left", target }),
  cmd({ kind: "close", target }),
  cmd({ kind: "chat" }),
  cmd({ kind: "use", index: 9, item: 2 }),
])("accepts a bounded client message: %j", (message) => {
  expect(parseClientMessage(message)).toEqual(message);
});

it.each([
  null,
  [],
  { v: 2, type: "ping" },
  { type: "join", username: "User" },
  { v: protocolVersion, type: "join", username: "x".repeat(17) },
  { v: protocolVersion, type: "join", claim: { id: "fixture" } },
  { v: protocolVersion, type: "join", claim: { id: "x".repeat(65), token: "x".repeat(43) } },
  { v: protocolVersion, type: "ping", tick: 20 },
  { v: protocolVersion, type: "applied", view: 1, rev: null },
  { v: protocolVersion, type: "resync", view: -1, rev: 0 },
  { v: protocolVersion, type: "status", keys: Array(17).fill({ conn: 1, seq: 0 }) },
  { v: protocolVersion, type: "status", keys: [{ conn: 1, seq: 0, actor: 2 }] },
  { ...cmd({ kind: "stats" }), seq: Number.MAX_SAFE_INTEGER + 1 },
  { ...cmd({ kind: "interact" }), actor: 123 },
  { ...cmd({ kind: "interact" }), tick: 20 },
  { ...cmd({ kind: "interact" }), scope: null },
  cmd({ kind: "axes", dirs: ["up", "up"] }),
  cmd({ kind: "axes", dirs: ["up", "left", "right"] }),
  cmd({ kind: "axes", dirs: [] }),
  cmd({ kind: "axes", axesEpoch: 0, mode: "neutral", dirs: ["left"] }),
  cmd({ kind: "axes", dirs: ["north"] }),
  cmd({ kind: "axes", mode: "edge", dirs: ["up"] }),
  cmd({ kind: "pause", paused: 1 }),
  cmd({ kind: "spell", index: 0 }),
  cmd({ kind: "spell", direction: "north" }),
  cmd({ kind: "right" }),
  cmd({ kind: "left", target, indices: [] }),
  cmd({ kind: "right", target, indices: Array(129).fill(0) }),
  cmd({ kind: "right", target: { ...target, items: [null] } }),
  cmd({ kind: "text" }),
  cmd({ kind: "text", erase: true, index: 0 }),
  cmd({ kind: "text", index: Number.MAX_SAFE_INTEGER }),
  cmd({ kind: "text", indices: [] }),
  cmd({ kind: "text", indices: Array(129).fill(0) }),
  cmd({ kind: "history", index: 2 }),
  cmd({ kind: "scroll", index: 0.75 }),
  cmd({ kind: "content", index: frameHeight + 1, offset: frameWidth }),
  cmd({ kind: "chat", index: keyboardColumns - 1, offset: keyboardRows - 1, tab: keyboardPages.length - 1 }),
  cmd({ kind: "type" }),
  cmd({ kind: "close" }),
  cmd({ kind: "scroll", index: Infinity }),
  cmd({ kind: "scroll", index: 1.01 }),
  cmd({ kind: "content", index: 0 }),
  cmd({ kind: "content", index: frameHeight + 2, offset: 0 }),
  cmd({ kind: "type", index: keyboardColumns }),
  cmd({ kind: "chat", offset: keyboardRows }),
  cmd({ kind: "chat", tab: keyboardPages.length }),
  cmd({ kind: "use", index: 10 }),
  ...["up", "down", "tab", "backtab"].map(kind => cmd({ kind })),
  cmd({ kind: "tab", tab: 0 }),
])("rejects malformed or out-of-contract messages: %j", (message) => {
  expect(parseClientMessage(message)).toBeUndefined();
});
