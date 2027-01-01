import type { Logger } from "logging";
import type { GeneratorConfig } from "generators";
import type { RepoReader } from "github";
import type {
  AppDatabase,
  ExplanationRoute,
  StoredExplanationRequest,
} from "persistence";
import type { ConnectionSource } from "../../connections";
import type { RateLimitGates } from "../../rate-limit-gate";
import type { ValueOf } from "types/utils";
import type { OutputSecret } from "../generate/logic/output-secret";

/** Why a waiting attempt was not sent. */
export const SendRefusals = {
  /** The caller lost access, or a source was erased. */
  DENIED: "denied",
  PULL_REQUEST: "pull-request-unavailable",
  /** The check of both threw, so neither is known to be gone. */
  ACCESS_CHECK: "access-check-failed",
  /** This worker cannot use the provider or its routing. */
  ROUTE: "provider-unavailable",
  CONNECTION: "connection-unavailable",
  SUBSCRIPTION: "subscription-unavailable",
  SETTINGS: "settings-changed",
  /** The provider gave no count. */
  INPUT_COUNT: "input-count",
  /** The provider counted more input than one request may hold. */
  INPUT_LIMIT: "input-limit",
  /** The pull request, the attempt or its caller changed while it was checked. */
  CHANGED: "changed",
  CANCELLED: "cancelled",
} as const;
export type SendRefusal = ValueOf<typeof SendRefusals>;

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
  /** Shared with the briefs, whose calls spend the same limit. */
  readonly rateLimits: RateLimitGates;
  readonly secrets?: readonly OutputSecret[];
  /** Where a rejected reply is kept for diagnosis; the failure-dump sweep empties it. */
  readonly failureDir: string;
}
