import type { TranslationKey } from "i18n";
import {
  ExplanationChangeTypes,
  type ExplanationChangeType,
} from "types/explanation";

export const TYPE_LABEL_KEYS = {
  [ExplanationChangeTypes.BUG_FIX]: "explanation.page.types.bugFix",
  [ExplanationChangeTypes.FEATURE]: "explanation.page.types.feature",
  [ExplanationChangeTypes.REFACTOR]: "explanation.page.types.refactor",
  [ExplanationChangeTypes.DOCUMENTATION]:
    "explanation.page.types.documentation",
  [ExplanationChangeTypes.CHORE]: "explanation.page.types.chore",
} satisfies Record<ExplanationChangeType, TranslationKey>;
