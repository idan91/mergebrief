import { settleInTime } from "../explanation-run/split/settle-in-time";
import { DEFAULT_DETAIL_CONCURRENCY } from "brief-core";
import { AnswerFailures } from "brief-core/explanation-answer";
import { buildToolAccessWarning } from "../../tool-access";
import { selectExplanationWireRoute } from "brief-core/explanation-packet";
import { dumpFailure } from "generators";
import { verifyExplanationSubscription } from "generators/explanation-subscription";
import {
  ExplanationDispatches,
  ExplanationFailureReasons,
  ExplanationInputChecks,
} from "generators/explanation";
import {
  composeGeneratorConfig,
  readGeneratorSettings,
} from "generators/generator-settings";
import { collectGuardSecrets } from "../../run-settings/utils";
import { maskSecrets } from "../generate/logic/output-secret";
import type { Provider } from "types/generator-config";

import {
  EXPLANATION_INPUT_TOKENS,
  isSubscriptionProvider,
} from "brief-core/explanation-policy";
import { GitHubApiErrorCodes, RepoFileKinds } from "github";
import {
  canMeasureExplanation,
  canReadExplanationJob,
  claimExplanationMeasurement,
  ExplanationCompletionReasons,
  ExplanationDispatchRefusals,
  createExplanationRequests,
  createGenerationProjection,
  createInstanceSettingsStore,
  dispatchExplanation,
  finishExplanation,
  markExplanationValidating,
  matchesExplanationRevision,
  ObservationKinds,
  prepareExplanation,
  readExplanationJob,
  readSettingsRefusal,
  type AppDatabase,
  type ExplanationCompletion,
  type StoredExplanationRequest,
} from "persistence";
import { ExplanationAttemptStates } from "types/explanation";
import { ConnectionStates } from "types/connections";
import { gateFetch } from "../../rate-limit-gate";
import type { ConsumeExplanation } from "../explanation";
import { runExplanation } from "../explanation-run";
import {
  ExplanationSteps,
  ExplanationStops,
  type ExplanationSettlement,
  type ExplanationDeps,
  type ExplanationRetry,
  type ExplanationStep,
  type ExplanationStop,
} from "../explanation-run/types";
import { checkInputs, MAX_COUNTING_MS } from "./check-inputs";
import { describeError } from "./describe-error";
import {
  SendRefusals,
  type ConsumerOptions,
  type ExplanationReader,
  type SendRefusal,
} from "./types";

const refused = {
  ok: false,
  error: ExplanationCompletionReasons.UNAVAILABLE,
} as const;

/** What a path holds when it is no text: the same on every read, so only its own quotes go. */
const UNREADABLE_CODES = new Set<string>([
  GitHubApiErrorCodes.NOT_TEXT,
  GitHubApiErrorCodes.NOT_A_BLOB,
]);

function classifyFailure(
  outcome: Exclude<ExplanationSettlement, { answer: unknown }>,
) {
  switch (outcome.reason) {
    case AnswerFailures.REPLY_TOO_LONG:
    case AnswerFailures.NO_JSON:
    case AnswerFailures.NO_HEADLINE:
    case AnswerFailures.NO_OUTCOMES:
    case AnswerFailures.INVALID_PACKET:
    case AnswerFailures.NO_VERIFIED_PASSAGE:
      return outcome.reason;
    case ExplanationFailureReasons.TIMEOUT:
      return ExplanationCompletionReasons.TIMEOUT;
    case ExplanationFailureReasons.UNAVAILABLE:
    case ExplanationFailureReasons.CANCELLED:
      return ExplanationCompletionReasons.UNAVAILABLE;
    default:
      return ExplanationCompletionReasons.PROVIDER;
  }
}

function classifyStop(reason: ExplanationStop, refusal: string | undefined) {
  if (refusal === SendRefusals.INPUT_LIMIT) {
    return ExplanationCompletionReasons.INPUT_LIMIT;
  }
  return reason === ExplanationStops.SUPERSEDED
    ? ExplanationCompletionReasons.STALE
    : ExplanationCompletionReasons.UNAVAILABLE;
}

