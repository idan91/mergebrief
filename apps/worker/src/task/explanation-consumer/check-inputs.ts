import {
  checkExplanationInput,
  ExplanationInputChecks,
  type ExplanationInputCheck,
} from "generators/explanation";
import { gateCheck, type RateLimitGate } from "../../rate-limit-gate";
import { runInLanes } from "../explanation-run/run-in-lanes";

/**
 * A waiting attempt counts as lost after ten minutes. Half of them leave room
 * for the reads before and after the count.
 */
export const MAX_COUNTING_MS = 300_000;

type CountRequest = Parameters<typeof checkExplanationInput>[0];

interface CountLimits {
  readonly label: string;
  /** Shared by every count under one provider limit; waiting for it uses up `maxMs`. */
  readonly gate: RateLimitGate;
  readonly canCount: () => Promise<boolean>;
  /** Hears why `canCount` threw, which counts as a no. */
  readonly reportError: (error: unknown) => void;
  /** The most requests counted at once. */
  readonly atOnce: number;
  /** The time all of them have together. */
  readonly maxMs: number;
}

/** Asks the provider to count every request before one is paid for. The first that does not fit, or gets no count in time, decides. */
export async function checkInputs(
  packets: readonly string[],
  count: Omit<CountRequest, "packet">,
  transport: Parameters<typeof checkExplanationInput>[1],
  { label, gate, atOnce, maxMs, canCount, reportError }: CountLimits,
): Promise<ExplanationInputCheck> {
  const expired = AbortSignal.timeout(maxMs);
  const lost = new AbortController();
  const signals = [expired, lost.signal];
  if (count.signal) {
    signals.push(count.signal);
  }
  const signal = AbortSignal.any(signals);
  async function authorize() {
    const allowed = await canCount().catch((error: unknown) => {
      reportError(error);
      return false;
    });
    if (!allowed) {
      lost.abort();
    }
    return allowed;
  }
  let refusal: ExplanationInputCheck | undefined;
  await runInLanes(packets, atOnce, async (packet) => {
    const counted = await gateCheck(gate, {
      label,
      signal,
      fetch: transport.fetch,
      check: (fetch) =>
        checkExplanationInput(
          { ...count, packet, signal },
          { ...transport, fetch },
          authorize,
        ),
    });
    const measured = counted ?? ExplanationInputChecks.UNCOUNTED;
    const fits = measured === ExplanationInputChecks.FITS;
    if (!fits) {
      refusal ??= measured;
    }
    return { stop: !fits };
  });
  return refusal ?? ExplanationInputChecks.FITS;
}
