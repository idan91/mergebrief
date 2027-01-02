import type { TranslationKey } from "i18n";
import {
  LinkFetchModes,
  SettingsPassphraseLimits,
  type LinkFetchMode,
} from "types";

import { ApiErrorCodes } from "@web/data/apiFetch";
import type { ListNotice } from "../allowed-lists/types";
import type { HostListCopy } from "../HostList/types";
import type { ValueSaveCopy } from "../value-save/types";

const LINK_FETCH_INVALID: ListNotice = {
  key: "pulls.briefError.link-fetch-invalid",
};

export const LINK_FETCH_COPY: ValueSaveCopy = {
  invalid: LINK_FETCH_INVALID,
  passphraseLocked: {
    key: "instance.linkFetch.problem.passphraseLocked",
    values: { minutes: SettingsPassphraseLimits.LOCK_MINUTES },
  },
  refusals: { [ApiErrorCodes.LINK_FETCH_INVALID]: LINK_FETCH_INVALID },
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
