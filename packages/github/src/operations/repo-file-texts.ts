// One GraphQL call reads the text of many files at given commits. GraphQL may
// cut a text short, decode it lossily or serve a symlink's target path as
// text, so a text counts only when it hashes to its blob's id at a regular
// file's mode. Every other file is left to `getRepoFile`, absent ones too.
import { createHash } from "node:crypto";
import type { Octokit } from "octokit";
import type { Result } from "types/utils";
import { z } from "zod/v4";
import {
  GitHubApiErrorCodes,
  mapGraphqlError,
  unexpectedResponseError,
  type GitHubApiError,
} from "../errors";
import { runWithinDeadline } from "./deadline";
import { readPartialData } from "./partial-data";
import type { RepositoryRef } from "./pull-request/types";

/** Files per call. */
export const REPO_FILE_TEXTS_PAGE_SIZE = 100;

/**
 * GitHub's own limit on one GraphQL call. It also bounds octokit's waits,
 * for the write queue GraphQL shares and for a rate limit's reset.
 */
export const REPO_FILE_TEXTS_TIMEOUT_MS = 10_000;

const READ_CONTEXT = "fetch repo file texts";

const REGULAR_FILE_MODES: ReadonlySet<number> = new Set([0o100644, 0o100755]);

export interface CommitFileRef {
  readonly path: string;
  /** A full commit SHA. */
  readonly ref: string;
  /** A larger file has no text here. */
  readonly maxBytes: number;
}

export interface FetchRepoFileTextsInput extends RepositoryRef {
  readonly files: readonly CommitFileRef[];
  /** Overrides `REPO_FILE_TEXTS_TIMEOUT_MS`; production leaves it unset. */
  readonly deadlineMs?: number;
}

/** In the order asked; `undefined` where no text was proven, never a claim about the file. */
export type RepoFileTexts = readonly (string | undefined)[];

const responseSchema = z.object({
  repository: z
    .record(z.string(), z.record(z.string(), z.unknown()).nullable())
    .nullable(),
});

const treeEntrySchema = z.object({
  mode: z.number(),
  object: z.object({ oid: z.string(), text: z.string() }),
});

interface FileTextsQuery {
  readonly query: string;
  readonly variables: Record<string, string>;
  /** The commit alias each file answers under. */
  readonly commitAliases: readonly string[];
}

function buildFileTextsQuery(input: FetchRepoFileTextsInput): FileTextsQuery {
  const declarations = ["$owner: String!", "$repo: String!"];
  const variables: Record<string, string> = {
    owner: input.owner,
    repo: input.repo,
  };
  const aliasByRef = new Map<string, string>();
  const selectionsByAlias = new Map<string, string[]>();
  const commitAliases: string[] = [];

  input.files.forEach((file, index) => {
    const alias = aliasByRef.get(file.ref) ?? `c${aliasByRef.size}`;
    if (!aliasByRef.has(file.ref)) {
      aliasByRef.set(file.ref, alias);
      declarations.push(`$${alias}: GitObjectID!`);
      variables[alias] = file.ref;
    }
    declarations.push(`$p${index}: String!`);
    variables[`p${index}`] = file.path;
    const selections = selectionsByAlias.get(alias) ?? [];
    selections.push(`f${index}: file(path: $p${index}) { ...FileText }`);
    selectionsByAlias.set(alias, selections);
    commitAliases.push(alias);
  });

  const commits = [...selectionsByAlias].map(
    ([alias, selections]) =>
      `${alias}: object(oid: $${alias}) { ... on Commit { ${selections.join(" ")} } }`,
  );
  const query = `query RepoFileTexts(${declarations.join(", ")}) { repository(owner: $owner, name: $repo) { ${commits.join(" ")} } } fragment FileText on TreeEntry { mode object { ... on Blob { oid text } } }`;
  return { query, variables, commitAliases };
}

function hashBlob(bytes: Buffer): string {
  return createHash("sha1")
    .update(`blob ${bytes.length}\0`)
    .update(bytes)
    .digest("hex");
}

/** The text as `getRepoFile` decodes the same bytes, which drops a leading byte order mark. */
function readProvenText(entry: unknown, maxBytes: number): string | undefined {
  const parsed = treeEntrySchema.safeParse(entry);
  if (!parsed.success || !REGULAR_FILE_MODES.has(parsed.data.mode)) {
    return undefined;
  }
  const { oid, text } = parsed.data.object;
  const bytes = Buffer.from(text, "utf8");
  if (bytes.length > maxBytes || hashBlob(bytes) !== oid) {
    return undefined;
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

function buildRepositoryHiddenError(): GitHubApiError {
  return {
    code: GitHubApiErrorCodes.NOT_FOUND,
    message: `failed to ${READ_CONTEXT}: repository not accessible`,
  };
}

/**
 * The text of up to one page of files in one call, asked once with no retry.
 * A denied read stays an error, so it can still reach the operator fallback.
 * More files than a page is a programmer error.
 */
export async function fetchRepoFileTexts(
  octokit: Octokit,
  input: FetchRepoFileTextsInput,
): Promise<Result<RepoFileTexts, GitHubApiError>> {
  const { files } = input;
  if (files.length > REPO_FILE_TEXTS_PAGE_SIZE) {
    throw new Error(
      `file text read takes at most ${REPO_FILE_TEXTS_PAGE_SIZE} files`,
    );
  }
  if (files.length === 0) {
    return { ok: true, value: [] };
  }

  const { query, variables, commitAliases } = buildFileTextsQuery(input);
  let response: unknown;
  let failure: GitHubApiError | undefined;
  try {
    response = await runWithinDeadline(
      (signal) =>
        octokit.graphql(query, {
          ...variables,
          request: { retries: 0, signal },
        }),
      input.deadlineMs ?? REPO_FILE_TEXTS_TIMEOUT_MS,
    );
  } catch (error) {
    failure = mapGraphqlError(error, READ_CONTEXT);
    const partial = readPartialData(error);
    if (partial === undefined) {
      return { ok: false, error: failure };
    }
    response = partial.data;
  }

  const parsed = responseSchema.safeParse(response);
  if (!parsed.success) {
    const responseError = failure ?? unexpectedResponseError(READ_CONTEXT);
    return { ok: false, error: responseError };
  }
  const { repository } = parsed.data;
  if (repository === null) {
    return { ok: false, error: failure ?? buildRepositoryHiddenError() };
  }
  const texts = files.map((file, index) => {
    const commit = repository[commitAliases[index] ?? ""];
    return readProvenText(commit?.[`f${index}`], file.maxBytes);
  });
  return { ok: true, value: texts };
}
