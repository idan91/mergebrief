import type { Provider } from "types/generator-config";
import type { CombinedPacket } from "brief-core/combined-packet";
import type { Result } from "types/utils";
import type { RepoId } from "../../types";
import type {
  CombinedInputs,
  StoredCombinedRequest,
} from "../combined-request/types";

export interface CombinedRoute {
  readonly providerRouting?: Readonly<Record<string, unknown>> | undefined;
  readonly providers: readonly Provider[];
}

export interface PreparationTarget extends Pick<
  StoredCombinedRequest,
  "ctx" | "pullRequestId" | "briefId" | "repoId" | "prNumber"
> {
  readonly baseSha: string;
  readonly headSha: string;
}

interface Comparison {
  readonly repoId: RepoId;
  readonly baseSha: string;
  readonly headSha: string;
  readonly state: string;
  readonly additions: number;
  readonly deletions: number;
  readonly changedFiles: number;
}

interface Refs {
  readonly base: string;
  readonly head: string;
}
/** A file as far as a guide needs it: anything but a readable file has no content. */
interface GuideFile {
  readonly kind: string;
  readonly content?: string;
}

export interface ComparisonReader {
  fetchPullRequest(prNumber: number): Promise<Result<Comparison, unknown>>;
  fetchCheckedCompareDiff(
    refs: Refs & {
      readonly expectedFileCount: number;
      readonly deadlineMs: number;
    },
  ): Promise<Result<string, unknown>>;
  fetchMergeBase(refs: Refs): Promise<Result<string, unknown>>;
  fetchRepoFile(file: {
    readonly path: string;
    readonly ref: string;
    readonly maxBytes: number;
  }): Promise<Result<GuideFile, unknown>>;
}
export interface PreparedCombined {
  readonly verifyInstallation: boolean;
  readonly inputs: CombinedInputs;
  readonly packet: CombinedPacket;
}
