import { isSubscriptionProvider } from "brief-core/combined-policy";
import { sendCombinedSubscription } from "generators/combined-subscription";
import type { CombinedInputs } from "persistence";
import { readBestEvidence } from "./read-evidence";
import { rejectReply } from "./reject-reply";
import { retryTitle } from "./retry-title";
import {
  sendCombinedAttempt,
  CombinedDispatches,
  CombinedFailureReasons,
} from "generators/combined";
import {
  buildOutputSecrets,
  findOutputSecret,
} from "../generate/logic/output-secret";
import { isDeepStrictEqual } from "node:util";
import { hash } from "node:crypto";
import {
  COMBINED_FILTER_SHA256,
  COMBINED_PROMPT,
  COMBINED_PROMPT_SHA256,
} from "brief-core/combined-answer";
import {
  selectCombinedWireRoute,
  type CombinedPacket,
} from "brief-core/combined-packet";
import {
  CombinedStops,
  type CombinedSettlement,
  type CombinedExplanationDeps,
} from "./types";

function matchesPacket(inputs: CombinedInputs, packet: CombinedPacket) {
  const pinned =
    inputs.baseSha === packet.baseSha &&
    inputs.mergeBaseSha === packet.mergeBaseSha &&
    inputs.headSha === packet.headSha &&
    inputs.inputTokens === packet.inputTokens;
  const frozen =
    inputs.promptDigest === COMBINED_PROMPT_SHA256 &&
    inputs.filterDigest === COMBINED_FILTER_SHA256 &&
    packet.packet.startsWith(COMBINED_PROMPT);
  const digest = hash("sha256", packet.packet);
  const exact = digest === inputs.packetDigest && digest === packet.digest;
  return pinned && frozen && exact;
}

export async function runCombinedExplanation(
  id: string,
  deps: CombinedExplanationDeps,
): Promise<void> {
  try {
    await processAttempt(id, deps);
  } catch {
    // Graphile persists thrown messages. A lost commit acknowledgement must never trigger another write.
    throw new Error("Combined explanation storage failed");
  }
}

async function processAttempt(id: string, deps: CombinedExplanationDeps) {
  const queued = await deps.readQueued(id);
  if (!queued) {
    return;
  }
  const prepared = await prepareAttempt(id, queued, deps);
  if (!prepared.ok) {
    return deps.stop(id, prepared.error);
  }

  const dispatch = await deps.dispatch(id, queued, prepared.value.packet);
  if (!dispatch.ok) {
    return deps.stop(id, CombinedStops.UNAVAILABLE);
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
  queued: CombinedInputs,
  deps: CombinedExplanationDeps,
) {
  const unavailable = { ok: false, error: CombinedStops.UNAVAILABLE } as const;
  const stale = { ok: false, error: CombinedStops.SUPERSEDED } as const;
  try {
    if (deps.signal?.aborted) {
      return unavailable;
    }
    const fresh = await deps.reprepare(id);
    if (!fresh.ok) {
      return unavailable;
    }
    const { inputs, packet } = fresh.value;
    const matches =
      isDeepStrictEqual(queued, inputs) && matchesPacket(queued, packet);
    if (!matches) {
      return stale;
    }

    const access = await deps.checkAccess(id, queued);
    if (!access.ok || deps.signal?.aborted) {
      return unavailable;
    }
    return access.value.current
      ? ({ ok: true, value: packet } as const)
      : stale;
  } catch {
    return unavailable;
  }
}

async function runAttempt(
  id: string,
  runId: string,
  inputs: CombinedInputs,
  packet: CombinedPacket,
  deps: CombinedExplanationDeps,
): Promise<CombinedSettlement> {
  let failure: CombinedSettlement = {
    dispatch: CombinedDispatches.NOT_SENT,
    reason: CombinedFailureReasons.UNAVAILABLE,
  };
  try {
    const delivery = await openDelivery(id, inputs, deps);
    if (!delivery) {
      return failure;
    }
    const { secrets, send } = delivery;
    const { inputTokens, maxOutputTokens, timeoutMs, route } = inputs;
    failure = {
      dispatch: CombinedDispatches.UNCERTAIN,
      reason: CombinedFailureReasons.TRANSPORT,
    };
    const request = {
      packet: packet.packet,
      inputTokens,
      maxOutputTokens,
      timeoutMs,
    };
    const wire = route && selectCombinedWireRoute(route, deps.providerRouting);
    if (route && !wire) {
      return failure;
    }
    const selected = wire ? { ...request, route: wire } : request;
    const attempt = deps.signal
      ? { ...selected, signal: deps.signal }
      : selected;
    const deadline = Date.now() + timeoutMs;
    const response = await send(attempt);
    if (!response.ok) {
      return response.error;
    }

    const { text, usage, retried } = await retryTitle(
      response.value,
      { id, runId, inputs, packet, request: attempt, send, deadline },
      deps,
    );
    const dispatch = CombinedDispatches.TERMINAL;
    const terminal = usage
      ? ({ dispatch, usage } as const)
      : ({ dispatch } as const);
    failure = { ...terminal, reason: CombinedFailureReasons.UNAVAILABLE };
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
      { text, retried },
      deps,
      timeoutMs,
    );
    if (!evidence.ok) {
      const reason = rejectReply(id, text, evidence.error, secrets, deps);
      return { ...terminal, reason };
    }
    const answer = evidence.value;
    if (findOutputSecret(answer, secrets)) {
      return { ...terminal, reason: CombinedFailureReasons.OUTPUT_SECRET };
    }

    const after = await deps.checkAccess(id, inputs);
    if (!after.ok) {
      return failure;
    }
    const historical = !before.value.current || !after.value.current;
    return { ...terminal, answer, historical };
  } catch {
    return failure;
  }
}

type Attempt = Parameters<typeof sendCombinedAttempt>[0];

async function openDelivery(
  id: string,
  inputs: CombinedInputs,
  deps: CombinedExplanationDeps,
) {
  if (isSubscriptionProvider(inputs.route.provider)) {
    const local = await deps.openSubscription?.();
    if (!local || inputs.connectionId !== undefined) {
      return undefined;
    }
    const { secrets, env, config } = local;
    const isOutputSafe = (text: string) =>
      findOutputSecret(text, secrets) === undefined;
    return {
      secrets,
      send: (request: Attempt) =>
        sendCombinedSubscription(request, { env, config, isOutputSafe }),
    };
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
  return {
    secrets,
    send: (request: Attempt) =>
      sendCombinedAttempt(request, {
        connection,
        fetch: deps.fetch,
        isOutputSafe,
      }),
  };
}
