# Controls

Turns keyboard, pointer and touch input into hero movement and contextual actions. It reads the current world, hero, equipment and open popup; the same keys can therefore move, select a dialog option or use an equipped action.

World-aligned hit areas use `--controls-center-y`, with the normal window midpoint as the default. Feature previews supply their terminal center when their top HUD is trimmed. Popup content spans whole cells; clicks use its measured rectangle so fractional sizes do not drift into adjacent rows or columns. Clicks outside that rectangle are ignored. One scrollbar area exists only when the popup renderer shows a scrollbar. It spans that column without covering content, tabs or footer buttons.

| Prop | Use |
| --- | --- |
| `compact` | Show the smaller action row used by feature previews |
| `children` | Add content beside the action controls |

The game document and its `.App` play surface disable native panning and zooming with `touch-action: none`, including the top HUD and the canvas. All touch listeners are passive, so steering does not ask the browser to defer native gestures while JavaScript decides whether to cancel them.

Steering remembers the touch origin and the current native pointer ID. Returning to the center clears touch steering without lifting the finger or moving the origin. Held keyboard directions take precedence and are not cleared by touch; releasing the keys returns control to the active gesture. Steering or holding a scrollbar consumes that pointer. Its matching native click is prevented once and the pointer record is cleared; a new primary pointerdown also replaces the record. Other pointer IDs and keyboard clicks pass through, including when their start events are missing. Click correlation uses pointer-backed click events, supported by Safari 18.2 and later (https://webkit.org/blog/16301/webkit-features-in-safari-18-2/). Returning to the drag origin does not undo consumption. If a touchstart is missing, the first move establishes a new origin.

Scrollbar presses capture the pointer and consume its click immediately. The first and last character cells hold Up or Down through the existing movement input, using its immediate first step and normal dialog repeat interval. Release or cancellation ends the hold. A press on the middle track keeps proportional dragging, including outside the column, without steering or clicking content. The cursor height maps to a percentage between the handle centers at the top and bottom of its travel. Each event updates the single pending scroll slot; the next player tick reads the latest percentage. Other actions can replace a pending scroll, so Escape can close a dialog before that tick. Releasing the track leaves that last position queued. The renderer supplies the maximum row for both lists and plain text, including the sprite editor. Closing or replacing a popup stops held movement. A fresh dialog direction press wakes one immediate step; holding it then uses the normal dialog repeat interval. The interaction hit area stays mounted while hidden so moving away from its prompt does not detach the touch target.

Window blur, pagehide and a hidden document pause the game and clear held movement, the joystick and the touch origin. Returning to the page leaves it paused until the player resumes.

Backspace activates the left dialog action. Escape follows a rendered ←BACK button, or PLACE while positioning a sprite layer; otherwise it closes the popup. The popup sequence records whether that arrow is present, so all dialogs use their displayed action.

`Action` describes a rendered action: its name, activation sprites, disabled state and button palette. Game rules remain in engine systems.

In test-mode chat, Tab accepts the suggested command word. A right swipe does the same on the dialog or keyboard; continuing the same drag does not accept another word. Keyboard taps retain native click handling, while a swipe cancels the click.
Each drag keeps its input mode until release. Changing the popup or its scrollbar stops movement and waits for a new touch. A text swipe never turns into movement when Back returns to the server list under the same finger.

Up and Down select a suggested word while typing. Starting from an empty line, they browse persisted chat history instead.
The highlight interval is released on unmount. Controls retains its existing interval while actions change; cleanup does not reset the visible highlight phase on each render.
Compact controls keep spell activation under its spell button, and align both activation groups when both actions exist. The last row of the full controls shows quick slots 1 through 9, then 0. Silver dividers are half height unless a number is visible on either side. Red dots flank depleted items. Equipped slots have colored half-blocks with a black notch pointing toward the item. The silver divider sits on top. A filled door glyph leaves the ninth column clear for unshaded notched markers. Number backgrounds fill the full width. The terminal uses the left item’s color when two equipped slots share a divider. Use shows empty slots in dotted grey. In Edit, yellow markers flank assigned sprites and empty slots show black numbers on white. The slot being assigned turns lime. Pause shows all ten grey numbers. Quick bar numbers are underlined in black. Each cell between two slots shares their background colors behind the divider.
<!-- source-types -->

## Action

```ts src/components/Controls/index.tsx
type Action = {
  name: string;
  activation: Sprite[];
  disabled: boolean;
  palette: Palette;
};
```
