import type {
  SavedItemDecision,
  SavedItemPlacement,
  SavedItemTarget,
} from "types/reviews";

import type { QuestionChain } from "./continuity";
import type { ReviewSessionId } from "../../types";
import type { ReviewSessionKey } from "../review-session";

export interface SavedItemCarry {
  readonly chain: QuestionChain;
  readonly key: ReviewSessionKey;
  readonly destination: ReviewSessionId | undefined;
}

export const SavedItemErrorCodes = {
  SAVED_ITEM_CONFLICT: "saved-item-conflict",
  SAVED_ITEM_INCOMPATIBLE: "saved-item-incompatible",
} as const;

export interface ClearSavedItemInput {
  readonly id: string;
  readonly expectedVersion: number;
}

interface NewSavedItem {
  readonly id: string;
  readonly original: SavedItemPlacement;
  readonly target?: never;
  readonly expectedVersion?: never;
}

interface SelectedSavedItem {
  readonly id: string;
  readonly target: SavedItemTarget;
  readonly original?: never;
  readonly expectedVersion?: never;
}

interface ExistingSavedItem extends ClearSavedItemInput {
  readonly target?: never;
  readonly original?: never;
}

export type SetSavedItemInput = SavedItemDecision & {
  readonly authorizedResultId?: string;
} & (NewSavedItem | SelectedSavedItem | ExistingSavedItem);
