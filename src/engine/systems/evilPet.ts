import { writing } from "../changes";
import { populateItems } from "../../bindings/creation";
import { colors } from "../../game/assets/colors";
import { heart, shoutEnd, shoutStart } from "../../game/assets/sprites";
import { addBackground, createDialog, createShout, recolorSprite, sleep1, sleep2 } from "../../game/assets/ui";
import { getItemSprite } from "../../game/assets/utils";
import { getItemSellPrice } from "../../game/balancing/trading";
import { roomSize } from "../../game/levels/tutorial/areas";
import { combine, getDistance, signedDistance } from "../../game/math/std";
import { choice, shuffle } from "../decisions";
import { Item } from "../components/item";
import { Position } from "../components/position";
import { orientations, orientationPoints } from "../components/orientable";
import { isRoamable, isWalkable } from "./movement";
import { Sprite } from "../components/sprite";
import { World } from "../ecs";
import { TypedEntity } from "../entities";
import { collectItem } from "./collect";
import { EvilPetCombat, moveEvilPet, updateEvilPetCombat } from "./evilPetCombat";
import { getClosestPlayer } from "../players";
import { dropBagItem, findAdjacentDroppable } from "./drop";
import { getItemConsumption } from "./consume";
import { disposeSequence } from "./map";
import { deliverItem, returnThrownStick } from "./petSkills";
import { matchesItem } from "./popup";
import { getSequence } from "./sequence";

type Request = Omit<Item, "bound" | "carrier" | "amount">;
type RequestPet = TypedEntity<"INVENTORY" | "MOVABLE" | "POSITION" | "TOOLTIP">;
type EvilPetRequests = {
  home?: Position;
  stage?: number;
  wanted?: Request;
  attempts?: number;
  nextAsk?: number;
  fetch?: { step: number; playing: boolean; waitUntil?: number };
  heartUntil?: number;
  rewards?: { id: number; amount: number }[];
};

function chooseRequest(world: World, hero: TypedEntity<"INVENTORY">, stage: number): Request {
  if (stage === 3) return { stackable: "stick" };
  const candidates = hero.INVENTORY.items.flatMap(id => {
    const item = world.getEntityByIdAndComponents(id, ["ITEM"]);
    if (!item || item.ITEM.bound || item.ITEM.amount < 1 || (stage < 2 && !getItemConsumption(item))) return [];
    const price = getItemSellPrice(item.ITEM)[0].amount;
    return stage === 2 && price < 100 ? [] : [{ item: item.ITEM, price }];
  });
  if (!candidates.length) {
    if (stage === 0) return { stackable: choice("salmon", "pike") };
    if (stage === 1) return { stackable: choice("toast", "soup", "cod", "tuna") };
    return { stackable: "gem" };
  }
  const prices = candidates.map(({ price }) => price);
  const goal = stage === 0 ? Math.min(...prices) : Math.max(...prices);
  const { item } = choice(...candidates.filter(({ price }) => price === goal));
  const { amount, bound, carrier, ...wanted } = item;
  return wanted;
}

function expression(world: World, pet: RequestPet, idle?: Sprite, dialog?: Sprite[]) {
  disposeSequence(world, pet, "dialog");
  writing(pet.TOOLTIP).idle = idle;
  writing(pet.TOOLTIP).dialogs = dialog ? [dialog] : [];
  writing(pet.TOOLTIP).override = dialog ? "visible" : idle ? "idle" : undefined;
  writing(pet.TOOLTIP).nextDialog = 0;
  delete writing(pet.TOOLTIP).lastTooltip;
  writing(pet.TOOLTIP).changed = true;
}

function sleepPet(world: World, pet: RequestPet) {
  const sleep = world.metadata.gameEntity.RENDERABLE.generation % 2 ? sleep1 : sleep2;
  if (pet.TOOLTIP.idle?.id !== sleep.id) expression(world, pet, sleep);
}

