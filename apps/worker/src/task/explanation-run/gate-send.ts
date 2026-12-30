import type { ExplanationDeps } from "./types";

/** A request sent later than this after it was asked for waited for its turn. */
const HELD_MS = 1_000;

/**
 * Passes the requests of one call through the rate-limit gate, if there is one.
 * One that goes out again, or that the gate held, first asks whether it still may.
 */
export function gateSend(
  send: typeof fetch,
  { gate }: Pick<ExplanationDeps, "gate">,
  canResend?: () => Promise<boolean>,
): typeof fetch {
  let isSent = false;
  return async (address, init) => {
    const askedAt = Date.now();
    const sendChecked: typeof fetch = async (...request) => {
      const isHeld = Date.now() - askedAt > HELD_MS;
      const isDue = isSent || isHeld;
      if (isDue && canResend && !(await canResend())) {
        throw new Error("Explanation access lost");
      }
      init?.signal?.throwIfAborted();
      isSent = true;
      return send(...request);
    };
    const gated = gate?.(sendChecked) ?? sendChecked;
    return gated(address, init);
  };
}
