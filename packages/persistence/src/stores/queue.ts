// Every touch of graphile's queue this package makes: `graphile_worker.add_job`
// called BY NAME on the caller's transaction, and the reads of its job
// table (graphile owns its schema; this package never imports it). Ids cross as STRINGS, since JSON cannot carry
// bigint; the worker re-brands them through `TenantContextSchema`.
import { sql } from "drizzle-orm";
import { JobVersions, type ExplanationJobPayload } from "types/jobs";
import { readActiveTraceparent } from "logging";
import type { AppDrizzle } from "../db/handle";
import { pullRequest } from "../schema/pull-request";
import {
  ExplanationOrigins,
  JobKeyModes,
  JobPriorities,
  type ExplanationOrigin,
  type ConnectionId,
  type GrantRowId,
  type JobKeyMode,
  type JobPriority,
  type PullRequestRowId,
} from "../types";
import type { RowScope } from "./scope";
import {
  QueueTasks,
  type CheckConnectionJobPayload,
  type ConnectionType,
  type GenerateJobPayload,
  type InstallationGenerateJobPayload,
  type JobTraceContext,
  type Mutable,
  type QueueTask,
  type UrlBoxGenerateJobPayload,
} from "types";

/**
 * Paid attempts per head, between triggers: graphile's retries of one job,
 * and the claims every job for the head makes on its row.
 */
export const MAX_GENERATION_ATTEMPTS = 3;

/**
 * The Entry sync's attempts: graphile waits exp(attempts) seconds between
 * them, so ten spread one GitHub outage over about three and a half hours.
 */
export const ENTRY_SYNC_MAX_ATTEMPTS = 10;

/**
 * A Connection check's attempts. graphile waits exp(attempts) seconds between
 * them, so five give a provider about a minute and a half to answer before
 * the key is refused as unchecked.
 */
export const CONNECTION_CHECK_MAX_ATTEMPTS = 5;

const MS_PER_SECOND = 1000;

type QueueExecutor = Pick<AppDrizzle, "execute">;
type QueueReader = Pick<AppDrizzle, "select">;

export interface QueueJob {
  readonly identifier: QueueTask;
  readonly payload:
    | GenerateJobPayload
    | CheckConnectionJobPayload
    | ExplanationJobPayload;
  readonly key: string;
  readonly delaySeconds: number;
  readonly keyMode: JobKeyMode;
  /** Defaults to `MAX_GENERATION_ATTEMPTS`. */
  readonly maxAttempts?: number;
  /** Defaults to `JobPriorities.NORMAL`. */
  readonly priority?: JobPriority;
}

/**
 * One pending recovery job per head. It wakes once a claimed run's lease could
 * have lapsed: a run's own job stays locked for hours after its worker dies.
 */
export function getRecoveryJobKey(
  pullRequestId: bigint,
  headSha: string,
): string {
  return `${QueueTasks.RECOVER_GENERATION}:${pullRequestId}:${headSha}`;
}

/**
 * One pending second look per held head, beside its early re-check: neither a
 * trigger that rewrites the early job nor the release of its worker drops it.
 */
export function getHeldRecheckJobKey(
  pullRequestId: bigint,
  headSha: string,
): string {
  return `recheck-held:${pullRequestId}:${headSha}`;
}

/** One pending Entry sync per head; a later queue moves it. */
export function getEntrySyncJobKey(
  pullRequestId: bigint,
  headSha: string,
): string {
  return `${QueueTasks.SYNC_ENTRY}:${pullRequestId}:${headSha}`;
}

/** The enqueue's trace, so the worker's job span can link back to it. */
function stampTraceparent<Payload extends JobTraceContext>(
  payload: Mutable<Payload>,
): Payload {
  const traceparent = readActiveTraceparent();
  if (traceparent !== undefined) {
    payload.traceparent = traceparent;
  }
  return payload;
}

/** The world-discriminated job payload. */
export function buildJobPayload(
  scope: RowScope,
  grantId: GrantRowId | undefined,
  pullRequestId: bigint,
  headSha: string,
): GenerateJobPayload {
  if (scope.ownerUserId !== null) {
    if (grantId === undefined) {
      // Programmer error: an owner-scoped job with no credential reference
      // is one the worker can only fail.
      throw new Error("an owner-scoped generate job requires grantId");
    }

    return stampTraceparent<UrlBoxGenerateJobPayload>({
      owner_user_id: String(scope.ownerUserId),
      grant_id: String(grantId),
      pull_request_id: String(pullRequestId),
      head_sha: headSha,
    });
  }

  if (scope.installationId === null) {
    throw new Error("scope carries neither world");
  }

  return stampTraceparent<InstallationGenerateJobPayload>({
    installation_id: String(scope.installationId),
    pull_request_id: String(pullRequestId),
    head_sha: headSha,
  });
}

