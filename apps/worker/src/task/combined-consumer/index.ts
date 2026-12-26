import { AnswerFailures } from "brief-core/combined-answer";
import { buildToolAccessWarning } from "../../tool-access";
import { selectCombinedWireRoute } from "brief-core/combined-packet";
import { dumpFailure } from "generators";
import { verifyCombinedSubscription } from "generators/combined-subscription";
import {
  checkCombinedInput,
  CombinedDispatches,
  CombinedFailureReasons,
} from "generators/combined";
import {
  composeGeneratorConfig,
  readGeneratorSettings,
} from "generators/generator-settings";
import { collectGuardSecrets } from "../../run-settings/utils";
import type { Provider } from "types/generator-config";

import { isSubscriptionProvider } from "brief-core/combined-policy";
import { RepoFileKinds } from "github";
import {
  canReadCombinedJob,
  ChargeOutcomes,
  claimCombinedMeasurement,
  CombinedCompletionReasons,
  CombinedDispatchRefusals,
  createCombinedRequests,
  createGenerationProjection,
  createInstanceSettingsStore,
  dispatchCombined,
  finishCombined,
  markCombinedValidating,
  ObservationKinds,
  prepareCombined,
  readCombinedJob,
  readSettingsRefusal,
  utcDayBounds,
  type CombinedCompletion,
  type StoredCombinedRequest,
} from "persistence";
import { CombinedAttemptStates } from "types/combined";
import { ConnectionStates } from "types/connections";
import { PrStates } from "types/pull-requests";
import type { ConsumeCombined } from "../combined";
import { runCombinedExplanation } from "../combined-explanation";
import {
  CombinedStops,
  type CombinedSettlement,
  type CombinedExplanationDeps,
  type CombinedStop,
} from "../combined-explanation/types";
import type { CombinedReader, ConsumerOptions } from "./types";

const refused = {
  ok: false,
  error: CombinedCompletionReasons.UNAVAILABLE,
} as const;

function classifyFailure(
  outcome: Exclude<CombinedSettlement, { answer: unknown }>,
) {
  switch (outcome.reason) {
    case AnswerFailures.REPLY_TOO_LONG:
    case AnswerFailures.NO_JSON:
    case AnswerFailures.NO_HEADLINE:
    case AnswerFailures.NO_OUTCOMES:
    case AnswerFailures.INVALID_PACKET:
    case AnswerFailures.NO_VERIFIED_PASSAGE:
      return outcome.reason;
    case CombinedFailureReasons.TIMEOUT:
      return CombinedCompletionReasons.TIMEOUT;
    case CombinedFailureReasons.UNAVAILABLE:
    case CombinedFailureReasons.CANCELLED:
      return CombinedCompletionReasons.UNAVAILABLE;
    default:
      return CombinedCompletionReasons.PROVIDER;
  }
}

function classifyStop(reason: CombinedStop) {
  return reason === CombinedStops.SUPERSEDED
    ? CombinedCompletionReasons.STALE
    : CombinedCompletionReasons.UNAVAILABLE;
}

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
  const reason = classifyFailure(outcome);
  const state =
    outcome.dispatch === CombinedDispatches.UNCERTAIN
      ? CombinedAttemptStates.UNCERTAIN
      : CombinedAttemptStates.FAILED;
  return { ...stamp, state, reason };
}

async function openConnection(
  options: ConsumerOptions,
  id: string,
  provider: Provider,
  guardOutput = true,
) {
  const reading = await options.connections.read();
  const { opened, unopenable } = reading;
  const active = opened.find(
    (row) =>
      row.id === id &&
      row.type === provider &&
      row.state === ConnectionStates.ACTIVE,
  );
  if (!active || unopenable.length) {
    return refused;
  }
  const secrets = guardOutput
    ? collectGuardSecrets(options.secrets ?? [], reading)
    : [];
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
  verifyInstallation = false,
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
  return options.authorize(request, verifyInstallation);
}

/** Removing a Connection leaves the settings revision as it was. */
async function isConnectionOpen(
  options: ConsumerOptions,
  id: string,
  { provider }: StoredCombinedRequest["inputs"]["route"],
): Promise<boolean> {
  const opened = await openConnection(options, id, provider, false);
  return opened.ok;
}

/** Whether a second call may go out, counted against the daily cap first. */
async function claimRetry(
  options: ConsumerOptions,
  request: StoredCombinedRequest,
  runId: string,
): Promise<boolean> {
  const { handle, logger } = options;
  const { connectionId, route } = request.inputs;
  if (await readSettingsRefusal(handle, request)) {
    return false;
  }
  if (connectionId && !(await isConnectionOpen(options, connectionId, route))) {
    return false;
  }
  const { from, to } = utcDayBounds(new Date());
  const projection = createGenerationProjection(handle, request.ctx);
  const claim = await projection.claimUnits({ from, to, runId, units: 1 });
  const claimed = claim.ok && claim.value.kind === ChargeOutcomes.CHARGED;
  logger.info("explanation left out what the title names", {
    evt: "explanation.retry",
    attemptId: String(request.id),
    prId: String(request.pullRequestId),
    headSha: request.inputs.headSha,
    sent: claimed,
  });
  return claimed;
}

