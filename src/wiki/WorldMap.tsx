import { customSprite } from "../game/assets/spriteIds";

import snapshot from "./island.json";
import { WorldDiagram } from "./WorldDiagram";
import { UnitKey } from "../game/balancing/units";
import { Sprite } from "../engine/components/sprite";
import { colors } from "../game/assets/colors";
import {
  boat,
  grass,
  ice,
  ilex,
  mapFortress,
  portal,
  mapHouse,
  mapNomad,
  mapSpawn,
  oakBossUnit,
  sand,
  wall,
  waterDeep,
  waterShallow,
} from "../game/assets/sprites";
import {
  Pixels,
  Text,
  Literal,
  UnitView,
  PlainTable,
  textSprites,
} from "./visuals";
import { useContext } from "react";
import { ReferenceContext, MentionStyle } from "./references";
import { levelConfig } from "../game/levels";
import "./WorldMap.css";

const townSprites = snapshot.sprites.map(customSprite);

const terrain: Record<string, Sprite> = {
  "~": waterDeep,
  ".": waterShallow,
  i: ice,
  ",": grass,
  "#": wall,
  ":": sand,
};

// The generator rotates the mainland and moves the settlements each game.
const layout = [
  "~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~",
  "~~iiiiiiii~~~~~~~~~~~~~~~~~~~~~~",
  "~iiiiiiiiii~~~~~~~~~~~~~..~~~~~~",
  "~~iiiiiiii~~~~~~~~~~~~~~::~~~~~~",
  "~~~iiiiii~~~~~~....~~~~~~~~~~~~~",
  "~~~~~~~~~~...,,##::...~~~~~~~~~~",
  "~~~~~~~~..,,,,,##:::::..~~~~~~~~",
  "~~~~~~~.,,,,,,,##:::::::.~~~~~~~",
  "~~~~~~.,,,,,,,,##::::::::.~~~~~~",
  "~~~~~.,,,,,,,,,##:::::::::.~~~~~",
  "~~~~.,,,,,,,,,,##::::::::::.~~~~",
  "~~~~.,,,,,,,,,,,,,:::::::::.~~~~",
  "~~~~.,,,,,,,,,,##::::::::::.~~~~",
  "~~~~~.,,,,,,,,,##:::::::::.~~~~~",
  "~~~~~~.,,,,,,,,##::::::::.~~~~~~",
  "~~~~~~~.,,,,,,,##:::::::.~~~~~~~",
  "~~~~~~~~..,,,,,##:::::..~~~~~~~~",
  "~~~~~~~~~~...,,##::...~~~~~~~~~~",
  "~~~..~~~~~~~~~~....~~~~~~~~~~~~~",
  "~~~::~~~~~~~~~~~~~~~~~~~~~~~~~~~",
  "~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~",
];

const rows = layout.map((row) => [...row].map((cell) => terrain[cell]));
const label = (x: number, y: number, title: string, sprite?: Sprite) => {
  const cells = [
    ...(sprite ? [sprite] : []),
    ...textSprites(title, colors.white),
  ];
  cells.forEach((cell, index) => {
    rows[y][x + index] = customSprite({
      ...cell,
      layers: [{ char: "█", color: colors.black }, ...cell.layers],
    });
  });
};

label(2, 2, "Glacier");
label(5, 3, "", portal);
label(12, 0, "Ocean");
label(8, 7, "", ilex);
label(6, 9, "Jungle");
label(8, 11, "", mapHouse);
label(15, 10, "", oakBossUnit);
label(19, 8, "Desert");
label(24, 10, "", mapFortress);
label(7, 14, "", mapSpawn);
label(21, 15, "", mapNomad);
label(27, 10, "", boat);

