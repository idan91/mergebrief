import { vi } from "vitest";

import { appI18n } from "@web/i18n/I18nProvider";
import {
  createReviewFlowStore,
  type ReviewFlowSessionActions,
  type ReviewFlowStore,
} from "./session/flow/store";

/** A review flow over stubbed comment writes; a save reads as refused unless a test says otherwise. */
export function stubReviewFlowStore(
  overrides: Partial<ReviewFlowSessionActions> = {},
): ReviewFlowStore {
  const session: ReviewFlowSessionActions = {
    saveComment: vi.fn<ReviewFlowSessionActions["saveComment"]>(),
    updateComment: vi.fn<ReviewFlowSessionActions["updateComment"]>(),
    deleteComment: vi.fn<ReviewFlowSessionActions["deleteComment"]>(),
    toggleComment: vi.fn<ReviewFlowSessionActions["toggleComment"]>(),
    reanchorComment: vi.fn<ReviewFlowSessionActions["reanchorComment"]>(),
    ...overrides,
  };
  return createReviewFlowStore(session, appI18n.t);
}
