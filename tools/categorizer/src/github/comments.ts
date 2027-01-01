import { z } from "zod/v4";
import { truncateToCodeUnits, type PrLocator } from "brief-core";
import { execFileAsync, MAX_BUFFER } from "brief-core/gh-exec";
import type { ReviewComment } from "brief-core/types";
import { repoSlug } from "./fetch";

/** Cap on comments fed to generation (prompt-cost bound). Every PrSource
 * implementation must apply it (the octokit source slices with it too). */
export const MAX_COMMENTS = 100;
export const MAX_COMMENT_CHARS = 2_000;

const GhCommentSchema = z.object({
  id: z.number(),
  path: z.string().nullish(),
  start_line: z.number().nullish(),
  line: z.number().nullish(),
  original_start_line: z.number().nullish(),
  original_line: z.number().nullish(),
  // "line" for a line/range comment, "file" for a file-level comment.
  subject_type: z.string().nullish(),
  body: z.string().nullish(),
  user: z.object({ login: z.string() }).nullish(),
  in_reply_to_id: z.number().nullish(),
  created_at: z.string().nullish(),
});

type GhComment = z.infer<typeof GhCommentSchema>;

/**
 * GitHub marks a *line* comment outdated by nulling its `line`: the line it
 * anchored to is no longer in the diff at the PR's current head. Read, never
 * recomputed; the legacy `position` field is unreliable for this. *File*-level
 * comments carry a null `line` by design and are never outdated.
 */
export function isCommentOutdated(
  line: number | null,
  subjectType: string | null,
): boolean {
  if ((subjectType ?? "line") !== "line") {
    return false;
  }
  return line === null;
}

export function normalizeReviewComment(value: unknown): ReviewComment {
  const comment = GhCommentSchema.parse(value);
  return {
    id: String(comment.id),
    file: comment.path ?? "",
    startLine: comment.start_line ?? null,
    line: comment.line ?? null,
    originalStartLine: comment.original_start_line ?? null,
    originalLine: comment.original_line ?? null,
    author: comment.user?.login ?? "unknown",
    body: truncateToCodeUnits(comment.body ?? "", MAX_COMMENT_CHARS),
    inReplyToId:
      comment.in_reply_to_id !== null && comment.in_reply_to_id !== undefined
        ? String(comment.in_reply_to_id)
        : null,
    outdated: isCommentOutdated(
      comment.line ?? null,
      comment.subject_type ?? null,
    ),
  };
}

/**
 * Fetch a PR's review comments (line comments + thread replies) via the GitHub
 * API. Capped in count and per-comment length to bound prompt cost.
 *
 * `outdated` is read straight from GitHub, never recomputed. GitHub computes it
 * relative to the PR's CURRENT head: exact for a full brief, but for a delta at
 * an arbitrary (base, head) it is relative to the current PR head, not the
 * delta's, a known limitation.
 */
export async function fetchReviewComments(
  loc: PrLocator,
): Promise<ReviewComment[]> {
  const raw = await readGhComments(loc);
  return raw.slice(0, MAX_COMMENTS).map(normalizeReviewComment);
}

/**
 * The review comments created at or before `createdBy` (ISO 8601), the cap
 * applied after the cut. A comment GitHub returns without `created_at` is
 * left out. Bodies and `outdated` read as GitHub serves them now.
 */
export async function fetchReviewCommentsCreatedBy(
  loc: PrLocator,
  createdBy: string,
): Promise<ReviewComment[]> {
  const cutoff = Date.parse(createdBy);
  if (Number.isNaN(cutoff)) {
    throw new Error(
      `comment cutoff must be an ISO 8601 timestamp; got "${createdBy}"`,
    );
  }

  const raw = await readGhComments(loc);
  return raw
    .filter((comment) => isCreatedBy(comment, cutoff))
    .slice(0, MAX_COMMENTS)
    .map(normalizeReviewComment);
}

function isCreatedBy(comment: GhComment, cutoff: number): boolean {
  const createdAt = Date.parse(comment.created_at ?? "");
  return !Number.isNaN(createdAt) && createdAt <= cutoff;
}

async function readGhComments(loc: PrLocator): Promise<GhComment[]> {
  const { stdout } = await execFileAsync(
    "gh",
    [
      "api",
      "--paginate",
      `repos/${repoSlug(loc)}/pulls/${loc.number}/comments`,
    ],
    { maxBuffer: MAX_BUFFER },
  );
  return z.array(GhCommentSchema).parse(JSON.parse(stdout));
}
