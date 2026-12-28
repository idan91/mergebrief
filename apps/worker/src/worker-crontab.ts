import { RECONCILE_WEBHOOK_DELIVERIES_CRONTAB } from "./task/reconcile-webhook-deliveries/consts";
import { REQUEUE_STRANDED_HEADS_CRONTAB } from "./task/requeue-stranded-heads";
import { SWEEP_AUDIT_CRONTAB } from "./task/sweep-audit";
import { SWEEP_CONNECTIONS_CRONTAB } from "./task/sweep-connections";
import { SWEEP_GENERATION_PARTS_CRONTAB } from "./task/sweep-generation-parts";
import { SWEEP_PULL_REQUESTS_CRONTAB } from "./task/sweep-pull-requests";
import { SWEEP_SESSIONS_CRONTAB } from "./task/sweep-sessions";
import { SWEEP_WEBHOOK_DELIVERIES_CRONTAB } from "./task/sweep-webhook-deliveries";

/** Every scheduled job, one crontab line each. */
export const WORKER_CRONTAB = [
  SWEEP_AUDIT_CRONTAB,
  SWEEP_SESSIONS_CRONTAB,
  SWEEP_PULL_REQUESTS_CRONTAB,
  SWEEP_WEBHOOK_DELIVERIES_CRONTAB,
  SWEEP_GENERATION_PARTS_CRONTAB,
  SWEEP_CONNECTIONS_CRONTAB,
  RECONCILE_WEBHOOK_DELIVERIES_CRONTAB,
  REQUEUE_STRANDED_HEADS_CRONTAB,
].join("\n");
