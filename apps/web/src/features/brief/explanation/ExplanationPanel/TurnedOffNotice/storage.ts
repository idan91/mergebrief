import { z } from "zod/v4";

// The dismissal lives for the browser session only: sessionStorage forgets it
// with the tab, so the line comes back in the next one.
export const DISMISSED_STORAGE_KEY = "mergebrief.explanationsOffDismissed";

const dismissedSchema = z.literal(true);
const listeners = new Set<() => void>();
/** Carries the dismissal for this page when storage is denied. */
let dismissedInMemory = false;

function readStored(): boolean {
  try {
    const raw = window.sessionStorage.getItem(DISMISSED_STORAGE_KEY);
    return raw !== null && dismissedSchema.safeParse(JSON.parse(raw)).success;
  } catch {
    return false;
  }
}

export function readDismissed(): boolean {
  return dismissedInMemory || readStored();
}

/** The server cannot read the dismissal, so it leaves the line out and the browser adds it. */
export function readServerDismissed(): boolean {
  return true;
}

export function writeDismissed(): void {
  try {
    window.sessionStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(true));
  } catch {
    dismissedInMemory = true;
  }
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeDismissed(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
