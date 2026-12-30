import {
  readReportedRun,
  readReportedStatus,
  type ReportedCheck,
} from "condition-check";
import {
  ParsedWebhookEventKinds,
  type ParsedCheckRunEvent,
  type ParsedStatusEvent,
} from "github";
import {
  STATUS_CHECK_RECHECK_DELAY_SECONDS,
  type ReportedChecks,
} from "persistence";
import type { ReviewBot } from "types/trigger-conditions";
import { createTtlCache } from "./ttl-cache";

type StatusCheckEvent = ParsedCheckRunEvent | ParsedStatusEvent;

const MS_PER_SECOND = 1000;
const MAX_HEADS = 2000;
const MAX_NAMES_PER_HEAD = 200;
/** A report older than a few re-checks is one the stored hold already counts. */
const REPORTS_TTL_MS = 3 * STATUS_CHECK_RECHECK_DELAY_SECONDS * MS_PER_SECOND;
const EARLY_RECHECK_SPACING_MS =
  STATUS_CHECK_RECHECK_DELAY_SECONDS * MS_PER_SECOND;

interface HeadEntry {
  readonly passed: Set<string>;
  readonly finishedBots: Set<ReviewBot>;
  /** No early re-check before this, epoch ms. */
  readonly quietUntil: number;
}

/**
 * What recent deliveries reported per commit, in this process only. Losing it,
 * to a restart or to a second api, costs speed and never a brief: the delayed
 * re-check stands whatever is known here.
 */
export interface ReportedCheckStore {
  /** The commit's reports with this one added; `undefined` while an early re-check of it is recent. */
  record(event: StatusCheckEvent, now?: number): ReportedChecks | undefined;
  /** An early re-check used the commit's reports: the next needs fresh ones, and waits its turn. */
  markUsed(event: StatusCheckEvent, now?: number): void;
}

function buildHeadKey(event: StatusCheckEvent): string {
  return `${event.installationId}:${event.repoId}:${event.headSha}`;
}

function readReportedCheck(event: StatusCheckEvent): ReportedCheck | undefined {
  if (event.kind === ParsedWebhookEventKinds.CHECK_RUN) {
    return event.run === undefined ? undefined : readReportedRun(event.run);
  }
  return event.status === undefined
    ? undefined
    : readReportedStatus(event.status);
}

/** The name's latest delivery decides: a failure takes an earlier pass back. */
function addReport(entry: HeadEntry, reported: ReportedCheck): void {
  if (!reported.passed) {
    entry.passed.delete(reported.name);
  } else if (entry.passed.size < MAX_NAMES_PER_HEAD) {
    entry.passed.add(reported.name);
  }
  if (reported.finishedBot !== undefined) {
    entry.finishedBots.add(reported.finishedBot);
  }
}

export function createReportedCheckStore(): ReportedCheckStore {
  const heads = createTtlCache<HeadEntry>(MAX_HEADS);

  return {
    record(event, now = Date.now()) {
      const key = buildHeadKey(event);
      const entry = heads.get(key, now) ?? {
        passed: new Set<string>(),
        finishedBots: new Set<ReviewBot>(),
        quietUntil: now,
      };
      const reported = readReportedCheck(event);
      if (reported !== undefined) {
        addReport(entry, reported);
      }
      heads.set(key, entry, now + REPORTS_TTL_MS, now);
      return now < entry.quietUntil ? undefined : entry;
    },

    markUsed(event, now = Date.now()) {
      const used: HeadEntry = {
        passed: new Set(),
        finishedBots: new Set(),
        quietUntil: now + EARLY_RECHECK_SPACING_MS,
      };
      heads.set(buildHeadKey(event), used, now + REPORTS_TTL_MS, now);
    },
  };
}
