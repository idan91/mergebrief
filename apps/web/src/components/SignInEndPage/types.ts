import type { SignInOutcome } from "contract";
import type { TranslationKey } from "i18n";

export interface SignInEndSearch {
  readonly outcome?: SignInOutcome;
}

export interface SignInEndCopy {
  readonly heading: TranslationKey;
  readonly detail: TranslationKey;
}
