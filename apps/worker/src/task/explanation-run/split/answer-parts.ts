import type {
  ExplanationPacket,
  PacketCoverage,
} from "brief-core/explanation-packet";
import {
  ExplanationDispatches,
  ExplanationFailureReasons,
} from "generators/explanation";
import type { ExplanationAnswer } from "types/explanation";
import type { Result } from "types/utils";
import { readEvidence } from "../read-evidence";
import { rejectReply } from "../reject-reply";
import { runInLanes } from "../run-in-lanes";
import {
  ExplanationRetryCauses,
  type ExplanationDeps,
  type ExplanationRunFailure,
} from "../types";
import { claimAgain } from "./claim-again";
import { failAnswered, failSent, guardAnswer } from "./fail-call";
import type { CallFailure, CallResult, SplitCalls } from "./types";

/** A part no call was made for before the time ran out. */
const NOT_STARTED: CallFailure = {
  outcome: {
    dispatch: ExplanationDispatches.NOT_SENT,
    reason: ExplanationFailureReasons.TIMEOUT,
  },
  final: false,
};

interface AnsweredParts {
  /** In reading order. */
  readonly answers: readonly ExplanationAnswer[];
  /** What the parts nobody explained held. */
  readonly missing: readonly PacketCoverage[];
}

async function answerPart(
  packet: ExplanationPacket,
  until: number,
  calls: SplitCalls,
  deps: ExplanationDeps,
): Promise<CallResult> {
  const { id, inputs, secrets, minCallMs } = calls;
  const sent = await calls.ask(packet.packet, until);
  if (!sent.ok) {
    return failSent(sent.error);
  }
  try {
    const access = await deps.checkAccess(id, inputs);
    if (!access.ok) {
      return failAnswered(ExplanationFailureReasons.UNAVAILABLE, true);
    }
    const { text } = sent.value;
    // A reply that came in at the last moment is still read.
    const limitMs = Math.max(until - Date.now(), minCallMs);
    const read = await readEvidence(id, packet, text, deps, limitMs);
    return read.ok
      ? guardAnswer(read.value, calls)
      : failAnswered(rejectReply(id, text, read.error, secrets, deps));
  } catch {
    return failAnswered(ExplanationFailureReasons.UNAVAILABLE);
  }
}

/**
 * Asks about every part, a few at once, then once more about each that failed.
 * An error when fewer than half were explained, or when no call may go out.
 */
export async function answerParts(
  packets: readonly ExplanationPacket[],
  until: number,
  calls: SplitCalls,
  deps: ExplanationDeps,
): Promise<Result<AnsweredParts, ExplanationRunFailure>> {
  const limit = await deps.readConcurrency();
  const mostFailed = Math.floor(packets.length / 2);
  const results = new Map<ExplanationPacket, CallResult>();
  const listFailed = () =>
    packets.filter((packet) => results.get(packet)?.ok !== true);
  let stopped: CallFailure | undefined;

  async function ask(packet: ExplanationPacket) {
    if (until - Date.now() < calls.minCallMs) {
      return { stop: true };
    }
    const result = await answerPart(packet, until, calls, deps);
    results.set(packet, result);
    if (result.ok) {
      return { stop: false };
    }
    const failed = results.values().filter(({ ok }) => !ok);
    const hopeless = failed.toArray().length > mostFailed;
    if (result.error.final || hopeless) {
      stopped ??= result.error;
      calls.stop();
    }
    return { stop: stopped !== undefined };
  }

  await runInLanes(packets, limit, ask);
  const failed = listFailed();
  if (!stopped && failed.length <= mostFailed) {
    await runInLanes(failed, limit, async (packet) => {
      const cause = ExplanationRetryCauses.PART;
      const claimed = await claimAgain(cause, until, calls, deps);
      return claimed ? ask(packet) : { stop: true };
    });
  }

  const missed = listFailed();
  if (stopped) {
    return { ok: false, error: stopped.outcome };
  }
  if (missed.length > mostFailed) {
    const last = missed.map((packet) => results.get(packet)).findLast(Boolean);
    const { outcome } = last?.ok === false ? last.error : NOT_STARTED;
    return { ok: false, error: outcome };
  }
  const answers = packets.flatMap((packet) => {
    const result = results.get(packet);
    return result?.ok ? [result.value] : [];
  });
  const missing = missed.map(({ covers }) => covers);
  return { ok: true, value: { answers, missing } };
}
