# Kits

In Test Mode, enter [[data:/kit give bandit_boss]] in [Chat](chat.md) to put the Bandit scenario's supplies straight into your inventory. Equipment uses the usual available slots. A stat entry sets the hero's value, so applying [[data:hp 20]] twice sets HP to [[data:20]] if the hero can hold that much.

## Manage kits

| Command | Action |
| --- | --- |
| [[data:/kit]] | Show each kit subcommand in a separate message. |
| [[data:/kit list]] | List kit names. |
| [[data:/kit list camp]] | Show the entries in [[data:camp]]. |
| [[data:/kit copy bandit_boss camp]] | Make an editable copy of Bandit Boss named [[data:camp]]. |
| [[data:/kit create camp]] | Create an empty kit. |
| [[data:/kit edit camp add banana]] | Add ten bananas to the kit. |
| [[data:/kit edit camp remove banana]] | Remove one matching entry. Use the arguments shown by [[data:/kit list camp]]. |
| [[data:/kit give camp]] | Apply the kit. |
| [[data:/kit wipe]] | Empty your bag and remove all equipped gear. Your stats and saved kits stay as they are. |
| [[data:/kit delete camp]] | Delete the kit. |

Kit edits are saved in this browser and shared across your games. Built-in kits are read-only. Copy any kit to a new name to keep its recipes and edit them independently. The [Play scenarios](play.md) use the built-in recipes. Their starting rolls are reproducible.

## Item arguments

Use an item name followed by an optional amount, material and element. Gear can take a second element after the first. Weapons can take a third. Gear defaults to one and supplies to ten. Stats can be set to zero. Counters respect their current maximum, so [[data:mp 99]] refills mana up to the hero’s maximum. An omitted stat amount uses the hero's class and level, as in [[data:/give]]. For potions, use a stat in place of the element, as in [[data:potion 10 iron mp]].

| Entry | Result |
| --- | --- |
| [[data:sword]] | One wooden sword, without an element. |
| [[data:sword 1 wood default]] | Explicitly clear the element. |
| [[data:sword 1 wood random]] | Wood with a random element. |
| [[data:sword 1 wood fire]] | Wood with fire. |
| [[data:sword 1 random]] | Random material, without an element. |
| [[data:sword 1 random fire]] | Random material with fire. |
| [[data:sword 1 random random]] | Random material and element. |
| [[data:sword 1 default random]] | A pure element sword without a material. |

Use a slot name or join alternatives with [[data:|]] and no spaces to roll one outcome each time you give a kit.

```widget
kit-choices
```

## Built-in kits

```widget
kits
```
