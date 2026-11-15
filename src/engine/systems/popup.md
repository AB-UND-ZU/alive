# Popup

Processes the active dialog using the hero's action reference, selection stack and tab state.

| Input                    | Result                                                      |
| ------------------------ | ----------------------------------------------------------- |
| Vertical direction       | Change the current row                                      |
| Confirm / back           | Enter a selection or return from it                         |
| Tab direction            | Change tabs while preserving per-tab selections             |
| Transaction confirmation | Check stock, funds or other requirements before applying it |

The internal instant-dialog entity (`use`) is excluded from nearby world interactions. Its saved position must not hide a sign or reopen its shortcut tabs as a normal popup.

Create dialogs with `createPopup`: it initializes selection arrays and a priority-90 camera viewpoint. The viewpoint is registered immediately so closing before the next world update is safe. Replacing an existing popup removes its old viewpoint and discovery sequence. `closePopup` and `removePopup` handle the matching cleanup. [Popup data](../components/popup.md) describes the state shape.

[Trigger](trigger.md) queues input before this system. The generation and `lastInteraction` checks prevent the same action from also moving the hero. [Interact](interact.md) maintains the active contextual target later in the update.

Chat edits use `typeChat(world, hero, keyIndex)` immediately in single player, without sharing the pending movement/action slot. Hosted client edits become bounded text intents applied by the server, with a 128-character input limit. Omit the index to delete a character.

`submitChat(world, hero, line)` sends text, records history and executes slash commands through the same path as chat confirmation. It returns the command response, if any, and closes an open chat. Sequences can import it to make the player speak without opening a dialog. Keyboard selections may also be passed as an array to preserve layered special characters. Ordinary players can chat; commands require single-player test mode or server admin permission.

An omitted or empty line clears the speech bubble without adding history.

The local Servers dialog starts with saved addresses and a final (Add server) row. Add enters URL and then Name when no reconnect credential exists; Enter resumes a saved address. Erase removes its bookmark and reconnect credentials, leaving its server character orphaned. URL and Name clear nonempty input or return from an empty input. `hasPopupBackButton` reads current text so an immediate Escape after clearing does not use a stale rendered button.

`completeChat(world, hero)` appends the current command suggestion to the chat buffer. Desktop Tab and a right swipe use this function. Suggestions are display-only until accepted; history still contains only submitted text.

`navigateChat(world, hero, direction)` cycles suggestions for a draft. From an empty line it reads localStorage and browses submitted history. Browsing continues until the empty entry is reached or the line is edited. Text edits reset the suggestion selection.

Removing an active completed quest may close and remove it in the same operation. Cleanup checks whether that nested close already removed the popup before disposing its viewpoint.

Held navigation is consumed once per player reference tick. Redrawing hero stats within that tick cannot repeat the initial Up or Down step.

`getPopupLength` supplies the same row bounds to input handling and display. `updatePopupSelection` runs before reading display data when the [popup view inputs](../../game/assets/popupView.md) change, so a purchase, sale, consumption or tab change cannot leave the cursor outside the current list. Idle frames do not repeat that validation. If a quest loses its gathered requirements while choosing a reward, the dialog returns to its requirements instead of displaying an empty choice screen.

Forge choices are inventory indexes. `removeFromInventory` calls `updateInventorySelections` before splicing the inventory: later choices move with their items, and removing a chosen item cancels that choice and subsequent steps. Insufficient forging ingredients return the dialog to ingredient selection. Yielding marks the completed stage before consuming its inputs, and checks the current deal again.

The [Restorable component](../components/restorable.md) stores the confirmed save ID and the last displayed save summaries. `createPopup` attaches it to load dialogs; the startup upgrade attaches it to older saved dialogs. Shared popup and sequence types contain no save-specific state. Save deletion uses the confirmed ID. A reordered list cannot change the deletion target; a missing target cancels confirmation. The load dialog also redraws when the save summary list is replaced.

Scrollbar input queues a `scroll` action with its percentage in `contentTriggered`. The next player tick maps it to the renderer's `scrollMax`, so selected lists and plain text use the same bounds as the drawn handle. New drag positions replace the queued percentage before processing.

A `dialog` tab lists `POPUP.dialogs`. Each entry supplies a title, optional right-aligned description and text content as stacked sprites. Only the active row shows its description; the list has no separate description panel. VIEW pushes the selected row onto the existing selection stack and starts reading at row zero. The shared scrollbar handles the text; BACK restores the selected list row. Closing and reopening returns to the list. Empty lists cannot be opened. Call `rerenderEntity` after replacing or editing dialog data; the cached view does not serialize its static text on every frame.

Escape clears a nonempty chat prompt first and closes an empty chat. `clearChat(world, popup)` also resets command suggestions and the history selection.
Hosted readers get private popup entities. Getter-backed shared fields delegate stock, recipes and quest data to the source; UI state and forging progress remain per-reader. Source revisions reset stale selections when a quest is replaced. Views borrow brewing inventories without owning their items, and cleanup never deletes source inventory.
