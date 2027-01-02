import { ApiErrorCodes, readJiraSiteLabel } from "contract";
import type { TFunction } from "i18next";
import {
  ConfigValueTypes,
  ConnectionLimits,
  ConnectionStates,
  ConnectionTypes,
  InstanceConfigKeys,
  JiraSiteRules,
  type ConnectionType,
  type InstanceConfigKey,
} from "types";

import { BadgeColors } from "@web/components/Badge";
import { ApiError, isSignInRequired } from "@web/data/apiFetch";
import { formatDate } from "@web/i18n/locale";
import { UnknownValues } from "@web/utils/open-enum/types";
import {
  SecretKinds,
  type ConnectionEntry,
  type ConnectionService,
  type ConnectionsReadout,
  type InstanceConfigEntry,
} from "../../../types";
import { formatSignInAge } from "../setting-save/utils";
import type { TrackerKindCopy } from "../TrackerList/types";
import {
  ACTION_LABELS,
  EMAIL_INVALID,
  KEY_LINES,
  KEY_UNAVAILABLE,
  MS_PER_DAY,
  NOT_OPERATOR,
  PASSPHRASE_LOCKED,
  REFUSED_STATUSES,
  SECRET_COPY,
  SIGNED_OUT,
  SITE_INVALID,
  STATUS_BADGES,
} from "./consts";
import {
  ConnectionActions,
  ConnectionFields,
  ConnectionStatuses,
  ConnectionWrites,
  type ConnectionProblem,
  type ConnectionRowView,
  type ConnectionStatus,
  type ConnectionWrite,
  type ReadingContext,
  type SecretCopy,
  type ServiceBadge,
  type ServiceReading,
  type ServiceRefusal,
  type ServiceRowContext,
  type ServiceRowView,
  type SettledCheck,
} from "./types";

const SET_DATE: Intl.DateTimeFormatOptions = { dateStyle: "medium" };
const CLOCK_TIME: Intl.DateTimeFormatOptions = {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
};

/** The rows one type holds, in the read's order. */
export function listTypeRows(
  connections: readonly ConnectionEntry[],
  type: ConnectionType,
): readonly ConnectionEntry[] {
  return connections.filter((row) => row.type === type);
}

/** A key in use: one that passed its check, or one the provider has since refused. */
export function isLive(row: ConnectionEntry): boolean {
  return (
    row.state === ConnectionStates.ACTIVE ||
    row.state === ConnectionStates.FAILING
  );
}

function findState(
  rows: readonly ConnectionEntry[],
  state: ConnectionEntry["state"],
): ConnectionEntry | undefined {
  return rows.find((row) => row.state === state);
}

function readDeletionMs(row: ConnectionEntry): number | undefined {
  if (row.retiredAt === undefined) {
    return undefined;
  }
  return Date.parse(row.retiredAt) + ConnectionLimits.RETIRED_RETENTION_MS;
}

/** When the latest replaced or removed key still sealed is deleted; absent when none is retained. */
function findLatestDeletionMs(
  rows: readonly ConnectionEntry[],
  nowMs: number,
): number | undefined {
  const deletions = rows.flatMap((row) => {
    const deletionMs = readDeletionMs(row);
    const retained = deletionMs !== undefined && deletionMs > nowMs;
    return row.state === ConnectionStates.RETIRED && retained
      ? [deletionMs]
      : [];
  });
  return deletions.length === 0 ? undefined : Math.max(...deletions);
}

function startOfDayMs(ms: number): number {
  const date = new Date(ms);
  const midnight = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  );
  return midnight.getTime();
}

/** `tomorrow at 09:00`: the day in words, then the clock time, in the viewer's zone. */
function formatDeletion(
  t: TFunction,
  deletionMs: number,
  context: ReadingContext,
): string {
  const days = Math.round(
    (startOfDayMs(deletionMs) - startOfDayMs(context.nowMs)) / MS_PER_DAY,
  );
  const relative = new Intl.RelativeTimeFormat(context.locale, {
    numeric: "auto",
  });
  return t("instance.connections.detail.deletionTime", {
    day: relative.format(days, "day"),
    time: formatDate(new Date(deletionMs), context.locale, CLOCK_TIME),
  });
}

function sayKeyLine(
  t: TFunction,
  live: ConnectionEntry,
  context: ReadingContext,
): string {
  const setByViewer =
    live.setBy !== undefined && live.setBy === context.viewerId;
  const withFour = live.lastFour === "" ? KEY_LINES.noFour : KEY_LINES.withFour;
  const bySetter = setByViewer ? withFour.byYou : withFour.byOther;
  const values = {
    lastFour: live.lastFour,
    date: formatDate(live.setAt, context.locale, SET_DATE),
  };
  if (live.lastCheckAt === undefined) {
    return t(bySetter.unchecked, values);
  }
  const checked = formatSignInAge(
    Date.parse(live.lastCheckAt),
    context.nowMs,
    context.locale,
  );
  return t(bySetter.checked, { ...values, checked });
}

