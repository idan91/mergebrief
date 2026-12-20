import type { CombinedOutcome, CombinedPassage } from "types/combined";

export interface OutcomeComparison {
  label: string;
  table: NonNullable<CombinedOutcome["table"]>;
}

export interface OutcomeRelationship {
  caption: string;
  steps: readonly { label: string; passage: CombinedPassage }[];
}
