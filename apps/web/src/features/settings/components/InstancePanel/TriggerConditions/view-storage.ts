import { z } from "zod/v4";

import { TriggerViews, type TriggerView } from "../../../types";

export const TRIGGER_VIEW_STORAGE_KEY = "mergebrief.triggerConditionsView";

const storedViewSchema = z.enum(TriggerViews);
const viewListeners = new Set<() => void>();

/** The view this browser last chose; absent when it never chose one or storage is denied, where the address alone carries the choice. */
export function readStoredTriggerView(): TriggerView | undefined {
  try {
    const raw = window.localStorage.getItem(TRIGGER_VIEW_STORAGE_KEY);
    if (raw === null) {
      return undefined;
    }

    const parsed = storedViewSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/** The server cannot read the browser's choice, so it draws the default; the stored view arrives after hydration. */
export function readServerTriggerView(): undefined {
  return undefined;
}

export function writeStoredTriggerView(view: TriggerView): void {
  try {
    window.localStorage.setItem(TRIGGER_VIEW_STORAGE_KEY, JSON.stringify(view));
  } catch {
    // Storage denied (private mode, quota): the address carries the choice.
  }
  for (const listener of viewListeners) {
    listener();
  }
}

/** Wakes on a write in this page and on a write from another tab. */
export function subscribeStoredTriggerView(listener: () => void): () => void {
  viewListeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    viewListeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}
