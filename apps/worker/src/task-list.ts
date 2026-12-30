import type { Task, TaskList } from "graphile-worker";
import { QueueTasks } from "types/jobs";
import {
  createExplanationTask,
  type ConsumeExplanation,
} from "./task/explanation";
import { traceJob } from "./task/job-span";
import { RECONCILE_WEBHOOK_DELIVERIES_TASK } from "./task/reconcile-webhook-deliveries/consts";
import { REQUEUE_STRANDED_HEADS_TASK } from "./task/requeue-stranded-heads";
import { SWEEP_AUDIT_TASK } from "./task/sweep-audit";
import { SWEEP_CONNECTIONS_TASK } from "./task/sweep-connections";
import { SWEEP_GENERATION_PARTS_TASK } from "./task/sweep-generation-parts";
import { SWEEP_PULL_REQUESTS_TASK } from "./task/sweep-pull-requests";
import { SWEEP_SESSIONS_TASK } from "./task/sweep-sessions";
import { SWEEP_WEBHOOK_DELIVERIES_TASK } from "./task/sweep-webhook-deliveries";

export interface WorkerTasks {
  readonly consumeExplanation?: ConsumeExplanation | undefined;
  readonly generate: Task;
  readonly recoverGeneration: Task;
  readonly syncEntry: Task;
  readonly checkConnection: Task;
  readonly sweepAudit: Task;
  readonly sweepSessions: Task;
  readonly sweepPullRequests: Task;
  readonly sweepWebhookDeliveries: Task;
  readonly sweepGenerationParts: Task;
  readonly sweepConnections: Task;
  readonly reconcileWebhookDeliveries: Task;
  readonly requeueStrandedHeads: Task;
}

/** The large pool's tasks: the same runs, told their pool. */
export interface LargePoolTasks {
  readonly generateLarge: Task;
  readonly recoverGenerationLarge: Task;
}

export function buildLargePoolTaskList(tasks: LargePoolTasks): TaskList {
  return {
    [QueueTasks.GENERATE_LARGE]: traceJob(
      QueueTasks.GENERATE_LARGE,
      tasks.generateLarge,
    ),
    [QueueTasks.RECOVER_GENERATION_LARGE]: traceJob(
      QueueTasks.RECOVER_GENERATION_LARGE,
      tasks.recoverGenerationLarge,
    ),
  };
}

/** The Connection check alone, for the slot no generation holds; `buildTaskList` keeps it too, so a free ordinary slot may take one first. */
export function buildCheckTaskList(
  tasks: Pick<WorkerTasks, "checkConnection">,
): TaskList {
  return {
    [QueueTasks.CHECK_CONNECTION]: traceJob(
      QueueTasks.CHECK_CONNECTION,
      tasks.checkConnection,
    ),
  };
}

export function buildTaskList(tasks: WorkerTasks): TaskList {
  const explain = createExplanationTask(tasks.consumeExplanation);
  return {
    [QueueTasks.EXPLANATION]: traceJob(QueueTasks.EXPLANATION, explain),
    [QueueTasks.EXPLANATION_LARGE]: traceJob(
      QueueTasks.EXPLANATION_LARGE,
      explain,
    ),
    [QueueTasks.GENERATE]: traceJob(QueueTasks.GENERATE, tasks.generate),
    [QueueTasks.RECOVER_GENERATION]: traceJob(
      QueueTasks.RECOVER_GENERATION,
      tasks.recoverGeneration,
    ),
    [QueueTasks.SYNC_ENTRY]: traceJob(QueueTasks.SYNC_ENTRY, tasks.syncEntry),
    [QueueTasks.CHECK_CONNECTION]: traceJob(
      QueueTasks.CHECK_CONNECTION,
      tasks.checkConnection,
    ),
    // Scheduled jobs: instance-wide, not tenant-scoped, worker-only.
    [SWEEP_AUDIT_TASK]: traceJob(SWEEP_AUDIT_TASK, tasks.sweepAudit),
    [SWEEP_SESSIONS_TASK]: traceJob(SWEEP_SESSIONS_TASK, tasks.sweepSessions),
    [SWEEP_PULL_REQUESTS_TASK]: traceJob(
      SWEEP_PULL_REQUESTS_TASK,
      tasks.sweepPullRequests,
    ),
    [SWEEP_WEBHOOK_DELIVERIES_TASK]: traceJob(
      SWEEP_WEBHOOK_DELIVERIES_TASK,
      tasks.sweepWebhookDeliveries,
    ),
    [SWEEP_GENERATION_PARTS_TASK]: traceJob(
      SWEEP_GENERATION_PARTS_TASK,
      tasks.sweepGenerationParts,
    ),
    [SWEEP_CONNECTIONS_TASK]: traceJob(
      SWEEP_CONNECTIONS_TASK,
      tasks.sweepConnections,
    ),
    [RECONCILE_WEBHOOK_DELIVERIES_TASK]: traceJob(
      RECONCILE_WEBHOOK_DELIVERIES_TASK,
      tasks.reconcileWebhookDeliveries,
    ),
    [REQUEUE_STRANDED_HEADS_TASK]: traceJob(
      REQUEUE_STRANDED_HEADS_TASK,
      tasks.requeueStrandedHeads,
    ),
  };
}
