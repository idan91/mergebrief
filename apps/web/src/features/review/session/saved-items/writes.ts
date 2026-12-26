import {
  EXPECTED_VIEWER_HEADER,
  ProductActionIds,
  type SetSavedItemBody,
  type ClearSavedItemBody,
  type ClearSavedItemResponse,
} from "contract";
import type { TranslationKey } from "i18n";
import { HttpStatuses } from "types/http";
import { ApiError } from "@web/data/apiFetch";
import { request } from "@web/data/request";
import {
  settleSessionWrite,
  type SessionWriteFailure,
  type SessionWriteResult,
} from "../writes";
import { setSavedItemSchema, clearSavedItemSchema } from "./schemas";
import type { SavedItemsScope, WireSavedItem } from "./types";

/** The server no longer shows this reviewer their saved items. */
export function isSavedItemsAccessDenied(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.status === HttpStatuses.FORBIDDEN ||
      error.status === HttpStatuses.UNAUTHORIZED ||
      error.status === HttpStatuses.NOT_FOUND)
  );
}

function resolveSavedItemFailure(
  error: unknown,
  failure: SessionWriteFailure,
  failedCopy: TranslationKey,
): SessionWriteFailure {
  if (isSavedItemsAccessDenied(error)) {
    return { ...failure, copy: "review.saved.unavailable" };
  }
  return failure.copy === "review.writeError.failed"
    ? { ...failure, copy: failedCopy }
    : failure;
}

export function setSavedItem(
  scope: SavedItemsScope,
  id: string,
  body: SetSavedItemBody,
): Promise<SessionWriteResult<WireSavedItem>> {
  const { repoId, prNumber, base, head } = scope;
  const failedCopy =
    body.target === undefined
      ? "review.saved.noteFailed"
      : "review.saved.saveFailed";
  return settleSessionWrite(
    async () => {
      const response = await request(
        ProductActionIds.SET_SAVED_ITEM,
        {
          params: { repoId, prNumber, id },
          query: { base, head },
          headers: { [EXPECTED_VIEWER_HEADER]: scope.viewerId },
          body,
        },
        setSavedItemSchema.refine(({ item }) => item.id === id),
      );
      return response.item;
    },
    (error, failure) => resolveSavedItemFailure(error, failure, failedCopy),
  );
}

export function clearSavedItem(
  scope: SavedItemsScope,
  id: string,
  body: ClearSavedItemBody,
): Promise<SessionWriteResult<ClearSavedItemResponse>> {
  const { repoId, prNumber, base, head } = scope;
  return settleSessionWrite(
    () =>
      request(
        ProductActionIds.CLEAR_SAVED_ITEM,
        {
          params: { repoId, prNumber, id },
          query: { base, head },
          headers: { [EXPECTED_VIEWER_HEADER]: scope.viewerId },
          body,
        },
        clearSavedItemSchema,
      ),
    (error, failure) =>
      resolveSavedItemFailure(error, failure, "review.saved.removeFailed"),
  );
}
