import { ExplanationSteps, type ExplanationDeps } from "../types";
import type { ExplanationSplitCalls, ExplanationSplitRun } from "./types";

type AccessChecks = Pick<ExplanationSplitCalls, "readAccess" | "waitForAccess">;

interface AccessCheckTiming extends Pick<
  ExplanationSplitCalls,
  "settleInTime"
> {
  readonly signal: AbortSignal;
  /** The most one check may wait for GitHub. */
  readonly maxCheckMs: number;
}

export function openAccessChecks(
  { id, inputs }: Pick<ExplanationSplitRun, "id" | "inputs">,
  { signal, maxCheckMs, settleInTime }: AccessCheckTiming,
  deps: ExplanationDeps,
): AccessChecks {
  const checks = new Set<Promise<unknown>>();
  let isAccessLost = false;
  async function checkOnce() {
    try {
      const until = Date.now() + maxCheckMs;
      const access = await settleInTime(deps.checkAccess(id, inputs), until);
      const isReadable = access?.ok && !signal.aborted;
      return isReadable ? access.value : undefined;
    } catch (error) {
      deps.reportError(id, ExplanationSteps.ACCESS, error);
      return undefined;
    }
  }
  /** One failed or slow answer from GitHub must not end an explanation that is mostly paid for. */
  async function checkAccess() {
    const access = await checkOnce();
    const isSettled = access || signal.aborted;
    return isSettled ? access : checkOnce();
  }
  return {
    async readAccess() {
      if (isAccessLost || signal.aborted) {
        return undefined;
      }

      const check = checkAccess();
      checks.add(check);
      const access = await check;
      isAccessLost ||= !access;
      checks.delete(check);
      return isAccessLost ? undefined : access;
    },
    async waitForAccess() {
      while (checks.size) {
        // oxlint-disable-next-line no-await-in-loop -- a check can start while others are waited for
        await Promise.all(checks);
      }
      const allowed = !isAccessLost && !signal.aborted;
      return allowed;
    },
  };
}
