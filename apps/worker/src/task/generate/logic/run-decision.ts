import {
  ClaimEnds,
  ClaimOutcomes,
  createIngestRoutines,
  type BriefSpanRow,
  type ClaimRunOutcome,
  type ExhaustedClaim,
  type GenerationProjection,
  type GenerationRow,
  type GenerationTarget,
} from "persistence";
import { GenerationStatuses } from "types/generations";
import { DEFAULT_HEAD_POLL_INTERVAL_MS } from "../consts";
import { RunDecisionKinds, type RunContext, type RunDecision } from "../types";
import { buildAttemptFields } from "../utils";
import {
  buildAfterLeaseRequest,
  scheduleClaimRecovery,
} from "./claim-recovery";
import { readClaimSettings, readNewestSettings } from "./claim-settings";
import { postFailedEntry } from "./failed-entry";
import { listRunStops, traceRunStep } from "./step-span";
import { applySpendGate, refuseAtCap } from "./spend-gate";

/**
 * Whether the run reaches a model, decided once. A run over the pair's stored
 * brief on a row no run claimed takes no claim: it meets the cap here as a
 * ceiling and is charged at its first paid call. Any other run projects itself
 * if ingest did not and claims the row under the cap (every claim queuing the
 * head's next recovery job), or stands down when another run holds or finished
 * it or another head holds a live claim, re-queuing after the holder's lease,
 * or one head poll at most behind another head. `run.leaveRow` and `run.runId`
 * settle before any provider call.
 */
export async function decideRun(context: RunContext): Promise<RunDecision> {
  const { payload, run, existingBrief } = context;
  if (existingBrief !== undefined && !context.recovering) {
    const unclaimed = await decideUnclaimedStoredBriefRun(
      context,
      existingBrief,
    );
    if (unclaimed !== undefined) {
      return unclaimed;
    }
  }

  if (existingBrief === undefined) {
    await projectIfUnprojected(
      context.projection,
      context.target,
      context.projected,
    );
    const followed = await followOtherHeadRun(context);
    if (followed) {
      return { kind: RunDecisionKinds.STAND_DOWN };
    }
  }
  run.leaveRow = false;
  const claim = await traceRunStep(
    "generation.claim",
    listRunStops(context),
    async (span) => {
      // The run's one settings reading: the claim records its revision, provider and model.
      run.settings = await readClaimSettings(context);
      const claimed = await applySpendGate(payload, context);
      span.setAttributes({ "mergebrief.claim": claimed.kind });
      return claimed;
    },
  );
  if (claim.kind === ClaimOutcomes.RUNNING) {
    await followHolder(context, claim.leaseRemainingMs);
  }
  if (claim.kind === ClaimOutcomes.EXHAUSTED) {
    await announceExhaustedRun(context, claim);
  }
  return decideFromClaim(context, claim);
}

/**
 * `undefined` when a claim still names the row, live or lapsed: a holder may
 * be paying for this head, and the recovery job takes a lapsed claim over, so
 * this run goes through the claim and meets them there.
 */
async function decideUnclaimedStoredBriefRun(
  context: RunContext,
  storedBrief: BriefSpanRow,
): Promise<RunDecision | undefined> {
  const { payload, run, projection, target } = context;
  const claim = await projection.readClaim(target);
  if (claim?.claimed === true) {
    return undefined;
  }

  run.leaveRow = true;
  run.standsOnStoredBrief = true;
  const refused = await refuseAtCap(payload, context);
  if (refused) {
    return { kind: RunDecisionKinds.CAPPED, storedBrief };
  }

  // Taken only once the cap let the run on; its charge records the revision.
  run.settings = await readNewestSettings(context);
  return { kind: RunDecisionKinds.STORED_BRIEF, storedBrief };
}

/**
 * The head's paid attempts since its last trigger are spent, and the job ends
 * without a retry. The claim already ended the row with its Entry sync: a
 * failure it wrote or kept posts the failed Entry for the code it names,
 * unless a trigger moved the row before the post.
 */
