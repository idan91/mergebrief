// What the first read of the list asks for. Stored rows are worth showing
// first only to a browser that can ask for the live ones right after: one
// that still has to download the page's scripts would leave them unchecked
// until it has, so its page waits for the live read instead.
import { createIsomorphicFn } from "@tanstack/react-start";
import { getCookie, getRequestHeader } from "@tanstack/react-start/server";
import { InboxLiveReads, type InboxLiveRead } from "types";

import { SERVER_RUN_ID } from "../../server/run-id";
import { writePreferenceCookie } from "@web/utils/preference-cookie";
import { LOADED_RUN_COOKIE } from "./consts";

export interface PageRequest {
  /** The server run the browser last loaded Home from. */
  readonly loadedRunId: string | undefined;
  /** The run answering now. */
  readonly runId: string;
  readonly cacheControl: string | undefined;
}

/** A hard reload asks for `no-cache`, and downloads the scripts again. */
export function resolveFirstLiveRead({
  loadedRunId,
  runId,
  cacheControl = "",
}: PageRequest): InboxLiveRead {
  const holdsScripts =
    loadedRunId === runId && !cacheControl.includes("no-cache");
  return holdsScripts ? InboxLiveReads.BACKGROUND : InboxLiveReads.WAIT;
}

export const readFirstLiveRead = createIsomorphicFn()
  .server(
    (): InboxLiveRead =>
      resolveFirstLiveRead({
        loadedRunId: getCookie(LOADED_RUN_COOKIE),
        runId: SERVER_RUN_ID,
        cacheControl: getRequestHeader("cache-control"),
      }),
  )
  .client((): InboxLiveRead => InboxLiveReads.BACKGROUND);

/** The run that renders this page; absent in the browser, which renders for none. */
export const readServerRunId = createIsomorphicFn()
  .server((): string | undefined => SERVER_RUN_ID)
  .client((): string | undefined => undefined);

/** Call once Home's scripts run, so the next page from the same server run need not wait. */
export function recordLoadedRun(runId: string): void {
  writePreferenceCookie(LOADED_RUN_COOKIE, runId);
}