/** Named notation, so extra defaulted parameters in real graphile don't matter. */
export async function addQueueJob(
  executor: QueueExecutor,
  job: QueueJob,
): Promise<void> {
  const payloadJson = JSON.stringify(job.payload);
  await executor.execute(sql`
    select graphile_worker.add_job(
      ${job.identifier},
      payload => ${payloadJson}::json,
      job_key => ${job.key},
      run_at => now() + make_interval(secs => ${job.delaySeconds}),
      max_attempts => ${job.maxAttempts ?? MAX_GENERATION_ATTEMPTS},
      job_key_mode => ${job.keyMode},
      priority => ${job.priority ?? JobPriorities.NORMAL}
    )
  `);
}

/** The one Entry sync shape: keyed per head, replacing a pending one, on its own attempt budget. */
export async function addEntrySyncJob(
  executor: QueueExecutor,
  scope: RowScope,
  pullRequestId: bigint,
  headSha: string,
  delaySeconds: number,
): Promise<void> {
  await addQueueJob(executor, {
    identifier: QueueTasks.SYNC_ENTRY,
    payload: buildJobPayload(scope, undefined, pullRequestId, headSha),
    key: getEntrySyncJobKey(pullRequestId, headSha),
    delaySeconds,
    keyMode: JobKeyModes.REPLACE,
    maxAttempts: ENTRY_SYNC_MAX_ATTEMPTS,
  });
}

/** One check per saved secret: a save makes a new row, so a new key. */
export function getConnectionCheckJobKey(connectionId: ConnectionId): string {
  return `${QueueTasks.CHECK_CONNECTION}:${connectionId}`;
}

/** The check of one Connection row, due now. The payload names the row and holds nothing of its secret. */
export async function addConnectionCheckJob(
  executor: QueueExecutor,
  connectionId: ConnectionId,
): Promise<void> {
  await addQueueJob(executor, {
    identifier: QueueTasks.CHECK_CONNECTION,
    payload: stampTraceparent<CheckConnectionJobPayload>({
      connection_id: connectionId,
    }),
    key: getConnectionCheckJobKey(connectionId),
    delaySeconds: 0,
    keyMode: JobKeyModes.REPLACE,
    maxAttempts: CONNECTION_CHECK_MAX_ATTEMPTS,
  });
}

/** One waiting re-check per type, however often an Operator asks. */
export function getConnectionRecheckJobKey(type: ConnectionType): string {
  return `${QueueTasks.CHECK_CONNECTION}:recheck:${type}`;
}

/**
 * The check of a type's live row again, as an Operator's Refresh asks. The
 * key alone holds no limit: graphile adds a second job beside a locked one
 * and resets the attempts and due time of one that failed before. The
 * caller reads `readQueueJob` first and adds nothing while a job is under
 * way, so this only ever replaces a job that spent its attempts, or adds one
 * beside a lock its worker died holding.
 */
export async function addConnectionRecheckJob(
  executor: QueueExecutor,
  connectionId: ConnectionId,
  type: ConnectionType,
): Promise<void> {
  await addQueueJob(executor, {
    identifier: QueueTasks.CHECK_CONNECTION,
    payload: stampTraceparent<CheckConnectionJobPayload>({
      connection_id: connectionId,
    }),
    key: getConnectionRecheckJobKey(type),
    delaySeconds: 0,
    keyMode: JobKeyModes.PRESERVE_RUN_AT,
    maxAttempts: CONNECTION_CHECK_MAX_ATTEMPTS,
  });
}

/** Where one keyed job stands, judged by the database clock. */
export interface QueueJobState {
  readonly identifier: QueueTask;
  /** No attempt has failed, so `runAt` is the enqueue's delay and not graphile's backoff. */
  readonly isFirstAttempt: boolean;
  readonly locked: boolean;
  /** How long a worker has held the lock; 0 while unlocked. */
  readonly lockAgeMs: number;
  readonly startsLater: boolean;
  /** False once graphile spent the attempts: the job stays, unlocked, and never runs. */
  readonly hasAttemptsLeft: boolean;
  readonly attemptsLeft: number;
  readonly runAt: Date;
}

/** One keyed job of graphile's table; `undefined` when no job holds the key. */
export async function readQueueJob(
  reader: QueueReader,
  jobKey: string,
): Promise<QueueJobState | undefined> {
  const rows = await reader
    .select({
      identifier: sql<QueueTask>`job.task_identifier`,
      isFirstAttempt: sql<boolean>`job.attempts = 0`,
      locked: sql<boolean>`job.locked_at is not null`,
      lockAgeMs:
        sql<number>`coalesce(extract(epoch from now() - job.locked_at) * 1000, 0)`.mapWith(
          Number,
        ),
      startsLater: sql<boolean>`job.run_at > now()`,
      hasAttemptsLeft: sql<boolean>`job.attempts < job.max_attempts`,
      attemptsLeft: sql<number>`job.max_attempts - job.attempts`.mapWith(
        Number,
      ),
      runAt: sql<Date>`job.run_at`.mapWith(
        (value: Date | string) => new Date(value),
      ),
    })
    .from(sql`graphile_worker.jobs as job`)
    .where(sql`job.key = ${jobKey}`)
    .limit(1);
  return rows[0];
}

