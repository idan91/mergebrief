import {
  CredentialFailureCodes,
  GitHubApiErrorCodes,
  type GitHubCallFailure,
} from "github";
import type { Result } from "types/utils";
import { resolveGitHubDenialError } from "../../../shared-errors/github-denial";
import { DenialPostures } from "../../../shared-errors/github-denial/types";

export function isDeadCredential(error: GitHubCallFailure): boolean {
  const deadCredential =
    error.code === GitHubApiErrorCodes.UNAUTHORIZED ||
    error.code === CredentialFailureCodes.CREDENTIAL_UNREADABLE;
  return deadCredential;
}

// A reader may treat an unavailable file as absent, but a failed renewal ends the request.
export function checkViewerCredential<Value>(
  result: Result<Value, GitHubCallFailure>,
): Result<Value, GitHubCallFailure> {
  if (!result.ok) {
    const { error } = result;
    const renewalFailed =
      "renewalUnavailable" in error && error.renewalUnavailable;
    const refused = renewalFailed || isDeadCredential(error);
    if (refused) {
      throw resolveGitHubDenialError(error, DenialPostures.COLLAPSE);
    }
  }
  return result;
}
