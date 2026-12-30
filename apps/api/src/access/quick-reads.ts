import { QUICK_ANSWER_HEADER } from "contract";
import type { QuickReads } from "github";
import type { Context } from "hono";
import { HttpMethods } from "types/http";

const ASK_AGAIN = "1";

/**
 * The early give-up a caller opted into; absent for a write and for a caller
 * that waits. The answer carries the header back, unless GitHub is rate
 * limiting.
 */
export function readQuickReads(c: Context): QuickReads | undefined {
  const isOptedIn = c.req.header(QUICK_ANSWER_HEADER) !== undefined;
  if (!isOptedIn || c.req.method !== HttpMethods.GET) {
    return undefined;
  }

  c.header(QUICK_ANSWER_HEADER, ASK_AGAIN);
  return {
    onRateLimit() {
      c.header(QUICK_ANSWER_HEADER, undefined);
    },
  };
}
