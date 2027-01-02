import { z } from "zod/v4";
import {
  attachPrStack,
  type OpenPullRequest,
  type PrLocator,
  type PrMetadata,
} from "brief-core";
import { execFileAsync, MAX_BUFFER } from "brief-core/gh-exec";
import type { Result } from "types/utils";

/** Folder-internal (also used by `comments.ts`); not on the barrel. */
export function repoSlug(loc: PrLocator): string {
  return `${loc.owner}/${loc.repo}`;
}

export async function fetchPrDiff(loc: PrLocator): Promise<string> {
  const { stdout } = await execFileAsync(
    "gh",
    ["pr", "diff", String(loc.number), "--repo", repoSlug(loc)],
    { maxBuffer: MAX_BUFFER },
  );
  return stdout;
}

const GhFileSchema = z.object({
  path: z.string(),
  additions: z.number(),
  deletions: z.number(),
});

/** Shape of `gh pr view --json …` output we rely on. Validated at the boundary. */
const GhViewSchema = z.object({
  title: z.string(),
  body: z.string().nullish(),
  url: z.string(),
  headRefOid: z.string(),
  headRefName: z.string().nullish(),
  headRepository: z.object({ name: z.string().min(1) }).nullish(),
  headRepositoryOwner: z.object({ login: z.string().min(1) }).nullish(),
  baseRefOid: z.string(),
  baseRefName: z.string().nullish(),
  // `commits` carries one entry per commit in the PR; we only need the count.
  commits: z.array(z.unknown()).nullish(),
  files: z.array(GhFileSchema).nullish(),
  // gh's state vocabulary folds merged into state (`MERGED`), unlike the REST
  // shape. Unknown values fail open: the optional lifecycle fields are omitted.
  state: z.string().nullish(),
  isDraft: z.boolean().nullish(),
});

/**
 * Parsed-`gh pr view` JSON → `PrMetadata` (exported for tests, the exec
 * wrapper below is just plumbing around this mapping).
 */
export function metadataFromView(raw: unknown): PrMetadata {
  const view = GhViewSchema.parse(raw);
  const ghState = view.state?.toUpperCase();
  const meta: PrMetadata = {
    title: view.title,
    body: view.body ?? "",
    url: view.url,
    sha: view.headRefOid,
    baseSha: view.baseRefOid,
    commitCount: view.commits?.length ?? 0,
    files: view.files ?? [],
  };

  const knownState =
    ghState === "OPEN" || ghState === "CLOSED" || ghState === "MERGED";
  if (knownState) {
    meta.state = ghState === "OPEN" ? "open" : "closed";
    meta.merged = ghState === "MERGED";
  }
  if (typeof view.isDraft === "boolean") {
    meta.draft = view.isDraft;
  }
  if (typeof view.headRefName === "string") {
    meta.headRef = view.headRefName;
  }
  if (typeof view.baseRefName === "string") {
    meta.baseRef = view.baseRefName;
  }
  const headOwner = view.headRepositoryOwner?.login;
  const headName = view.headRepository?.name;
  if (headOwner !== undefined && headName !== undefined) {
    meta.headRepo = { owner: headOwner, repo: headName };
  }

  return meta;
}

export const OPEN_PR_LIST_LIMIT = 100;

/** `gh pr view --json` stops its `files` and `commits` lists here, without saying so. */
export const GH_VIEW_LIST_LIMIT = 100;

const GhOpenPullRequestSchema = z.object({
  number: z.number().int(),
  title: z.string(),
  headRefName: z.string(),
  baseRefName: z.string(),
  headRepository: z.object({ name: z.string().min(1) }).nullish(),
  headRepositoryOwner: z.object({ login: z.string().min(1) }).nullish(),
  isDraft: z.boolean().nullish(),
});

export interface GhOpenPullRequestParseError {
  readonly reason: "invalid-shape";
}

