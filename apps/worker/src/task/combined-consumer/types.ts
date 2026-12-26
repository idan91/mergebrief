import type { RepoReader } from "github";
import type {
  AppDatabase,
  CombinedRoute,
  StoredCombinedRequest,
} from "persistence";
import type { ConnectionSource } from "../../connections";
import type { OutputSecret } from "../generate/logic/output-secret";

export type CombinedReader = Pick<
  RepoReader,
  | "fetchPullRequest"
  | "fetchCheckedCompareDiff"
  | "fetchMergeBase"
  | "fetchRepoFile"
>;

export interface ConsumerOptions {
  readonly handle: AppDatabase;
  /** Only supplied by a deployment that can enforce the route bounds without retries. */
  readonly route?: CombinedRoute;
  readonly authorize: (
    request: StoredCombinedRequest,
  ) => Promise<CombinedReader | undefined>;
  readonly connections: Pick<ConnectionSource, "read">;
  readonly fetch: typeof fetch;
  readonly secrets?: readonly OutputSecret[];
}
