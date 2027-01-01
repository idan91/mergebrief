import { z } from "zod/v4";

import { HISTORY_KEY } from "@web/utils/review-return";

/**
 * Where TanStack's scroll restoration keeps every history entry's offsets
 * across a reload. The key and the shape are the router's own: its script in
 * the server's HTML restores from them before hydration.
 */
export const ROUTER_SCROLL_STORAGE_KEY = "tsr-scroll-restoration-v1_3";

const historyEntrySchema = z.object({ [HISTORY_KEY]: z.string() });

const savedEntriesSchema = z.record(z.string(), z.unknown());

const savedEntrySchema = z.object({
  window: z.object({ scrollX: z.number(), scrollY: z.number() }),
});

/** Where the page stood when the reader last left this history entry. */
export interface HistoryEntryScrollOffset {
  scrollX: number;
  scrollY: number;
}

function parseSavedEntries(raw: string): Record<string, unknown> | undefined {
  try {
    const entries = savedEntriesSchema.safeParse(JSON.parse(raw));
    return entries.success ? entries.data : undefined;
  } catch {
    return undefined;
  }
}

function readSavedEntries(): Record<string, unknown> | undefined {
  try {
    const raw = window.sessionStorage.getItem(ROUTER_SCROLL_STORAGE_KEY);
    return raw === null ? undefined : parseSavedEntries(raw);
  } catch {
    return undefined;
  }
}

/**
 * The offset the router saved for the history entry the page is on. Absent on
 * a fresh navigation, whose entry is new, and where nothing usable is stored.
 */
export function readSavedScrollOffset(): HistoryEntryScrollOffset | undefined {
  const historyEntry = historyEntrySchema.safeParse(window.history.state);
  if (!historyEntry.success) {
    return undefined;
  }
  const entries = readSavedEntries();
  const saved = savedEntrySchema.safeParse(
    entries?.[historyEntry.data[HISTORY_KEY]],
  );
  return saved.success ? saved.data.window : undefined;
}
