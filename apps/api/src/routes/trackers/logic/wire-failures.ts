import { ApiErrorCodes } from "contract";
import {
  BadRequest,
  Conflict,
  NotFound,
  type ApiError,
} from "../../../shared-errors/api-error";
import { TrackerSaveFailures, type TrackerSaveFailure } from "../types";

/** The wire answer to an add or a change refused before the save rules. */
export function resolveTrackerSaveError(failure: TrackerSaveFailure): ApiError {
  switch (failure) {
    case TrackerSaveFailures.INVALID:
      return new BadRequest(ApiErrorCodes.TRACKER_INVALID);
    case TrackerSaveFailures.NOT_FOUND:
      return new NotFound();
    case TrackerSaveFailures.NOT_CONNECTED:
      return new Conflict(ApiErrorCodes.TRACKER_NOT_CONNECTED);
    case TrackerSaveFailures.CONFLICT:
      return new Conflict(ApiErrorCodes.TRACKER_CONFLICT);
  }
}
