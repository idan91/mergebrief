import {
  EXPLANATION_INPUT_TOKENS,
  isSubscriptionProvider,
} from "brief-core/explanation-policy";
import { sendExplanationSubscription } from "generators/explanation-subscription";
import type { ExplanationInputs } from "persistence";
import { gateSend } from "./gate-send";
import { readBestEvidence } from "./read-evidence";
import { rejectReply } from "./reject-reply";
import { retryTitle, TimeShares } from "./retry-title";
import { settleInTime } from "./split/settle-in-time";
import { runSplitAttempt } from "./split";
import {
  sendExplanationAttempt,
  ExplanationDispatches,
  ExplanationFailureReasons,
} from "generators/explanation";
import {
  buildOutputSecrets,
  findOutputSecret,
} from "../generate/logic/output-secret";
import type { Mutable } from "types/utils";
import { isDeepStrictEqual } from "node:util";
import { hash } from "node:crypto";
import { digestPackets, nameMissing } from "brief-core/explanation-join";
import {
  EXPLANATION_FILTER_SHA256,
  EXPLANATION_PROMPT_SHA256,
} from "brief-core/explanation-answer";
import {
  matchesExplanationPrompt,
  selectExplanationWireRoute,
  type ExplanationPacket,
  type ExplanationPackets,
} from "brief-core/explanation-packet";
import {
  ExplanationSteps,
  ExplanationStops,
  type ExplanationSettlement,
  type ExplanationDeps,
  type ExplanationSend,
} from "./types";

function matchesPacket(inputs: ExplanationInputs, packet: ExplanationPacket) {
  const pinned =
    inputs.baseSha === packet.baseSha &&
    inputs.mergeBaseSha === packet.mergeBaseSha &&
    inputs.headSha === packet.headSha;
  const exact = hash("sha256", packet.packet) === packet.digest;
  const isSplit = inputs.parts !== undefined;
  const prompted = matchesExplanationPrompt(packet.packet, isSplit);
  return pinned && exact && prompted;
}

function matchesPackets(
  inputs: ExplanationInputs,
  packets: readonly ExplanationPacket[],
) {
  const frozen =
    inputs.promptDigest === EXPLANATION_PROMPT_SHA256 &&
    inputs.filterDigest === EXPLANATION_FILTER_SHA256;
  const exact =
    packets.length === (inputs.parts ?? 1) &&
    inputs.packetDigest === digestPackets(packets);
  const matched = packets.every((packet) => matchesPacket(inputs, packet));
  return frozen && exact && matched;
}

export async function runExplanation(
  id: string,
  deps: ExplanationDeps,
): Promise<void> {
  try {
    await processAttempt(id, deps);
  } catch (error) {
    // Graphile persists thrown messages, never a cause. A lost commit acknowledgement must never trigger another write.
    throw new Error("Explanation storage failed", { cause: error });
  }
}

async function processAttempt(id: string, deps: ExplanationDeps) {
  const queued = await deps.readQueued(id);
  if (!queued) {
    return;
  }
  const prepared = await prepareAttempt(id, queued, deps);
  if (!prepared.ok) {
    return deps.stop(id, prepared.error);
  }

  const sent = prepared.value.packets.map(({ packet }) => packet);
  const dispatch = await deps.dispatch(id, queued, sent);
  if (!dispatch.ok) {
    return deps.stop(id, ExplanationStops.UNAVAILABLE);
  }

  const outcome = await runAttempt(
    id,
    dispatch.value.runId,
    queued,
    prepared.value,
    deps,
  );
  await deps.settle(id, dispatch.value.runId, outcome);
}

async function prepareAttempt(
  id: string,
  queued: ExplanationInputs,
  deps: ExplanationDeps,
) {
  const unavailable = {
    ok: false,
    error: ExplanationStops.UNAVAILABLE,
  } as const;
  const stale = { ok: false, error: ExplanationStops.SUPERSEDED } as const;
  try {
    if (deps.signal?.aborted) {
      return unavailable;
    }
    const limit = {
      signal: deps.signal ?? new AbortController().signal,
      until: deps.deadline,
    };
    const fresh = await settleInTime(deps.reprepare(id), limit);
    if (!fresh?.ok) {
      return unavailable;
    }
    const { inputs, ...packets } = fresh.value;
    const matches =
      isDeepStrictEqual(queued, inputs) &&
      matchesPackets(queued, packets.packets);
    if (!matches) {
      return stale;
    }

    const access = await settleInTime(deps.checkAccess(id, queued), limit);
    if (!access?.ok || deps.signal?.aborted) {
      return unavailable;
    }
    return access.value.current
      ? ({ ok: true, value: packets } as const)
      : stale;
  } catch (error) {
    deps.reportError(id, ExplanationSteps.PREPARE, error);
    return unavailable;
  }
}

