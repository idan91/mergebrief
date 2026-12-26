import type { TranslationKey } from "i18n";
import { CombinedChangeTypes, type CombinedChangeType } from "types/combined";

export const TYPE_LABEL_KEYS = {
  [CombinedChangeTypes.BUG_FIX]: "combined.explanation.types.bugFix",
  [CombinedChangeTypes.FEATURE]: "combined.explanation.types.feature",
  [CombinedChangeTypes.REFACTOR]: "combined.explanation.types.refactor",
  [CombinedChangeTypes.DOCUMENTATION]:
    "combined.explanation.types.documentation",
  [CombinedChangeTypes.CHORE]: "combined.explanation.types.chore",
} satisfies Record<CombinedChangeType, TranslationKey>;
