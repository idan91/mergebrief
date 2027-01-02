import type { GitHubCallFailure } from "github";
import type { Logger } from "logging";
import type { FailureKinds } from "../../../shared-errors/failures";
import type { TtlCache } from "../../ttl-cache";

export interface MentionsDeps {
  /** Serialized answers keyed by viewer, repo and request; never shared across viewers. */
  readonly cache: TtlCache<string>;
  readonly log: Logger;
}

/** The viewer's token is dead; every other GitHub refusal answers empty. */
export interface MentionsFailure {
  readonly kind: typeof FailureKinds.GITHUB_DENIED;
  readonly error: GitHubCallFailure;
}