async function runAttempt(
  id: string,
  runId: string,
  inputs: ExplanationInputs,
  { packets, unread, requestText, isSplit }: ExplanationPackets,
  deps: ExplanationDeps,
): Promise<ExplanationSettlement> {
  let failure: ExplanationSettlement = {
    dispatch: ExplanationDispatches.NOT_SENT,
    reason: ExplanationFailureReasons.UNAVAILABLE,
  };
  const [packet] = packets;
  if (!packet) {
    return failure;
  }
  try {
    const delivery = await openDelivery(id, inputs, deps);
    if (!delivery) {
      return failure;
    }
    const { secrets, send } = delivery;
    const { maxOutputTokens, timeoutMs, route } = inputs;
    const request = {
      packet: packet.packet,
      maxInputTokens: EXPLANATION_INPUT_TOKENS,
      maxOutputTokens,
      timeoutMs,
    };
    const wire =
      route && selectExplanationWireRoute(route, deps.providerRouting);
    if (route && !wire) {
      return failure;
    }
    const selected = wire ? { ...request, route: wire } : request;
    let sentAt = Date.now();
    function onSend() {
      sentAt = Date.now();
    }
    const attempt = limitToRun({ ...selected, onSend }, deps);
    failure = {
      dispatch: ExplanationDispatches.UNCERTAIN,
      reason: ExplanationFailureReasons.TRANSPORT,
    };
    if (packets.length > 1) {
      const calls = { id, runId, inputs, request: attempt, send, secrets };
      const deadline = Math.min(sentAt + timeoutMs, deps.deadline ?? Infinity);
      const split = { ...calls, packets, unread, requestText, deadline };
      return await runSplitAttempt(split, deps);
    }
    const response = await sendWhole(attempt, { id, inputs, send }, deps);
    if (!response.ok) {
      return response.error;
    }

    const deadline = Math.min(sentAt + timeoutMs, deps.deadline ?? Infinity);
    const {
      text,
      usage,
      retried,
      answer: first,
    } = await retryTitle(
      response.value,
      { id, runId, inputs, packet, request: attempt, send, deadline },
      deps,
    );
    const dispatch = ExplanationDispatches.TERMINAL;
    const terminal = usage
      ? ({ dispatch, usage } as const)
      : ({ dispatch } as const);
    failure = { ...terminal, reason: ExplanationFailureReasons.UNAVAILABLE };
    if (!(await deps.validating(id, runId))) {
      return failure;
    }
    const before = await deps.checkAccess(id, inputs);
    if (!before.ok) {
      return failure;
    }
    const evidence = await readBestEvidence(
      id,
      packet,
      { text, retried, answer: first },
      deps,
      timeoutMs,
    );
    if (!evidence.ok) {
      const reason = rejectReply(id, text, evidence.error, secrets, deps);
      return { ...terminal, reason };
    }
    const explained = evidence.explained ? [evidence.explained] : [];
    const planned = { groups: packet.covers.groups, files: [] };
    const missing = isSplit ? [planned, ...unread] : unread;
    const answer = nameMissing(evidence.value, missing, explained);
    if (findOutputSecret(answer, secrets)) {
      return { ...terminal, reason: ExplanationFailureReasons.OUTPUT_SECRET };
    }

    const after = await deps.checkAccess(id, inputs);
    if (!after.ok) {
      return failure;
    }
    const historical = !before.value.current || !after.value.current;
    return { ...terminal, answer, historical };
  } catch (error) {
    deps.reportError(id, ExplanationSteps.ANSWER, error);
    return failure;
  }
}

type Attempt = Parameters<typeof sendExplanationAttempt>[0];

/** Keeps the call inside the run around this one, if any. */
function limitToRun(
  request: Attempt,
  { signal, deadline }: ExplanationDeps,
): Attempt {
  const limited: Mutable<Attempt> = { ...request };
  if (signal) {
    limited.signal = signal;
  }
  if (deadline) {
    const minMs = request.timeoutMs * TimeShares.MIN_CALL;
    limited.window = { endsAt: deadline, minMs };
  }
  return limited;
}

interface WholeExplanationCall {
  readonly id: string;
  readonly inputs: ExplanationInputs;
  readonly send: ExplanationSend;
}

/** Makes the one call a whole pull request takes, held back once the repository may no longer be read. */
async function sendWhole(
  request: Attempt,
  { id, inputs, send }: WholeExplanationCall,
  deps: ExplanationDeps,
): ReturnType<ExplanationSend> {
  let isHeldBack = false;
  async function canResend() {
    try {
      const access = await deps.checkAccess(id, inputs);
      isHeldBack = !access.ok;
    } catch (error) {
      deps.reportError(id, ExplanationSteps.ACCESS, error);
      isHeldBack = true;
    }
    return !isHeldBack;
  }

  const response = await send(request, canResend);
  if (response.ok || !isHeldBack) {
    return response;
  }
  const reason = ExplanationFailureReasons.UNAVAILABLE;
  return { ok: false, error: { ...response.error, reason } };
}

async function openDelivery(
  id: string,
  inputs: ExplanationInputs,
  deps: ExplanationDeps,
) {
  if (isSubscriptionProvider(inputs.route.provider)) {
    const local = await deps.openSubscription?.();
    if (!local || inputs.connectionId !== undefined) {
      return undefined;
    }
    const { secrets, env, config } = local;
    const isOutputSafe = (text: string) =>
      findOutputSecret(text, secrets) === undefined;
    const send: ExplanationSend = (request) =>
      sendExplanationSubscription(request, { env, config, isOutputSafe });
    return { secrets, send };
  }
  if (!inputs.connectionId) {
    return undefined;
  }
  const opened = await deps.openConnection(id, inputs.connectionId);
  if (!opened.ok || opened.value.id !== inputs.connectionId) {
    return undefined;
  }
  const connection = opened.value;
  const keySecrets = buildOutputSecrets(
    inputs.route.provider,
    connection.apiKey,
  );
  const secrets = [...connection.secrets, ...keySecrets];
  const isOutputSafe = (text: string) =>
    findOutputSecret(text, secrets) === undefined;
  const send: ExplanationSend = (request, canResend) =>
    sendExplanationAttempt(request, {
      connection,
      fetch: deps.fetch,
      gate: (forward) => gateSend(forward, deps, canResend),
      isOutputSafe,
    });
  return { secrets, send };
}
