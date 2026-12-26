import type { Logger } from "logging";
import type { GeneratorConfig } from "generators";
import type { RepoReader } from "github";
import type {
  AppDatabase,
  ExplanationRoute,
  StoredExplanationRequest,
} from "persistence";
import type { ConnectionSource } from "../../connections";
import type { OutputSecret } from "../generate/logic/output-secret";

export type ExplanationReader = Pick<
  RepoReader,
  | "fetchPullRequest"
  | "fetchCheckedCompareDiff"
  | "fetchMergeBase"
  | "fetchRepoFile"
>;

export interface ConsumerOptions {
  readonly handle: AppDatabase;
  readonly logger: Pick<Logger, "info" | "warn">;
  readonly subscription?: {
    readonly file: GeneratorConfig;
    readonly env: Record<string, string | undefined>;
  };
  readonly route?: ExplanationRoute;
  readonly authorize: (
    request: StoredExplanationRequest,
    verifyInstallation: boolean,
  ) => Promise<ExplanationReader | undefined>;
  readonly connections: Pick<ConnectionSource, "read">;
  readonly fetch: typeof fetch;
  readonly secrets?: readonly OutputSecret[];
  /** Where a rejected reply is kept for diagnosis; the failure-dump sweep empties it. */
  readonly failureDir: string;
}
