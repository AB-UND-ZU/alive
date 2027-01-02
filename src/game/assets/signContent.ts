import type { Dialog } from "../../engine/components/popup";
import type { Sprite } from "../../engine/components/sprite";

const authoredContent = new WeakSet<object>();

export const isAuthoredSignContent = (value: object) => authoredContent.has(value);

const freezeAuthoredContent = (roots: object[]) => {
  const seen = new WeakSet<object>();
  const freeze = (value: unknown) => {
    if (!value || typeof value !== "object" || authoredContent.has(value) || seen.has(value)) return;
    seen.add(value);
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
    authoredContent.add(value);
  };
  roots.forEach(freeze);
};

// Dedicated built-in help/update data has no references to live world state.
export const signKeys = new WeakMap<object, "updates_sign" | "help_sign">();

export const freezeSignContent = (key: "updates_sign" | "help_sign", dialogs: Dialog[]) => {
  signKeys.set(dialogs, key);
  freezeAuthoredContent([dialogs]);
  return dialogs;
};

// Menu and portal artwork contains only authored sprites and layers. Keep
// the rows and all popup state mutable, including replacement artwork.
export const freezeSignGlyphs = (rows: Sprite[][]) => {
  for (const row of rows) freezeAuthoredContent(row);
};
