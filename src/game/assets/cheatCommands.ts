// A static guard lets Webpack drop the command registry from release bundles.
export const getCheatCommands = (): typeof import("./commands") | undefined =>
  process.env.REACT_APP_ALIVE_CHEATS === "true" || process.env.NODE_ENV === "test"
    ? require("./commands")
    : undefined;
