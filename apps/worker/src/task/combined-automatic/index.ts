import { CombinedModes, readCombinedPolicy } from "brief-core/combined-policy";
import type { Logger } from "logging";
import {
  AutomaticRefusals,
  createInstanceSettingsStore,
  hasAutomaticCombined,
  prepareCombined,
  queueAutomaticCombined,
} from "persistence";
import { AUTOMATIC_VALID_MS } from "./consts";
import type {
  BriefExplainerOptions,
  ExplainBrief,
  FinishedBrief,
} from "./types";

/** Read from the database alone, so most runs end here without a GitHub call. */
async function owesExplanation(
  { handle }: BriefExplainerOptions,
  brief: FinishedBrief,
) {
  const { ctx, repoId } = brief;
  if (!("installationId" in ctx)) {
    return false;
  }
  const { settings } = await createInstanceSettingsStore(handle).read();
  const policy = readCombinedPolicy(settings, {
    repoId: String(repoId),
    installed: true,
  });
  if (policy?.mode !== CombinedModes.AUTOMATIC) {
    return false;
  }
  return !(await hasAutomaticCombined(handle, ctx, brief));
}

async function queueExplanation(
  options: BriefExplainerOptions,
  brief: FinishedBrief,
) {
  const { handle, route } = options;
  const reader = await options.openReader(brief);
  if (!reader) {
    return { ok: false, error: AutomaticRefusals.DENIED } as const;
  }
  const prepared = await prepareCombined(handle, brief, reader, route);
  if (!prepared.ok) {
    return prepared;
  }
  const { ctx, pullRequestId, briefId } = brief;
  return queueAutomaticCombined(handle, ctx, {
    pullRequestId,
    briefId,
    inputs: prepared.value.inputs,
    expiresAt: new Date(Date.now() + AUTOMATIC_VALID_MS),
  });
}

function reportSkip(log: Logger, reason: string) {
  const fields = { evt: "explanation.skip", reason };
  if (reason === AutomaticRefusals.BUDGET) {
    log.warn("automatic explanation not queued, daily cap reached", fields);
    return;
  }
  log.info("automatic explanation not queued", fields);
}

/** Queues the high-level explanation an Operator asked for after every Brief. */
export function createBriefExplainer(
  options: BriefExplainerOptions,
): ExplainBrief {
  return async (brief, log) => {
    try {
      if (!(await owesExplanation(options, brief))) {
        return;
      }
      const queued = await queueExplanation(options, brief);
      if (!queued.ok) {
        reportSkip(log, queued.error);
        return;
      }
      const { id, disposition } = queued.value;
      log.info("automatic explanation queued", {
        evt: "explanation.enqueue",
        attemptId: String(id),
        disposition,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log.warn("automatic explanation could not be queued", {
        evt: "explanation.enqueue.fail",
        error: message,
      });
    }
  };
}
