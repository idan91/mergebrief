import {
  checkCombinedInput,
  CombinedDispatches,
  CombinedFailureReasons,
} from "generators/combined";
import { RepoFileKinds } from "github";
import {
  canReadCombinedJob,
  claimCombinedMeasurement,
  CombinedCompletionReasons,
  createCombinedRequests,
  dispatchCombined,
  finishCombined,
  markCombinedValidating,
  ObservationKinds,
  prepareCombined,
  readCombinedJob,
  type CombinedCompletion,
  type StoredCombinedRequest,
} from "persistence";
import { CombinedAttemptStates } from "types/combined";
import { ConnectionStates, ConnectionTypes } from "types/connections";
import { PrStates } from "types/pull-requests";
import type { ConsumeCombined } from "../combined";
import { runCombinedExplanation } from "../combined-explanation";
import {
  CombinedStops,
  type CombinedSettlement,
  type CombinedExplanationDeps,
} from "../combined-explanation/types";
import { buildOutputSecrets } from "../generate/logic/output-secret";
import type { CombinedReader, ConsumerOptions } from "./types";

const refused = {
  ok: false,
  error: CombinedCompletionReasons.UNAVAILABLE,
} as const;

function completion(
  runId: string,
  outcome: CombinedSettlement,
): CombinedCompletion {
  const stamp = outcome.usage ? { runId, usage: outcome.usage } : { runId };
  if ("answer" in outcome) {
    return {
      ...stamp,
      state: CombinedAttemptStates.COMPLETED,
      answer: outcome.answer,
    };
  }
  const reason =
    outcome.reason === CombinedFailureReasons.TIMEOUT
      ? CombinedCompletionReasons.TIMEOUT
      : CombinedCompletionReasons.PROVIDER;
  const state =
    outcome.dispatch === CombinedDispatches.UNCERTAIN
      ? CombinedAttemptStates.UNCERTAIN
      : CombinedAttemptStates.FAILED;
  return { ...stamp, state, reason };
}

async function openConnection(
  options: ConsumerOptions,
  id: string,
  guardOutput = true,
) {
  const { opened, unopenable } = await options.connections.read();
  const active = opened.find(
    (row) =>
      row.id === id &&
      row.type === ConnectionTypes.OPENAI &&
      row.state === ConnectionStates.ACTIVE,
  );
  if (!active || unopenable.length) {
    return refused;
  }
  const secrets = guardOutput
    ? opened.flatMap((row) => buildOutputSecrets(row.type, row.secret))
    : [];
  if (guardOutput) {
    secrets.push(...(options.secrets ?? []));
  }
  return {
    ok: true,
    value: {
      id,
      verified: true,
      apiKey: active.secret,
      host: active.host,
      secrets,
    },
  } as const;
}

async function readAccess(
  options: ConsumerOptions,
  request: StoredCombinedRequest,
) {
  const { handle } = options;
  if (!(await canReadCombinedJob(handle, request))) {
    return undefined;
  }
  const requests = createCombinedRequests(handle, request.ctx);
  const status = await requests.status(
    request,
    request.id,
    async (source) => source.kind === ObservationKinds.REQUEST,
  );
  if (!status) {
    return undefined;
  }
  return options.authorize(request);
}

function bindAttempt(
  options: ConsumerOptions,
  request: StoredCombinedRequest,
  signal?: AbortSignal,
): CombinedExplanationDeps {
  const { handle, route } = options;
  const { inputs, prNumber, repoId } = request;
  let reader: CombinedReader | undefined;
  let measurementId: string | undefined;
  async function checkAccess() {
    reader = await readAccess(options, request);
    if (!reader) {
      return refused;
    }
    const live = await reader.fetchPullRequest(prNumber);
    if (!live.ok || live.value.repoId !== repoId) {
      return refused;
    }
    const current =
      live.value.baseSha === inputs.baseSha &&
      live.value.headSha === inputs.headSha &&
      live.value.state === PrStates.OPEN;
    return { ok: true, value: { current } } as const;
  }

  return {
    signal,
    fetch: options.fetch,
    readQueued: async () => inputs,
    async reprepare() {
      if (!route) {
        return refused;
      }
      reader = await readAccess(options, request);
      if (!reader) {
        return refused;
      }
      const target = {
        ...request,
        baseSha: inputs.baseSha,
        headSha: inputs.headSha,
      };
      return prepareCombined(handle, target, reader, route);
    },
    checkAccess,
    async dispatch(_id, quoted, packet) {
      if (!route) {
        return refused;
      }
      const opened = await openConnection(options, quoted.connectionId, false);
      if (!opened.ok) {
        return refused;
      }
      measurementId = await claimCombinedMeasurement(handle, request);
      if (!measurementId) {
        return refused;
      }
      const { inputTokens, maxOutputTokens, timeoutMs } = quoted;
      const count = { packet, inputTokens, maxOutputTokens, timeoutMs };
      const measured = await checkCombinedInput(
        signal ? { ...count, signal } : count,
        { connection: opened.value, fetch: options.fetch },
      );
      if (!measured || signal?.aborted) {
        return refused;
      }
      const access = await checkAccess().catch(() => refused);
      if (!access.ok || !access.value.current || signal?.aborted) {
        return refused;
      }
      const runId = await dispatchCombined(
        handle,
        request,
        route.transport,
        measurementId,
      );
      return runId ? { ok: true, value: { runId } } : refused;
    },
    validating: (_id, runId) => markCombinedValidating(handle, request, runId),
    openConnection: (_id, connectionId) =>
      openConnection(options, connectionId),
    async readFile(_id, file) {
      const { path, ref, maxBytes } = file;
      if (!reader || file.signal.aborted) {
        return refused;
      }
      const result = await reader.fetchRepoFile({ path, ref, maxBytes });
      if (!result.ok || file.signal.aborted) {
        return refused;
      }
      const value =
        result.value.kind === RepoFileKinds.FILE
          ? result.value.content
          : undefined;
      return { ok: true, value };
    },
    async settle(_id, runId, outcome) {
      await finishCombined(handle, request, completion(runId, outcome));
    },
    async stop(_id, reason) {
      const failure =
        reason === CombinedStops.SUPERSEDED
          ? CombinedCompletionReasons.STALE
          : CombinedCompletionReasons.UNAVAILABLE;
      await finishCombined(
        handle,
        request,
        {
          state: CombinedAttemptStates.FAILED,
          reason: failure,
        },
        measurementId,
      );
    },
  };
}

export function createCombinedConsumer(
  options: ConsumerOptions,
): ConsumeCombined {
  return async (id, signal) => {
    const request = await readCombinedJob(options.handle, id);
    if (request) {
      await runCombinedExplanation(
        String(id),
        bindAttempt(options, request, signal),
      );
    }
  };
}