function bindAttempt(
  options: ConsumerOptions,
  request: StoredCombinedRequest,
  signal?: AbortSignal,
): CombinedExplanationDeps {
  const { handle, route } = options;
  const { inputs, prNumber, repoId } = request;
  let local: Awaited<
    ReturnType<NonNullable<CombinedExplanationDeps["openSubscription"]>>
  >;
  let reader: CombinedReader | undefined;
  let verifyInstallation = false;
  let measurementId: string | undefined;
  let capReached = false;
  async function checkAccess() {
    reader = await readAccess(options, request, verifyInstallation);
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
    providerRouting: route?.providerRouting,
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
      const prepared = await prepareCombined(handle, target, reader, route);
      if (prepared.ok) {
        verifyInstallation = prepared.value.verifyInstallation;
      }
      return prepared;
    },
    checkAccess,
    async dispatch(_id, quoted, packet) {
      if (!route) {
        return refused;
      }
      const selected = quoted.route;
      if (!route.providers.includes(selected.provider)) {
        return refused;
      }
      if (isSubscriptionProvider(selected.provider)) {
        if (!options.subscription || quoted.connectionId !== undefined) {
          return refused;
        }
        const reading = await createInstanceSettingsStore(handle).read();
        const stored = readGeneratorSettings(reading.settings);
        const block = composeGeneratorConfig(
          options.subscription.file,
          stored.values,
          selected,
        );
        if (
          !block.ok ||
          stored.unreadableKeys.length ||
          String(reading.revision) !== quoted.settingsRevision
        ) {
          return refused;
        }
        const { env } = options.subscription;
        const { logger } = options;
        const verified = await verifyCombinedSubscription(
          block.value,
          env,
          (message) => logger.warn(message),
          signal,
        );
        if (!verified || signal?.aborted) {
          return refused;
        }
        const toolAccess = buildToolAccessWarning(block.value.provider);
        if (toolAccess) {
          logger.warn(toolAccess.message, toolAccess.fields);
        }
        const credentials = await options.connections.read();
        if (credentials.unopenable.length) {
          return refused;
        }
        local = {
          config: block.value,
          env,
          secrets: collectGuardSecrets(options.secrets ?? [], credentials),
        };
      } else {
        if (!quoted.connectionId) {
          return refused;
        }
        const opened = await openConnection(
          options,
          quoted.connectionId,
          selected.provider,
          false,
        );
        if (!opened.ok) {
          return refused;
        }
        measurementId = await claimCombinedMeasurement(handle, request);
        if (!measurementId) {
          return refused;
        }
        const { inputTokens, maxOutputTokens, timeoutMs } = quoted;
        const wire = selectCombinedWireRoute(selected, route.providerRouting);
        if (!wire) {
          return refused;
        }
        const count = {
          packet,
          inputTokens,
          maxOutputTokens,
          timeoutMs,
          route: wire,
        };
        const measured = await checkCombinedInput(
          signal ? { ...count, signal } : count,
          { connection: opened.value, fetch: options.fetch },
        );
        if (!measured || signal?.aborted) {
          return refused;
        }
      }
      const access = await checkAccess().catch(() => refused);
      if (!access.ok || !access.value.current || signal?.aborted) {
        return refused;
      }
      verifyInstallation = false;
      const sent = await dispatchCombined(handle, request, measurementId);
      if (sent.ok) {
        return { ok: true, value: { runId: sent.value } };
      }
      capReached = sent.error === CombinedDispatchRefusals.BUDGET;
      return refused;
    },
    claimRetry: (_id, runId) => claimRetry(options, request, runId),
    validating: (_id, runId) => markCombinedValidating(handle, request, runId),
    openConnection: (_id, connectionId) =>
      openConnection(options, connectionId, inputs.route.provider),
    openSubscription: async () => local,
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
    async settle(attemptId, runId, outcome) {
      const finished = await finishCombined(
        handle,
        request,
        completion(runId, outcome),
      );
      if (finished?.failure) {
        options.logger.warn("High-level explanation failed", {
          evt: "combined.fail",
          attemptId,
          prId: String(request.pullRequestId),
          headSha: inputs.headSha,
          reason: "reason" in outcome ? outcome.reason : finished.failure,
          dispatch: outcome.dispatch,
        });
      }
    },
    keepRejected(attemptId, reply) {
      const label = `combined-${attemptId}`;
      dumpFailure(options.failureDir, { label, ...reply });
    },
    async stop(attemptId, reason) {
      const failure = capReached
        ? CombinedCompletionReasons.BUDGET
        : ((await readSettingsRefusal(handle, request)) ??
          classifyStop(reason));
      if (capReached) {
        options.logger.warn("explanation not sent, daily cap reached", {
          evt: "explanation.skip",
          attemptId,
          reason: failure,
        });
      }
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
