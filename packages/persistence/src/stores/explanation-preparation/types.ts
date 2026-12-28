import type { Provider } from "types/generator-config";
import type { ExplanationPacket } from "brief-core/explanation-packet";
import type { Result } from "types/utils";
import type { RepoId } from "../../types";
import type {
  ExplanationInputs,
  StoredExplanationRequest,
} from "../explanation-request/types";

export interface ExplanationRoute {
  readonly providerRouting?: Readonly<Record<string, unknown>> | undefined;
  readonly providers: readonly Provider[];
}

export interface PreparationTarget extends Pick<
  StoredExplanationRequest,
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
export interface PreparedExplanation {
  readonly verifyInstallation: boolean;
  readonly inputs: ExplanationInputs;
  readonly estimatedTokens: number;
  readonly packet: ExplanationPacket;
}