function mapGhOpenPullRequest(
  item: z.infer<typeof GhOpenPullRequestSchema>,
  listing: Pick<PrLocator, "owner" | "repo">,
): OpenPullRequest | undefined {
  const headOwner = item.headRepositoryOwner?.login;
  const headName = item.headRepository?.name;
  if (headOwner === undefined || headName === undefined) {
    return undefined;
  }
  return {
    number: item.number,
    title: item.title,
    headRef: item.headRefName,
    baseRef: item.baseRefName,
    draft: item.isDraft ?? false,
    headRepo: { owner: headOwner, repo: headName },
    baseRepo: { owner: listing.owner, repo: listing.repo },
  };
}

export function parseGhOpenPullRequests(
  raw: unknown,
  listing: Pick<PrLocator, "owner" | "repo">,
): Result<OpenPullRequest[], GhOpenPullRequestParseError> {
  const parsed = z.array(GhOpenPullRequestSchema).safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: { reason: "invalid-shape" } };
  }
  const value: OpenPullRequest[] = [];
  for (const item of parsed.data) {
    const mapped = mapGhOpenPullRequest(item, listing);
    if (mapped !== undefined) {
      value.push(mapped);
    }
  }
  return { ok: true, value };
}

async function fetchOpenPullRequests(
  loc: PrLocator,
): Promise<OpenPullRequest[] | undefined> {
  const { stdout } = await execFileAsync(
    "gh",
    [
      "pr",
      "list",
      "--repo",
      repoSlug(loc),
      "--state",
      "open",
      "--limit",
      String(OPEN_PR_LIST_LIMIT),
      "--json",
      "number,title,headRefName,baseRefName,isDraft,headRepository,headRepositoryOwner",
    ],
    { maxBuffer: MAX_BUFFER },
  );
  const parsed = parseGhOpenPullRequests(JSON.parse(stdout), loc);
  if (!parsed.ok) {
    return undefined;
  }
  return parsed.value;
}

async function fetchCommitCount(loc: PrLocator): Promise<number> {
  const { stdout } = await execFileAsync(
    "gh",
    [
      "api",
      `repos/${loc.owner}/${loc.repo}/pulls/${loc.number}`,
      "--jq",
      ".commits",
    ],
    { maxBuffer: MAX_BUFFER },
  );
  return z.number().int().parse(JSON.parse(stdout));
}

async function fetchAllFiles(loc: PrLocator): Promise<PrMetadata["files"]> {
  const { stdout } = await execFileAsync(
    "gh",
    [
      "api",
      `repos/${loc.owner}/${loc.repo}/pulls/${loc.number}/files?per_page=100`,
      "--paginate",
      "--jq",
      ".[] | {path: .filename, additions, deletions}",
    ],
    { maxBuffer: MAX_BUFFER },
  );
  return stdout
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => GhFileSchema.parse(JSON.parse(line)));
}

export async function fetchPrMetadata(loc: PrLocator): Promise<PrMetadata> {
  const { stdout } = await execFileAsync(
    "gh",
    [
      "pr",
      "view",
      String(loc.number),
      "--repo",
      repoSlug(loc),
      "--json",
      "title,body,url,headRefOid,headRefName,headRepository,headRepositoryOwner,baseRefOid,baseRefName,commits,files,state,isDraft",
    ],
    { maxBuffer: MAX_BUFFER },
  );
  const meta = metadataFromView(JSON.parse(stdout));
  if (meta.commitCount >= GH_VIEW_LIST_LIMIT) {
    meta.commitCount = await fetchCommitCount(loc);
  }
  if (meta.files.length >= GH_VIEW_LIST_LIMIT) {
    meta.files = await fetchAllFiles(loc);
  }
  meta.baseRepo = { owner: loc.owner, repo: loc.repo };
  try {
    const open = await fetchOpenPullRequests(loc);
    if (open !== undefined) {
      attachPrStack(meta, loc.number, open);
    }
  } catch {
    // Listing is best-effort: a stack miss must not fail metadata.
  }
  return meta;
}

