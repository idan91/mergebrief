import { COMBINED_PROMPT } from "brief-core/combined-answer";
import {
  MAX_CALLER_BYTES,
  verifyCallers,
  type CallerIndex,
} from "brief-core/combined-callers";
import type { CombinedPacketInput } from "brief-core/combined-packet";
import { CallerGaps, type RelatedCode, type CombinedResult } from "contract";
import { RepoFileKinds } from "github";
import {
  AccessFootings,
  type PullRequestAccess,
} from "../../../../../access/types";
import { commitShaSchema } from "../../../../wire-bounds";
import { parseOwnerAndName } from "../../../utils";
import { DIFF_FETCH_DEADLINE_MS } from "../../reads/consts";
import { filePathSchema } from "../../reads/schemas";

type CallerAccess = Pick<
  PullRequestAccess,
  "repoId" | "repoFullName" | "prNumber" | "github"
>;

export interface PinnedCallerCandidate extends Pick<
  CombinedResult,
  "baseSha" | "headSha" | "mergeBaseSha"
> {
  /** Supplied by an authorised source index for this repository, never a request parameter. */
  readonly index?: CallerIndex | undefined;
}

const UNAVAILABLE: RelatedCode = {
  callers: [],
  gaps: [CallerGaps.UNAVAILABLE],
};

export async function findRelatedCode(
  access: PullRequestAccess,
  result: CombinedResult,
): Promise<RelatedCode> {
  const repo = parseOwnerAndName(access.repoFullName);
  if (
    !repo ||
    access.footing !== AccessFootings.REVIEWER ||
    !result.current ||
    !commitShaSchema.safeParse(result.headSha).success
  ) {
    return UNAVAILABLE;
  }
  const tree = await access.github.forRepo(repo).fetchRepoTree(result.headSha);
  if (!tree.ok) {
    return UNAVAILABLE;
  }
  return readRelatedCode(access, { ...result, index: tree.value });
}

export async function readRelatedCode(
  access: CallerAccess,
  candidate: PinnedCallerCandidate,
): Promise<RelatedCode> {
  const repo = parseOwnerAndName(access.repoFullName);
  const { baseSha, headSha, mergeBaseSha, index } = candidate;
  if (!repo || !index) {
    return UNAVAILABLE;
  }
  const pinned = [baseSha, headSha, mergeBaseSha].every(
    (ref) => commitShaSchema.safeParse(ref).success,
  );
  if (!pinned || index.ref !== headSha) {
    return { callers: [], gaps: [CallerGaps.UNVERIFIED] };
  }

  const reader = access.github.forRepo(repo);
  const current = await reader.fetchPullRequest(access.prNumber);
  if (!current.ok) {
    return UNAVAILABLE;
  }
  const info = current.value;
  const matches =
    info.repoId === access.repoId &&
    info.baseSha === baseSha &&
    info.headSha === headSha;
  if (!matches) {
    return { callers: [], gaps: [CallerGaps.UNVERIFIED] };
  }
  const span = { base: baseSha, head: headSha };
  const merge = await reader.fetchMergeBase(span);
  if (!merge.ok || merge.value !== mergeBaseSha) {
    return UNAVAILABLE;
  }
  const expectedFileCount = info.changedFiles;
  const diff = await reader.fetchCheckedCompareDiff({
    ...span,
    expectedFileCount,
    deadlineMs: DIFF_FETCH_DEADLINE_MS,
  });
  if (!diff.ok) {
    return UNAVAILABLE;
  }
  const input: CombinedPacketInput = {
    baseSha,
    headSha,
    mergeBaseSha,
    expectedFileCount,
    complete: true,
    diff: diff.value,
    additions: info.additions,
    deletions: info.deletions,
    title: info.title,
    description: info.body,
    prompt: COMBINED_PROMPT,
  };
  return verifyCallers(input, index, async (ref, path) => {
    if (!filePathSchema.safeParse(path).success) {
      return undefined;
    }
    const result = await reader.fetchRepoFile({
      ref,
      path,
      maxBytes: MAX_CALLER_BYTES,
    });
    if (!result.ok || result.value.kind !== RepoFileKinds.FILE) {
      return undefined;
    }
    const { content, blobSha } = result.value;
    return { ref, path, text: content, blobSha };
  });
}
