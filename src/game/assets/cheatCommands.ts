import type { World } from "../../engine";
import { normalize, sorted } from "../math/std";

// A static guard lets Webpack drop the command registry from release bundles.
export const getCheatCommands = (): typeof import("./commands") | undefined =>
  process.env.REACT_APP_ALIVE_CHEATS === "true" || process.env.NODE_ENV === "test"
    ? require("./commands")
    : undefined;

export const completeOption = (
  values: readonly string[],
  last: string,
  selection: number,
  ignoreCase = false
) => {
  const matches = sorted([...new Set(values)]).filter((value) =>
    ignoreCase
      ? value.toLowerCase().startsWith(last.toLowerCase())
      : value.startsWith(last)
  );
  if (!matches.length) return "";
  return matches[normalize(selection, matches.length)].slice(last.length) + " ";
};

// Release clients can complete server commands without bundling the executors.
export const completeServerCommand = (world: World, input: string, selection = 0) => {
  const words = input.trimStart().split(" ");
  const [command, action] = words;
  if (!command.startsWith("/")) return "";
  if (words.length === 1) return completeOption(["/server"], command, selection);
  if (command !== "/server") return "";

  const last = words[words.length - 1];
  if (words.length === 2)
    return completeOption(
      ["players", "kick", "kickall", "ban", "unban", "restart", "admin"],
      last,
      selection
    );
  if (words.length === 3) {
    if (action === "players")
      return completeOption(["online", "offline", "banned"], last, selection);
    const players = world.metadata.gameEntity.LEVEL.serverPlayers || [];
    const names = players.flatMap((player) => player.username ? [player.username] : []);
    return completeOption(names, last, selection, true);
  }
  if (words.length === 4 && action === "admin")
    return completeOption(["on", "off"], last, selection);
  return "";
};

export const completeChatCommand = (world: World, input: string, selection = 0) =>
  getCheatCommands()?.completeCommand(world, input, selection) ??
  completeServerCommand(world, input, selection);