/** A commit-ish we will interpolate into a `gh api` path, restrict to hex SHAs. */
const COMMITISH = /^[0-9a-fA-F]{7,40}$/;

export function isCommitish(ref: string): boolean {
  return COMMITISH.test(ref);
}

/** Folder-internal (also used by `span-source.ts`); not on the barrel. */
export function assertCommitShas(baseSha: string, headSha: string): void {
  if (!isCommitish(baseSha) || !isCommitish(headSha)) {
    throw new Error(
      `base/head must be hex commit SHAs (7–40 chars); got "${baseSha}" / "${headSha}"`,
    );
  }
}

/**
 * Artifacts require full SHAs because the browser joins comparison and delta heads by exact
 * equality. Abbreviated CLI input must resolve before storage; full SHAs avoid a network call.
 */
export async function resolveFullSha(
  loc: PrLocator,
  ref: string,
): Promise<string> {
  if (!isCommitish(ref)) {
    throw new Error(`expected a hex commit SHA (7-40 chars); got "${ref}"`);
  }
  if (ref.length === 40) {
    return ref.toLowerCase();
  }
  const { stdout } = await execFileAsync(
    "gh",
    ["api", `repos/${loc.owner}/${loc.repo}/commits/${ref}`, "--jq", ".sha"],
    { maxBuffer: MAX_BUFFER },
  );
  return stdout.trim();
}

/**
 * GitHub compare uses three-dot merge-base semantics, which can include noise after rebases.
 * A rebase-robust two-dot diff needs a local clone. Validate both SHAs before building API paths.
 */
export async function fetchCompareDiff(
  loc: PrLocator,
  baseSha: string,
  headSha: string,
  signal?: AbortSignal,
): Promise<string> {
  assertCommitShas(baseSha, headSha);
  const { stdout } = await execFileAsync(
    "gh",
    [
      "api",
      `repos/${loc.owner}/${loc.repo}/compare/${baseSha}...${headSha}`,
      "-H",
      "Accept: application/vnd.github.diff",
    ],
    { maxBuffer: MAX_BUFFER, signal },
  );
  return stdout;
}

/** A commit's committer date (ISO 8601), the last time its content was written. */
export async function fetchCommitDate(
  loc: PrLocator,
  sha: string,
): Promise<string> {
  if (!isCommitish(sha)) {
    throw new Error(`expected a hex commit SHA (7–40 chars); got "${sha}"`);
  }
  const { stdout } = await execFileAsync(
    "gh",
    [
      "api",
      `repos/${repoSlug(loc)}/commits/${sha}`,
      "--jq",
      ".commit.committer.date",
    ],
    { maxBuffer: MAX_BUFFER },
  );
  const date = stdout.trim();
  if (Number.isNaN(Date.parse(date))) {
    throw new Error(`could not read the committer date of ${sha}`);
  }
  return date;
}

/**
 * Number of commits in a PR's `base...head` span, via the compare API's
 * `total_commits`. Used for a brief's commit range when an explicit range is
 * given (the default whole-PR case reads the count from `gh pr view`). base/head
 * validated as hex SHAs before they reach the api path (defense in depth).
 */
export async function fetchCompareCommitCount(
  loc: PrLocator,
  baseSha: string,
  headSha: string,
): Promise<number> {
  assertCommitShas(baseSha, headSha);
  const { stdout } = await execFileAsync(
    "gh",
    [
      "api",
      `repos/${loc.owner}/${loc.repo}/compare/${baseSha}...${headSha}`,
      "--jq",
      ".total_commits",
    ],
    { maxBuffer: MAX_BUFFER },
  );
  const totalCommits = Number(stdout.trim());
  if (!Number.isInteger(totalCommits)) {
    throw new Error(`could not read total_commits for ${baseSha}...${headSha}`);
  }
  return totalCommits;
}
