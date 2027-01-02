// The write barrier is independent of redraws. Untracked objects (including
// network replicas) take no part in a save. Never retain a world via an asset.
type Observer = (value: object) => void;
type Owner = WeakRef<Observer>;
const owners = new WeakMap<object, Owner | Owner[]>();
const capturing = new Set<Observer>();

export function observeWrites(value: object, owner: WeakRef<Observer>) {
  const existing = owners.get(value);
  if (existing === owner) return false;
  if (!existing) owners.set(value, owner);
  else if (!Array.isArray(existing)) {
    owners.set(value, existing.deref() ? [existing, owner] : owner);
  } else {
    if (existing.includes(owner)) return false;
    owners.set(value, [...existing.filter(entry => entry.deref()), owner]);
  }
  return true;
}

export function beforeCopy(remember: Observer) {
  capturing.add(remember);
  return () => capturing.delete(remember);
}

export function writing<T>(value: T): T {
  if (value && typeof value === "object") {
    const listeners = owners.get(value);
    if (Array.isArray(listeners)) {
      for (const listener of listeners) listener.deref()?.(value);
    } else listeners?.deref()?.(value);
    for (const remember of capturing) remember(value);
  }
  return value;
}
