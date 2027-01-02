import { AnchorWarnings, type AnchorWarning } from "brief-core/types";
import type { TranslationKey } from "i18n";

export const ANCHOR_WARNING_KEYS = {
  [AnchorWarnings.SPAN_UNAVAILABLE]:
    "brief.details.anchorWarning.spanUnavailable",
  [AnchorWarnings.HUNKS_UNPAIRED]: "brief.details.anchorWarning.hunksUnpaired",
} as const satisfies Record<AnchorWarning, TranslationKey>;
