import {
  askForTitle,
  EXPLANATION_PROMPT,
  missesTitle,
  parseExplanationAnswer,
} from "brief-core/explanation-answer";
import type { ExplanationPacket } from "brief-core/explanation-packet";
import {
  ExplanationDispatches,
  type ExplanationUsage,
  type sendExplanationAttempt,
} from "generators/explanation";
import type { ExplanationInputs } from "persistence";
import type { Mutable } from "types/utils";
import type { ExplanationDeps } from "./types";

type Attempt = Parameters<typeof sendExplanationAttempt>[0];
type Sent = Awaited<ReturnType<typeof sendExplanationAttempt>>;
type Reply = Extract<Sent, { ok: true }>["value"];

/** The first reply, with the cost of every call made. */
interface TitledReply extends Reply {
  /** A second reply that covers the title, before its evidence is checked. */
  readonly retried?: string;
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

/** `undefined` for a reply that cannot be read. */
function readTitleGap(text: string, { titleChanges }: ExplanationPacket) {
  const parsed = parseExplanationAnswer(text);
  return parsed.ok ? missesTitle(parsed.value, titleChanges) : undefined;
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

function buildRequest(
  { packet, request }: TitleRetry,
  timeoutMs: number,
): Attempt {
  const asked = askForTitle(
    packet.packet,
    EXPLANATION_PROMPT,
    packet.titleChanges,
  );
  const before = JSON.stringify(packet.packet);
  const after = JSON.stringify(asked);
  const added = Buffer.byteLength(after) - Buffer.byteLength(before);
  return {
    ...request,
    packet: asked,
    inputTokens: request.inputTokens + added,
    timeoutMs,
  };
}

/** The time the second call has once it is paid for, or `undefined` for none. */
async function claimRetryMs(
  retry: TitleRetry,
  deps: ExplanationDeps,
): Promise<number | undefined> {
  const { id, runId, inputs } = retry;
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

/**
 * Asks once more when a reply left out the change the title names. The first
 * reply always comes back, so it still stands when the second is refused,
 * fails, does no better or quotes code that is not there.
 */
export async function retryTitle(
  first: Reply,
  retry: TitleRetry,
  deps: ExplanationDeps,
): Promise<TitledReply> {
  const { packet, send } = retry;
  const missed = readTitleGap(first.text, packet) === true;
  const timeoutMs = missed ? await claimRetryMs(retry, deps) : undefined;
  if (!timeoutMs) {
    return first;
  }
  const second = await send(buildRequest(retry, timeoutMs));
  if (second.ok) {
    const { text, usage } = second.value;
    const covered = readTitleGap(text, packet) === false;
    const reply = keepReply(first.text, addUsage(first.usage, usage));
    return covered ? { ...reply, retried: text } : reply;
  }
  if (second.error.dispatch === ExplanationDispatches.NOT_SENT) {
    return first;
  }
  return keepReply(first.text, addUsage(first.usage, second.error.usage));
}
