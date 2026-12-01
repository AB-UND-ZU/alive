import { Fragment, ReactNode } from "react";
import { gear } from "../engine/components/equippable";
import { elements, materials } from "../engine/components/item";
import { commandItems } from "../game/assets/commandItems";
import { kitSlots, kitVariants } from "../game/assets/kitItems";
import { getItemSprite } from "../game/assets/utils";
import { missing } from "../game/assets/sprites";
import { builtInKits } from "../game/balancing/kits";
import { ReferenceLink } from "./references";
import { displayName } from "./catalog";
import {
  Frame,
  ItemView,
  Literal,
  Pixels,
  PlainTable,
  SlotLabel,
  StatLabel,
  Text,
} from "./visuals";

function joined(values: ReactNode[], separator = " | ") {
  return values.filter(Boolean).map((value, index) => (
    <Fragment key={index}>
      {index > 0 && <Text>{separator}</Text>}
      {value}
    </Fragment>
  ));
}

function values(word: string) {
  return joined(
    word.split("|").map((value) => {
      const item = commandItems[value];
      if (!item) return <Literal>{value}</Literal>;
      if (item.element)
        return (
          <ReferenceLink name={`item:${value}`} sprite>
            <Text prefix={<Pixels rows={[[getItemSprite(item, "display")]]} />}>
              {displayName(value)}
            </Text>
          </ReferenceLink>
        );
      return <ItemView item={item} />;
    })
  );
}

function unknown(label: "Material" | "Element") {
  return <Text prefix={<Pixels rows={[[missing]]} />}>{label}</Text>;
}

function KitEntry({ entry }: { entry: string }) {
  const args = entry.split(" ");
  const [name, amount, material, element] = args;
  const slot = gear.find((key) => key === name);
  if (slot || material === "random" || element === "random") {
    return (
      <>
        {joined(
          [
            amount && amount !== "1" && values(amount),
            slot ? (
              <SlotLabel slot={slot} />
            ) : (
              values(kitSlots[name]?.join("|") ?? name)
            ),
            material &&
              (material === "random" ? unknown("Material") : values(material)),
            element &&
              (element === "random" ? unknown("Element") : values(element)),
          ],
          " "
        )}
      </>
    );
  }

  const items = kitVariants(args);
  if (typeof items === "string") throw new Error(`${entry}: ${items}`);
  return (
    <>
      {joined(
        items.map((item) => {
          if (item.stat && !item.consume)
            return <StatLabel stat={item.stat} value={item.amount} />;
          if (!item.element) return <ItemView item={item} amount details />;
          return joined(
            [
              <ItemView item={item} amount />,
              item.material && values(item.material),
              values(item.element),
            ],
            " "
          );
        })
      )}
    </>
  );
}

export function KitReference() {
  return (
    <>
      {Object.entries(builtInKits).map(([name, entries]) => (
        <section key={name} id={name}>
          <Frame title={`/kit give ${name}`} columns={42}>
            {entries.map((entry, index) => (
              <div key={index}>
                <KitEntry entry={entry} />
              </div>
            ))}
          </Frame>
        </section>
      ))}
    </>
  );
}

export function KitChoices() {
  return (
    <PlainTable
      compact
      columnLimits={[9, 24]}
      headers={["Argument", "Outcomes"]}
      rows={[
        ...Object.entries(kitSlots).map(([name, items]) => [
          <Literal>{name}</Literal>,
          values(items.join("|")),
        ]),
        ...["banana|apple|map", "5|10|15", "wood|iron", "default|fire"].map(
          (word) => [
            <>
              {word.split("|").map((part, i) => (
                <Fragment key={part}>
                  {i > 0 && (
                    <>
                      <Literal>|</Literal>
                      <wbr />
                    </>
                  )}
                  <Literal>{part}</Literal>
                </Fragment>
              ))}
            </>,
            values(word),
          ]
        ),
        ...(
          [
            ["Material", materials],
            ["Element", elements],
          ] as const
        ).map(([label, options]) => [
          <>
            {unknown(label)} <Literal>random</Literal>
          </>,
          values(options.join("|")),
        ]),
      ]}
    />
  );
}
