// The saves the Instance tab sends. Each throws its `ApiError`; the caller
// sends one at a time and names the revision of the reading it saved from.
// A save that loosens the guard (an add, a raised or lifted daily cap)
// carries the host passphrase where one is set: in its header, never the
// address or the body.
import {
  AllowedListQueryKeys,
  encodeSettingsPassphrase,
  ProductActionIds,
  SETTINGS_PASSPHRASE_HEADER,
  type AddAllowedAccountBody,
  type AddAllowedPersonBody,
  type AllowedEntryAddedResponse,
  type AllowedEntryRemovedResponse,
  type DailyCapSavedResponse,
  type DraftDebounceSavedResponse,
  type ProductActionId,
  type SetDailyCapBody,
  type SetDraftDebounceBody,
} from "contract";

import { request } from "../../data/request";
import type { ApiRequest } from "../../data/request/types";
import {
  allowedEntryAddedSchema,
  allowedEntryRemovedSchema,
  dailyCapSavedSchema,
  draftDebounceSavedSchema,
} from "./schemas";
import type { AllowedEntryRemoval } from "./types";

function withPassphrase<Id extends ProductActionId>(
  args: ApiRequest<Id>,
  passphrase: string | undefined,
): ApiRequest<Id> {
  if (passphrase === undefined) {
    return args;
  }
  const encoded = encodeSettingsPassphrase(passphrase);
  return { ...args, headers: { [SETTINGS_PASSPHRASE_HEADER]: encoded } };
}

export function addAllowedPerson(
  body: AddAllowedPersonBody,
  passphrase?: string,
): Promise<AllowedEntryAddedResponse> {
  return request(
    ProductActionIds.ADD_ALLOWED_PERSON,
    withPassphrase({ params: {}, body }, passphrase),
    allowedEntryAddedSchema,
  );
}

export function removeAllowedPerson(
  removal: AllowedEntryRemoval,
): Promise<AllowedEntryRemovedResponse> {
  return request(
    ProductActionIds.REMOVE_ALLOWED_PERSON,
    {
      params: { entryId: removal.entryId },
      query: { [AllowedListQueryKeys.READ_REVISION]: removal.readRevision },
    },
    allowedEntryRemovedSchema,
  );
}

export function addAllowedAccount(
  body: AddAllowedAccountBody,
  passphrase?: string,
): Promise<AllowedEntryAddedResponse> {
  return request(
    ProductActionIds.ADD_ALLOWED_ACCOUNT,
    withPassphrase({ params: {}, body }, passphrase),
    allowedEntryAddedSchema,
  );
}

export function removeAllowedAccount(
  removal: AllowedEntryRemoval,
): Promise<AllowedEntryRemovedResponse> {
  return request(
    ProductActionIds.REMOVE_ALLOWED_ACCOUNT,
    {
      params: { entryId: removal.entryId },
      query: { [AllowedListQueryKeys.READ_REVISION]: removal.readRevision },
    },
    allowedEntryRemovedSchema,
  );
}

export function setDailyCap(
  body: SetDailyCapBody,
  passphrase?: string,
): Promise<DailyCapSavedResponse> {
  return request(
    ProductActionIds.SET_DAILY_CAP,
    withPassphrase({ params: {}, body }, passphrase),
    dailyCapSavedSchema,
  );
}

export function setDraftDebounce(
  body: SetDraftDebounceBody,
): Promise<DraftDebounceSavedResponse> {
  return request(
    ProductActionIds.SET_DRAFT_DEBOUNCE,
    { params: {}, body },
    draftDebounceSavedSchema,
  );
}