function updateEvilPetRequests(
  world: World, pet: RequestPet, hero: TypedEntity<"POSITION" | "INVENTORY">, state: EvilPetRequests
): "hostile" | "peaceful" | undefined {
  const { size } = world.metadata.gameEntity.LEVEL;
  const now = Math.round(world.metadata.playtime);
  const distance = (p: Position) => getDistance(pet.POSITION, p, size, 1);
  if (!state.home) {
    if (distance(hero.POSITION) > 1) {
      sleepPet(world, pet);
      return;
    }
    writing(state);
    state.home = { ...pet.POSITION };
    state.stage = 0;
    state.rewards = pet.INVENTORY.items.flatMap(id => {
      const { ITEM } = world.assertByIdAndComponents(id, ["ITEM"]);
      return !ITEM.bound && ITEM.consume ? [{ id, amount: ITEM.amount }] : [];
    });
  }
  if (state.heartUntil !== undefined) {
    if (now < state.heartUntil) {
      const side = shuffle([...orientations]).find(side =>
        isRoamable(world, pet, combine(size, pet.POSITION, orientationPoints[side]))
      );
      if (side) writing(pet.MOVABLE).orientations = [side];
      return;
    }
    if (distance(state.home) > (isWalkable(world, state.home, pet) ? 0 : 1) &&
        moveEvilPet(world, pet, state.home, hero.POSITION, true)) return;
    sleepPet(world, pet);
    return "peaceful";
  }
  if (state.fetch) {
    if (getSequence(world, pet, "collect")) return;
    const moveTo = (p: Position) => moveEvilPet(world, pet, p, hero.POSITION);
    const cargo = pet.INVENTORY.items.map(id => world.assertByIdAndComponents(id, ["ITEM", "SPRITE"]));
    const stick = cargo.find(item => item.ITEM.stackable === "stick");
    if (stick && returnThrownStick(world, pet, hero, stick, moveTo, state.fetch)) return;
    const next = state.rewards?.[0];
    const reward = world.getEntityByIdAndComponents(next?.id, ["ITEM", "SPRITE"]);
    if (next && reward) {
      const before = reward.ITEM.amount;
      if (!deliverItem(world, pet, hero, reward, next.amount, moveTo)) {
        const space = findAdjacentDroppable(world, hero.POSITION, 2, false);
        dropBagItem(world, pet, reward, space, next.amount);
      }
      if (!pet.INVENTORY.items.includes(next.id) || reward.ITEM.amount < before) writing(state.rewards!).shift();
      return;
    }
    expression(world, pet, heart);
    writing(state);
    state.heartUntil = now + 3000;
    return;
  }
  const due = now >= (state.nextAsk ?? 0);
  const expired = due && state.attempts === 3;
  if (due && !expired) {
    writing(state);
    state.wanted ??= chooseRequest(world, hero, state.stage!);
    state.attempts = (state.attempts ?? 0) + 1;
    const red = state.attempts === 3;
    const bg = red ? colors.red : colors.white;
    const icon = recolorSprite(getItemSprite(state.wanted, "display"), {
      [colors.black]: bg, [bg]: colors.black, [colors.yellow]: colors.olive,
    });
    const contents = addBackground([icon], bg);
    expression(world, pet, undefined, red ? [shoutStart, ...contents, shoutEnd] : createDialog(contents));
    state.nextAsk = now + 7000;
  } else if (now >= state.nextAsk! - 2000 && pet.TOOLTIP.dialogs.length) {
    expression(world, pet);
  }
  if (!state.wanted) return;
  const home = state.home;
  for (const drop of world.getEntities(["LOOTABLE", "INVENTORY", "POSITION"])) {
    if (!world.getEntityByIdAndComponents(drop.LOOTABLE.droppedBy, ["PLAYER"]) ||
      Math.abs(signedDistance(home.x, drop.POSITION.x, size)) >= roomSize.x / 2 ||
      Math.abs(signedDistance(home.y, drop.POSITION.y, size)) >= roomSize.y / 2) continue;
    const item = drop.INVENTORY.items.map(id => world.getEntityByIdAndComponents(id, ["ITEM"]))
      .find(entity => entity && matchesItem(world, entity.ITEM, state.wanted!));
    if (!item) continue;
    if (distance(drop.POSITION) > 1) {
      if (moveEvilPet(world, pet, drop.POSITION, hero.POSITION, true)) return;
      continue;
    }
    if (getSequence(world, pet, "collect")) return;
    let gift = item;
    if (item.ITEM.amount > 1) {
      writing(item.ITEM).amount--;
      [gift] = populateItems(world, drop, [{ ...item.ITEM, amount: 1 }], false);
    }
    if (!collectItem(world, pet, drop, undefined, world.getEntityId(gift))) return;
    expression(world, pet);
    if (state.stage === 3) {
      writing(state);
      state.fetch = { step: 0, playing: true };
    } else {
      state.stage!++;
      writing(state);
      state.attempts = 0;
    }
    writing(state);
    delete state.wanted;
    return;
  }
  if (expired) {
    expression(world, pet);
    return "hostile";
  }
}

type EvilPetMemory = EvilPetRequests & {
  peaceful?: boolean;
  combat?: EvilPetCombat;
};

export function updateEvilPet(
  world: World,
  pet: TypedEntity<"INVENTORY" | "MOVABLE" | "POSITION" | "TOOLTIP" | "STATS" | "BELONGABLE">,
  memory: EvilPetMemory
) {
  const center = memory.home ?? pet.POSITION;
  const { size } = world.metadata.gameEntity.LEVEL;
  const hero = getClosestPlayer(world, pet.POSITION, ["INVENTORY"], point =>
    Math.abs(signedDistance(center.x, point.x, size)) < roomSize.x / 2 &&
    Math.abs(signedDistance(center.y, point.y, size)) < roomSize.y / 2);
  if (!hero) return;

  if (!memory.combat) {
    const attacked = pet.STATS.hp < pet.STATS.maxHp || pet.AFFECTABLE?.burn || pet.AFFECTABLE?.freeze;
    if (!attacked && memory.peaceful) {
      if ((pet.POSITION.x !== center.x || pet.POSITION.y !== center.y) && isWalkable(world, center, pet) &&
          moveEvilPet(world, pet, center, hero.POSITION)) {
        if (pet.TOOLTIP.idle) expression(world, pet);
        return;
      }
      sleepPet(world, pet);
      return;
    }
    const result = attacked ? "hostile" : updateEvilPetRequests(world, pet, hero, memory);
    if (result !== "hostile") {
      writing(memory);
      if (result === "peaceful") memory.peaceful = true;
      return;
    }
    writing(pet.BELONGABLE).faction = "hostile";
    writing(pet.TOOLTIP).enemy = true;
    expression(world, pet, undefined, createShout("..."));
    writing(memory);
    memory.home ??= { ...center };
    delete memory.peaceful;
    memory.combat = {};
    writing(pet.BEHAVIOUR!.patterns).unshift(
      { name: "wait", memory: { ticks: 3 } },
      { name: "dialog", memory: { dialogs: [], override: undefined } }
    );
    return;
  }
  updateEvilPetCombat(world, pet, hero, center, memory.combat);
}
