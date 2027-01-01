import { writing } from "../../engine/changes";
import { isRemote } from "../../engine/mode";
import type { InputAction } from "../../engine/network/input";
import {
  getLocalPlayer,
  getInteraction,
  getPlayerInterface,
} from "../../engine/players";
import { isTestMode } from "../../engine/mode";
import { World } from "../../engine";
import { LEVEL } from "../../engine/components/level";
import { menuName } from "../../game/levels/menu";
import { ACTIONABLE } from "../../engine/components/actionable";
import { MOVABLE } from "../../engine/components/movable";
import { PLAYER, Player } from "../../engine/components/player";
import { requestAction } from "../../engine/playerInput";
import { POPUP } from "../../engine/components/popup";
import { Orientation } from "../../engine/components/orientable";
import {
  isChatInput,
  hasPopupBackButton,
  closePopup,
  clearChat,
  getTabSelections,
  getTab,
  getVerticalIndex,
  typeChat,
  completeChat,
  navigateChat,
} from "../../engine/systems/popup";
import { credits } from "../../game/assets/credits";
import { play } from "../../game/sound";
import { isDead } from "../../engine/systems/damage";
import { setMovementOrientations } from "../../engine/systems/movement";
import {
  getIndexFromKey,
  keyboardColumns,
  keyboardSize,
} from "../../game/assets/keyboard";

type Action =
  | Extract<NonNullable<Player["actionTriggered"]>, InputAction["kind"]>
  | "spell"
  | "skill"
  | "interact";
const actions: Record<string, Action> = {
  " ": "spell",
  enter: "interact",
  return: "interact",
  q: "equip",
  e: "use",
  b: "inspect",
  m: "map",
  g: "gear",
  t: "stats",
  c: "chat",
  escape: "close",
  tab: "tab",
  backspace: "close",
};
const directions: Record<string, Orientation> = {
  up: "up",
  right: "right",
  down: "down",
  left: "left",
  w: "up",
  d: "right",
  s: "down",
  a: "left",
};
export type TerminalKey = {
  name?: string;
  sequence?: string;
  shift?: boolean;
  ctrl?: boolean;
  repeat?: boolean;
};

export const createTerminalInput = (
  world: World,
  openLink: (url: string) => void = () => {},
  { releaseOnTimeout = true }: { releaseOnTimeout?: boolean } = {}
) => {
  let release: ReturnType<typeof setTimeout> | undefined;
  let movementKey: string | undefined;
  const getHero = () => getLocalPlayer(world, [ACTIONABLE]);
  const stop = () => {
    clearTimeout(release);
    movementKey = undefined;
    const hero = getHero();
    if (!hero) return;
    setMovementOrientations(world, hero, []);
  };
  const press = (key: TerminalKey) => {
    const hero = getHero();
    if (!hero) return;
    const name = key.name || key.sequence || "";
    const popup = world.getEntityByIdAndComponents(hero[PLAYER].popup, [POPUP]);
    const chat = popup && isChatInput(world, popup);
    if (chat) {
      if (name === "backspace") {
        typeChat(world, hero);
        return;
      }
      if (name === "tab") {
        completeChat(world, hero);
        return;
      }
      if (name === "up" || name === "down") {
        navigateChat(world, hero, name === "up" ? -1 : 1);
        return;
      }
      const char = key.sequence;
      const index =
        char && [...char].length === 1 ? getIndexFromKey(char) : undefined;
      if (index) {
        const value =
          index.tab * keyboardSize +
          index.offset * keyboardColumns +
          index.content;
        typeChat(world, hero, value);
        return;
      }
    }
    const direction = directions[name];
    if (direction && !key.ctrl && !isDead(world, hero)) {
      if (
        world.metadata.network && popup && getTab(world, popup) === "map" &&
        (direction === "up" || direction === "down")
      ) {
        if (!key.repeat) requestAction(world, hero, { kind: direction });
        return;
      }
      setMovementOrientations(world, hero, [direction]);
      clearTimeout(release);
      movementKey = name;
      if (releaseOnTimeout) release = setTimeout(stop, 100);
      return;
    }
    if (!hero[MOVABLE]) return;
    let action: Action | undefined =
      key.shift && name === "tab" ? "backtab" : actions[name];
    if (name === "space") action = key.shift ? "skill" : "spell";
    if (name === "return" || name === "enter")
      action = popup
        ? "right"
        : !hero[PLAYER].ghost &&
          (isRemote(world) ||
            world.metadata.gameEntity[LEVEL].name !== "LEVEL_MENU" ||
            isTestMode(world, hero)) &&
          !getInteraction(world, hero).active
        ? "chat"
        : "interact";
    if (name === "backspace") action = popup ? "left" : undefined;
    if (name === "escape" && popup && hasPopupBackButton(world, popup))
      action = "left";
    if (name === "tab" && !chat) {
      action = !popup
        ? "use"
        : getPlayerInterface(world, hero, "use", [POPUP]) === popup
        ? "close"
        : key.shift
        ? "backtab"
        : "tab";
    }
    if (key.ctrl && name === "s") action = "skill";
    const index = /^\d$/.test(name) ? Number(name) : undefined;
    if (index !== undefined) action = "use";
    if (name === "/") action = "chat";
    if (!action) return;
    if (
      !isTestMode(world, hero) &&
      world.metadata.gameEntity[LEVEL].name === menuName &&
      ["use", "inspect", "map", "gear", "stats"].includes(action)
    )
      return;
    if (popup) stop();
    if (action === "right" && popup && getTab(world, popup) === "credits") {
      const credit = credits[getVerticalIndex(world, popup)];
      if (credit?.link) {
        play(world, undefined, "confirm");
        openLink(credit.link);
      }
      return;
    }
    if (
      isRemote(world) &&
      action === "left" &&
      popup &&
      (getTab(world, popup) === "server" ||
        (hero[PLAYER].naming && !getTabSelections(world, popup).length))
    ) {
      world.metadata.leaveServer();
      return;
    }
    if (!world.metadata.network && action === "close" && popup) {
      stop();
      writing(hero[PLAYER]).actionTriggered = undefined;
      if (chat && getTabSelections(world, popup).length) {
        clearChat(world, popup);
        play(world, undefined, "back");
      } else closePopup(world, hero, popup);
      return;
    }
    const slash = name === "/" ? getIndexFromKey("/") : undefined;
    requestAction(world, hero, {
      kind: action,
      index: slash?.content ?? index,
      offset: slash?.offset,
      tab: slash?.tab,
    });
  };
  const releaseKey = (name: string) => {
    if (name === movementKey) stop();
  };
  return { press, release: releaseKey, stop };
};