function sayReplaced(
  t: TFunction,
  live: ConnectionEntry,
  when: string,
  context: ReadingContext,
): string {
  const date = formatDate(live.setAt, context.locale, SET_DATE);
  if (live.lastFour === "") {
    return t(context.copy.replacedNoFour, { date, when });
  }
  return t(context.copy.replaced, {
    lastFour: live.lastFour,
    date,
    when,
  });
}

function sayCheckingNew(
  t: TFunction,
  live: ConnectionEntry,
  { name, copy }: ReadingContext,
): string {
  const { lastFour } = live;
  return lastFour === ""
    ? t(copy.checkingNewNoFour, { name })
    : t(copy.checkingNew, { name, lastFour });
}

function sayNewRefused(
  t: TFunction,
  live: ConnectionEntry,
  { name, copy }: ReadingContext,
): string {
  const { lastFour } = live;
  return lastFour === ""
    ? t(copy.newRefusedNoFour, { name })
    : t(copy.newRefused, { name, lastFour });
}

function sayRefusal(
  t: TFunction,
  row: ConnectionEntry,
  context: ReadingContext,
): ServiceRefusal {
  const words = row.lastCheckError;
  if (row.lastCheckAt === undefined) {
    const lead = t(context.copy.refused, { name: context.name });
    return { lead, words };
  }
  const ago = formatSignInAge(
    Date.parse(row.lastCheckAt),
    context.nowMs,
    context.locale,
  );
  const lead = t(context.copy.refusedAgo, {
    name: context.name,
    ago,
  });
  return { lead, words };
}

/** The provider's words, or a plain refusal when it said none. */
function sayRefusedDetail(
  t: TFunction,
  row: ConnectionEntry,
  context: ReadingContext,
): string {
  return row.lastCheckError ?? t(context.copy.refused, { name: context.name });
}

/** Where a type's Connection stands, by the first rule that holds. */
export function readConnectionStatus(
  rows: readonly ConnectionEntry[],
): ConnectionStatus {
  const live = rows.find(isLive);
  if (findState(rows, ConnectionStates.PENDING) !== undefined) {
    return ConnectionStatuses.CHECKING;
  }
  if (live?.state === ConnectionStates.FAILING) {
    return ConnectionStatuses.FAILING;
  }
  if (live !== undefined) {
    return ConnectionStatuses.CONNECTED;
  }
  if (findState(rows, ConnectionStates.REJECTED) !== undefined) {
    return ConnectionStatuses.KEY_REFUSED;
  }
  if (findState(rows, UnknownValues.UNKNOWN) !== undefined) {
    return ConnectionStatuses.UNKNOWN;
  }
  return ConnectionStatuses.NOT_CONNECTED;
}

/** The second line of a type with a key in use: the newer key refused, the older key's deletion, or the key itself. */
function sayConnectedDetail(
  t: TFunction,
  rows: readonly ConnectionEntry[],
  live: ConnectionEntry,
  context: ReadingContext,
): string {
  if (findState(rows, ConnectionStates.REJECTED) !== undefined) {
    return sayNewRefused(t, live, context);
  }
  const retainedDeletionMs = findLatestDeletionMs(rows, context.nowMs);
  if (retainedDeletionMs !== undefined) {
    const when = formatDeletion(t, retainedDeletionMs, context);
    return sayReplaced(t, live, when, context);
  }
  return sayKeyLine(t, live, context);
}

/** The second line of a type with no key: the removed key's deletion, the variable read once, or what the Connection is for. */
function sayNotConnectedDetail(
  t: TFunction,
  rows: readonly ConnectionEntry[],
  context: ReadingContext,
): string {
  const retainedDeletionMs = findLatestDeletionMs(rows, context.nowMs);
  if (retainedDeletionMs !== undefined) {
    const when = formatDeletion(t, retainedDeletionMs, context);
    return t(context.copy.removed, { when });
  }
  if (context.hostVariable !== undefined) {
    return t(context.copy.readOnce, {
      variable: context.hostVariable,
      name: context.name,
    });
  }
  return t(context.purposeKey);
}

