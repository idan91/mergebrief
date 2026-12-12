import type { ValueOf } from "types/utils";
import type { AuthRouteDeps } from "../auth/session/types";

export interface ProviderModelsRouteDeps extends AuthRouteDeps {
  /** The clock a Refresh's one-a-minute rule is judged on; omitted = the wall clock. */
  readonly now?: () => Date;
}

/** How well a model matches typed text, best first. */
export const MatchTiers = {
  /** The text is the id. */
  EXACT_ID: 0,
  /** The id starts with the text. */
  ID_PREFIX: 1,
  /** Every typed word starts a word of the id or the display name. */
  WORD_PREFIX: 2,
  /** Every typed word sits somewhere in the id or the display name. */
  ANYWHERE: 3,
  /** A typed word matches only with an edit or two. */
  TYPO: 4,
} as const;
export type MatchTier = ValueOf<typeof MatchTiers>;

/** What ranking reads of a stored model. */
export interface RankableModel {
  readonly id: string;
  readonly displayName?: string | undefined;
  /** Its place in the provider's stored order, from 0. */
  readonly rank: number;
  readonly isLead: boolean;
}

/** The page of a list a read asks for. */
export interface ModelsPageInput {
  /** The typed text, trimmed. */
  readonly text: string;
  readonly offset: number;
  readonly limit: number;
}
