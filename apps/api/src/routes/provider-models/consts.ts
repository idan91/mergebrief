/** The audit row's target class for a Refresh. */
export const PROVIDER_MODELS_TARGET = "provider_models";

/** A typed word shorter than this allows no typo: one edit would match most short words. */
export const TYPO_MIN_WORD_LENGTH = 4;

/** A typed word this long allows two edits. */
export const TYPO_TWO_EDITS_WORD_LENGTH = 8;

/** The edits a typed word of `TYPO_MIN_WORD_LENGTH` or more allows. */
export const TYPO_EDITS_SHORT_WORD = 1;

/** The edits a typed word of `TYPO_TWO_EDITS_WORD_LENGTH` or more allows. */
export const TYPO_EDITS_LONG_WORD = 2;
