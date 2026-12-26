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

const LOOKUP_MS = 14_000;
const UNAVAILABLE: RelatedCode = {
  callers: [],
  gaps: [CallerGaps.UNAVAILABLE],
};

export async function findRelatedCode(
  access: PullRequestAccess,
  result: CombinedResult,
  request: AbortSignal,
): Promise<RelatedCode> {
  const deadline = Date.now() + LOOKUP_MS;
  const signal = AbortSignal.any([request, AbortSignal.timeout(LOOKUP_MS)]);
  const repo = parseOwnerAndName(access.repoFullName);
  if (
    signal.aborted ||
    !repo ||
    access.footing !== AccessFootings.REVIEWER ||
    !result.current ||
    !commitShaSchema.safeParse(result.headSha).success
  ) {
    return UNAVAILABLE;
  }
  const tree = await access.github
    .forRepo(repo)
    .fetchRepoTree(result.headSha, signal);
  if (!tree.ok) {
    return UNAVAILABLE;
  }
  return readRelatedCode(
    access,
    { ...result, index: tree.value },
    signal,
    deadline,
  );
}

export async function readRelatedCode(
  access: CallerAccess,
  candidate: PinnedCallerCandidate,
  signal = AbortSignal.timeout(LOOKUP_MS),
  deadline = Date.now() + LOOKUP_MS,
): Promise<RelatedCode> {
  const repo = parseOwnerAndName(access.repoFullName);
  const { baseSha, headSha, mergeBaseSha, index } = candidate;
  if (signal.aborted || !repo || !index) {
    return UNAVAILABLE;
  }
  const pinned = [baseSha, headSha, mergeBaseSha].every(
    (ref) => commitShaSchema.safeParse(ref).success,
  );
  if (!pinned || index.ref !== headSha) {
    return { callers: [], gaps: [CallerGaps.UNVERIFIED] };
  }

  const reader = access.github.forRepo(repo);
  const current = await reader.fetchPullRequest(access.prNumber, signal);
  if (signal.aborted || !current.ok) {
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
  const span = { base: baseSha, head: headSha, signal };
  const merge = await reader.fetchMergeBase(span);
  const remaining = deadline - Date.now();
  if (
    remaining <= 0 ||
    signal.aborted ||
    !merge.ok ||
    merge.value !== mergeBaseSha
  ) {
    return UNAVAILABLE;
  }
  const expectedFileCount = info.changedFiles;
  const diff = await reader.fetchCheckedCompareDiff({
    ...span,
    expectedFileCount,
    deadlineMs: Math.min(remaining, DIFF_FETCH_DEADLINE_MS),
  });
  if (signal.aborted || !diff.ok) {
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
    if (signal.aborted || !filePathSchema.safeParse(path).success) {
      return undefined;
    }
    const result = await reader.fetchRepoFile({
      ref,
      path,
      signal,
      maxBytes: MAX_CALLER_BYTES,
    });
    if (
      signal.aborted ||
      !result.ok ||
      result.value.kind !== RepoFileKinds.FILE
    ) {
      return undefined;
    }
    const { content, blobSha } = result.value;
    return { ref, path, text: content, blobSha };
  });
}