function completion(
  runId: string,
  outcome: ExplanationSettlement,
): ExplanationCompletion {
  const stamp = outcome.usage ? { runId, usage: outcome.usage } : { runId };
  if ("answer" in outcome) {
    return {
      ...stamp,
      state: ExplanationAttemptStates.COMPLETED,
      answer: outcome.answer,
    };
  }
  const reason = classifyFailure(outcome);
  const state =
    outcome.dispatch === ExplanationDispatches.UNCERTAIN
      ? ExplanationAttemptStates.UNCERTAIN
      : ExplanationAttemptStates.FAILED;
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
  request: StoredExplanationRequest,
  verifyInstallation = false,
) {
  const { handle } = options;
  if (!(await canReadExplanationJob(handle, request))) {
    return undefined;
  }
  const requests = createExplanationRequests(handle, request.ctx);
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
  { provider }: StoredExplanationRequest["inputs"]["route"],
): Promise<boolean> {
  const opened = await openConnection(options, id, provider, false);
  return opened.ok;
}

/** Whether a second call may go out, counted against the daily cap first. */
async function claimRetry(
  options: ConsumerOptions,
  request: StoredExplanationRequest,
  runId: string,
  { cause, isWanted }: ExplanationRetry,
): Promise<boolean> {
  const { handle, logger } = options;
  const { connectionId, route } = request.inputs;
  if (await readSettingsRefusal(handle, request)) {
    return false;
  }
  if (connectionId && !(await isConnectionOpen(options, connectionId, route))) {
    return false;
  }
  const projection = createGenerationProjection(handle, request.ctx);
  const claimed = await projection.claimWantedUnit(runId, isWanted);
  logger.info("explanation needs a second call", {
    evt: "explanation.retry",
    cause,
    attemptId: String(request.id),
    prId: String(request.pullRequestId),
    headSha: request.inputs.headSha,
    sent: claimed,
  });
  return claimed;
}

/** The most calls of one explanation in parts that go out at once, as the instance sets it for briefs. */
async function readConcurrency(handle: AppDatabase): Promise<number> {
  const { settings } = await createInstanceSettingsStore(handle).read();
  const { detailConcurrency } = readGeneratorSettings(settings).values;
  return detailConcurrency ?? DEFAULT_DETAIL_CONCURRENCY;
}

function logRefusal(
  logger: ConsumerOptions["logger"],
  attemptId: string,
  reason: string,
): void {
  const fields = { evt: "explanation.skip", attemptId, reason };
  if (reason === ExplanationCompletionReasons.BUDGET) {
    logger.warn(
      "explanation not sent, too few runs left in the daily cap",
      fields,
    );
    return;
  }
  logger.info("explanation not sent", fields);
}

function gateCalls(
  { rateLimits }: ConsumerOptions,
  { id, inputs }: StoredExplanationRequest,
): ExplanationDeps["gate"] {
  const { connectionId, route } = inputs;
  if (!connectionId) {
    return undefined;
  }
  const gate = rateLimits.forCalls(connectionId, route.model);
  return (send) => gateFetch(send, gate, `explanation ${id}`);
}

