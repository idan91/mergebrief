import { ConnectionSecretBounds } from "contract";
import type { TranslationKey } from "i18n";
import {
  ConnectionTypes,
  InstanceConfigKeys,
  SettingsPassphraseLimits,
} from "types";

import { BadgeColors } from "@web/components/Badge";
import { IconNames } from "@web/components/Icon/types";
import type { ListNotice } from "../allowed-lists/types";
import { MINUTES_PER_HOUR, MS_PER_MINUTE } from "../consts";
import { HOURS_PER_DAY } from "../setting-save/consts";
import {
  ConnectionActions,
  ConnectionStatuses,
  HostStatuses,
  type ConnectionAction,
  type ConnectionStatus,
  type HostCredential,
  type HostStatus,
  type ModelProvider,
  type StatusBadge,
} from "./types";

export const MS_PER_DAY = HOURS_PER_DAY * MINUTES_PER_HOUR * MS_PER_MINUTE;

/** The model providers, in the list's order. */
export const MODEL_PROVIDERS: readonly ModelProvider[] = [
  {
    type: ConnectionTypes.ANTHROPIC,
    configKey: InstanceConfigKeys.ANTHROPIC_KEY,
    name: "Anthropic",
    mark: IconNames.ANTHROPIC,
  },
  {
    type: ConnectionTypes.OPENROUTER,
    configKey: InstanceConfigKeys.OPENROUTER_KEY,
    name: "OpenRouter",
    mark: IconNames.OPENROUTER,
  },
  {
    type: ConnectionTypes.OPENAI,
    configKey: InstanceConfigKeys.OPENAI_KEY,
    name: "OpenAI",
    mark: IconNames.OPENAI,
  },
];

/** The credentials only the host sets, after the model providers. */
export const HOST_CREDENTIALS: readonly HostCredential[] = [
  {
    id: "notion",
    configKey: InstanceConfigKeys.NOTION_TOKEN,
    name: "Notion",
    mark: IconNames.NOTION,
    purposeKey: "instance.connections.purpose.notion",
  },
  {
    id: "jira",
    configKey: InstanceConfigKeys.JIRA_TOKEN,
    name: "Jira",
    mark: IconNames.JIRA,
    purposeKey: "instance.connections.purpose.jira",
  },
  {
    id: "github",
    configKey: InstanceConfigKeys.URL_FALLBACK_TOKEN,
    name: "GitHub",
    mark: IconNames.GITHUB_MARK,
    purposeKey: "instance.connections.purpose.github",
    asideKey: "instance.connections.aside.github",
  },
];

/** The rows a loading list draws, one per Connection it will show. */
export const LOADING_ROWS: readonly string[] = [
  ...MODEL_PROVIDERS.map((provider) => provider.type),
  ...HOST_CREDENTIALS.map((credential) => credential.id),
];

export const STATUS_BADGES: Readonly<Record<ConnectionStatus, StatusBadge>> = {
  [ConnectionStatuses.CHECKING]: {
    labelKey: "instance.connections.status.checking",
    color: BadgeColors.AMBER,
  },
  [ConnectionStatuses.FAILING]: {
    labelKey: "instance.connections.status.failing",
    color: BadgeColors.NEGATIVE,
  },
  [ConnectionStatuses.CONNECTED]: {
    labelKey: "instance.connections.status.connected",
    color: BadgeColors.POSITIVE,
  },
  [ConnectionStatuses.KEY_REFUSED]: {
    labelKey: "instance.connections.status.keyRefused",
    color: BadgeColors.NEGATIVE,
  },
  [ConnectionStatuses.NOT_CONNECTED]: {
    labelKey: "instance.connections.status.notConnected",
    color: BadgeColors.NEUTRAL,
  },
  [ConnectionStatuses.UNKNOWN]: {
    labelKey: "instance.connections.status.unknown",
    color: BadgeColors.NEUTRAL,
  },
};

export const HOST_BADGES: Readonly<Record<HostStatus, StatusBadge>> = {
  [HostStatuses.SET]: {
    labelKey: "instance.connections.status.onHost",
    color: BadgeColors.NEUTRAL,
  },
  [HostStatuses.NOT_SET]: {
    labelKey: "instance.connections.status.notSet",
    color: BadgeColors.NEUTRAL,
  },
};

/** The statuses whose second line is the provider's refusal, in the negative ink. */
export const REFUSED_STATUSES: ReadonlySet<ConnectionStatus> = new Set([
  ConnectionStatuses.FAILING,
  ConnectionStatuses.KEY_REFUSED,
]);

export const SIGNED_OUT: ListNotice = {
  key: "instance.connections.problem.signedOut",
};
export const NOT_OPERATOR: ListNotice = {
  key: "instance.connections.problem.notOperator",
};
export const KEY_UNAVAILABLE: ListNotice = {
  key: "instance.connections.problem.keyUnavailable",
};
export const SAVE_UNCONFIRMED: ListNotice = {
  key: "instance.connections.problem.saveUnconfirmed",
};
export const REMOVE_UNCONFIRMED: ListNotice = {
  key: "instance.connections.problem.removeUnconfirmed",
};
export const SECRET_INVALID: ListNotice = {
  key: "instance.connections.problem.secretInvalid",
  values: {
    min: ConnectionSecretBounds.MIN_LENGTH,
    max: ConnectionSecretBounds.MAX_LENGTH,
  },
};
export const PASSPHRASE_LOCKED: ListNotice = {
  key: "instance.connections.problem.passphraseLocked",
  values: { minutes: SettingsPassphraseLimits.LOCK_MINUTES },
};

/** The key in use, said by whether it has a last four, who set it and whether it was checked. */
export const KEY_LINES = {
  withFour: {
    byYou: {
      checked: "instance.connections.detail.keyLine.withFour.byYou.checked",
      unchecked: "instance.connections.detail.keyLine.withFour.byYou.unchecked",
    },
    byOther: {
      checked: "instance.connections.detail.keyLine.withFour.byOther.checked",
      unchecked:
        "instance.connections.detail.keyLine.withFour.byOther.unchecked",
    },
  },
  noFour: {
    byYou: {
      checked: "instance.connections.detail.keyLine.noFour.byYou.checked",
      unchecked: "instance.connections.detail.keyLine.noFour.byYou.unchecked",
    },
    byOther: {
      checked: "instance.connections.detail.keyLine.noFour.byOther.checked",
      unchecked: "instance.connections.detail.keyLine.noFour.byOther.unchecked",
    },
  },
} as const satisfies Readonly<
  Record<string, Record<string, Record<string, TranslationKey>>>
>;

/** Each action's visible label, and its accessible name that names the provider. */
export const ACTION_COPY: Readonly<
  Record<
    ConnectionAction,
    { readonly labelKey: TranslationKey; readonly nameKey: TranslationKey }
  >
> = {
  [ConnectionActions.CONNECT]: {
    labelKey: "instance.connections.action.connect",
    nameKey: "instance.connections.action.connectNamed",
  },
  [ConnectionActions.REPLACE]: {
    labelKey: "instance.connections.action.replace",
    nameKey: "instance.connections.action.replaceNamed",
  },
};
