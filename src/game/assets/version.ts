import packageJson from "../../../package.json";

// Encode a release as V<major>x<minor>[.<patch>].
export const formatGameVersion = (version: string, includePatch = true) => {
  const [major = 0, minor = 0, patch = 0] = version
    .split(".")
    .map((part) => parseInt(part, 10) || 0);
  return `V${major}x${minor.toString(16).toUpperCase().padStart(2, "0")}${includePatch && patch ? `.${patch}` : ""}`;
};

export const gameVersion = formatGameVersion(packageJson.version);
export const menuVersion = formatGameVersion(packageJson.version, false);
export const buildVersion = gameVersion === menuVersion ? `${gameVersion}.0` : gameVersion;