async function announceExhaustedRun(
  context: RunContext,
  claim: ExhaustedClaim,
): Promise<void> {
  context.log.error(
    "generate: the head's attempts are spent, ending the run without a retry",
    { evt: "job.retries.exhausted", ...buildAttemptFields(claim.claims) },
  );

  const endsFailed =
    claim.end === ClaimEnds.MARKED || claim.end === ClaimEnds.KEPT_FAILED;
  if (!endsFailed || claim.errorCode === undefined) {
    return;
  }
  await postFailedEntry({ scope: context, context }, claim.errorCode, {
    requiresFailedRow: true,
  });
}

/**
 * Another head's run holds the pull request: a pinned multi-call run finishes
 * on its own head, and a brief written beside it would take the head index
 * that run derived. An unpinned holder ends superseded within one head poll,
 * so this head rechecks after a poll, or after the lease if that is sooner.
 */
async function followOtherHeadRun(context: RunContext): Promise<boolean> {
  const { deps, projection, target, run, log } = context;
  const leaseRemainingMs = await projection.readOtherHeadLeaseMs(target);
  if (leaseRemainingMs === undefined) {
    return false;
  }

  run.leaveRow = true;
  log.info("generate: another head's run holds the pull request, following it");
  const pollIntervalMs =
    deps.headPollIntervalMs ?? DEFAULT_HEAD_POLL_INTERVAL_MS;
  await followHolder(context, Math.min(leaseRemainingMs, pollIntervalMs));
  return true;
}

/** A recovery run moves its own job past the lease; any other re-queues its head. */
async function followHolder(
  context: RunContext,
  leaseRemainingMs: number,
): Promise<void> {
  if (context.recovering) {
    await scheduleClaimRecovery(context, leaseRemainingMs);
    return;
  }
  await requeueAfterLease(context, leaseRemainingMs);
}

/**
 * The holder may be dead with its lease still live, and this job may be the
 * head's only one, so the refused run queues a follow-up for after the lease.
 */
async function requeueAfterLease(
  context: RunContext,
  leaseRemainingMs: number,
): Promise<void> {
  const { deps, payload, log } = context;
  const request = buildAfterLeaseRequest(payload, leaseRemainingMs);

  const ingest = createIngestRoutines(deps.handle, payload.ctx);
  const requeued = await ingest.requeueGenerateJob(request);
  const message = requeued.queued
    ? "generate: re-queued for after the holder's lease"
    : "generate: a queued job already follows the holder";
  log.info(message, { delaySeconds: request.delaySeconds });
}

function decideFromClaim(
  context: RunContext,
  claim: ClaimRunOutcome,
): RunDecision {
  const { run, existingBrief, log } = context;
  if (claim.kind === ClaimOutcomes.CLAIMED) {
    run.runId = claim.runId;
    run.attempt = claim.claims;
    if (existingBrief !== undefined) {
      return {
        kind: RunDecisionKinds.STORED_BRIEF,
        storedBrief: existingBrief,
      };
    }
    return { kind: RunDecisionKinds.FRESH, runId: claim.runId };
  }
  if (claim.kind === ClaimOutcomes.CAPPED) {
    return { kind: RunDecisionKinds.CAPPED, storedBrief: existingBrief };
  }

  run.leaveRow = true;
  if (claim.kind === ClaimOutcomes.HOPELESS) {
    log.info("generate: standing down, a rerun of this failure cannot help");
    return { kind: RunDecisionKinds.STAND_DOWN };
  }
  log.info(`generate: standing down, the generation row is ${claim.kind}`);
  return { kind: RunDecisionKinds.STAND_DOWN };
}

/**
 * Ingest projects a run it expects; one it classified as covered by the
 * stored base, while the live base moved, arrives unprojected and projects
 * itself so the attempt counts and the wait state shows. Only a succeeded row
 * (or none) means that: a failed row is graphile retrying a transient
 * failure, and a retry keeps its status until the gate decides.
 */
async function projectIfUnprojected(
  projection: GenerationProjection,
  target: GenerationTarget,
  current: GenerationRow | undefined,
): Promise<void> {
  if (
    current !== undefined &&
    current.status !== GenerationStatuses.SUCCEEDED
  ) {
    return;
  }
  await projection.upsertPending(target);
}
