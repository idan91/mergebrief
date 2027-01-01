import type {
  ExplanationPacket,
  PacketCoverage,
} from "brief-core/explanation-packet";
import {
  ExplanationDispatches,
  ExplanationFailureReasons,
} from "generators/explanation";
import type { ExplanationAnswer, Result } from "types";
import { readEvidence } from "../read-evidence";
import { rejectReply } from "../reject-reply";
import { runInLanes } from "../run-in-lanes";
import {
  ExplanationRetryCauses,
  ExplanationSteps,
  type ExplanationDeps,
  type ExplanationRunFailure,
} from "../types";
import { claimAgain } from "./claim-again";
import { ACCESS_LOST, failAnswered, failSent, guardAnswer } from "./fail-call";
import {
  ExplanationRetryClaims,
  type ExplanationCallFailure,
  type ExplanationCallResult,
  type ExplanationSplitCalls,
} from "./types";

/** A part no call was made for before the time ran out. */
const NOT_STARTED: ExplanationCallFailure = {
  outcome: {
    dispatch: ExplanationDispatches.NOT_SENT,
    reason: ExplanationFailureReasons.TIMEOUT,
  },
  final: false,
};

/** How many calls may go out could not be read in time, so none was made. */
const NO_LIMIT: ExplanationRunFailure = {
  dispatch: ExplanationDispatches.NOT_SENT,
  reason: ExplanationFailureReasons.UNAVAILABLE,
};

/** A reply whose passages could not be looked up at all. */
const UNREAD = {
  ok: false,
  error: ExplanationFailureReasons.UNAVAILABLE,
} as const;

interface AnsweredParts {
  /** In reading order. */
  readonly answers: readonly ExplanationAnswer[];
  /** Only groups backed by verified passages. */
  readonly explained: readonly PacketCoverage[];
  /** What the parts nobody explained held. */
  readonly missing: readonly PacketCoverage[];
}

/**
 * What the files a paid reply quotes say of it, read once more when one was
 * refused. Nothing when access is lost: GitHub refuses a file then, or calls
 * it missing, so access is confirmed as soon as a file does not come.
 */
async function readReply(
  packet: ExplanationPacket,
  text: string,
  until: number,
  { id, minCallMs, readAccess }: ExplanationSplitCalls,
  deps: ExplanationDeps,
) {
  const access = { isLost: false };
  function reportUnread(error: unknown) {
    deps.reportError(id, ExplanationSteps.ANSWER, error);
    return UNREAD;
  }
  const readFile: ExplanationDeps["readFile"] = async (...asked) => {
    const file = await deps.readFile(...asked).catch(reportUnread);
    const isInDoubt = !file.ok || file.value === undefined;
    // Checked before the next file, so no other call goes out meanwhile.
    access.isLost = isInDoubt && !(await readAccess());
    return access.isLost ? UNREAD : file;
  };
  const lookUp = () => {
    // A reply that came in at the last moment is still read.
    const limitMs = Math.max(until - Date.now(), minCallMs);
    const watched = { ...deps, readFile };
    const reading = readEvidence(id, packet, text, watched, limitMs);
    return reading.catch(reportUnread);
  };
  const first = await lookUp();
  const isRefused =
    !first.ok && first.error === ExplanationFailureReasons.UNAVAILABLE;
  const isReadAgain = isRefused && !access.isLost;
  const evidence = isReadAgain ? await lookUp() : first;
  return access.isLost ? undefined : evidence;
}

type ExplanationPartResult = ExplanationCallResult & {
  readonly explained?: PacketCoverage;
};

