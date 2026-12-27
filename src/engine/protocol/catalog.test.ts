import { readFileSync, readdirSync } from "fs";
import * as sequences from "../../game/assets/sequences";
import { presentationNames } from "../presentation";

const catalog = readFileSync("src/engine/protocol/index.md", "utf8");
const rows = (section: string) => Array.from(
  catalog.split("## " + section + "\n")[1].split("\n## ")[0].matchAll(/^`(\w+)`$/gm),
  match => match[1]
);

it("covers the installed systems in update order and their supporting modules", () => {
  const ecs = readFileSync("src/engine/ecs.ts", "utf8");
  const installed = Array.from(ecs.matchAll(/world\.addSystem\(systems\.setup(\w+)\)/g), match => match[1]);
  expect(rows("Systems")).toEqual(installed);
  const files = readdirSync("src/engine/systems")
    .filter(name => /^\w+\.ts$/.test(name) && name !== "index.ts")
    .map(name => name.slice(0, -3));
  expect([...installed.map(name => name[0].toLowerCase() + name.slice(1)),
    ...rows("Supporting modules")].sort()).toEqual(files.sort());
});

it("accounts for every sequence export and popup delegate", () => {
  const callbacks = Object.keys(sequences).filter(name =>
    name !== "getCachedMapView" && name !== "buildMapView");
  const listed = [...rows("Sequence callbacks"), ...rows("NPCs and quests"), ...rows("Popup handlers")];
  expect(listed.sort()).toEqual([...callbacks, "displaySpriteBuilder"].sort());
  const playback = catalog.split("## Sequence callbacks\n")[1]
    .matchAll(/^`(\w+)`\n\n- Authority - .*\n- Local playback - /gm);
  expect(Array.from(playback, match => match[1]).sort()).toEqual([...presentationNames].sort());
});