/** The second line under a status's badge. */
function sayStatusDetail(
  t: TFunction,
  rows: readonly ConnectionEntry[],
  status: ConnectionStatus,
  context: ReadingContext,
): string {
  const { name, copy } = context;
  const live = rows.find(isLive);
  const rejected = findState(rows, ConnectionStates.REJECTED);
  if (status === ConnectionStatuses.CHECKING) {
    return live === undefined
      ? t(copy.checking, { name })
      : sayCheckingNew(t, live, context);
  }
  if (status === ConnectionStatuses.FAILING && live !== undefined) {
    return sayRefusedDetail(t, live, context);
  }
  if (status === ConnectionStatuses.CONNECTED && live !== undefined) {
    return sayConnectedDetail(t, rows, live, context);
  }
  if (status === ConnectionStatuses.KEY_REFUSED && rejected !== undefined) {
    return sayRefusedDetail(t, rejected, context);
  }
  if (status === ConnectionStatuses.UNKNOWN) {
    return t("instance.connections.detail.unknown");
  }
  return sayNotConnectedDetail(t, rows, context);
}

/** A type's badge as its Connection's row says it; a refused secret is named as a key or a token. */
export function readServiceBadge(
  t: TFunction,
  service: ConnectionService,
  connections: readonly ConnectionEntry[],
): ServiceBadge {
  const status = readConnectionStatus(listTypeRows(connections, service.type));
  const badge = STATUS_BADGES[status];
  const labelKey =
    status === ConnectionStatuses.KEY_REFUSED
      ? SECRET_COPY[service.secretKind].statusRefused
      : badge.labelKey;
  return { label: t(labelKey), color: badge.color };
}

/**
 * A tracker service's row with no Connection read behind it: GitHub Issues,
 * which reads through the App's own installation, or a service whose
 * Connection could not be read, which says what it is for and no status.
 */
export function buildTrackerServiceRow(
  t: TFunction,
  kind: Pick<TrackerKindCopy, "kind" | "name" | "mark">,
  service: ConnectionService | undefined,
): ConnectionRowView {
  return {
    id: kind.kind,
    name: kind.name,
    mark: kind.mark,
    aside: undefined,
    badge: undefined,
    badgeColor: BadgeColors.NEUTRAL,
    detail: t(
      service === undefined
        ? "instance.trackers.service.github.appAccess"
        : service.purposeKey,
    ),
    hostVariable: undefined,
    variableLineKey: SECRET_COPY[SecretKinds.TOKEN].readOnceCode,
    refused: false,
  };
}

/** One service's row from the rows its type holds. */
export function readService(
  t: TFunction,
  rows: readonly ConnectionEntry[],
  context: ReadingContext,
): ServiceReading {
  const live = rows.find(isLive);
  const rejected = findState(rows, ConnectionStates.REJECTED);
  const holdsKey = rows.some((row) => row.state !== ConnectionStates.RETIRED);
  const waitsOrLive =
    live !== undefined ||
    rows.some((row) => row.state === ConnectionStates.PENDING) ||
    findState(rows, UnknownValues.UNKNOWN) !== undefined;
  const refused = live?.state === ConnectionStates.FAILING ? live : rejected;
  const status = readConnectionStatus(rows);
  const detail = sayStatusDetail(t, rows, status, context);

  return {
    status,
    detail,
    action: waitsOrLive ? ConnectionActions.REPLACE : ConnectionActions.CONNECT,
    removable: holdsKey,
    refusal:
      refused === undefined ? undefined : sayRefusal(t, refused, context),
    hostVariable: rows.length === 0 ? context.hostVariable : undefined,
  };
}

/** The checks that ended between two reads: a waiting key now in use, or refused. */
export function listSettledChecks(
  previous: ConnectionsReadout | undefined,
  next: ConnectionsReadout,
): readonly SettledCheck[] {
  const waiting =
    previous?.connections.filter(
      (row) => row.state === ConnectionStates.PENDING,
    ) ?? [];
  return waiting.flatMap((row): SettledCheck[] => {
    const settled = next.connections.find((item) => item.id === row.id);
    if (row.type === UnknownValues.UNKNOWN || settled === undefined) {
      return [];
    }
    if (settled.state === ConnectionStates.ACTIVE) {
      return [{ type: row.type, passed: true }];
    }
    const refused =
      settled.state === ConnectionStates.REJECTED ||
      settled.state === ConnectionStates.FAILING;
    return refused ? [{ type: row.type, passed: false }] : [];
  });
}

