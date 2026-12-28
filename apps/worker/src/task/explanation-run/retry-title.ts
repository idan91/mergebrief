import {
  AnswerFailures,
  askForTitle,
  EXPLANATION_PROMPT,
  keepsTitle,
  missesTitle,
  parseExplanationAnswer,
} from "brief-core/explanation-answer";
import {
  createWireMeter,
  type ExplanationPacket,
} from "brief-core/explanation-packet";
import {
  ExplanationDispatches,
  type ExplanationUsage,
  type sendExplanationAttempt,
} from "generators/explanation";
import type { ExplanationInputs } from "persistence";
import type { ExplanationAnswer } from "types/explanation";
import type { Mutable } from "types/utils";
import { readEvidence } from "./read-evidence";
import type { ExplanationDeps } from "./types";

type Attempt = Parameters<typeof sendExplanationAttempt>[0];
type Sent = Awaited<ReturnType<typeof sendExplanationAttempt>>;
type Reply = Extract<Sent, { ok: true }>["value"];

/** The first reply, with the cost of every call made. */
interface TitledReply extends Reply {
  /** A second reply that covers the title, before its evidence is checked. */
  readonly retried?: string;
  /** The first reply's answer, when deciding on a second call already read it. */
  readonly answer?: ExplanationAnswer;
}

interface TitleRetry {
  readonly id: string;
  readonly runId: string;
  readonly inputs: ExplanationInputs;
  readonly packet: ExplanationPacket;
  readonly request: Attempt;
  readonly send: (request: Attempt) => Promise<Sent>;
  /** When the time both calls share runs out, in epoch milliseconds. */
  readonly deadline: number;
}

/** Shares of the time one explanation has. */
const TimeShares = {
  /** Less than this for a second call, and it is not made. */
  MIN_RETRY: 0.4,
  /** Kept for the evidence, which reads files after the last call. */
  EVIDENCE: 0.1,
} as const;

function coversTitle(text: string, { titleChanges }: ExplanationPacket) {
  const parsed = parseExplanationAnswer(text);
  return parsed.ok && !missesTitle(parsed.value, titleChanges);
}

interface TitleCheck {
  readonly missed: boolean;
  readonly answer?: ExplanationAnswer;
}

/**
 * Whether the first reply leaves the title's change out, or explains it with
 * code that is not there. A file that cannot be read says nothing either way.
 */
async function checkTitle(
  { text }: Reply,
  { id, inputs, packet, request }: TitleRetry,
  deps: ExplanationDeps,
): Promise<TitleCheck> {
  const { titleChanges } = packet;
  const parsed = parseExplanationAnswer(text);
  if (!parsed.ok || !titleChanges.length) {
    return { missed: false };
  }
  if (missesTitle(parsed.value, titleChanges)) {
    return { missed: true };
  }
  const numbered = parsed.value.outcomes.some(({ entry }) => entry);
  try {
    const access = numbered && (await deps.checkAccess(id, inputs));
    if (!access || !access.ok) {
      return { missed: false };
    }
    const limitMs = request.timeoutMs * TimeShares.EVIDENCE;
    const read = await readEvidence(id, packet, text, deps, limitMs);
    if (!read.ok) {
      return { missed: read.error === AnswerFailures.NO_VERIFIED_PASSAGE };
    }
    const answer = read.value;
    return { missed: !keepsTitle(parsed.value, answer, titleChanges), answer };
  } catch {
    return { missed: false };
  }
}

/** The time a second call may take, or `undefined` when too little is left. */
function measureRetryMs({ request, deadline }: TitleRetry): number | undefined {
  const kept = request.timeoutMs * TimeShares.EVIDENCE;
  const left = Math.floor(deadline - Date.now() - kept);
  return left < request.timeoutMs * TimeShares.MIN_RETRY ? undefined : left;
}

/** An unmeasured call leaves the total unknown. */
function addUsage(
  first: ExplanationUsage | undefined,
  second: ExplanationUsage | undefined,
): ExplanationUsage | undefined {
  if (!first || !second) {
    return undefined;
  }
  const total: Mutable<ExplanationUsage> = {
    inputTokens: first.inputTokens + second.inputTokens,
    outputTokens: first.outputTokens + second.outputTokens,
  };
  const reasoningTokens =
    (first.reasoningTokens ?? 0) + (second.reasoningTokens ?? 0);
  if (reasoningTokens) {
    total.reasoningTokens = reasoningTokens;
  }
  return total;
}

function keepReply(text: string, usage: ExplanationUsage | undefined): Reply {
  return usage ? { text, usage } : { text };
}

function renderSecondPacket({ packet }: TitleRetry): string {
  return askForTitle(packet.packet, EXPLANATION_PROMPT, packet.titleChanges);
}

/** Sizes the longer request as the first one was, before a run is counted for it. */
function fitsSecondPacket(retry: TitleRetry): boolean {
  const { packet, request } = retry;
  const { maxInputTokens, maxOutputTokens, route } = request;
  const framing = { enforcesInputLimit: true, framingTokens: 0 };
  const meter = createWireMeter(maxOutputTokens, framing, route);
  const first = meter.measurePacket(packet.packet);
  const second = meter.measurePacket(renderSecondPacket(retry));
  const isUnmeasured = first === undefined || second === undefined;
  if (isUnmeasured) {
    return false;
  }
  const longerTokens = packet.inputTokens + second - first;
  return longerTokens <= maxInputTokens;
}

/** The time the second call has once it is paid for, or `undefined` for none. */
async function claimRetryMs(
  retry: TitleRetry,
  deps: ExplanationDeps,
): Promise<number | undefined> {
  const { id, runId, inputs } = retry;
  if (!fitsSecondPacket(retry)) {
    return undefined;
  }
  try {
    const access = await deps.checkAccess(id, inputs);
    const wanted = access.ok && access.value.current && !deps.signal?.aborted;
    // Measured after the access check, which can wait on GitHub.
    const timeoutMs = wanted ? measureRetryMs(retry) : undefined;
    const claimed = timeoutMs && (await deps.claimRetry(id, runId));
    return claimed ? timeoutMs : undefined;
  } catch {
    return undefined;
  }
}

async function askAgain(
  first: Reply,
  retry: TitleRetry,
  timeoutMs: number,
): Promise<TitledReply> {
  const { packet, request, send } = retry;
  const asked = renderSecondPacket(retry);
  const second = await send({ ...request, packet: asked, timeoutMs });
  if (second.ok) {
    const { text, usage } = second.value;
    const reply = keepReply(first.text, addUsage(first.usage, usage));
    return coversTitle(text, packet) ? { ...reply, retried: text } : reply;
  }
  if (second.error.dispatch === ExplanationDispatches.NOT_SENT) {
    return first;
  }
  return keepReply(first.text, addUsage(first.usage, second.error.usage));
}

/**
 * Asks once more when a reply left out the change the title names, or proved
 * it with code that is not there. The first reply always comes back, so it
 * still stands when the second is refused, fails or does no better.
 */
export async function retryTitle(
  first: Reply,
  retry: TitleRetry,
  deps: ExplanationDeps,
): Promise<TitledReply> {
  const { missed, answer } = await checkTitle(first, retry, deps);
  const timeoutMs = missed ? await claimRetryMs(retry, deps) : undefined;
  const reply = timeoutMs ? await askAgain(first, retry, timeoutMs) : first;
  return answer ? { ...reply, answer } : reply;
}
