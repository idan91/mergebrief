import type { ExplanationPolicy } from "brief-core/explanation-policy";
import type {
  ListConfigValue,
  ScalarConfigValue,
  TriggerConditionsTryOutcome,
  VariableConfigValue,
  WithheldConfigValue,
} from "contract";
import type { TranslationKey } from "i18n";
import type { ComponentType } from "react";
import type {
  ConnectionState,
  ConnectionType,
  InstanceConfigKey,
  KeyLocation,
  Provider,
  TriggerConditionKind,
  ValueOf,
} from "types";

import type { IconName } from "@web/components/Icon/types";
import type { UnknownValue } from "@web/utils/open-enum/types";
import type { HeldPlainCondition } from "@web/utils/unmet-conditions/types";

/** The settings tabs the page can show; `?tab=` names one. */
export const SettingsTabIds = {
  TOKENS: "tokens",
  INSTANCE: "instance",
} as const;
export type SettingsTabId = ValueOf<typeof SettingsTabIds>;

/** The Instance tab's sub-tabs; `?section=` names one. */
export const InstanceSectionIds = {
  OVERVIEW: "overview",
  ACCESS: "access",
  GENERATION: "generation",
  CONNECTIONS: "connections",
  DATA: "data",
} as const;
export type InstanceSectionId = ValueOf<typeof InstanceSectionIds>;

/** How the Instance tab draws the trigger conditions: as rows, or as the path a push takes. `?view=` names one. */
export const TriggerViews = {
  LIST: "list",
  FLOW: "flow",
} as const;
export type TriggerView = ValueOf<typeof TriggerViews>;

/** What every settings panel is told; a hidden panel stays mounted. */
export interface SettingsPanelProps {
  /** Its tab is the one shown; a panel that polls pauses while hidden. */
  readonly active: boolean;
  /** The rail beside it names the panel, so the panel's own heading only needs to reach assistive tech. */
  readonly namedByRail: boolean;
  /** The sub-tab the address names; a panel without sub-tabs ignores it. */
  readonly section?: InstanceSectionId | undefined;
  readonly onSectionChange?: ((section: InstanceSectionId) => void) | undefined;
  /** The trigger conditions view the address names; a panel without the form ignores it. */
  readonly triggerView?: TriggerView | undefined;
  readonly onTriggerViewChange?: ((view: TriggerView) => void) | undefined;
}

/** One tab in the registry: what the rail shows and the panel it opens. */
export interface SettingsTab {
  readonly id: SettingsTabId;
  readonly labelKey: TranslationKey;
  readonly icon: IconName;
  /** Only an Operator of the Instance sees the tab. */
  readonly requiresOperator?: boolean;
  readonly Panel: ComponentType<SettingsPanelProps>;
}

/** The settings route's search: the tab, the sub-tab and the trigger conditions view the address asks for, when each names a known one. */
export interface SettingsSearch {
  readonly tab?: SettingsTabId;
  readonly section?: InstanceSectionId;
  readonly view?: TriggerView;
}

/** A value type this bundle predates: the row shows that it is not shown. */
export interface UnreadableConfigValue {
  readonly type: UnknownValue;
}

export type ConfigValue =
  | ScalarConfigValue
  | ListConfigValue
  | VariableConfigValue
  | WithheldConfigValue
  | UnreadableConfigValue;

/** One key as the Instance tab reads it; a location this bundle predates reads `unknown`. */
export interface InstanceConfigEntry {
  readonly key: InstanceConfigKey | UnknownValue;
  readonly livesIn: KeyLocation | UnknownValue;
  readonly value?: ConfigValue;
  /** The config file's dotted key still set for a key that moved to the database. */
  readonly leftover?: string;
  /** The environment variable still set for a key a Connection holds now. */
  readonly leftoverVariable?: string;
}

export interface InstanceConfigReadout {
  /** The Instance settings revision the read is at; a single-value save sends it back. */
  readonly revision: string;
  /** The generator providers this Instance runs, in picker order; one this bundle predates reads `unknown`. */
  readonly generatorProviders: readonly (Provider | UnknownValue)[];
  readonly keys: readonly InstanceConfigEntry[];
}

/** One stored model of a provider, as the Model field shows it. */
export interface ProviderModelEntry {
  readonly id: string;
  readonly displayName?: string;
  /** It sits in the provider's current line, which the list opens on. */
  readonly isLead: boolean;
}

/** One page of a provider's stored models. */
export interface ProviderModelsPage {
  /** When the stored list was last read from the provider; null while it never was. */
  readonly refreshedAt: string | null;
  /** The instance holds a list for the provider at all. */
  readonly hasList: boolean;
  readonly items: readonly ProviderModelEntry[];
  /** The next page's offset; null on the last one. */
  readonly nextOffset: number | null;
}

/** What a saved generator choice answers that the form reads: the revision now stored. */
export interface GeneratorSavedReceipt {
  readonly revision: string;
}

/** One entry leaving an `allowed` list, and the revision of the reading it was removed from. */
export interface AllowedEntryRemoval {
  readonly entryId: string;
  readonly readRevision: string;
}

/** One saved secret's row as the Connections read answers it; a type or a state this bundle predates reads `unknown`. */
export interface ConnectionEntry {
  readonly id: string;
  readonly type: ConnectionType | UnknownValue;
  readonly host: string;
  readonly state: ConnectionState | UnknownValue;
  /** Empty for a secret too short to show them. */
  readonly lastFour: string;
  /** The GitHub user id of the Operator who saved it, in decimal. */
  readonly setBy?: string;
  readonly setAt: string;
  readonly lastCheckAt?: string;
  /** The provider's own words for the last failed check. */
  readonly lastCheckError?: string;
  readonly retiredAt?: string;
  /** A Jira row's site: the one name before `.atlassian.net`. */
  readonly site?: string;
}

export interface ConnectionsReadout {
  readonly connections: readonly ConnectionEntry[];
}

/** What a Connection's secret is called on the page: a model provider's key, a tracker's token. */
export const SecretKinds = {
  KEY: "key",
  TOKEN: "token",
  /** The URL fallback token: a token, with advice of its own. */
  GITHUB_TOKEN: "github-token",
} as const;
export type SecretKind = ValueOf<typeof SecretKinds>;

/** A service an Operator connects on the Connections sub-tab: a model provider, a ticket tracker or GitHub's URL fallback token. */
export interface ConnectionService {
  readonly type: ConnectionType;
  /** The config key that says where the worker reads this service's secret from the host. */
  readonly configKey: InstanceConfigKey;
  /** The brand's name, the same in every language. */
  readonly name: string;
  readonly mark: IconName;
  readonly secretKind: SecretKind;
  /** What the service is for, said while it holds no secret. */
  readonly purposeKey: TranslationKey;
}

/** One condition of a tried draft as this bundle reads it, with the unmet items it reads. */
export interface TriedCondition {
  readonly kind: TriggerConditionKind;
  /** It sits in the `any` group, where one member met is enough. */
  readonly inAny: boolean;
  readonly met: boolean;
  readonly unmet: readonly HeldPlainCondition[];
}

/** A draft tried on a pull request's head; an outcome this bundle predates reads `unknown`. */
export interface TriedPull {
  readonly headSha: string;
  readonly outcome: TriggerConditionsTryOutcome | UnknownValue;
  readonly conditions: readonly TriedCondition[];
}

export interface ExplanationReading {
  readonly revision: string;
  readonly value: ExplanationPolicy | undefined;
}
