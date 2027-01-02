import { ConnectionSecretBounds } from "contract";
import type { TranslationKey } from "i18n";
import { SettingsPassphraseLimits } from "types";

import { BadgeColors } from "@web/components/Badge";
import { GITHUB_SERVICE, MODEL_PROVIDERS } from "../../../consts";
import { SecretKinds, type SecretKind } from "../../../types";
import type { ListNotice } from "../allowed-lists/types";
import { MINUTES_PER_HOUR, MS_PER_MINUTE } from "../consts";
import { HOURS_PER_DAY } from "../setting-save/consts";
import { TRACKER_KINDS } from "../TrackerList/consts";
import {
  ConnectionActions,
  ConnectionStatuses,
  type ConnectionAction,
  type ConnectionStatus,
  type SecretCopy,
  type StatusBadge,
} from "./types";

export const MS_PER_DAY = HOURS_PER_DAY * MINUTES_PER_HOUR * MS_PER_MINUTE;

/** The rows each group draws while the list is read, one per service it will show. */
export const PROVIDER_SHAPES: readonly string[] = MODEL_PROVIDERS.map(
  (service) => service.type,
);
export const TRACKER_SHAPES: readonly string[] = TRACKER_KINDS.map(
  (copy) => copy.kind,
);
export const GITHUB_SHAPES: readonly string[] = [GITHUB_SERVICE.type];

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
const SECRET_BOUNDS = {
  min: ConnectionSecretBounds.MIN_LENGTH,
  max: ConnectionSecretBounds.MAX_LENGTH,
};
export const SITE_INVALID: ListNotice = {
  key: "pulls.briefError.connection-site-invalid",
};
export const EMAIL_INVALID: ListNotice = {
  key: "pulls.briefError.connection-email-invalid",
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

/** Each action's visible label; its accessible name, which names the service, is in `SECRET_COPY` for Replace. */
export const ACTION_LABELS: Readonly<Record<ConnectionAction, TranslationKey>> =
  {
    [ConnectionActions.CONNECT]: "instance.connections.action.connect",
    [ConnectionActions.REPLACE]: "instance.connections.action.replace",
  };

/** A tracker's token, said as a token. */
const TOKEN_COPY: SecretCopy = {
  statusRefused: "instance.connections.token.status.refused",
  checking: "instance.connections.token.detail.checking",
  checkingNew: "instance.connections.token.detail.checkingNew",
  checkingNewNoFour: "instance.connections.token.detail.checkingNewNoFour",
  refused: "instance.connections.token.detail.refused",
  newRefused: "instance.connections.token.detail.newRefused",
  newRefusedNoFour: "instance.connections.token.detail.newRefusedNoFour",
  replaced: "instance.connections.token.detail.replaced",
  replacedNoFour: "instance.connections.token.detail.replacedNoFour",
  removed: "instance.connections.token.detail.removed",
  readOnce: "instance.connections.token.detail.readOnce",
  readOnceCode: "instance.connections.token.detail.readOnceCode",
  refusedAgo: "instance.connections.token.refusedAgo",
  replaceNamed: "instance.connections.token.replaceNamed",
  label: "instance.connections.token.form.label",
  newLabel: "instance.connections.token.form.newLabel",
  placeholder: "instance.connections.token.form.placeholder",
  adviceConnect: "instance.connections.token.form.adviceConnect",
  adviceReplace: "instance.connections.token.form.adviceReplace",
  confirmRemove: "instance.connections.token.form.confirmRemove",
  summaryReplace: "instance.connections.token.summary.replace",
  summaryRemove: "instance.connections.token.summary.remove",
  outcomeSaved: "instance.connections.token.outcome.saved",
  outcomeRemoved: "instance.connections.token.outcome.removed",
  outcomeAlreadyRemoved: "instance.connections.token.outcome.alreadyRemoved",
  outcomeConnected: "instance.connections.token.outcome.connected",
  outcomeRefused: "instance.connections.token.outcome.refused",
  secretInvalid: {
    key: "instance.connections.token.problem.secretInvalid",
    values: SECRET_BOUNDS,
  },
  saveUnconfirmed: {
    key: "instance.connections.token.problem.saveUnconfirmed",
  },
  saveUnread: { key: "instance.connections.token.problem.saveUnread" },
  removeUnconfirmed: {
    key: "instance.connections.token.problem.removeUnconfirmed",
  },
};

/** Each sentence that names the secret, as a model provider's key or a token: a tracker's, or GitHub's, whose advice is its own. */
export const SECRET_COPY: Readonly<Record<SecretKind, SecretCopy>> = {
  [SecretKinds.KEY]: {
    statusRefused: "instance.connections.status.keyRefused",
    checking: "instance.connections.detail.checking",
    checkingNew: "instance.connections.detail.checkingNew",
    checkingNewNoFour: "instance.connections.detail.checkingNewNoFour",
    refused: "instance.connections.detail.refused",
    newRefused: "instance.connections.detail.newKeyRefused",
    newRefusedNoFour: "instance.connections.detail.newKeyRefusedNoFour",
    replaced: "instance.connections.detail.replaced",
    replacedNoFour: "instance.connections.detail.replacedNoFour",
    removed: "instance.connections.detail.removed",
    readOnce: "instance.connections.detail.readOnce",
    readOnceCode: "instance.connections.detail.readOnceCode",
    refusedAgo: "instance.connections.refusedAgo",
    replaceNamed: "instance.connections.action.replaceNamed",
    label: "instance.connections.form.keyLabel",
    newLabel: "instance.connections.form.newKeyLabel",
    placeholder: "instance.connections.form.placeholder",
    adviceConnect: "instance.connections.form.adviceConnect",
    adviceReplace: "instance.connections.form.adviceReplace",
    confirmRemove: "instance.connections.form.confirmRemove",
    summaryReplace: "instance.connections.summary.replace",
    summaryRemove: "instance.connections.summary.remove",
    outcomeSaved: "instance.connections.outcome.saved",
    outcomeRemoved: "instance.connections.outcome.removed",
    outcomeAlreadyRemoved: "instance.connections.outcome.alreadyRemoved",
    outcomeConnected: "instance.connections.outcome.connected",
    outcomeRefused: "instance.connections.outcome.refused",
    secretInvalid: {
      key: "instance.connections.problem.secretInvalid",
      values: SECRET_BOUNDS,
    },
    saveUnconfirmed: { key: "instance.connections.problem.saveUnconfirmed" },
    saveUnread: { key: "instance.connections.problem.saveUnread" },
    removeUnconfirmed: {
      key: "instance.connections.problem.removeUnconfirmed",
    },
  },
  [SecretKinds.TOKEN]: TOKEN_COPY,
  [SecretKinds.GITHUB_TOKEN]: {
    ...TOKEN_COPY,
    adviceConnect: "instance.connections.github.form.adviceConnect",
    adviceReplace: "instance.connections.github.form.adviceReplace",
  },
};
