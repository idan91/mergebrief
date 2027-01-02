import { createIsomorphicFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { z } from "zod/v4";

import {
  clearPreferenceCookie,
  readCookieValue,
  writePreferenceCookie,
} from "@web/utils/preference-cookie";

/** The cookie the width lives in: the server renders the card column with it. */
export const STORY_CARD_TRACK_COOKIE = "mergebrief.storyCardTrack";

// Bounds live in the CSS clamp; storage only refuses shapes that are not a
// pixel count at all.
const storyCardTrackSchema = z.coerce.number().int().positive();

export function parseStoryCardTrack(
  raw: string | undefined,
): number | undefined {
  if (raw === undefined || raw.trim() === "") {
    return undefined;
  }
  const parsed = storyCardTrackSchema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

/**
 * The stored width on whichever side renders: the request's cookie on the
 * server, the document's in the browser, so both first renders agree.
 */
export const readStoryCardTrack = createIsomorphicFn()
  .server((): number | undefined =>
    parseStoryCardTrack(getCookie(STORY_CARD_TRACK_COOKIE)),
  )
  .client((): number | undefined =>
    parseStoryCardTrack(
      readCookieValue(document.cookie, STORY_CARD_TRACK_COOKIE),
    ),
  );

export function writeStoryCardTrack(px: number): void {
  writePreferenceCookie(STORY_CARD_TRACK_COOKIE, String(px));
}

export function clearStoryCardTrack(): void {
  clearPreferenceCookie(STORY_CARD_TRACK_COOKIE);
}
