import { useState } from "react";

interface KeyedStore<Store> {
  key: string;
  store: Store;
}

/**
 * One store per key, held in state: the render that first sees a new key
 * builds a fresh store, and every later render of that key gets the same
 * one. State rather than a ref, so a render React discards leaves the
 * committed key's store in place. `create` hears whether this is the mount.
 */
export function useKeyedStore<Store>(
  key: string,
  create: (mounting: boolean) => Store,
): Store {
  const [held, setHeld] = useState<KeyedStore<Store>>(() => ({
    key,
    store: create(true),
  }));
  if (held.key === key) {
    return held.store;
  }

  const next = { key, store: create(false) };
  setHeld(next);
  return next.store;
}
