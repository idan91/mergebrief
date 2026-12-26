import {
  ExplanationModes,
  type ExplanationMode,
  type ExplanationPolicy,
} from "brief-core/explanation-policy";
import type { TranslationKey } from "i18n";
import { Providers } from "types/generator-config";

import type { ValueSaveCopy } from "../value-save/types";
import { RepositoryScopes, type RepositoryScope } from "./types";

export const PROVIDER_OPTIONS = Object.values(Providers).map((provider) => ({
  provider,
}));

/** What an instance does before an Operator saves this setting. */
export const UNSET_POLICY: ExplanationPolicy = {
  mode: ExplanationModes.OFF,
  allRepositories: true,
  repositories: [],
};

export const MODE_ORDER: readonly ExplanationMode[] = [
  ExplanationModes.OFF,
  ExplanationModes.ON_DEMAND,
  ExplanationModes.AUTOMATIC,
];

export const MODE_LABEL_KEYS = {
  [ExplanationModes.OFF]: "instance.explanation.mode.off",
  [ExplanationModes.ON_DEMAND]: "instance.explanation.mode.onDemand",
  [ExplanationModes.AUTOMATIC]: "instance.explanation.mode.automatic",
} as const satisfies Record<ExplanationMode, TranslationKey>;

export const MODE_HINT_KEYS = {
  [ExplanationModes.OFF]: "instance.explanation.modeHint.off",
  [ExplanationModes.ON_DEMAND]: "instance.explanation.modeHint.onDemand",
  [ExplanationModes.AUTOMATIC]: "instance.explanation.modeHint.automatic",
} as const satisfies Record<ExplanationMode, TranslationKey>;

export const SCOPE_ORDER: readonly RepositoryScope[] = [
  RepositoryScopes.ALL,
  RepositoryScopes.SELECTED,
];

export const SCOPE_LABEL_KEYS = {
  [RepositoryScopes.ALL]: "instance.explanation.scope.all",
  [RepositoryScopes.SELECTED]: "instance.explanation.scope.selected",
} as const satisfies Record<RepositoryScope, TranslationKey>;

export const SCOPE_HINT_KEYS = {
  [RepositoryScopes.ALL]: "instance.explanation.scopeHint.all",
  [RepositoryScopes.SELECTED]: "instance.explanation.scopeHint.selected",
} as const satisfies Record<RepositoryScope, TranslationKey>;

export const POLICY_COPY: ValueSaveCopy = {
  invalid: { key: "instance.explanation.problem.route" },
  passphraseLocked: { key: "pulls.briefError.settings-passphrase-locked" },
};
