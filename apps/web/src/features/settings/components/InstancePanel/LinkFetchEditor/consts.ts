import type { TranslationKey } from "i18n";
import {
  LinkFetchModes,
  SettingsPassphraseLimits,
  type LinkFetchMode,
} from "types";

import type { HostListCopy } from "../HostList/types";
import type { ValueSaveCopy } from "../value-save/types";

export const LINK_FETCH_COPY: ValueSaveCopy = {
  invalid: { key: "pulls.briefError.link-fetch-invalid" },
  passphraseLocked: {
    key: "instance.linkFetch.problem.passphraseLocked",
    values: { minutes: SettingsPassphraseLimits.LOCK_MINUTES },
  },
};

export const ALLOWLIST_HOSTS_COPY: HostListCopy = {
  legend: "instance.key.linkFetchHosts",
  hint: "instance.linkFetch.hostsHint",
  hostLabel: "instance.linkFetch.hostLabel",
  removeHost: "instance.linkFetch.removeHost",
  addHost: "instance.linkFetch.addHost",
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
