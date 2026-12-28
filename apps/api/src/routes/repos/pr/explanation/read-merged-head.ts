import { isPermanentGitHubError, type RepoReader } from "github";
import { createLiveReadStore, isOwnerContext } from "persistence";
import { PrStates } from "types";
import type { PullRequestAccess } from "../../../../access/types";
import { shapeLiveReadFacts } from "../../../live-read";
import {
  LIVE_READ_STALE_MS,
  LIVE_READ_WAIT_MS,
} from "../../../live-read/consts";
import { checkViewerCredential } from "../../logic/dead-credential";
import { parseOwnerAndName } from "../../utils";
import type { BriefQuery } from "../reads/schemas";
import type {
  ExplanationContext,
  MergedExplanationHeads,
  MergedExplanationRevision,
  MergedExplanationRead,
} from "./types";

function getRevisionKey(access: PullRequestAccess, span: BriefQuery) {
  const key = `${access.session.sessionTokenHash}:${String(access.row.id)}:${span.base}`;
  return key;
}

function refuse(
  heads: MergedExplanationHeads,
  key: string,
  access: PullRequestAccess,
) {
  // A refusal blocks only the outage fallback. The next request still tries GitHub.
  heads.set(key, { verified: false }, access.session.expiresAt.getTime());
  return { ok: false, error: { refused: true } } as const;
}

async function fetchClosedRevision(
  heads: MergedExplanationHeads,
  access: PullRequestAccess,
  span: BriefQuery,
  reader: RepoReader,
): Promise<MergedExplanationRead> {
  const key = getRevisionKey(access, span);
  const previous = heads.get(key);
  const signal = AbortSignal.timeout(LIVE_READ_WAIT_MS);
  const live = await reader.fetchPullRequest(access.prNumber, signal);
  if (!live.ok) {
    const denied = isPermanentGitHubError(live.error);
    const rejection = denied ? refuse(heads, key, access) : undefined;
    checkViewerCredential(live);
    if (rejection) {
      return rejection;
    }
    const last = heads.get(key);
    const refused =
      last !== undefined &&
      (!last.verified || last.headSha !== access.row.githubHeadSha);
    return { ok: false, error: { refused, unavailable: live.error } };
  }
  const latest = heads.get(key);
  const superseded = latest && !latest.verified && latest !== previous;
  if (superseded) {
    return { ok: false, error: { refused: true } };
  }
  const pr = live.value;
  const sameClosure =
    access.row.state === PrStates.CLOSED &&
    pr.headSha === access.row.githubHeadSha;
  const matches =
    pr.repoId === access.repoId &&
    pr.state === PrStates.CLOSED &&
    (pr.merged || sameClosure) &&
    pr.baseSha === span.base;
  if (!matches) {
    return refuse(heads, key, access);
  }
  // A closed PR can reopen. Clear the earlier refusal without caching a merge.
  const recoveredClosure = !pr.merged && latest?.verified === false;
  if (recoveredClosure) {
    heads.delete(key);
  }
  return live;
}

export async function confirmMergedRevision(
  heads: MergedExplanationHeads,
  access: PullRequestAccess,
  span: BriefQuery,
  reader: RepoReader,
): Promise<MergedExplanationRead> {
  const live = await fetchClosedRevision(heads, access, span, reader);
  const stale =
    live.ok && (!live.value.merged || live.value.headSha !== span.head);
  if (stale) {
    const key = getRevisionKey(access, span);
    return refuse(heads, key, access);
  }
  return live;
}

export async function readMergedHead(
  ctx: ExplanationContext,
  access: PullRequestAccess,
  span: BriefQuery,
): Promise<MergedExplanationRevision | undefined> {
  const repo = parseOwnerAndName(access.repoFullName);
  if (!repo) {
    return undefined;
  }
  const { row, repoFullName } = access;
  const { mergedHeads } = ctx;
  const key = getRevisionKey(access, span);
  const cached = mergedHeads.get(key);
  const verified =
    row.state === PrStates.MERGED &&
    cached?.verified &&
    cached.repoFullName === repoFullName &&
    cached.headSha === row.githubHeadSha;
  if (verified) {
    return { row };
  }
  const reader = access.github.forRepo(repo);
  const readAt = new Date();
  const live = await fetchClosedRevision(mergedHeads, access, span, reader);
  if (!live.ok) {
    const { refused, unavailable } = live.error;
    if (!unavailable) {
      return undefined;
    }
    return { row: refused ? undefined : row, unavailable };
  }

  const pr = live.value;
  if (!pr.merged) {
    return { row };
  }
  let stored = row;
  // Merged URL rows have no webhook or scheduled read to repair pre-merge facts.
  const staleMetadata =
    isOwnerContext(access.rowScope) &&
    (row.draft !== pr.draft ||
      row.title !== pr.title ||
      row.repoSlug !== pr.repoFullName ||
      row.githubUpdatedAt?.getTime() !== pr.updatedAt.getTime());
  const needsUpdate =
    row.state !== PrStates.MERGED ||
    staleMetadata ||
    row.githubHeadSha !== pr.headSha;
  if (needsUpdate) {
    const store = createLiveReadStore(ctx.handle, access.rowScope);
    const facts = shapeLiveReadFacts(pr, readAt);
    const updated = await store.record(row.id, facts, {
      rowVersion: row.rowVersion,
    });
    const accepted =
      updated?.githubHeadSha === pr.headSha &&
      updated.state === PrStates.MERGED &&
      updated.baseSha === span.base &&
      updated.githubUnreachableAt === null;
    if (!accepted) {
      refuse(mergedHeads, key, access);
      return undefined;
    }
    const latest = mergedHeads.get(key);
    const superseded = latest && !latest.verified && latest !== cached;
    if (superseded) {
      return undefined;
    }
    stored = updated;
  }
  const expiresAt = readAt.getTime() + LIVE_READ_STALE_MS;
  mergedHeads.set(
    key,
    { verified: true, repoFullName, headSha: pr.headSha },
    expiresAt,
  );
  return { row: stored };
}
