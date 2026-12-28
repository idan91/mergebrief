import {
  buildJoinPacket,
  joinExplanationParts,
} from "brief-core/explanation-join";
import {
  createWireMeter,
  type ExplanationPackets,
  type PacketCoverage,
} from "brief-core/explanation-packet";
import { ExplanationFailureReasons } from "generators/explanation";
import type { ExplanationAnswer } from "types/explanation";
import type { Mutable } from "types/utils";
import { rejectReply } from "../reject-reply";
import { ExplanationRetryCauses, type ExplanationDeps } from "../types";
import { claimAgain } from "./claim-again";
import { ACCESS_LOST, failAnswered, failSent, guardAnswer } from "./fail-call";
import {
  ExplanationRetryClaims,
  type ExplanationCallResult,
  type ExplanationSplitCalls,
} from "./types";

interface PartsToJoin extends Pick<
  ExplanationPackets,
  "packets" | "requestText"
> {
  readonly answers: readonly ExplanationAnswer[];
  readonly explained: readonly PacketCoverage[];
  readonly missing: readonly PacketCoverage[];
}

function fitsOneCall(
  packet: string,
  { request }: ExplanationSplitCalls,
): boolean {
  const { maxInputTokens, maxOutputTokens, route } = request;
  const framing = { enforcesInputLimit: true, framingTokens: 0 };
  const meter = createWireMeter(maxOutputTokens, framing, route);
  const tokens = meter.measurePacket(packet) ?? Infinity;
  return tokens <= maxInputTokens;
}

/** Asks for the sections the parts' changes belong in, once more when the first call fails. */
export async function joinParts(
  { packets, requestText, answers, explained, missing }: PartsToJoin,
  until: number,
  calls: ExplanationSplitCalls,
  deps: ExplanationDeps,
): Promise<ExplanationCallResult> {
  const { id, secrets } = calls;
  const packet = buildJoinPacket(requestText, answers);
  if (!fitsOneCall(packet, calls)) {
    return failAnswered(ExplanationFailureReasons.LIMIT_EXCEEDED);
  }

  async function ask(isRetry: boolean): Promise<ExplanationCallResult> {
    const sent = await calls.ask(packet, until, isRetry);
    if (!sent.ok) {
      const allowed = await calls.waitForAccess();
      return allowed ? failSent(sent.error) : ACCESS_LOST;
    }
    const reply = sent.value.text;
    const input: Mutable<Parameters<typeof joinExplanationParts>[0]> = {
      reply,
      answers,
      explained,
      missing,
    };
    const type = packets[0]?.type;
    if (type) {
      input.type = type;
    }
    const joined = joinExplanationParts(input);
    return joined.ok
      ? guardAnswer(joined.value, calls)
      : failAnswered(rejectReply(id, reply, joined.error, secrets, deps));
  }

  const first = await ask(false);
  if (first.ok || first.error.final) {
    return first;
  }
  const cause = ExplanationRetryCauses.JOIN;
  const claim = await claimAgain(cause, until, calls, deps);
  return claim === ExplanationRetryClaims.CLAIMED ? ask(true) : first;
}
