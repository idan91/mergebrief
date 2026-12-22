import {
  CombinedModes,
  type CombinedMode,
  type CombinedPolicy,
} from "brief-core/combined-policy";
import type { TranslationKey } from "i18n";
import { Providers } from "types/generator-config";

import type { ValueSaveCopy } from "../value-save/types";
import { RepositoryScopes, type RepositoryScope } from "./types";

export const PROVIDER_OPTIONS = Object.values(Providers).map((provider) => ({
  provider,
}));

/** What an instance does before an Operator saves this setting. */
export const UNSET_POLICY: CombinedPolicy = {
  mode: CombinedModes.OFF,
  allRepositories: true,
  repositories: [],
};

export const MODE_ORDER: readonly CombinedMode[] = [
  CombinedModes.OFF,
  CombinedModes.ON_DEMAND,
  CombinedModes.AUTOMATIC,
];

export const MODE_LABEL_KEYS = {
  [CombinedModes.OFF]: "instance.combined.mode.off",
  [CombinedModes.ON_DEMAND]: "instance.combined.mode.onDemand",
  [CombinedModes.AUTOMATIC]: "instance.combined.mode.automatic",
} as const satisfies Record<CombinedMode, TranslationKey>;

export const MODE_HINT_KEYS = {
  [CombinedModes.OFF]: "instance.combined.modeHint.off",
  [CombinedModes.ON_DEMAND]: "instance.combined.modeHint.onDemand",
  [CombinedModes.AUTOMATIC]: "instance.combined.modeHint.automatic",
} as const satisfies Record<CombinedMode, TranslationKey>;

export const SCOPE_ORDER: readonly RepositoryScope[] = [
  RepositoryScopes.ALL,
  RepositoryScopes.SELECTED,
];

export const SCOPE_LABEL_KEYS = {
  [RepositoryScopes.ALL]: "instance.combined.scope.all",
  [RepositoryScopes.SELECTED]: "instance.combined.scope.selected",
} as const satisfies Record<RepositoryScope, TranslationKey>;

export const SCOPE_HINT_KEYS = {
  [RepositoryScopes.ALL]: "instance.combined.scopeHint.all",
  [RepositoryScopes.SELECTED]: "instance.combined.scopeHint.selected",
} as const satisfies Record<RepositoryScope, TranslationKey>;

export const POLICY_COPY: ValueSaveCopy = {
  invalid: { key: "instance.combined.problem.route" },
  passphraseLocked: { key: "pulls.briefError.settings-passphrase-locked" },
};
