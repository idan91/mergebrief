// The saves the Instance tab sends. Each throws its `ApiError`; the caller
// sends one at a time and names the revision of the reading it saved from.
import {
  AllowedListQueryKeys,
  ProductActionIds,
  type AddAllowedAccountBody,
  type AddAllowedPersonBody,
  type AllowedEntryAddedResponse,
  type AllowedEntryRemovedResponse,
} from "contract";

import { request } from "../../data/request";
import { allowedEntryAddedSchema, allowedEntryRemovedSchema } from "./schemas";
import type { AllowedEntryRemoval } from "./types";

export function addAllowedPerson(
  body: AddAllowedPersonBody,
): Promise<AllowedEntryAddedResponse> {
  return request(
    ProductActionIds.ADD_ALLOWED_PERSON,
    { params: {}, body },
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
): Promise<AllowedEntryAddedResponse> {
  return request(
    ProductActionIds.ADD_ALLOWED_ACCOUNT,
    { params: {}, body },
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
