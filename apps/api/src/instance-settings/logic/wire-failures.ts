import { ApiErrorCodes } from "contract";
import { SettingSaveFailures } from "persistence";
import {
  type ApiError,
  Conflict,
  Forbidden,
  NotFound,
  TooManyRequests,
} from "../../shared-errors/api-error";
import { SaveRuleFailures, type SaveSettingFailure } from "../types";

const ERROR_BY_FAILURE = {
  [SaveRuleFailures.API_TOKEN]: () => new Forbidden(ApiErrorCodes.HUMAN_ONLY),
  [SaveRuleFailures.NOT_OPERATOR]: () =>
    new Forbidden(ApiErrorCodes.OPERATOR_ONLY),
  [SaveRuleFailures.SIGN_IN_TOO_OLD]: () =>
    new Forbidden(ApiErrorCodes.SIGN_IN_TOO_OLD),
  [SaveRuleFailures.PASSPHRASE_REQUIRED]: () =>
    new Forbidden(ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED),
  [SaveRuleFailures.PASSPHRASE_WRONG]: () =>
    new Forbidden(ApiErrorCodes.SETTINGS_PASSPHRASE_WRONG),
  [SaveRuleFailures.PASSPHRASE_LOCKED]: () =>
    new TooManyRequests(ApiErrorCodes.SETTINGS_PASSPHRASE_LOCKED),
  [SettingSaveFailures.STALE]: () =>
    new Conflict(ApiErrorCodes.SETTING_CHANGED_SINCE_READ),
  [SettingSaveFailures.ENTRY_EXISTS]: () =>
    new Conflict(ApiErrorCodes.SETTING_ENTRY_EXISTS),
  [SettingSaveFailures.ENTRY_NOT_FOUND]: () => new NotFound(),
} as const satisfies Record<SaveSettingFailure, () => ApiError>;

/** The one wire answer each refused save gets, whichever setting it was for. */
export function resolveSaveFailureError(failure: SaveSettingFailure): ApiError {
  return ERROR_BY_FAILURE[failure]();
}
