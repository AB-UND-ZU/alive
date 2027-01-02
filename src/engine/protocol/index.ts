import { Orientation, orientations } from "../components/orientable";
import { NativeVerb, isNativeVerb, keys, integer } from "../network/input";

export const maxPendingAxes = 3;

export const isUsername = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_][A-Za-z0-9_-]{0,15}$/.test(value);

export type AxesVerb = {
  kind: "axes";
  dirs: Orientation[];
};
export type Claim = { id: string; token: string };
export type CommandVerb = NativeVerb | AxesVerb | { kind: "pause"; paused: boolean };
export type Command = { type: "cmd"; scope: number; seq: number; verb: CommandVerb };
export type ClientMessage =
  | { type: "join"; claim?: Claim; username?: string; version: string }
  | Command
  | { type: "ping"; id: number };

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const isVerb = (value: unknown): value is CommandVerb => {
  if (!record(value)) return false;
  const { kind, dirs } = value;
  switch (kind) {
    case "axes":
      return keys(value, "kind", "dirs") &&
        Array.isArray(dirs) && dirs.length > 0 && dirs.length <= 2 &&
        new Set(dirs).size === dirs.length &&
        dirs.every((direction) => orientations.includes(direction));
    case "pause":
      return keys(value, "kind", "paused") && typeof value.paused === "boolean";
    default:
      return isNativeVerb(value);
  }
};

export const isClaim = (value: unknown): value is Claim =>
  record(value) && keys(value, "id", "token") &&
  typeof value.id === "string" && value.id.length > 0 && value.id.length <= 64 &&
  typeof value.token === "string" && /^[A-Za-z0-9_-]{43}$/.test(value.token);

export const maxPacketBytes = 8 * 1024 * 1024;

export function encodeCommand(view: number, seq: number, verb: CommandVerb) {
  if (verb.kind === "axes") return { view, seq, move: verb.dirs.length === 1 ? verb.dirs[0] : verb.dirs };
  if (verb.kind === "spell" || verb.kind === "skill")
    return { view, seq, [verb.kind]: verb.direction ?? true };
  if (verb.kind === "interact") return { view, seq, interact: verb.focus ?? true };
  const { kind, ...options } = verb;
  return { view, seq, action: kind, ...options };
}

export function parseClientMessage(value: unknown): ClientMessage | undefined {
  if (!record(value)) return;
  if (keys(value, "ping") && integer(value.ping)) return { type: "ping", id: value.ping };
  if (keys(value, "join", "claim", "username") && typeof value.join === "string" &&
      (value.claim === undefined || isClaim(value.claim)) &&
      (value.username === undefined || isUsername(value.username)))
    return { type: "join", claim: value.claim, username: value.username, version: value.join };
  const { view, seq, ...rest } = value;
  if (!integer(view) || !integer(seq)) return;
  let verb: unknown;
  if (keys(rest, "move"))
    verb = { kind: "axes", dirs: Array.isArray(rest.move) ? rest.move : [rest.move] };
  else if (keys(rest, "spell") || keys(rest, "skill")) {
    const kind = "skill" in rest ? "skill" : "spell";
    verb = { kind, direction: rest[kind] === true ? undefined : rest[kind] };
  } else if (keys(rest, "interact"))
    verb = { kind: "interact", focus: rest.interact === true ? undefined : rest.interact };
  else {
    const { action, ...args } = rest;
    verb = { ...args, kind: action };
  }
  if (isVerb(verb)) return { type: "cmd", scope: view, seq, verb };
}
