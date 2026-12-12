import type { JiraTransport, NotionTransport } from "brief-core";
import type { GeneratorConfig } from "generators";
import type { GitHubApiError, OperatorToken } from "github";
import type { Logger } from "logging";
import type {
  ConnectionStore,
  InstanceSettingsReader,
  KeyProvider,
  ProviderModelStore,
  ReviewerId,
} from "persistence";
import type { Result } from "types/utils";
import type { OutputSecret } from "../generate/logic/output-secret";

export interface CheckConnectionTaskDeps {
  readonly store: Pick<
    ConnectionStore,
    "findSealed" | "activate" | "reject" | "list" | "markUnopenable"
  >;
  /** Where a list the provider answered is stored for the api to read. */
  readonly models: Pick<ProviderModelStore, "replace" | "clear">;
  readonly keyProvider: KeyProvider;
  /** The config file's generator block, which decides each provider's host. */
  readonly fileGenerator: GeneratorConfig;
  /** Read for the provider and the model in effect. */
  readonly settings: InstanceSettingsReader;
  /** What a tracker's Connection is proved through. */
  readonly trackers: {
    readonly notion: NotionTransport;
    readonly jira: JiraTransport;
  };
  /** What the URL fallback token's Connection is proved through. */
  readonly github: GitHubTokenOwnerReader;
  /** The secrets the env holds, masked out of a stored refusal with the row's own. */
  readonly envSecrets: readonly OutputSecret[];
  readonly log: Logger;
  /** Injected for fetch-level test fixtures. */
  readonly fetch?: typeof globalThis.fetch | undefined;
  /** Injected so tests skip the SDK's retry backoff; absent keeps its default. */
  readonly maxRetries?: number | undefined;
}

/** Whose token this is, by GitHub's own answer: production's is `readOperatorTokenOwner`. */
export interface GitHubTokenOwnerReader {
  readTokenOwner(
    token: OperatorToken,
  ): Promise<Result<ReviewerId, GitHubApiError>>;
}

export const CheckOutcomeKinds = {
  PASS: "pass",
  /** The key is refused for good: no retry clears it. */
  REJECT: "reject",
  /** The provider did not answer: the same check may pass later. */
  RETRY: "retry",
} as const;

/** What one check found. `error` is the provider's own words, not yet masked. */
export type CheckOutcome =
  | {
      readonly kind: typeof CheckOutcomeKinds.PASS;
      /** Logged beside the pass: the secret works, but an Operator should still act. */
      readonly warning?: string;
    }
  | { readonly kind: typeof CheckOutcomeKinds.REJECT; readonly error: string }
  | { readonly kind: typeof CheckOutcomeKinds.RETRY };

/** What a provider key's verdict depends on beyond the provider's answer. */
export interface ProviderCheckContext {
  /** The model the key must be able to use; absent when the key is proved by its list alone. */
  readonly model: string | undefined;
  /** The config file sends this provider's calls to a host of its own. */
  readonly isGateway: boolean;
  /** A saved key whose type holds no key in use. */
  readonly isOnlyKey: boolean;
}

/** The attempt counts graphile hands a task. */
export interface JobAttempts {
  readonly attempts: number;
  readonly max_attempts: number;
}
