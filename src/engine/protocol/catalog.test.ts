import { readFileSync, readdirSync } from "fs";
import { accessories, gear } from "../components/equippable";
import { consumables, offhands, reloadables, skills, spells, tools, weapons } from "../components/item";
import { inputActions } from "../network/input";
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
    name !== "buildMapView" && name !== "sequenceDelay");
  const listed = [...rows("Sequence callbacks"), ...rows("NPCs and quests"), ...rows("Popup handlers")];
  expect(listed.sort()).toEqual([...callbacks, "displaySpriteBuilder"].sort());
  const playback = catalog.split("## Sequence callbacks\n")[1]
    .matchAll(/^`(\w+)`\n\n- Authority - .*\n- Local playback - /gm);
  expect(Array.from(playback, match => match[1]).sort()).toEqual([...presentationNames].sort());
});

// Keep these independent of the registration arrays so adding a dispatch
// path requires choosing where it belongs in the replay tests.
it.each([
  ["slots", gear, "weapon offhand spell skill tool"],
  ["passives", accessories, "ring amulet torch compass boots map"],
  ["contact", weapons, "sword spear wand"],
  ["defence", offhands, "shield"],
  ["casts", spells, "wave beam trap dash bolt blast"],
  ["skills", skills, "slash zap block totem bow spear wand"],
  ["harvest and use", tools, "axe pickaxe hook shovel hammer"],
  ["consumption", consumables, "key potion bucket"],
  ["ammunition", reloadables, "arrow bomb charge"],
  ["input", inputActions, [
    "spell skill interact inspect use equip",
    "gear stats map chat type close",
    "left right up down content scroll tab backtab",
  ].join(" ")],
] as const)("classifies each %s dispatch", (_, actual, cases) => {
  expect([...actual].sort()).toEqual(cases.split(" ").sort());
});

it("covers autonomous and scripted patterns even when a pattern only changes intent", () => {
  const source = readFileSync("src/engine/components/behaviour.ts", "utf8");
  const patterns = Array.from(source.split("memory:")[0].matchAll(/"(\w+)"/g), match => match[1]);
  const cases = [
    "passive chase chase_slow prism eye orb fairy archer",
    "bandit_camp bandit_priest bandit_mage bandit_knight bandit_rogue",
    "rose violet clover tulip ilex",
    "tutorial_boss giant_boss giant_revived oak_boss oak_tower giant_tower oak_lily",
    "golem worm_boss worm_tower chest_boss wave_tower",
    "wait action invincible vulnerable move kill heal dialog shout lock unlock",
    "collect drop sell enrage soothe",
    "tumbleweed worm fish pet evil_pet chick spawner habitat dummy defend guard gate watch",
  ];
  expect(cases.join(" ").split(" ").sort()).toEqual(patterns.sort());
});

it("tracks position and movement writers outside ordinary walking", () => {
  const directory = "src/engine/systems/";
  const files = readdirSync(directory).filter(file => /^\w+\.ts$/.test(file))
    .map(file => directory + file);
  files.push("src/game/assets/sequences.ts");
  const writers = new Set<string>();
  for (const file of files) {
    let handler = "";
    for (const line of readFileSync(file, "utf8").split("\n")) {
      const declaration = /^(?:export )?(?:default )?(?:const |function )(\w+)/.exec(line);
      if (declaration) handler = declaration[1];
      if (/\bmoveEntity\(|(?:\[POSITION\]|\.POSITION|\.orientations)\s*=(?!=)/.test(line))
        writers.add(handler);
    }
  }
  expect([...writers].sort()).toEqual([
    "setupMovement steer setupPush pushEntity knockEntity setupBuild",
    "setupAi updatePet updateEvilPetRequests fishAttack moveEvilPet",
    "giantRevival updateRevivedGiant moveOffBlock startLargeGiantFight spinTornadoes",
    "clearGiantPassage resetGiantAfterHaloLeaves updateGiant updateGiantPursuit",
    "setupHoming decayHoming arrowShot castDash hookCondition tornadoSpin totemAura unitLimbs weatherStorm",
    "mountVessel setupVessel stopVessel",
    "setupFocus setupInteract setupTrigger castConditionable enterPortal soulRespawn openPopup setupPopup",
  ].join(" ").split(" ").sort());
});
