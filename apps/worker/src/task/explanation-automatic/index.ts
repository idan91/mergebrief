import {
  ExplanationModes,
  readExplanationPolicy,
} from "brief-core/explanation-policy";
import type { Logger } from "logging";
import {
  AutomaticRefusals,
  ExplanationOrigins,
  createInstanceSettingsStore,
  hasAutomaticExplanation,
  prepareExplanation,
  queueAutomaticExplanation,
  type AppDatabase,
} from "persistence";
import { ExplanationRequestDispositions } from "types/explanation";
import { AUTOMATIC_VALID_MS, FALLBACK_JOB_DELAY_SECONDS } from "./consts";
import type {
  BriefExplainer,
  BriefExplainerOptions,
  StoredBriefTarget,
} from "./types";

/** Read from the database alone, so most runs end here without a GitHub call. */
async function asksForExplanation(
  handle: AppDatabase,
  { ctx, repoId }: Pick<StoredBriefTarget, "ctx" | "repoId">,
) {
  if (!("installationId" in ctx)) {
    return false;
  }
  const { settings } = await createInstanceSettingsStore(handle).read();
  const policy = readExplanationPolicy(settings, {
    repoId: String(repoId),
    installed: true,
  });
  return policy?.mode === ExplanationModes.AUTOMATIC;
}

async function queueExplanation(
  options: BriefExplainerOptions,
  brief: StoredBriefTarget,
  delaySeconds?: number,
) {
  const { handle, route } = options;
  const reader = await options.openReader(brief);
  if (!reader) {
    return { ok: false, error: AutomaticRefusals.DENIED } as const;
  }
  const target = { ...brief, origin: ExplanationOrigins.AUTOMATIC };
  const prepared = await prepareExplanation(handle, target, reader, route);
  if (!prepared.ok) {
    return prepared;
  }
  const { ctx, pullRequestId, briefId } = brief;
  const details = {
    pullRequestId,
    briefId,
    inputs: prepared.value.inputs,
    expiresAt: new Date(Date.now() + AUTOMATIC_VALID_MS),
  };
  const queued = await queueAutomaticExplanation(
    handle,
    ctx,
    details,
    delaySeconds,
  );
  const { timeoutMs } = details.inputs;
  return queued.ok
    ? ({ ok: true, value: { ...queued.value, timeoutMs } } as const)
    : queued;
}

function reportSkip(log: Logger, reason: string) {
  const fields = { evt: "explanation.skip", reason };
  if (reason === AutomaticRefusals.BUDGET) {
    log.warn(
      "automatic explanation not queued, too few runs left in the daily cap",
      fields,
    );
    return;
  }
  log.info("automatic explanation not queued", fields);
}

function reportQueueFailure(log: Logger, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  log.warn("automatic explanation could not be queued", {
    evt: "explanation.enqueue.fail",
    error: message,
  });
}

/** The consumer's own failures are on the attempt; a throw is one it could not store. */
async function runAttempt(
  { consume }: BriefExplainerOptions,
  attemptId: bigint,
  log: Logger,
  signal: AbortSignal,
  deadline: number,
) {
  try {
    await consume(attemptId, signal, deadline);
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log.warn("automatic explanation stopped before its attempt was settled", {
      evt: "explanation.run.fail",
      attemptId: String(attemptId),
      error: message,
    });
    return false;
  }
}

async function enqueue(
  options: BriefExplainerOptions,
  brief: StoredBriefTarget,
  log: Logger,
  delaySeconds?: number,
) {
  const queued = await queueExplanation(options, brief, delaySeconds);
  if (!queued.ok) {
    reportSkip(log, queued.error);
    return undefined;
  }
  const { id, disposition } = queued.value;
  log.info("automatic explanation queued", {
    evt: "explanation.enqueue",
    attemptId: String(id),
    disposition,
  });
  return queued.value;
}

/** Writes the high-level explanation an Operator asked for with every Brief. */
export function createBriefExplainer(
  options: BriefExplainerOptions,
): BriefExplainer {
  const { handle } = options;
  return {
    async isOwed(pullRequest, log) {
      try {
        return await asksForExplanation(handle, pullRequest);
      } catch (error) {
        reportQueueFailure(log, error);
        return false;
      }
    },

    async write(brief, log, limit, observe) {
      try {
        const delay = FALLBACK_JOB_DELAY_SECONDS;
        const receipt = await enqueue(options, brief, log, delay);
        // One a reviewer already asked for runs in its own job.
        if (receipt?.disposition === ExplanationRequestDispositions.QUEUED) {
          const deadline = limit.extendTo(receipt.timeoutMs);
          const settled = await runAttempt(
            options,
            receipt.id,
            log,
            limit.signal,
            deadline,
          );
          if (!settled) {
            observe?.("failed");
          }
        } else {
          observe?.(receipt?.disposition ?? "refused");
        }
      } catch (error) {
        observe?.("failed");
        reportQueueFailure(log, error);
      }
    },

    async queue(brief, log) {
      try {
        const { ctx } = brief;
        const settled =
          !(await asksForExplanation(handle, brief)) ||
          (await hasAutomaticExplanation(handle, ctx, brief));
        if (!settled) {
          await enqueue(options, brief, log);
        }
      } catch (error) {
        reportQueueFailure(log, error);
      }
    },
  };
}