async function answerPart(
  packet: ExplanationPacket,
  until: number,
  isRetry: boolean,
  calls: ExplanationSplitCalls,
  deps: ExplanationDeps,
): Promise<ExplanationPartResult> {
  const { id, secrets, readAccess } = calls;
  const sent = await calls.ask(packet.packet, until, isRetry);
  if (!sent.ok) {
    const failure = failSent(sent.error);
    const stands = failure.error.final || (await readAccess());
    return stands ? failure : ACCESS_LOST;
  }
  if (!(await readAccess())) {
    return ACCESS_LOST;
  }
  const { text } = sent.value;
  const read = await readReply(packet, text, until, calls, deps);
  if (!read) {
    return ACCESS_LOST;
  }
  if (read.ok) {
    const guarded = guardAnswer(read.value, calls);
    const verified = guarded.ok && read.explained;
    return verified ? { ...guarded, explained: verified } : guarded;
  }
  return failAnswered(rejectReply(id, text, read.error, secrets, deps));
}

/**
 * Asks about every part, a few at once, then once more about each that failed.
 * An error when more than half failed twice, or when no call may go out.
 */
export async function answerParts(
  packets: readonly ExplanationPacket[],
  until: number,
  calls: ExplanationSplitCalls,
  deps: ExplanationDeps,
): Promise<Result<AnsweredParts, ExplanationRunFailure>> {
  const limit = await calls.settleInTime(deps.readConcurrency());
  if (limit === undefined) {
    return { ok: false, error: NO_LIMIT };
  }
  const mostFailed = Math.floor(packets.length / 2);
  const results = new Map<ExplanationPacket, ExplanationPartResult>();
  let stopped: ExplanationCallFailure | undefined;
  let failedTwice = 0;

  function end(failure: ExplanationCallFailure) {
    stopped ??= failure;
    calls.stop();
    return { stop: true };
  }

  async function ask(packet: ExplanationPacket, isRetry: boolean) {
    const result = await answerPart(packet, until, isRetry, calls, deps);
    const dispatch = result.ok ? undefined : result.error.outcome.dispatch;
    const isUnsent = dispatch === ExplanationDispatches.NOT_SENT;
    // A retry that never went out leaves the first failure as the reason.
    const isKept = !isRetry || !isUnsent;
    if (isKept) {
      results.set(packet, result);
    }
    if (!result.ok && result.error.final) {
      return end(result.error);
    }
    return { stop: stopped !== undefined };
  }

  async function askFirst(packet: ExplanationPacket) {
    return calls.hasTime(until) ? ask(packet, false) : { stop: true };
  }

  async function askAgain(packet: ExplanationPacket) {
    const cause = ExplanationRetryCauses.PART;
    const claim = await claimAgain(cause, until, calls, deps);
    if (claim === ExplanationRetryClaims.DENIED) {
      return end(ACCESS_LOST.error);
    }
    if (claim === ExplanationRetryClaims.SKIPPED) {
      return { stop: true };
    }
    const asked = await ask(packet, true);
    const result = results.get(packet);
    if (result?.ok === false) {
      failedTwice += 1;
      const isHopeless = failedTwice > mostFailed;
      return isHopeless ? end(result.error) : asked;
    }
    return asked;
  }

  await runInLanes(packets, limit, askFirst);
  const listFailed = () =>
    packets.filter((packet) => results.get(packet)?.ok !== true);
  await runInLanes(stopped ? [] : listFailed(), limit, askAgain);

  if (stopped) {
    return { ok: false, error: stopped.outcome };
  }
  const missed = listFailed();
  if (missed.length > mostFailed) {
    const last = missed.map((packet) => results.get(packet)).findLast(Boolean);
    const { outcome } = last?.ok === false ? last.error : NOT_STARTED;
    return { ok: false, error: outcome };
  }
  const answers: ExplanationAnswer[] = [];
  const explained: PacketCoverage[] = [];
  for (const packet of packets) {
    const result = results.get(packet);
    if (result?.ok) {
      answers.push(result.value);
      if (result.explained) {
        explained.push(result.explained);
      }
    }
  }
  const missing = missed.map(({ covers }) => covers);
  return { ok: true, value: { answers, explained, missing } };
}