export function WorldMap() {
  const { features = {}, link } = useContext(ReferenceContext);
  const mention = (
    sprite: Sprite,
    title: string,
    feature: string,
    anchor = ""
  ) => (
    <div>
      <Pixels rows={[[sprite]]} />
      {features[feature] ? (
        link(
          features[feature].href + anchor,
          <MentionStyle preserveColor>
            <Text color={colors.grey}>{title}</Text>
          </MentionStyle>,
          true
        )
      ) : (
        <Text>{title}</Text>
      )}
    </div>
  );
  return (
    <div className="InterfaceScroll WorldMap">
      <div className="WorldMapContent">
        <Pixels
          rows={rows}
          label="Island schematic: ocean and glacier with the portal; jungle with the start, Earth Town and Ilex; central mountains and Oak; desert with Fire Haven and the Nomad"
        />
        <div className="WorldMapLegend">
          <div>
            <Literal>{`${levelConfig.LEVEL_ISLAND.size} x ${levelConfig.LEVEL_ISLAND.size}`}</Literal>
          </div>
          {mention(portal, "Glacier Portal", "glacier")}
          <div>
            <UnitView unit="ilexElite" />
          </div>
          <div>
            <UnitView unit="oakBoss" />
          </div>
          {mention(mapSpawn, "Start", "respawn")}
          {mention(mapHouse, "Earth Town", "quests", "#earth-town")}
          {mention(mapFortress, "Fire Haven", "quests", "#fire-haven")}
          <div>
            <UnitView unit="fireNomad" />
          </div>
          {mention(boat, "Boat", "building", "#plan-boat")}
        </div>
      </div>
    </div>
  );
}

const townRoles: Record<string, string> = {
  waterChief: "Deliver the letter, recover books and gather wall supplies.",
  waterGuard: "Guards the village gate.",
  waterTrader: "Build a bench to open the shop.",
  waterSmith: "Build an anvil in the igloo.",
  waterDruid: "Build a kettle in the igloo.",
  earthChief: "Talk about Earth Town's quests.",
  earthGuard: "Speak at the town entrances.",
  earthSmith: "Unlock forging with the smith.",
  earthDruid: "Unlock brewing with the druid.",
  earthTrader: "Buy and sell goods.",
  fireChief: "Talk about Fire Haven's quests.",
  fireGateGuard: "Speak at the haven gate.",
  fireJettyGuard: "Speak to the guard at the jetty.",
  fireSmith: "Hunt the requested enemies.",
  fireDruid: "Bring the requested supplies.",
  fireTrader: "Buy and sell goods.",
  chick: "Town animal.",
  diamondEye: "Hostile creature near the village.",
  goldPrism: "Hostile creature near the town.",
  golem: "Hostile creature near the haven.",
};
const stations: Record<string, string> = {
  Bench: "Craft equipment.",
  Anvil: "Forge equipment once unlocked.",
  Kettle: "Brew potions once unlocked.",
};
export function TownMap({ town }: { town: "earth" | "fire" | "glacier" }) {
  const sample = snapshot[town];
  const name = {
    earth: "Earth Town",
    fire: "Fire Haven",
    glacier: "Glacier Village",
  }[town];
  return (
    <section className="TownMap" data-town={town}>
      <WorldDiagram
        rows={sample.rows.map((row) => row.map((index) => townSprites[index]))}
        label={`${name}, seed ${snapshot.seed}, all buildings shown from inside`}
      />
      <div
        className="TownLegend"
        aria-label={`${name} interactions and residents`}
      >
        <PlainTable
          headers={["Element", "Interaction"]}
          rows={sample.legend.map((entry) => [
            <span className="TownLegendUnit">
              {entry.unit ? (
                <UnitView unit={entry.unit as UnitKey} />
              ) : (
                <Text prefix={<Pixels rows={[[townSprites[entry.sprite]]]} />}>
                  {entry.name}
                </Text>
              )}
              {entry.count > 1 && <Text>{` x${entry.count}`}</Text>}
            </span>,
            <Text>
              {(entry.unit && townRoles[entry.unit]) || stations[entry.name]}
            </Text>,
          ])}
        />
      </div>
    </section>
  );
}
