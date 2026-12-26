import { isChatInput, hasPopupBackButton } from "../../engine/systems/popup";
import { setMovementOrientations } from "../../engine/systems/movement";
import { getInteraction } from "../../engine/players";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { isTouch, useDimensions } from "../Dimensions";
import "./index.css";
import { MOVABLE } from "../../engine/components/movable";
import {
  useHero,
  useViewpoint,
  useWorld,
  useRenderable,
} from "../../renderers/interface/hooks";
import { REFERENCE } from "../../engine/components/reference";
import { Orientation } from "../../engine/components/orientable";
import { degreesToOrientations, pointToDegree } from "../../game/math/tracing";
import Row from "../Row";
import { none } from "../../game/assets/sprites";
import { colors } from "../../game/assets/colors";
import { ACTIONABLE, actions } from "../../engine/components/actionable";
import {
  clamp,
  normalize,
  range,
  repeat,
  signedDistance,
} from "../../game/math/std";
import { Sprite, SPRITE } from "../../engine/components/sprite";
import { ITEM } from "../../engine/components/item";
import { castableSpell, castableSkill, getSkillSlot } from "../../engine/systems/action";
import { World } from "../../engine";
import { isDead } from "../../engine/systems/damage";
import Joystick from "../Joystick";
import { canCast } from "../../engine/systems/magic";
import {
  getTab,
  getTabSelections,
  submitChat,
  typeChat,
  completeChat,
  navigateChat,
  getActivePopup,
  getVerticalIndex,
  isInPopup,
} from "../../engine/systems/popup";
import { credits } from "../../game/assets/credits";
import { isActionable, isInteractable } from "../../engine/systems/freeze";
import { POPUP } from "../../engine/components/popup";
import { requireComponent, TypedEntity } from "../../engine/entities";
import { PLAYER } from "../../engine/components/player";
import { ensureAudio } from "../../game/sound/resumable";
import { play } from "../../game/sound";
import Cursor from "../Cursor";
import {
  frameHeight,
  frameWidth,
} from "../../game/assets/utils";
import { LEVEL } from "../../engine/components/level";
import { menuName } from "../../game/levels/menu";
import { IDENTIFIABLE } from "../../engine/components/identifiable";
import { SEQUENCABLE } from "../../engine/components/sequencable";
import { getSequence } from "../../engine/systems/sequence";
import Keyboard, {
  getIndexFromKey,
  getKeyFromIndex,
  keyboardColumns,
  keyboardSize,
} from "../Keyboard";
import { isTestMode } from "../../engine/mode";
import {
  createText,
  mergeSprites,
  Palette,
  createButton,
  getButtonSeparator,
} from "../../game/assets/ui";
import { frameColor } from "../Terminal";
import {
  getActionActivations,
  getActionName,
  getQuickBar,
  quickBlinkMs,
  getEquipmentRows,
  getQuickKey,
} from "../../renderers/interface/actions";

const bottomEdge = mergeSprites(
  createText("▄", colors.black)[0],
  createText("─", frameColor)[0]
);

export const keyToOrientation: Record<KeyboardEvent["key"], Orientation> = {
  ArrowUp: "up",
  w: "up",
  W: "up",
  ArrowRight: "right",
  d: "right",
  D: "right",
  ArrowDown: "down",
  s: "down",
  S: "down",
  ArrowLeft: "left",
  a: "left",
  A: "left",
};

export const spellKeys = [" "];
export const skillKeys = ["Shift"];
export const equipKeys = ["q", "Q"];
export const tabKeys = ["Tab"];
export const inspectKeys = ["b", "B"];
export const useKeys = ["e", "E"];
export const mapKeys = ["m", "M"];
export const gearKeys = ["g", "G"];
export const statsKeys = ["t", "T"];
export const chatKeys = ["c", "C"];
export const commandKeys = ["/"];
export const backspaceKeys = ["Backspace"];
export const interactKeys = ["Enter"];
export const closeKeys = ["Escape"];
export const historyKeys = ["ArrowUp", "ArrowDown"];
export const hotKeys = range(0, 9).map((key) => key.toString());

const buttonWidth = 7;

type Action = {
  name: string;
  activation: Sprite[];
  disabled: boolean;
  palette: Palette;
};

const useAction = (
  action: (typeof actions)[number],
  isDisabled: (world: World, hero: TypedEntity, actionEntity: TypedEntity<"ITEM" | "SPRITE">) => boolean,
  getName: (world: World, hero: TypedEntity, actionEntity: TypedEntity<"ITEM" | "SPRITE">) => string,
  getActivation: (world: World, hero: TypedEntity, actionEntity: TypedEntity<"ITEM" | "SPRITE">) => Sprite[],
  palette: Palette = "white"
) => {
  const { ecs, paused } = useWorld();
  const heroEntity = useHero();
  const actionId = heroEntity?.[ACTIONABLE]?.[action];
  const actionEntity = ecs?.getEntityByIdAndComponents(actionId, [ITEM, SPRITE]);

  return useMemo<Action | undefined>(() => {
    if (paused || !ecs || !heroEntity || !actionEntity) return;

    const disabled = isDisabled(ecs, heroEntity, actionEntity);
    const activation = getActivation(ecs, heroEntity, actionEntity);
    const name = getName(ecs, heroEntity, actionEntity);

    return {
      name,
      activation,
      disabled,
      palette,
    };
  }, [
    paused,
    ecs,
    actionEntity,
    isDisabled,
    heroEntity,
    getName,
    getActivation,
    palette,
  ]);
};

const highlightDuration = 100;
const swipeThreshold = 10;

