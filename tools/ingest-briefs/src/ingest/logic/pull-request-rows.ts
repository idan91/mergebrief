// Phase 2: one `pull_request` row per (repo, number). PR-base = the LATEST
// brief's span base, a retarget moves it, and the newest brief is what the
// route renders.
import type { PullRequestRow } from "persistence";
import type {
  IngestRun,
  ParsedBriefFile,
  PullRequestRowsByKey,
  ResolveRepo,
} from "../types";
import { buildPrKey } from "../utils";

function findNewestBrief(
  briefFiles: readonly ParsedBriefFile[],
  brief: ParsedBriefFile,
): ParsedBriefFile | undefined {
  return briefFiles
    .filter(
      (candidate) =>
        candidate.meta.pr.repo === brief.meta.pr.repo &&
        candidate.meta.pr.number === brief.meta.pr.number,
    )
    .toSorted((a, b) => a.meta.index - b.meta.index)
    .at(-1);
}

export async function writePullRequestRows(
  run: IngestRun,
  briefFiles: readonly ParsedBriefFile[],
  resolveRepo: ResolveRepo,
): Promise<PullRequestRowsByKey> {
  const prRows = new Map<string, PullRequestRow>();
  // `resolveRepo` shells out to `gh`, so a second brief on the same PR must
  // not re-run it.
  const decidedKeys = new Set<string>();

  for (const brief of briefFiles) {
    const key = buildPrKey(brief.meta.pr.repo, brief.meta.pr.number);
    if (decidedKeys.has(key)) {
      continue;
    }
    decidedKeys.add(key);

    const newest = findNewestBrief(briefFiles, brief);
    if (newest === undefined) {
      continue;
    }

    const resolution = await resolveRepo(
      brief.meta.pr.repo,
      brief.meta.pr.number,
    );

    const upsertBase = {
      repoId: resolution.repoId,
      prNumber: brief.meta.pr.number,
      repoSlug: brief.meta.pr.repo,
      baseSha: newest.meta.commitRange.base,
    };
    const title = newest.meta.pr.title;
    const row = await run.repo.pullRequests.upsert(
      title === undefined
        ? { ...upsertBase, ...resolution.lifecycle }
        : { ...upsertBase, title, ...resolution.lifecycle },
    );
    prRows.set(key, row);
    run.log(
      `pull_request ${brief.meta.pr.repo}#${String(brief.meta.pr.number)}`,
    );
  }

  return prRows;
}
