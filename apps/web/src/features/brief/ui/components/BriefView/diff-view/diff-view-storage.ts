import { createIsomorphicFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { z } from "zod/v4";

import { DiffViews, type DiffView } from "@web/components/DiffRows/types";
import {
  readCookieValue,
  writePreferenceCookie,
} from "@web/utils/preference-cookie";
import { DIFF_VIEW_COOKIE } from "./consts";

// A view this build no longer ships must not strand the reader on a blank
// preference; the catch lands them back on the default.
const diffViewSchema = z.enum(DiffViews).catch(DiffViews.UNIFIED);

export function parseDiffView(raw: string | undefined): DiffView {
  return diffViewSchema.parse(raw);
}

/**
 * The stored view on whichever side renders: the request's cookie on the
 * server, the document's in the browser, so both first renders agree.
 */
export const readDiffView = createIsomorphicFn()
  .server((): DiffView => parseDiffView(getCookie(DIFF_VIEW_COOKIE)))
  .client(
    (): DiffView =>
      parseDiffView(readCookieValue(document.cookie, DIFF_VIEW_COOKIE)),
  );

export function writeDiffView(view: DiffView): void {
  writePreferenceCookie(DIFF_VIEW_COOKIE, view);
}
