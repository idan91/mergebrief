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

// A throttled GitHub client can keep waiting after abort. Late answers must never update the cache.
async function fetchWithinBudget(reader: RepoReader, prNumber: number) {
  const controller = new AbortController();
  const deadline = Promise.withResolvers<undefined>();
  const timer = setTimeout(() => {
    deadline.resolve(undefined);
    controller.abort();
  }, LIVE_READ_WAIT_MS);
  try {
    const pending = reader.fetchPullRequest(prNumber, controller.signal);
    return await Promise.race([pending, deadline.promise]);
  } finally {
    clearTimeout(timer);
  }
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

async function fetchMergedRevision(
  heads: MergedExplanationHeads,
  access: PullRequestAccess,
  span: BriefQuery,
  reader: RepoReader,
): Promise<MergedExplanationRead> {
  const key = getRevisionKey(access, span);
  const previous = heads.get(key);
  const live = await fetchWithinBudget(reader, access.prNumber);
  if (!live?.ok) {
    const denied = live && isPermanentGitHubError(live.error);
    const rejection = denied ? refuse(heads, key, access) : undefined;
    if (live) {
      checkViewerCredential(live);
    }
    if (rejection) {
      return rejection;
    }
    const last = heads.get(key);
    const refused =
      last !== undefined &&
      (!last.verified || last.headSha !== access.row.githubHeadSha);
    return { ok: false, error: { refused } };
  }
  const latest = heads.get(key);
  const superseded = latest && !latest.verified && latest !== previous;
  if (superseded) {
    return { ok: false, error: { refused: true } };
  }
  const pr = live.value;
  const matches =
    pr.repoId === access.repoId &&
    pr.state === PrStates.CLOSED &&
    pr.merged &&
    pr.baseSha === span.base;
  if (!matches) {
    return refuse(heads, key, access);
  }
  return live;
}

export async function confirmMergedRevision(
  heads: MergedExplanationHeads,
  access: PullRequestAccess,
  span: BriefQuery,
  reader: RepoReader,
): Promise<MergedExplanationRead> {
  const live = await fetchMergedRevision(heads, access, span, reader);
  const differentHead = live.ok && live.value.headSha !== span.head;
  if (differentHead) {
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
    cached?.verified &&
    cached.repoFullName === repoFullName &&
    cached.headSha === row.githubHeadSha;
  if (verified) {
    return { row, verified: true };
  }
  const reader = access.github.forRepo(repo);
  const readAt = new Date();
  const live = await fetchMergedRevision(mergedHeads, access, span, reader);
  if (!live.ok) {
    if (live.error.refused) {
      return undefined;
    }
    return { row, verified: false };
  }

  const pr = live.value;
  let stored = row;
  // Merged URL rows have no webhook or scheduled read to repair pre-merge facts.
  const staleMetadata =
    isOwnerContext(access.rowScope) &&
    (row.draft !== pr.draft ||
      row.title !== pr.title ||
      row.repoSlug !== pr.repoFullName ||
      row.githubUpdatedAt?.getTime() !== pr.updatedAt.getTime());
  const needsUpdate = staleMetadata || row.githubHeadSha !== pr.headSha;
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
  return { row: stored, verified: true };
}