export default function Controls({
  compact = false,
  pauseOnBlur = true,
  children,
}: React.PropsWithChildren<{ compact?: boolean; pauseOnBlur?: boolean }>) {
  const dimensions = useDimensions();
  const { ecs, setPaused, paused, suspended, initial, flipped } = useWorld();
  const level = ecs?.metadata.gameEntity[LEVEL].name;
  const size = ecs?.metadata.gameEntity[LEVEL].size || 0;
  const { position, fraction } = useViewpoint();
  const testMode = !!ecs && isTestMode(ecs);
  const inMenu = !testMode && level === menuName;
  const hero = useHero();
  const interaction = ecs && hero && getInteraction(ecs, hero);
  const interactable = interaction?.active && interaction;
  const heroRef = useRef<NonNullable<typeof hero>>();
  const pausedRef = useRef(paused);
  const popupId =
    ecs && hero && isInPopup(ecs, hero) ? hero[PLAYER].popup : undefined;
  const popup = useRenderable([POPUP, SEQUENCABLE], popupId || 0)[0];
  const popupTabs =
    ecs && popup && !getSequence(ecs, popup, "popup")?.args.instant
      ? popup[POPUP].tabs.length
      : 0;
  const popupSequence =
    ecs && popup ? getSequence(ecs, popup, "popup") : undefined;
  const popupTab = ecs && popup && getTab(ecs, popup);
  const popupTextInput = !!(ecs && popup && isChatInput(ecs, popup));
  const keyDirections = useRef<Orientation[]>([]);
  const gesture = useRef<{
    origin: [number, number];
    // Undefined after cancellation; an empty array is a live, centered drag.
    directions?: Orientation[];
    chat: boolean;
  }>();
  const pointer = useRef<{
    id: number;
    consumed: boolean;
    scrollbar?: Element;
    scrollDirection?: "up" | "down";
  }>();
  const [joystickOrientations, setJoystickOrientations] = useState<
    Orientation[]
  >([]);
  const [spell, setSpell] = useState<Action>();
  const [skill, setSkill] = useState<Action>();
  const [highlight, setHighlight] = useState(0);
  const highlightRef = useRef<NodeJS.Timeout>();
  const actionRef = useRef<Action>();
  const spellRef = useRef<Action>();
  const skillRef = useRef<Action>();

  // update ref for listeners to consume
  heroRef.current = hero || undefined;
  pausedRef.current = paused || suspended;

  const hidden =
    initial || !ecs || !heroRef.current || isDead(ecs, heroRef.current);

  const spellAction = useAction(
    "spell",
    (world, hero, spellEntity) =>
      !isInteractable(world, hero) ||
      !canCast(world, hero, spellEntity) ||
      !castableSpell(
        world,
        hero as TypedEntity<"INVENTORY">,
        spellEntity as TypedEntity<"ITEM">
      ),
    getActionName,
    (world, _, spellEntity) =>
      hero
        ? getActionActivations(world, hero, spellEntity[ITEM], false)
        : repeat(none, 6),
    "silver"
  );

  const skillOrToolAction = useAction(
    getSkillSlot(hero),
    (world, hero, skillEntity) =>
      !isInteractable(world, hero) ||
      !castableSkill(
        world,
        hero as TypedEntity<"INVENTORY" | "POSITION">,
        skillEntity as TypedEntity<"ITEM">
      ),

    getActionName,
    (world, _, skillEntity) =>
      hero
        ? getActionActivations(world, hero, skillEntity[ITEM], true)
        : repeat(none, 6),
    "silver"
  );

  spellRef.current = spellAction;
  skillRef.current = skillOrToolAction;

  const selectingSlot = !compact && !paused && ecs && popup &&
    popupTab === "use" && getTabSelections(ecs, popup)[1] !== undefined;
  const [blink, setBlink] = useState(false);
  useEffect(() => {
    if (!selectingSlot) return;
    setBlink(false);
    const timer = setInterval(() => setBlink(value => !value), quickBlinkMs);
    return () => clearInterval(timer);
  }, [selectingSlot]);

  // rotate button shadow
  useEffect(() => {
    // clear on fading action
    if (highlightRef.current && !spellAction && !skillOrToolAction) {
      clearInterval(highlightRef.current);
      highlightRef.current = undefined;
    }

    if (
      (!spellAction || spellAction.disabled) &&
      (!skillOrToolAction || skillOrToolAction.disabled)
    )
      return;

    // reset on new action
    if (!highlightRef.current) {
      setHighlight(0);

      highlightRef.current = setInterval(() => {
        setHighlight((prevHighlight) =>
          normalize(prevHighlight + 1, highlightDuration)
        );
      }, 100);
    }
  }, [spellAction, skillOrToolAction]);

  useEffect(
    () => () => {
      clearInterval(highlightRef.current);
      highlightRef.current = undefined;
    },
    []
  );

  const handleAction = useCallback(
    (
      action:
        | "spell"
        | "skill"
        | "interact"
        | "inspect"
        | "use"
        | "equip"
        | "gear"
        | "stats"
        | "map"
        | "chat"
        | "type"
        | "close"
        | "left"
        | "right"
        | "up"
        | "down"
        | "content"
        | "scroll"
        | "tab"
        | "backtab",
      index?: number,
      offset?: number,
      tab?: number
    ) => {
      const heroEntity = heroRef.current;
      const currentAction = actionRef.current;
      const active =
        action === "spell"
          ? spellRef.current
          : action === "skill"
          ? skillRef.current
          : undefined;

      // Held directions can change a selection, but must never trap its dialog.
      const touch = gesture.current;
      const steering = touch && !touch.chat && touch.directions?.length;
      // Hosted Map zoom keys are queued actions, separate from held axes.
      const zoom = ecs?.metadata.network && (action === "up" || action === "down");
      if (
        currentAction ||
        !heroEntity ||
        !ecs ||
        pausedRef.current ||
        (action !== "close" &&
          !zoom &&
          (keyDirections.current.length > 0 || steering) &&
          isInPopup(ecs, heroEntity)) ||
        (!isActionable(ecs, heroEntity) && !isDead(ecs, heroEntity))
      )
        return;

      const reference = ecs.assertByIdAndComponents(
        requireComponent(heroEntity, MOVABLE).reference,
        [REFERENCE]
      )[REFERENCE];

      if (!reference) return;

      if (ecs.metadata.network) {
        ecs.metadata.network.action({ kind: action, index, offset, tab });
      } else {
        if (
          action === "scroll" &&
          heroEntity[PLAYER].actionTriggered === "scroll"
        ) {
          heroEntity[PLAYER].contentTriggered = index;
          return;
        }

        const actions = requireComponent(heroEntity, ACTIONABLE);
        // skip if already triggered
        if (
          actions.spellTriggered ||
          actions.skillTriggered ||
          actions.interactTriggered ||
          (heroEntity[PLAYER].actionTriggered &&
            heroEntity[PLAYER].actionTriggered !== "scroll")
        )
          return;

        if (action === "spell") {
          actions.spellTriggered = true;
        } else if (action === "skill") {
          actions.skillTriggered = true;
        } else if (action === "interact") {
          actions.interactTriggered = true;
        } else {
          heroEntity[PLAYER].actionTriggered = action;

          if (
            ["type", "chat"].includes(action) ||
            (tab !== undefined && action === "tab")
          ) {
            heroEntity[PLAYER].tabTriggered = tab;
          }
          if (
            ["type", "chat"].includes(action) ||
            (index !== undefined &&
              ["content", "use", "scroll"].includes(action))
          ) {
            heroEntity[PLAYER].contentTriggered = index;
            heroEntity[PLAYER].offsetTriggered = offset;
          }
        }

        reference.suspensionCounter =
          reference.suspensionCounter === -1
            ? -1
            : reference.suspensionCounter + 1;
        reference.suspended = false;
      }

      if (active && !active.disabled) {
        if (action === "spell") {
          setSpell(active);
        } else if (action === "skill") {
          setSkill(active);
        }
        actionRef.current = active;
        setTimeout(() => {
          if (action === "spell") {
            setSpell(undefined);
          } else if (action === "skill") {
            setSkill(undefined);
          }
          actionRef.current = undefined;
        }, reference.tick);
      }
    },
    [ecs]
  );

  const handleSpell = useCallback(
    (
      event:
        | KeyboardEvent
        | TouchEvent
        | React.MouseEvent<HTMLDivElement, MouseEvent>
    ) => {
      event.preventDefault();
      if (!ecs || !hero || !isInteractable(ecs, hero)) return;
      handleAction("spell");
    },
    [handleAction, ecs, hero]
  );

  const handleSkill = useCallback(
    (
      event:
        | KeyboardEvent
        | TouchEvent
        | React.MouseEvent<HTMLDivElement, MouseEvent>
    ) => {
      event.preventDefault();
      if (!ecs || !hero || !isInteractable(ecs, hero)) return;
      handleAction("skill");
    },
    [handleAction, ecs, hero]
  );

  const handleInteract = useCallback(
    (
      event:
        | KeyboardEvent
        | TouchEvent
        | React.MouseEvent<HTMLDivElement, MouseEvent>
    ) => {
      event.preventDefault();
      if (!ecs || !hero || (!isInteractable(ecs, hero) && !isDead(ecs, hero)))
        return;
      handleAction("interact");
    },
    [handleAction, ecs, hero]
  );

  const handleUse = useCallback(
    (event: KeyboardEvent | React.MouseEvent, keyNumber?: number) => {
      event.preventDefault();
      if (inMenu || !ecs || !hero || !isActionable(ecs, hero)) return;

      handleAction("use", keyNumber);
    },
    [handleAction, inMenu, ecs, hero]
  );

  const handleEquip = useCallback(
    (
      event:
        | KeyboardEvent
        | TouchEvent
        | React.MouseEvent<HTMLDivElement, MouseEvent>
    ) => {
      event.preventDefault();
      handleAction("equip");
    },
    [handleAction]
  );

  const handleGear = useCallback(
    (
      event:
        | KeyboardEvent
        | TouchEvent
        | React.MouseEvent<HTMLDivElement, MouseEvent>
    ) => {
      event.preventDefault();
      if (inMenu || !ecs || !hero || !isActionable(ecs, hero)) return;

      handleAction("gear");
    },
    [handleAction, inMenu, ecs, hero]
  );

  const handleStats = useCallback(
    (
      event:
        | KeyboardEvent
        | TouchEvent
        | React.MouseEvent<HTMLDivElement, MouseEvent>
    ) => {
      event.preventDefault();
      if (inMenu || !ecs || !hero || !isActionable(ecs, hero)) return;

      handleAction("stats");
    },
    [handleAction, inMenu, ecs, hero]
  );

  const handleChat = useCallback(
    (
      event:
        | KeyboardEvent
        | TouchEvent
        | React.MouseEvent<HTMLDivElement, MouseEvent>,
      command = false
    ) => {
      const hero = heroRef.current;
      event.preventDefault();
      if (
        (inMenu && !ecs?.metadata.network) ||
        !ecs ||
        !hero ||
        !isActionable(ecs, hero)
      )
        return;

      if (command) {
        // type slash character for convenience
        const keyMap = getIndexFromKey("/");
        handleAction("chat", keyMap?.content, keyMap?.offset, keyMap?.tab);
      } else {
        handleAction("chat");
      }
    },
    [handleAction, inMenu, ecs]
  );

  const handleType = useCallback(
    (
      event:
        | KeyboardEvent
        | TouchEvent
        | React.MouseEvent<HTMLDivElement, MouseEvent>,
      key: string
    ) => {
      const hero = heroRef.current;
      event.preventDefault();
      if (
        (inMenu &&
          !ecs?.metadata.network &&
          !(hero && !!getActivePopup(ecs!, hero)?.POPUP?.server?.adding)) ||
        !ecs ||
        !hero ||
        pausedRef.current ||
        !isActionable(ecs, hero)
      )
        return;

      if (backspaceKeys.includes(key)) {
        typeChat(ecs, hero);
        return;
      }

      const keyMap = getIndexFromKey(key);
      if (!keyMap) return;

      typeChat(
        ecs,
        hero,
        keyMap.tab * keyboardSize +
          keyMap.offset * keyboardColumns +
          keyMap.content
      );
    },
    [inMenu, ecs]
  );

  const handleMap = useCallback(
    (
      event:
        | KeyboardEvent
        | TouchEvent
        | React.MouseEvent<HTMLDivElement, MouseEvent>
    ) => {
      event.preventDefault();
      if (inMenu || !ecs || !hero || !isActionable(ecs, hero)) return;

      handleAction("map");
    },
    [handleAction, inMenu, ecs, hero]
  );

  const handleInspect = useCallback(
    (
      event:
        | KeyboardEvent
        | TouchEvent
        | React.MouseEvent<HTMLDivElement, MouseEvent>
    ) => {
      event.preventDefault();
      if (inMenu || !ecs || !hero || !isActionable(ecs, hero)) return;

      handleAction("inspect");
    },
    [handleAction, inMenu, ecs, hero]
  );

  const handleClose = useCallback(
    (
      event:
        | KeyboardEvent
        | TouchEvent
        | React.MouseEvent<HTMLDivElement, MouseEvent>
    ) => {
      event.preventDefault();

      handleAction("close");
    },
    [handleAction]
  );

  const handleTab = useCallback(
    (
      event:
        | KeyboardEvent
        | TouchEvent
        | React.MouseEvent<HTMLDivElement, MouseEvent>,
      back = false
    ) => {
      event.preventDefault();
      if (back) {
        handleAction("backtab");
        return;
      }
      const tab = (event.target as HTMLElement)?.dataset.tab;
      handleAction(
        "tab",
        undefined,
        undefined,
        tab ? parseInt(tab) : undefined
      );
    },
    [handleAction]
  );

  const handleLeft = useCallback(
    (
      event:
        | KeyboardEvent
        | TouchEvent
        | React.MouseEvent<HTMLDivElement, MouseEvent>
    ) => {
      event.preventDefault();

      if (
        ecs?.metadata.network &&
        (popupTab === "server" ||
          (heroRef.current?.PLAYER.naming &&
            popup &&
            !getTabSelections(ecs, popup).length))
      )
        ecs.metadata.leaveServer();
      else handleAction("left");
    },
    [handleAction, ecs, popupTab, popup]
  );

  const handleRight = useCallback(
    (
      event:
        | KeyboardEvent
        | TouchEvent
        | React.MouseEvent<HTMLDivElement, MouseEvent>
    ) => {
      event.preventDefault();

      const player = heroRef.current;
      const currentPopup = ecs && player && getActivePopup(ecs, player);
      if (
        ecs &&
        player &&
        currentPopup &&
        !ecs.metadata.network &&
        getTab(ecs, currentPopup) === "server"
      ) {
        submitChat(
          ecs,
          player,
          getTabSelections(ecs, currentPopup).map(getKeyFromIndex)
        );
        return;
      }

      // open links within user gesture for mobile browsers
      if (ecs && popup && getTab(ecs, popup) === "credits") {
        const credit = credits[getVerticalIndex(ecs, popup)];
        if (credit?.link) {
          play(ecs, undefined, "confirm");
          window.open(credit.link, "_blank");
        }
        return;
      }

      handleAction("right");
    },
    [handleAction, ecs, popup]
  );

  const handleContent = useCallback(
    (event: TouchEvent | React.MouseEvent<HTMLDivElement, MouseEvent>) => {
      event.preventDefault();

      const div = event.currentTarget as HTMLDivElement | undefined;
      if (!div || ("touches" in event && event.touches.length > 1)) return;

      const rect = div.getBoundingClientRect();

      let offsetX = 0;
      let offsetY = 0;

      if ("clientX" in event && typeof event.clientX === "number") {
        offsetX = event.clientX - rect.left;
      } else if ("touches" in event && event.touches.length > 0) {
        offsetX = event.touches[0].clientX - rect.left;
      }

      if ("clientY" in event && typeof event.clientY === "number") {
        offsetY = event.clientY - rect.top;
      } else if ("touches" in event && event.touches.length > 0) {
        offsetY = event.touches[0].clientY - rect.top;
      }

      if (
        offsetX < 0 ||
        offsetY < 0 ||
        offsetX >= rect.width ||
        offsetY >= rect.height
      )
        return;

      const totalWidth = rect.width;
      const columnWidth = totalWidth / (frameWidth - 2);
      const columnIndex = Math.min(
        frameWidth - 3,
        Math.floor(offsetX / columnWidth)
      );

      const totalHeight = rect.height;
      const rows = Number(div.dataset.rows) || frameHeight - 2;
      const rowHeight = totalHeight / rows;
      const rowIndex = Math.min(rows - 1, Math.floor(offsetY / rowHeight));

      handleAction("content", rowIndex, columnIndex);
    },
    [handleAction]
  );

  const handleMove = useCallback(
    (orientations: Orientation[]) => {
      const heroEntity = heroRef.current;
      if (ecs?.metadata.network) {
        ecs.metadata.network.move(orientations);
        return;
      }
      if (ecs && heroEntity && !isDead(ecs, heroEntity)) {
        setMovementOrientations(ecs, heroEntity, orientations);
      }
    },
    [ecs]
  );

  const updateMovement = useCallback(() => {
    // Releasing one input must not release another input that's still held.
    const keys = keyDirections.current;
    if (keys.length) return handleMove(keys);
    const scroll = pointer.current?.scrollDirection;
    if (scroll) return handleMove([scroll]);
    const hero = heroRef.current;
    const popup = ecs && hero && getActivePopup(ecs, hero);
    const touch = gesture.current;
    handleMove(
      !touch || touch.chat || (ecs && popup && isChatInput(ecs, popup))
        ? []
        : touch.directions ?? []
    );
  }, [ecs, handleMove]);

  const handleScroll = useCallback(
    (bar: Element, clientY: number) => {
      const rect = bar.getBoundingClientRect();
      const cellHeight = rect.height / Number(bar.getAttribute("data-rows"));
      // Keep the handle center inside its end caps.
      const percentage = clamp(
        (clientY - rect.top - 2 * cellHeight) / (rect.height - 4 * cellHeight),
        0,
        1
      );
      handleAction("scroll", percentage);
    },
    [handleAction]
  );

  const handleKey = useCallback(
    (event: KeyboardEvent) => {
      const hero = heroRef.current;
      const paused = pausedRef.current;
      const popup = ecs && hero && getActivePopup(ecs, hero);
      const popupTab = ecs && popup && getTab(ecs, popup);
      if (event.type === "keydown" && closeKeys.includes(event.key)) {
        if (!(popup && !paused) && !initial) {
          // handle pause and resume
          setPaused((prevPaused) => !prevPaused);
          return;
        }
      } else if (event.type === "keydown" && !document.body.style.cursor) {
        // hide cursor
        document.body.classList.add("no-cursor");
      }

      if (!paused) {
        ensureAudio();
      }

      // since macOS doesn't fire keyup when meta key is pressed, prevent it from moving.
      // still not working: arrow keydown -> meta keydown -> arrow keyup -> meta keyup
      // repeat text input, but keep actions single-shot
      if (
        event.type === "keydown" &&
        (event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          (event.repeat &&
            !(
              !!ecs &&
              (popupTab === "chat" ||
                (popupTab === "server" &&
                  !ecs?.metadata.network &&
                  !!popup?.POPUP?.server?.adding)) &&
              (getIndexFromKey(event.key) || backspaceKeys.includes(event.key))
            )))
      )
        return;

      if (
        !!ecs &&
        (popupTab === "chat" ||
          (popupTab === "server" &&
            !ecs?.metadata.network &&
            !!popup?.POPUP?.server?.adding)) &&
        !interactKeys.includes(event.key) &&
        !closeKeys.includes(event.key) &&
        event.type === "keydown"
      ) {
        if (tabKeys.includes(event.key)) {
          event.preventDefault();
          if (!paused && ecs && hero) completeChat(ecs, hero);
        } else if (historyKeys.includes(event.key)) {
          event.preventDefault();
          if (!paused && ecs && hero)
            navigateChat(ecs, hero, event.key === "ArrowUp" ? -1 : 1);
        } else {
          // allow typing in chat
          handleType(event, event.key);
        }
        return;
      } else if (spellKeys.includes(event.key) && event.type === "keydown") {
        handleSpell(event);
        return;
      } else if (skillKeys.includes(event.key) && event.type === "keydown") {
        handleSkill(event);
        return;
      } else if (mapKeys.includes(event.key) && event.type === "keydown") {
        handleMap(event);
        return;
      } else if (useKeys.includes(event.key) && event.type === "keydown") {
        handleUse(event);
        return;
      } else if (equipKeys.includes(event.key) && event.type === "keydown") {
        handleEquip(event);
        return;
      } else if (gearKeys.includes(event.key) && event.type === "keydown") {
        handleGear(event);
        return;
      } else if (statsKeys.includes(event.key) && event.type === "keydown") {
        handleStats(event);
        return;
      } else if (
        !!ecs &&
        (chatKeys.includes(event.key) ||
          commandKeys.includes(event.key) ||
          (!interactable &&
            !popup &&
            !hero?.[PLAYER].ghost &&
            interactKeys.includes(event.key))) &&
        event.type === "keydown"
      ) {
        // open chat when no interaction is selected
        handleChat(event, commandKeys.includes(event.key));
        return;
      } else if (
        backspaceKeys.includes(event.key) &&
        event.type === "keydown"
      ) {
        if (ecs && popup) {
          handleLeft(event);
        }
        return;
      } else if (interactKeys.includes(event.key) && event.type === "keydown") {
        if (popup) {
          handleRight(event);
        } else {
          handleInteract(event);
        }
        return;
      } else if (inspectKeys.includes(event.key) && event.type === "keydown") {
        handleInspect(event);
        return;
      } else if (hotKeys.includes(event.key) && event.type === "keydown") {
        handleUse(event, parseInt(event.key));
        return;
      } else if (tabKeys.includes(event.key) && event.type === "keydown") {
        if (popup) {
          if (popup[IDENTIFIABLE]?.name === "use") {
            handleClose(event);
          } else {
            handleTab(event, event.shiftKey);
          }
        } else {
          handleUse(event);
        }
        return;
      } else if (closeKeys.includes(event.key) && event.type === "keydown") {
        if (ecs && popup) {
          const useLeftButton = popupTab === "chat"
            ? getTabSelections(ecs, popup).length > 0
            : hasPopupBackButton(ecs, popup);
          if (useLeftButton) handleLeft(event);
          else handleClose(event);
        }
        return;
      }

      const orientation = keyToOrientation[event.key];

      if (!orientation) return;

      const current = keyDirections.current;
      const held = current.includes(orientation);
      if (ecs?.metadata.network && popupTab === "map" &&
          (orientation === "up" || orientation === "down")) {
        event.preventDefault();
        // A quick zoom is one UI action, not a held direction lease.
        if (event.type === "keydown" && !held) {
          handleAction(orientation);
          return;
        }
      }
      if (event.type === "keydown" && !held)
        keyDirections.current = [orientation, ...current];
      else if (event.type === "keyup" && held)
        keyDirections.current = current.filter((value) => value !== orientation);
      else return;
      updateMovement();
    },
    [
      ecs,
      initial,
      interactable,
      setPaused,
      updateMovement,
      handleAction,
      handleSpell,
      handleSkill,
      handleInteract,
      handleInspect,
      handleTab,
      handleUse,
      handleEquip,
      handleStats,
      handleGear,
      handleMap,
      handleChat,
      handleType,
      handleLeft,
      handleRight,
      handleClose,
    ]
  );

  const handleMouseMove = useCallback((event: MouseEvent) => {
    if (document.body.classList.contains("no-cursor")) {
      document.body.classList.remove("no-cursor");
    }
  }, []);

  const releaseTouch = useCallback(
    (cancel = false) => {
      if (pointer.current) {
        pointer.current.scrollbar = undefined;
        pointer.current.scrollDirection = undefined;
      }
      if (!cancel) gesture.current = undefined;
      else if (gesture.current) gesture.current.directions = undefined;
      setJoystickOrientations([]);
      updateMovement();
    },
    [updateMovement]
  );

  const releaseControls = useCallback(() => {
    keyDirections.current = [];
    releaseTouch();
  }, [releaseTouch]);

  // A layout change stops movement, but doesn't lift the finger. Keep its
  // origin for click suppression and wait for lift before accepting a new drag.
  useLayoutEffect(() => {
    keyDirections.current = [];
    releaseTouch(true);
  }, [
    popup,
    popupTab,
    popupTextInput,
    popupSequence?.args.scrollMax,
    releaseTouch,
  ]);

  const handleTouchMove = useCallback(
    (event: TouchEvent) => {
      const hero = heroRef.current;
      const paused = pausedRef.current;
      const popup = ecs && hero && getActivePopup(ecs, hero);
      const chatInput = !!(ecs && popup && isChatInput(ecs, popup));
      if (event.type === "touchend" || event.type === "touchcancel") {
        releaseTouch();
        return;
      }
      if (!paused) ensureAudio();
      if (event.touches.length !== 1) {
        releaseTouch();
        return;
      }

      const touch = event.touches[0];
      const target = touch.target as HTMLElement;
      if (target.closest(".PopupScroll")) {
        if (event.type === "touchstart" && pointer.current?.scrollDirection)
          updateMovement();
        return;
      }
      if (event.type === "touchstart") {
        releaseTouch();
        // Confirm the row shown when the player taps the button.
        if (popup && hero?.[MOVABLE] && target.closest(".PopupRight")) {
          hero[MOVABLE].pendingOrientation = undefined;
        }
      }

      const onKeyboard = [...event.changedTouches].some((touch) =>
        (touch.target as HTMLElement).closest("#keyboard")
      );
      if (onKeyboard && !chatInput) return;

      const [x, y] = [touch.clientX, touch.clientY];
      const drag = (gesture.current ??= {
        origin: [x, y],
        directions: [],
        chat: chatInput,
      });
      const [originX, originY] = drag.origin;
      const deltaX = x - originX;
      const deltaY = y - originY;

      // Center stops steering without moving the origin or undoing click suppression.
      const nextOrientations =
        Math.hypot(deltaX, deltaY) <= swipeThreshold
          ? []
          : degreesToOrientations(pointToDegree({ x: deltaX, y: deltaY }));
      if (pointer.current && nextOrientations.length)
        pointer.current.consumed = true;

      const previous = drag.directions;
      if (!previous) return;
      if (drag.chat !== chatInput) {
        releaseTouch(true);
        return;
      }

      // A centered text swipe doesn't re-arm one-shot history or completion.
      if (drag.chat && nextOrientations.length === 0) return;
      if (
        previous.length === nextOrientations.length &&
        nextOrientations.every((orientation, index) => orientation === previous[index])
      )
        return;
      drag.directions = nextOrientations;

      if (chatInput && ecs) {
        // History and completion act once per directional press.
        const primary = nextOrientations[0];
        if (paused || !hero || primary === previous[0]) return;
        if (primary === "right") completeChat(ecs, hero);
        else if (primary === "up" || primary === "down")
          navigateChat(ecs, hero, primary === "up" ? -1 : 1);
      } else {
        setJoystickOrientations(nextOrientations);
        updateMovement();
      }
    },
    [updateMovement, releaseTouch, ecs]
  );

  const handleDeactivate = useCallback(
    (event?: Event) => {
      releaseControls();
      pointer.current = undefined;
      if (pauseOnBlur || event?.type !== "blur") setPaused(true, true);
    },
    [releaseControls, setPaused, pauseOnBlur]
  );

  const handleVisibility = useCallback(() => {
    if (document.hidden) handleDeactivate();
  }, [handleDeactivate]);

  useEffect(() => {
    const paste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest?.("input, textarea, [contenteditable=true]")) return;
      const player = heroRef.current;
      const current = ecs && player && getActivePopup(ecs, player);
      if (
        !ecs ||
        !player ||
        !current ||
        pausedRef.current ||
        !isChatInput(ecs, current)
      )
        return;
      const text = event.clipboardData?.getData("text/plain");
      if (!text) return;
      event.preventDefault();
      const indices = [...text.replace(/\r?\n/g, " ")].flatMap((key) => {
        const index = getIndexFromKey(key);
        return index
          ? [
              index.tab * keyboardSize +
                index.offset * keyboardColumns +
                index.content,
            ]
          : [];
      });
      typeChat(ecs, player, indices);
    };
    document.addEventListener("paste", paste);
    return () => document.removeEventListener("paste", paste);
  }, [ecs]);

  // Keep lifecycle listeners stable and register before preview focus policies.
  useLayoutEffect(() => {
    window.addEventListener("blur", handleDeactivate);
    window.addEventListener("pagehide", handleDeactivate);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("blur", handleDeactivate);
      window.removeEventListener("pagehide", handleDeactivate);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [handleDeactivate, handleVisibility]);

  useEffect(() => {
    const handlePointer = (event: PointerEvent) => {
      if (event.type === "pointerdown") {
        if (!event.isPrimary || event.button !== 0) return;
        const scrollbar =
          (event.target as Element).closest(".PopupScroll") ?? undefined;
        let scrollDirection: "up" | "down" | undefined;
        if (scrollbar) {
          releaseTouch();
          const rect = scrollbar.getBoundingClientRect();
          const cellHeight =
            rect.height / Number(scrollbar.getAttribute("data-rows"));
          if (event.clientY < rect.top + cellHeight) scrollDirection = "up";
          else if (event.clientY >= rect.top + rect.height - cellHeight)
            scrollDirection = "down";
        }
        pointer.current = {
          id: event.pointerId,
          consumed: !!scrollbar,
          scrollbar,
          scrollDirection,
        };
        if (scrollDirection && event.pointerType !== "touch")
          updateMovement();
        scrollbar?.setPointerCapture(event.pointerId);
      } else if (event.type === "pointermove") {
        if (pointer.current?.id !== event.pointerId) return;
      } else {
        // Keep click consumption until click; release only the drag target.
        if (pointer.current && pointer.current.id === event.pointerId) {
          if (pointer.current.scrollDirection) releaseTouch();
          if (event.type === "pointercancel") pointer.current = undefined;
          else pointer.current.scrollbar = undefined;
        }
        // A touch target can disappear before its touchend reaches the window.
        if (event.pointerType === "touch") releaseTouch();
        return;
      }
      const scrollbar = pointer.current?.scrollbar;
      if (scrollbar?.isConnected && !pointer.current?.scrollDirection)
        handleScroll(scrollbar, event.clientY);
    };
    const handleClick = (event: MouseEvent) => {
      const activePointer = pointer.current;
      if (
        !activePointer ||
        !("pointerId" in event) ||
        event.pointerId !== activePointer.id
      )
        return;
      pointer.current = undefined;
      if (activePointer.consumed) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("click", handleClick, true);
    const pointerEvents = [
      "pointerdown",
      "pointermove",
      "pointerup",
      "pointercancel",
    ] as const;
    for (const type of pointerEvents)
      window.addEventListener(type, handlePointer, {
        capture: true,
        passive: true,
      });
    window.addEventListener("keydown", handleKey);
    window.addEventListener("keyup", handleKey);

    window.addEventListener("touchstart", handleTouchMove, { passive: true });
    window.addEventListener("touchmove", handleTouchMove, { passive: true });
    window.addEventListener("touchend", handleTouchMove, { passive: true });
    window.addEventListener("touchcancel", handleTouchMove, { passive: true });

    window.addEventListener("mousemove", handleMouseMove);

    return () => {
      window.removeEventListener("click", handleClick, true);
      for (const type of pointerEvents)
        window.removeEventListener(type, handlePointer, true);
      window.removeEventListener("keydown", handleKey);
      window.removeEventListener("keyup", handleKey);

      window.removeEventListener("touchstart", handleTouchMove);
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("touchend", handleTouchMove);
      window.removeEventListener("touchcancel", handleTouchMove);

      window.removeEventListener("mousemove", handleMouseMove);
    };
  }, [
    handleKey,
    handleMouseMove,
    handleTouchMove,
    handleScroll,
    updateMovement,
    releaseTouch,
  ]);

  const emptySpell = createButton(
    isTouch ? "SPELL" : "SPACE",
    buttonWidth,
    true,
    false,
    false,
    "white"
  );
  const spellHighlighted = highlight === 0 || highlight === 1;
  const spellButton =
    spellAction &&
    createButton(
      spellAction.name,
      buttonWidth,
      spellAction.disabled,
      false,
      spellHighlighted,
      spellAction.palette
    );
  const rightButton = spellButton || emptySpell;
  const emptySkill = createButton(
    isTouch ? "SKILL" : "SHIFT",
    buttonWidth,
    true,
    false,
    false,
    "white"
  );
  const skillHighlighted = highlight === 4 || highlight === 5;
  const skillButton =
    skillOrToolAction &&
    createButton(
      skillOrToolAction.name,
      buttonWidth,
      !skill && skillOrToolAction.disabled,
      !!skill,
      !skill && skillHighlighted,
      skillOrToolAction.palette
    );
  const leftButton = skillButton || emptySkill;

  const emptyActivation = repeat(none, 6);
  const spellActivation =
    spell?.activation || spellAction?.activation || emptyActivation;
  const skillActivation =
    skill?.activation || skillOrToolAction?.activation || emptyActivation;

  const equipmentRows = getEquipmentRows(ecs, hero, flipped);

  return (
    <footer
      className={flipped ? "ControlsFlipped" : "Controls"}
      style={
        popupSequence &&
        ({
          "--popup-height": popupSequence.args.windowHeight,
          "--popup-offset":
            ((frameHeight - popupSequence.args.windowHeight) % 2) * -0.5,
        } as React.CSSProperties)
      }
    >
      <Joystick
        orientations={joystickOrientations}
        origin={gesture.current?.origin}
      />
      <Cursor />
      <Row
        cells={[
          ...repeat(none, dimensions.padding + dimensions.visibleColumns),
        ]}
      />
      <Row
        className="ControlsEdge"
        cells={repeat(bottomEdge, dimensions.renderedColumns)}
      />
      {Array.from({ length: dimensions.hudRows - 4 }).map((_, index) => (
        <Row key={index} />
      ))}
      {hidden ? (
        <>
          <Row />
          <Row />
          <Row />
        </>
      ) : (
        <>
          <Row
            className="ActionButtons"
            cells={
              compact
                ? skillOrToolAction && spellAction
                  ? [
                      ...leftButton.slice(0, -1),
                      getButtonSeparator(
                        skillOrToolAction.palette,
                        skillOrToolAction.disabled,
                        skillHighlighted,
                        !!skill,
                        spellAction.palette,
                        spellAction.disabled,
                        spellHighlighted,
                        !!spell
                      ),
                      ...rightButton.slice(1),
                    ]
                  : skillOrToolAction
                  ? leftButton
                  : spellAction
                  ? rightButton
                  : []
                : flipped
                ? [
                    ...equipmentRows[0],
                    ...rightButton.slice(0, -1),
                    getButtonSeparator(
                      spellAction?.palette || "white",
                      !spellAction || spellAction.disabled,
                      spellHighlighted,
                      !!spell,
                      skillOrToolAction?.palette || "white",
                      !skillOrToolAction || skillOrToolAction.disabled,
                      skillHighlighted,
                      !!skill
                    ),
                    ...leftButton.slice(1),
                  ]
                : [
                    ...leftButton.slice(0, -1),
                    getButtonSeparator(
                      skillOrToolAction?.palette || "white",
                      !skillOrToolAction || skillOrToolAction.disabled,
                      skillHighlighted,
                      !!skill,
                      spellAction?.palette || "white",
                      !spellAction || spellAction.disabled,
                      spellHighlighted,
                      !!spell
                    ),
                    ...rightButton.slice(1),
                    ...equipmentRows[0],
                  ]
            }
          />
          <Row
            className="ActionActivation"
            cells={
              compact
                ? skillOrToolAction && spellAction
                  ? [...skillActivation, none, ...spellActivation]
                  : skillOrToolAction
                  ? skillActivation
                  : spellAction
                  ? spellActivation
                  : []
                : flipped
                ? [
                    ...equipmentRows[1],
                    ...spellActivation,
                    none,
                    ...skillActivation,
                  ]
                : [
                    ...skillActivation,
                    none,
                    ...spellActivation,
                    ...equipmentRows[1],
                  ]
            }
          />
          {!compact && ecs && hero && !inMenu && (
            <Row
              className="QuickBar"
              cells={getQuickBar(ecs, hero, paused, blink)}
              onClick={(event) => {
                const first = event.currentTarget.firstElementChild!;
                const { left, width } = first.getBoundingClientRect();
                const key = getQuickKey(ecs, event.clientX, left, width);
                if (key !== undefined) handleUse(event, key);
              }}
            />
          )}
        </>
      )}
      <div className="Skill" id="skill" onClick={handleSkill} />
      <div className="Spell" id="spell" onClick={handleSpell} />
      {/* Keep the touch target attached when moving away hides its prompt. */}
      <div
        className="Interact"
        id="interact"
        hidden={!interactable}
        onClick={handleInteract}
        style={
          interactable
            ? ({
                "--interact-x":
                  signedDistance(position.x, interactable.position.x, size) -
                  fraction.x,
                "--interact-y":
                  signedDistance(position.y, interactable.position.y, size) -
                  fraction.y,
                "--interact-width": interactable.size.x,
                "--interact-height": interactable.size.y,
              } as React.CSSProperties)
            : undefined
        }
      />
      {Array.from({ length: popupTabs }).map((_, index) => (
        <div
          key={index}
          className="PopupTab"
          id={`tab-${index}`}
          onClick={handleTab}
          data-tab={index}
          style={{ "--popup-tab": index } as React.CSSProperties}
        />
      ))}
      {popup && (
        <>
          <div className="PopupClose" id="close" onClick={handleClose} />
          <div className="PopupLeft" id="left" onClick={handleLeft} />
          <div className="PopupRight" id="right" onClick={handleRight} />
          {!!popupSequence?.args.scrollMax && (
            <div
              className="PopupScroll"
              id="scroll"
              data-rows={(popupSequence.args.windowHeight || frameHeight) - 2}
            />
          )}
          <div
            className="PopupContent"
            id="content"
            data-rows={(popupSequence?.args.windowHeight || frameHeight) - 2}
            onClick={handleContent}
          />
          {(popupTab === "chat" ||
            (popupTab === "server" &&
              !ecs?.metadata.network &&
              !!popup?.POPUP?.server?.adding)) && <Keyboard />}
        </>
      )}
      {children}
    </footer>
  );
}