function bindAttempt(
  options: ConsumerOptions,
  request: StoredExplanationRequest,
  signal?: AbortSignal,
  deadline?: number,
): ExplanationDeps {
  const { handle, route } = options;
  const { inputs, prNumber, repoId } = request;
  const target = {
    ...request,
    origin: request.caller.origin,
    baseSha: inputs.baseSha,
    headSha: inputs.headSha,
  };
  let local: Awaited<
    ReturnType<NonNullable<ExplanationDeps["openSubscription"]>>
  >;
  let reader: ExplanationReader | undefined;
  let verifyInstallation = false;
  let measurementId: string | undefined;
  let capReached = false;
  /** Why the attempt was not sent, for the log. The row keeps a broader reason. */
  let refusal: string | undefined;
  let guardSecrets = options.secrets ?? [];
  function reportError(
    attemptId: string,
    step: ExplanationStep,
    error: unknown,
  ) {
    options.logger.warn("a step of a high-level explanation threw", {
      evt: "explanation.step.fail",
      attemptId,
      prId: String(request.pullRequestId),
      headSha: inputs.headSha,
      step,
      error: maskSecrets(describeError(error), guardSecrets),
    });
  }
  function refuse(reason: SendRefusal) {
    refusal = signal?.aborted ? SendRefusals.CANCELLED : reason;
    return refused;
  }
  async function checkAccess() {
    const opened = await readAccess(options, request, verifyInstallation);
    if (!opened) {
      return refuse(SendRefusals.DENIED);
    }
    const live = await opened.fetchPullRequest(prNumber);
    if (!live.ok || live.value.repoId !== repoId) {
      return refuse(SendRefusals.PULL_REQUEST);
    }
    // Other parts may be reading files, so a failed check leaves them their reader.
    reader = opened;
    const current = matchesExplanationRevision(live.value, target);
    return { ok: true, value: { current, merged: live.value.merged } } as const;
  }

  return {
    signal,
    deadline,
    providerRouting: route?.providerRouting,
    fetch: options.fetch,
    gate: gateCalls(options, request),
    readQueued: async () => inputs,
    async reprepare() {
      if (!route) {
        return refuse(SendRefusals.ROUTE);
      }
      reader = await readAccess(options, request);
      if (!reader) {
        return refuse(SendRefusals.DENIED);
      }
      const prepared = await prepareExplanation(handle, target, reader, route);
      if (prepared.ok) {
        verifyInstallation = prepared.value.verifyInstallation;
      } else {
        refusal = prepared.error;
      }
      return prepared;
    },
    checkAccess,
    reportError,
    async dispatch(id, quoted, packets) {
      const selected = quoted.route;
      if (!route?.providers.includes(selected.provider)) {
        return refuse(SendRefusals.ROUTE);
      }
      if (isSubscriptionProvider(selected.provider)) {
        if (!options.subscription || quoted.connectionId !== undefined) {
          return refuse(SendRefusals.SUBSCRIPTION);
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
          return refuse(SendRefusals.SETTINGS);
        }
        const { env } = options.subscription;
        const { logger } = options;
        const verified = await verifyExplanationSubscription(
          block.value,
          env,
          (message) => logger.warn(message),
          signal,
        );
        if (!verified || signal?.aborted) {
          return refuse(SendRefusals.SUBSCRIPTION);
        }
        const toolAccess = buildToolAccessWarning(block.value.provider);
        if (toolAccess) {
          logger.warn(toolAccess.message, toolAccess.fields);
        }
        const credentials = await options.connections.read();
        if (credentials.unopenable.length) {
          return refuse(SendRefusals.CONNECTION);
        }
        local = {
          config: block.value,
          env,
          secrets: collectGuardSecrets(options.secrets ?? [], credentials),
        };
        guardSecrets = local.secrets;
      } else {
        if (!quoted.connectionId) {
          return refuse(SendRefusals.CONNECTION);
        }
        const opened = await openConnection(
          options,
          quoted.connectionId,
          selected.provider,
          false,
        );
        if (!opened.ok) {
          return refuse(SendRefusals.CONNECTION);
        }
        const claim = await claimExplanationMeasurement(handle, request);
        measurementId = claim;
        if (!claim) {
          return refuse(SendRefusals.CHANGED);
        }
        const { maxOutputTokens, timeoutMs } = quoted;
        const wire = selectExplanationWireRoute(
          selected,
          route.providerRouting,
        );
        if (!wire) {
          return refuse(SendRefusals.ROUTE);
        }
        const count = {
          maxInputTokens: EXPLANATION_INPUT_TOKENS,
          maxOutputTokens,
          timeoutMs,
          route: wire,
        };
        const remaining = (deadline ?? Infinity) - Date.now();
        if (remaining <= 0) {
          return refuse(SendRefusals.CANCELLED);
        }
        const measured = await checkInputs(
          packets,
          signal ? { ...count, signal } : count,
          { connection: opened.value, fetch: options.fetch },
          {
            label: `explanation count ${request.id}`,
            gate: options.rateLimits.forCounts(
              quoted.connectionId,
              selected.model,
            ),
            atOnce: await readConcurrency(handle),
            maxMs: Math.min(MAX_COUNTING_MS, remaining),
            reportError: (error) =>
              reportError(id, ExplanationSteps.ACCESS, error),
            async canCount() {
              const access = await checkAccess();
              if (!access.ok || !access.value.current) {
                return false;
              }
              const authorized = await canMeasureExplanation(
                handle,
                request,
                claim,
                access.value.merged,
              );
              const inTime = Date.now() < (deadline ?? Infinity);
              const allowed = authorized && inTime;
              return allowed;
            },
          },
        );
        if (measured === ExplanationInputChecks.TOO_LARGE) {
          return refuse(SendRefusals.INPUT_LIMIT);
        }
        const isUncounted =
          measured === ExplanationInputChecks.UNCOUNTED || signal?.aborted;
        if (isUncounted) {
          return refuse(SendRefusals.INPUT_COUNT);
        }
      }
      const limit = {
        signal: signal ?? new AbortController().signal,
        until: deadline,
      };
      const access = await settleInTime(checkAccess(), limit).catch(
        (error: unknown) => {
          reportError(id, ExplanationSteps.ACCESS, error);
          return refuse(SendRefusals.ACCESS_CHECK);
        },
      );
      if (!access) {
        return refuse(SendRefusals.CANCELLED);
      }
      if (!access.ok) {
        return access;
      }
      const isWanted = () => {
        const allowed = !signal?.aborted && Date.now() < (deadline ?? Infinity);
        return allowed;
      };
      if (!access.value.current || !isWanted()) {
        return refuse(SendRefusals.CHANGED);
      }
      verifyInstallation = verifyInstallation && packets.length > 1;
      const sent = await dispatchExplanation(
        handle,
        request,
        measurementId,
        isWanted,
        access.value.merged,
      );
      if (sent.ok) {
        return { ok: true, value: { runId: sent.value } };
      }
      capReached = sent.error === ExplanationDispatchRefusals.BUDGET;
      return refuse(SendRefusals.CHANGED);
    },
    claimRetry: (_id, runId, retry) =>
      claimRetry(options, request, runId, retry),
    async releaseRetry(_id, runId) {
      const projection = createGenerationProjection(handle, request.ctx);
      await projection.releaseUnit(runId);
    },
    readConcurrency: () => readConcurrency(handle),
    validating: (_id, runId) =>
      markExplanationValidating(handle, request, runId),
    async openConnection(_id, connectionId) {
      const { provider } = inputs.route;
      const opened = await openConnection(options, connectionId, provider);
      if (opened.ok) {
        guardSecrets = opened.value.secrets;
      }
      return opened;
    },
    openSubscription: async () => local,
    async readFile(_id, file) {
      const { path, ref, maxBytes } = file;
      if (!reader || file.signal.aborted) {
        return refused;
      }
      const result = await reader.fetchRepoFile({ path, ref, maxBytes });
      if (file.signal.aborted) {
        return refused;
      }
      if (!result.ok) {
        return UNREADABLE_CODES.has(result.error.code)
          ? { ok: true, value: undefined }
          : refused;
      }
      const value =
        result.value.kind === RepoFileKinds.FILE
          ? result.value.content
          : undefined;
      return { ok: true, value };
    },
    async settle(attemptId, runId, outcome) {
      const finished = await finishExplanation(
        handle,
        request,
        completion(runId, outcome),
      );
      if (finished?.failure) {
        options.logger.warn("High-level explanation failed", {
          evt: "explanation.fail",
          attemptId,
          prId: String(request.pullRequestId),
          headSha: inputs.headSha,
          reason: "reason" in outcome ? outcome.reason : finished.failure,
          dispatch: outcome.dispatch,
        });
      } else if ("answer" in outcome && outcome.failedParts) {
        options.logger.warn("explanation leaves parts out", {
          evt: "explanation.partial",
          attemptId,
          prId: String(request.pullRequestId),
          headSha: inputs.headSha,
          parts: inputs.parts,
          failed: outcome.failedParts,
        });
      }
    },
    keepRejected(attemptId, reply) {
      const label = `explanation-${attemptId}`;
      dumpFailure(options.failureDir, { label, ...reply });
    },
    async stop(attemptId, reason) {
      const settings = await readSettingsRefusal(handle, request);
      const failure = capReached
        ? ExplanationCompletionReasons.BUDGET
        : (settings ?? classifyStop(reason, refusal));
      const finished = await finishExplanation(
        handle,
        request,
        {
          state: ExplanationAttemptStates.FAILED,
          reason: failure,
        },
        measurementId,
      );
      // Another delivery may hold the attempt, which then is not refused at all.
      if (finished) {
        const exact = capReached ? failure : (settings ?? refusal ?? failure);
        logRefusal(options.logger, attemptId, exact);
      }
    },
  };
}

export function createExplanationConsumer(
  options: ConsumerOptions,
): ConsumeExplanation {
  return async (id, signal, deadline) => {
    const started = Date.now();
    const request = await readExplanationJob(options.handle, id);
    if (!request) {
      return;
    }
    const { parts = 1, timeoutMs } = request.inputs;
    const until =
      parts > 1
        ? Math.min(started + timeoutMs, deadline ?? Infinity)
        : deadline;
    const deps = bindAttempt(options, request, signal, until);
    await runExplanation(String(id), deps);
  };
}
