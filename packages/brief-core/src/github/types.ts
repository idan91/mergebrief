import type { ContextSnippet, PrimaryTicketOutcome } from "../context/types";
import type { PrStack, RepoIdentity } from "../pr-stack";
import type { PrLifecycleState } from "../types";
import type { PrLocator } from "./pr-url";

export interface PrFile {
  path: string;
  additions: number;
  deletions: number;
}

export interface PrMetadata {
  title: string;
  body: string;
  url: string;
  sha: string;
  /** PR base commit SHA - the start of the whole-PR commit range. */
  baseSha: string;
  /** Number of commits in the PR at this head. */
  commitCount: number;
  headRef?: string;
  baseRef?: string;
  /** Head repository; used to match stack parents and children. */
  headRepo?: RepoIdentity;
  /** Base repository; used to match stack parents and children. */
  baseRepo?: RepoIdentity;
  /** Stack snapshot at fetch; omitted when unconnected or listing failed. */
  stack?: PrStack;
  files: PrFile[];
  state?: PrLifecycleState;
  draft?: boolean;
  merged?: boolean;
}

export interface FetchedPr {
  locator: PrLocator;
  meta: PrMetadata;
  diff: string;
  /** Untrusted reference text the context providers fetched. Best-effort. */
  links: ContextSnippet[];
  /** The one ticket this PR is about, when it references one. */
  primaryTicket?: PrimaryTicketOutcome;
}

/** Minimal logger - structural so callers (CLI) can pass a tagged sink. */
export type Log = (message: string) => void;
