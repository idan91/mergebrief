import { resolveGitHubDenialError } from "../../../../shared-errors/github-denial";
import { DenialPostures } from "../../../../shared-errors/github-denial/types";
import type { MentionsFailure } from "../types";

export function throwMentionsFailure(failure: MentionsFailure): never {
  throw resolveGitHubDenialError(failure.error, DenialPostures.COLLAPSE);
}