/** Why a save or a removal did not land, in the page's words; never the error's own message. */
export function explainConnectionFailure(
  error: unknown,
  write: ConnectionWrite,
  copy: SecretCopy,
): ConnectionProblem {
  const unconfirmed =
    write === ConnectionWrites.REMOVE
      ? copy.removeUnconfirmed
      : copy.saveUnconfirmed;
  if (!(error instanceof ApiError)) {
    return { notice: unconfirmed, field: undefined };
  }
  if (isSignInRequired(error.code)) {
    return { notice: SIGNED_OUT, field: undefined };
  }
  switch (error.code) {
    case ApiErrorCodes.CONNECTION_SECRET_INVALID: {
      return { notice: copy.secretInvalid, field: ConnectionFields.SECRET };
    }
    case ApiErrorCodes.CONNECTION_SITE_INVALID: {
      return { notice: SITE_INVALID, field: ConnectionFields.SITE };
    }
    case ApiErrorCodes.CONNECTION_EMAIL_INVALID: {
      return { notice: EMAIL_INVALID, field: ConnectionFields.EMAIL };
    }
    case ApiErrorCodes.SETTINGS_KEY_UNAVAILABLE: {
      return { notice: KEY_UNAVAILABLE, field: undefined };
    }
    case ApiErrorCodes.OPERATOR_ONLY:
    case ApiErrorCodes.HUMAN_ONLY: {
      return { notice: NOT_OPERATOR, field: undefined };
    }
    case ApiErrorCodes.SETTINGS_PASSPHRASE_LOCKED: {
      return { notice: PASSPHRASE_LOCKED, field: undefined };
    }
    case ApiErrorCodes.INVALID_REQUEST: {
      const unread =
        write === ConnectionWrites.SAVE ? copy.saveUnread : unconfirmed;
      return { notice: unread, field: undefined };
    }
    default: {
      return { notice: unconfirmed, field: undefined };
    }
  }
}

/** The variable the config reads a host credential from; absent when it names none. */
export function readHostVariable(
  entries: ReadonlyMap<InstanceConfigKey, InstanceConfigEntry>,
  configKey: InstanceConfigKey,
): string | undefined {
  const value = entries.get(configKey)?.value;
  return value?.type === ConfigValueTypes.VARIABLE ? value.variable : undefined;
}

/** The provider the generator runs on, as the config names it. */
export function readGeneratorProvider(
  entries: ReadonlyMap<InstanceConfigKey, InstanceConfigEntry>,
): string | undefined {
  const value = entries.get(InstanceConfigKeys.PROVIDER)?.value;
  return value?.type === ConfigValueTypes.SCALAR
    ? String(value.scalar)
    : undefined;
}

/** The Jira site a type's rows name: the key in use first, then one waiting or refused. */
function readSite(rows: readonly ConnectionEntry[]): string | undefined {
  const named = rows.find(isLive) ?? findState(rows, ConnectionStates.PENDING);
  const row = named ?? findState(rows, ConnectionStates.REJECTED);
  if (row === undefined) {
    return undefined;
  }
  return row.site ?? readJiraSiteLabel(row.host);
}

/** The first line's aside: the generator's provider, or the Jira site a row names. */
function sayAside(
  t: TFunction,
  usedByGenerator: boolean,
  site: string | undefined,
): string | undefined {
  if (usedByGenerator) {
    return t("instance.connections.generatorAside");
  }
  return site === undefined
    ? undefined
    : `${site}.${JiraSiteRules.CLOUD_DOMAIN}`;
}

/** A service's row as the list draws it, from every row the read holds. */
export function buildServiceRow(
  t: TFunction,
  service: ConnectionService,
  connections: readonly ConnectionEntry[],
  context: ServiceRowContext,
): ServiceRowView {
  const { name } = service;
  const copy = SECRET_COPY[service.secretKind];
  const rows = listTypeRows(connections, service.type);
  const reading = readService(t, rows, {
    name,
    copy,
    purposeKey: service.purposeKey,
    nowMs: context.nowMs,
    locale: context.locale,
    viewerId: context.viewerId,
    hostVariable: readHostVariable(context.entries, service.configKey),
  });
  const badge = readServiceBadge(t, service, connections);
  // The key in use keeps the row connected; its second line is the newer key's refusal.
  const replacementRefused =
    reading.status === ConnectionStatuses.CONNECTED &&
    reading.refusal !== undefined;
  const actionNameKey =
    reading.action === ConnectionActions.REPLACE
      ? copy.replaceNamed
      : "instance.connections.action.connectNamed";
  const usedByGenerator = context.generatorProvider === service.type;
  const site =
    service.type === ConnectionTypes.JIRA ? readSite(rows) : undefined;

  return {
    id: service.type,
    type: service.type,
    copy,
    site,
    name,
    mark: service.mark,
    aside: sayAside(t, usedByGenerator, site),
    badge: badge.label,
    badgeColor: badge.color,
    detail: reading.detail,
    hostVariable: reading.hostVariable,
    variableLineKey: copy.readOnceCode,
    refused: REFUSED_STATUSES.has(reading.status) || replacementRefused,
    action: reading.action,
    actionLabel: t(ACTION_LABELS[reading.action]),
    actionName: t(actionNameKey, { name }),
    removable: reading.removable,
    refusal: reading.refusal,
    usedByGenerator,
  };
}