/** Removes a job no worker holds; `remove_job` would spend a locked one's retries. */
export async function removeUnlockedJob(
  executor: QueueReader,
  jobKey: string,
): Promise<void> {
  const job = await readQueueJob(executor, jobKey);
  if (job === undefined || job.locked) {
    return;
  }
  await executor
    .select()
    .from(sql`graphile_worker.remove_job(${jobKey}) as job`);
}

const EXPLANATION_MAX_ATTEMPTS = 1;

interface QueuedExplanation {
  readonly id: bigint;
  readonly requiresCurrentWorker: boolean;
}

/** Shared by both names, so an attempt never has two jobs. */
function getExplanationJobKey(attemptId: bigint): string {
  return `${QueueTasks.EXPLANATION}:${attemptId}`;
}

function buildExplanationJob({ id, requiresCurrentWorker }: QueuedExplanation) {
  return {
    identifier: requiresCurrentWorker
      ? QueueTasks.EXPLANATION_LARGE
      : QueueTasks.EXPLANATION,
    payload: {
      version: JobVersions.EXPLANATION,
      attempt_id: String(id),
    },
    key: getExplanationJobKey(id),
    delaySeconds: 0,
    maxAttempts: EXPLANATION_MAX_ATTEMPTS,
  };
}

export async function addExplanationJob(
  executor: QueueExecutor,
  attempt: QueuedExplanation,
  origin: ExplanationOrigin,
  delaySeconds = 0,
): Promise<void> {
  await addQueueJob(executor, {
    ...buildExplanationJob(attempt),
    delaySeconds,
    keyMode: JobKeyModes.REPLACE,
    priority:
      origin === ExplanationOrigins.AUTOMATIC
        ? JobPriorities.AUTOMATIC
        : JobPriorities.NORMAL,
  });
}

/**
 * Longer than the reads and the input count before a call take. A worker that
 * is only slow loses nothing but its turn, since it has sent nothing yet.
 */
const EXPLANATION_PICKUP_LIMIT_MS = 600_000;

/**
 * Whether nothing will run a waiting attempt any more: its job is gone or
 * spent, or the worker holding it died. A young one may still be running
 * inside its brief's own job.
 */
export async function hasLostExplanationJob(
  reader: QueueReader,
  attemptId: bigint,
  queuedAt: Date,
): Promise<boolean> {
  if (Date.now() - queuedAt.getTime() < EXPLANATION_PICKUP_LIMIT_MS) {
    return false;
  }
  const job = await readQueueJob(reader, getExplanationJobKey(attemptId));
  if (job?.locked) {
    return job.lockAgeMs >= EXPLANATION_PICKUP_LIMIT_MS;
  }
  return !job?.hasAttemptsLeft;
}

// Graphile can claim a job between the read and the move. Only a deleted
// job can be transferred safely. A worker that won the race keeps its payload.
async function releaseOrdinaryJob(executor: QueueReader, key: string) {
  const [removed] = await executor
    .select({
      available: sql<boolean>`job.id is not null and job.locked_at is null`,
    })
    .from(sql`graphile_worker.remove_job(${key}) as job`);
  return removed?.available === true;
}

/** False means the old worker may still hold the attempt and the caller must fence it. */
export async function promoteExplanationJob(
  executor: QueueExecutor & QueueReader,
  attempt: QueuedExplanation,
): Promise<boolean> {
  const key = getExplanationJobKey(attempt.id);
  const queued = await readQueueJob(executor, key);
  const current = queued?.identifier === QueueTasks.EXPLANATION_LARGE;
  const transfer = attempt.requiresCurrentWorker && !current;
  if (!queued || queued.locked || !queued.hasAttemptsLeft) {
    return !transfer;
  }

  const claimed = transfer && !(await releaseOrdinaryJob(executor, key));
  if (claimed) {
    return false;
  }
  const requiresCurrentWorker = attempt.requiresCurrentWorker || current;
  const job = buildExplanationJob({ id: attempt.id, requiresCurrentWorker });
  await addQueueJob(executor, {
    ...job,
    keyMode: JobKeyModes.PRESERVE_RUN_AT,
  });
  return true;
}

/**
 * The pull requests whose keyed run a worker has held for over `lockAgeMs`,
 * by the database clock, in id order.
 */
export async function listLongLockedPullRequests(
  reader: QueueReader,
  lockAgeMs: number,
): Promise<PullRequestRowId[]> {
  const rows = await reader
    .select({
      id: sql<PullRequestRowId>`split_part(job.key, ':', 2)::bigint`.mapWith(
        pullRequest.id,
      ),
    })
    .from(sql`graphile_worker.jobs as job`)
    .where(
      sql`split_part(job.key, ':', 1) in (${QueueTasks.GENERATE}, ${QueueTasks.RECOVER_GENERATION})
        and job.locked_at < now() - make_interval(secs => ${lockAgeMs / MS_PER_SECOND})`,
    )
    .groupBy(sql`1`)
    .orderBy(sql`1`);
  return rows.map((row) => row.id);
}
