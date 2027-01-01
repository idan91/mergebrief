import { z } from "zod/v4";
import type { Result } from "types/utils";

import { parseWithSchema } from "@web/utils/parse-with-schema";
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

function parseSavedEntries(
  raw: string,
): Result<Record<string, unknown>, string> {
  try {
    return parseWithSchema(savedEntriesSchema, JSON.parse(raw));
  } catch {
    return { ok: false, error: "the stored scroll offsets are not JSON" };
  }
}

function readSavedEntries(): Record<string, unknown> | undefined {
  try {
    const raw = window.sessionStorage.getItem(ROUTER_SCROLL_STORAGE_KEY);
    if (raw === null) {
      return undefined;
    }
    const entries = parseSavedEntries(raw);
    return entries.ok ? entries.value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The offset the router saved for the history entry the page is on. Absent on
 * a fresh navigation, whose entry is new, and where nothing usable is stored.
 */
export function readSavedScrollOffset(): HistoryEntryScrollOffset | undefined {
  const historyEntry = parseWithSchema(
    historyEntrySchema,
    window.history.state,
  );
  if (!historyEntry.ok) {
    return undefined;
  }
  const entries = readSavedEntries();
  const saved = parseWithSchema(
    savedEntrySchema,
    entries?.[historyEntry.value[HISTORY_KEY]],
  );
  return saved.ok ? saved.value.window : undefined;
}
