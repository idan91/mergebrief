import type { TranslationKey } from "i18n";
import {
  LinkFetchModes,
  SettingsPassphraseLimits,
  type LinkFetchMode,
} from "types";

import type { ValueSaveCopy } from "../value-save/types";

/** Starts the id of a row the read listed; the host text follows. */
export const SAVED_HOST_ID_PREFIX = "saved:";
/** Starts the id of a row added on the page; a count follows. */
export const NEW_HOST_ID_PREFIX = "new:";

export const LINK_FETCH_COPY: ValueSaveCopy = {
  invalid: { key: "pulls.briefError.link-fetch-invalid" },
  passphraseLocked: {
    key: "instance.linkFetch.problem.passphraseLocked",
    values: { minutes: SettingsPassphraseLimits.LOCK_MINUTES },
  },
};

/** Each mode's option label, in the order the control lists them: none, some, any. */
export const MODE_LABEL_KEYS = {
  [LinkFetchModes.OFF]: "instance.linkFetch.mode.off",
  [LinkFetchModes.ALLOWLIST]: "instance.linkFetch.mode.allowlist",
  [LinkFetchModes.PUBLIC]: "instance.linkFetch.mode.public",
} as const satisfies Record<LinkFetchMode, TranslationKey>;

/** What the worker reads under each mode, said under the control. */
export const MODE_HINT_KEYS = {
  [LinkFetchModes.OFF]: "instance.linkFetch.modeHint.off",
  [LinkFetchModes.ALLOWLIST]: "instance.linkFetch.modeHint.allowlist",
  [LinkFetchModes.PUBLIC]: "instance.linkFetch.modeHint.public",
} as const satisfies Record<LinkFetchMode, TranslationKey>;
