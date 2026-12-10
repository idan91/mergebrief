import type { TranslationKey } from "i18n";
import type { ConnectionType, InstanceConfigKey, ValueOf } from "types";

import type { BadgeColor } from "@web/components/Badge";
import type { IconName } from "@web/components/Icon/types";
import type { InstanceConfigEntry } from "../../../types";
import type { ListNotice } from "../allowed-lists/types";

/** Where one model provider's Connection stands, as its row's badge says it. */
export const ConnectionStatuses = {
  CHECKING: "checking",
  FAILING: "failing",
  CONNECTED: "connected",
  KEY_REFUSED: "key-refused",
  NOT_CONNECTED: "not-connected",
  /** A state this bundle predates. */
  UNKNOWN: "unknown",
} as const;
export type ConnectionStatus = ValueOf<typeof ConnectionStatuses>;

/** What a credential set on the host reads as: the row cannot tell more than whether the config names its variable. */
export const HostStatuses = {
  SET: "set",
  NOT_SET: "not-set",
} as const;
export type HostStatus = ValueOf<typeof HostStatuses>;

/** The row's action: a type with no key in use or waiting connects, any other replaces. */
export const ConnectionActions = {
  CONNECT: "connect",
  REPLACE: "replace",
} as const;
export type ConnectionAction = ValueOf<typeof ConnectionActions>;

/** The two writes a row sends. */
export const ConnectionWrites = {
  SAVE: "save",
  REMOVE: "remove",
} as const;
export type ConnectionWrite = ValueOf<typeof ConnectionWrites>;

/** A badge: its words and its colour. */
export interface StatusBadge {
  readonly labelKey: TranslationKey;
  readonly color: BadgeColor;
}

/** A model provider an Operator connects on the page. */
export interface ModelProvider {
  readonly type: ConnectionType;
  /** The config key that says where the generator reads this provider's key from the host. */
  readonly configKey: InstanceConfigKey;
  /** The brand's name, the same in every language. */
  readonly name: string;
  readonly mark: IconName;
}

/** A credential only the host sets, shown read-only. */
export interface HostCredential {
  readonly id: string;
  readonly configKey: InstanceConfigKey;
  readonly name: string;
  readonly mark: IconName;
  /** What the credential is for, said while the config names no variable. */
  readonly purposeKey: TranslationKey;
  readonly asideKey?: TranslationKey;
}

/** When a reading is made and for whom: the clock, the locale and the viewer's GitHub id. */
export interface ReadingContext {
  readonly name: string;
  readonly nowMs: number;
  readonly locale: string;
  readonly viewerId: string | undefined;
  /** The variable the config still reads the key from, for a type with no Connection. */
  readonly hostVariable: string | undefined;
}

/** What the provider said when it refused a key, for the form's lead. */
export interface ProviderRefusal {
  readonly lead: string;
  readonly words: string | undefined;
}

/** One model provider's row as the page says it. */
export interface ProviderReading {
  readonly status: ConnectionStatus;
  readonly detail: string;
  readonly action: ConnectionAction;
  /** The type holds a key in use, waiting or refused, which Remove drops. */
  readonly removable: boolean;
  /** Absent when no key of the type stands refused. */
  readonly refusal: ProviderRefusal | undefined;
  /** Set when the second line names the host variable the key is read from, which the row sets in code type. */
  readonly hostVariable: string | undefined;
}

/** A check that ended between two reads: the key now in use, or refused. */
export interface SettledCheck {
  readonly type: ConnectionType;
  readonly passed: boolean;
}

/** Why a write was refused or could not be confirmed. */
export interface ConnectionProblem {
  readonly notice: ListNotice;
  /** The refusal is the key's own, so it sits under the field. */
  readonly onField: boolean;
}

/** The sentences a second line sets around a host variable: a credential the host holds, or a provider key the worker has yet to read. */
export type VariableLineKey = Extract<
  TranslationKey,
  | "instance.connections.detail.readFromCode"
  | "instance.connections.detail.readOnceCode"
>;

/** One row of the list as it draws: mark, name, aside, badge and second line. */
export interface ConnectionRowView {
  readonly id: string;
  readonly name: string;
  readonly mark: IconName;
  readonly aside: string | undefined;
  readonly badge: string;
  readonly badgeColor: BadgeColor;
  readonly detail: string;
  /** The second line names this host variable, which the row sets in code type. */
  readonly hostVariable: string | undefined;
  /** The second line's sentence around the variable; read only when the row names one. */
  readonly variableLineKey: VariableLineKey;
  /** The second line is a refusal, in the negative ink. */
  readonly refused: boolean;
}

/** A model provider's row: the row, its action and what its form says. */
export interface ProviderRowView extends ConnectionRowView {
  readonly type: ConnectionType;
  readonly action: ConnectionAction;
  readonly actionLabel: string;
  /** The action's accessible name, which names the provider. */
  readonly actionName: string;
  readonly removable: boolean;
  readonly refusal: ProviderRefusal | undefined;
  /** The generator runs on this provider, so removing its key stops runs. */
  readonly usedByGenerator: boolean;
}

/** What a model provider's row is read against besides its own rows. */
export interface ProviderRowContext {
  readonly nowMs: number;
  readonly locale: string;
  readonly viewerId: string | undefined;
  readonly generatorProvider: string | undefined;
  readonly entries: ReadonlyMap<InstanceConfigKey, InstanceConfigEntry>;
}
