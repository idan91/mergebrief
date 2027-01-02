// ENTRY: the package's public surface (`package.json` `exports["."]`).

export { createI18n, type CreateI18nOptions } from "./create";

export { LOCALES, RESOURCES, type LocaleEntry } from "./locales";

export { PSEUDO_LOCALE, pseudoPostProcessor } from "./pseudo";

export {
  describeAnyGroupMember,
  describeUnmetCondition,
  groupByConfiguredCondition,
  isExcludedKind,
  isWaitingCondition,
  ReviewBotNames,
  sortUnmetConditions,
  type AnyGroupMember,
  type DescribableCondition,
  type UnmetConditionFormat,
} from "./trigger-conditions";

// Catalog re-export: completeness pins in consumer suites read it directly.
export { default as en } from "./locales/en.json";

// TranslationKey + the CustomTypeOptions augmentation (typed keys for every
// consumer) ride this re-export.
export { type TranslationKey } from "./types";
