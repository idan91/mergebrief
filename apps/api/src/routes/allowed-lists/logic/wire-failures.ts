import { ApiErrorCodes } from "contract";
import {
  BadGateway,
  Conflict,
  NotFound,
} from "../../../shared-errors/api-error";
import { resolveGitHubDenialError } from "../../../shared-errors/github-denial";
import { DenialPostures } from "../../../shared-errors/github-denial/types";
import { AllowedListFailureCodes, type AllowedListFailure } from "../types";

/**
 * The person lookup answers a GitHub 403 honestly: collapsed to 404 it would
 * read as "nobody has that login". A refusal of the App's own credential is
 * the instance's to fix, whatever GitHub called it, so it reads unavailable.
 */
export function throwAllowedListFailure(failure: AllowedListFailure): never {
  switch (failure.code) {
    case AllowedListFailureCodes.LIST_FULL: {
      throw new Conflict(ApiErrorCodes.SETTING_LIST_FULL);
    }
    case AllowedListFailureCodes.NOT_FOUND: {
      throw new NotFound();
    }
    case AllowedListFailureCodes.PERSON_LOOKUP_DENIED: {
      throw resolveGitHubDenialError(failure.error, DenialPostures.HONEST);
    }
    case AllowedListFailureCodes.APP_READ_DENIED: {
      throw new BadGateway(ApiErrorCodes.GITHUB_UNAVAILABLE);
    }
  }
}
