import {
  checkExplanationInput,
  ExplanationInputChecks,
  type ExplanationInputCheck,
} from "generators/explanation";
import { runInLanes } from "../explanation-run/run-in-lanes";

/**
 * A waiting attempt counts as lost after ten minutes. Half of them leave room
 * for the reads before and after the count.
 */
export const MAX_COUNTING_MS = 300_000;

type CountRequest = Parameters<typeof checkExplanationInput>[0];

interface CountLimits {
  readonly canCount: () => Promise<boolean>;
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
  { atOnce, maxMs, canCount }: CountLimits,
): Promise<ExplanationInputCheck> {
  const expired = AbortSignal.timeout(maxMs);
  const lost = new AbortController();
  const signals = [expired, lost.signal];
  if (count.signal) {
    signals.push(count.signal);
  }
  const signal = AbortSignal.any(signals);
  const fetch: typeof transport.fetch = async (address, init) => {
    const allowed = await canCount().catch(() => false);
    if (!allowed) {
      lost.abort();
    }
    signal.throwIfAborted();
    init?.signal?.throwIfAborted();
    return transport.fetch(address, init);
  };
  let refusal: ExplanationInputCheck | undefined;
  await runInLanes(packets, atOnce, async (packet) => {
    const measured = await checkExplanationInput(
      { ...count, packet, signal },
      { ...transport, fetch },
    );
    const fits = measured === ExplanationInputChecks.FITS;
    if (!fits) {
      refusal ??= measured;
    }
    return { stop: !fits };
  });
  return refusal ?? ExplanationInputChecks.FITS;
}
