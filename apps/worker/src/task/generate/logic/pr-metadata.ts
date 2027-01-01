import {
  attachPrStack,
  isSamePrStack,
  mergeStackHistory,
  PrStackSchema,
  toPrLifecycleState,
  type PrMetadata,
} from "brief-core";
import type { PullRequestFile } from "github";
import { readMessageLines } from "logging";
import type { PrMetadataInputs, RecordStackInputs } from "../types";

type PrFile = PrMetadata["files"][number];

/** Path and churn only: a rename's old path never reaches a prompt. */
function shapePrFile(file: PullRequestFile): PrFile {
  return {
    path: file.path,
    additions: file.additions,
    deletions: file.deletions,
  };
}

/** The PR metadata every core reads, with the stack attached when the open list came back. */
export function buildPrMetadata(inputs: PrMetadataInputs): PrMetadata {
  const { prInfo, files, prRow, openPullRequests, log } = inputs;

  const state = toPrLifecycleState(prInfo.state);
  const meta: PrMetadata = {
    title: prInfo.title,
    body: prInfo.body,
    url: prInfo.htmlUrl,
    sha: prInfo.headSha,
    baseSha: prInfo.baseSha,
    commitCount: prInfo.commitCount,
    headRef: prInfo.headRef,
    files: files.map(shapePrFile),
    draft: prInfo.draft,
    merged: prInfo.merged,
  };

  if (state !== undefined) {
    meta.state = state;
  }
  if (prInfo.baseRef !== undefined) {
    meta.baseRef = prInfo.baseRef;
  }
  if (prInfo.headRepo !== undefined) {
    meta.headRepo = prInfo.headRepo;
  }
  if (prInfo.baseRepo !== undefined) {
    meta.baseRepo = prInfo.baseRepo;
  }
  if (!openPullRequests.ok) {
    const { error } = openPullRequests;
    log.warn("generate: open pull request list failed", {
      code: error.code,
      status: "status" in error ? error.status : undefined,
    });
  } else {
    attachPrStack(meta, prRow.prNumber, openPullRequests.value);
  }

  return meta;
}

/**
 * Fold the attached stack into the row's record so the brief keeps it after
 * every neighbour merges. No stack means nothing to record: a null would
 * erase the last one. A failed write never fails the run.
 */
export async function recordResolvedStack(
  inputs: RecordStackInputs,
): Promise<void> {
  const { repo, prRow, meta, log, now } = inputs;
  if (meta.stack === undefined) {
    return;
  }
  const stored = PrStackSchema.safeParse(prRow.stack);
  const merged = stored.success
    ? mergeStackHistory(stored.data, meta.stack)
    : meta.stack;
  if (stored.success && isSamePrStack(stored.data, merged)) {
    return;
  }

  try {
    const recorded = await repo.pullRequests.recordStack(prRow.id, {
      stack: merged,
      readAt: now,
    });
    if (recorded === undefined) {
      log.warn("generate: stack record found no row");
    }
  } catch (error) {
    log.warn("generate: stack could not be recorded", {
      error: readMessageLines(error),
    });
  }
}
