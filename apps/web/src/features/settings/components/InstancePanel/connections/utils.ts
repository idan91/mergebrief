import { ApiErrorCodes } from "contract";
import type { TFunction } from "i18next";
import {
  ConfigValueTypes,
  ConnectionLimits,
  ConnectionStates,
  InstanceConfigKeys,
  type ConnectionType,
  type InstanceConfigKey,
} from "types";

import { ApiError, isSignInRequired } from "@web/data/apiFetch";
import { formatDate } from "@web/i18n/locale";
import { UnknownValues } from "@web/utils/open-enum/types";
import type {
  ConnectionEntry,
  ConnectionsReadout,
  InstanceConfigEntry,
} from "../../../types";
import { formatSignInAge } from "../setting-save/utils";
import {
  ACTION_COPY,
  HOST_BADGES,
  KEY_LINES,
  KEY_UNAVAILABLE,
  MODEL_PROVIDERS,
  MS_PER_DAY,
  NOT_OPERATOR,
  PASSPHRASE_LOCKED,
  REFUSED_STATUSES,
  REMOVE_UNCONFIRMED,
  SAVE_UNCONFIRMED,
  SECRET_INVALID,
  SIGNED_OUT,
  STATUS_BADGES,
} from "./consts";
import {
  ConnectionActions,
  ConnectionStatuses,
  ConnectionWrites,
  HostStatuses,
  type ConnectionProblem,
  type ConnectionRowView,
  type ConnectionStatus,
  type ConnectionWrite,
  type HostCredential,
  type ModelProvider,
  type ProviderReading,
  type ProviderRefusal,
  type ProviderRowContext,
  type ProviderRowView,
  type ReadingContext,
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

function isLive(row: ConnectionEntry): boolean {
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

/** A replaced or removed key still sealed: its deletion lies ahead. */
function findRetained(
  rows: readonly ConnectionEntry[],
  nowMs: number,
): ConnectionEntry | undefined {
  return rows.find((row) => {
    const deletionMs = readDeletionMs(row);
    const retained = deletionMs !== undefined && deletionMs > nowMs;
    return row.state === ConnectionStates.RETIRED && retained;
  });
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
    return t("instance.connections.detail.replacedNoFour", { date, when });
  }
  return t("instance.connections.detail.replaced", {
    lastFour: live.lastFour,
    date,
    when,
  });
}

function sayRefusal(
  t: TFunction,
  row: ConnectionEntry,
  context: ReadingContext,
): ProviderRefusal {
  const words = row.lastCheckError;
  if (row.lastCheckAt === undefined) {
    const lead = t("instance.connections.detail.refused", {
      name: context.name,
    });
    return { lead, words };
  }
  const ago = formatSignInAge(
    Date.parse(row.lastCheckAt),
    context.nowMs,
    context.locale,
  );
  const lead = t("instance.connections.refusedAgo", {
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
  return (
    row.lastCheckError ??
    t("instance.connections.detail.refused", { name: context.name })
  );
}

interface StatusLine {
  readonly status: ConnectionStatus;
  readonly detail: string;
}

/** The badge and the second line, by the first rule that holds. */
function decideStatus(
  t: TFunction,
  rows: readonly ConnectionEntry[],
  context: ReadingContext,
): StatusLine {
  const { name } = context;
  const pending = findState(rows, ConnectionStates.PENDING);
  const live = rows.find(isLive);
  const rejected = findState(rows, ConnectionStates.REJECTED);
  const retained = findRetained(rows, context.nowMs);
  const retainedDeletionMs =
    retained === undefined ? undefined : readDeletionMs(retained);

  if (pending !== undefined) {
    const detail =
      live === undefined
        ? t("instance.connections.detail.checking", { name })
        : t("instance.connections.detail.checkingNew", {
            name,
            lastFour: live.lastFour,
          });
    return { status: ConnectionStatuses.CHECKING, detail };
  }
  if (live?.state === ConnectionStates.FAILING) {
    const detail = sayRefusedDetail(t, live, context);
    return { status: ConnectionStatuses.FAILING, detail };
  }
  if (rejected !== undefined && live !== undefined) {
    const detail = t("instance.connections.detail.newKeyRefused", {
      name,
      lastFour: live.lastFour,
    });
    return { status: ConnectionStatuses.CONNECTED, detail };
  }
  if (rejected !== undefined) {
    const detail = sayRefusedDetail(t, rejected, context);
    return { status: ConnectionStatuses.KEY_REFUSED, detail };
  }
  if (live !== undefined && retainedDeletionMs !== undefined) {
    const when = formatDeletion(t, retainedDeletionMs, context);
    const detail = sayReplaced(t, live, when, context);
    return { status: ConnectionStatuses.CONNECTED, detail };
  }
  if (live !== undefined) {
    const detail = sayKeyLine(t, live, context);
    return { status: ConnectionStatuses.CONNECTED, detail };
  }
  if (findState(rows, UnknownValues.UNKNOWN) !== undefined) {
    const detail = t("instance.connections.detail.unknown");
    return { status: ConnectionStatuses.UNKNOWN, detail };
  }
  if (retainedDeletionMs !== undefined) {
    const when = formatDeletion(t, retainedDeletionMs, context);
    const detail = t("instance.connections.detail.removed", { when });
    return { status: ConnectionStatuses.NOT_CONNECTED, detail };
  }
  if (context.hostVariable !== undefined) {
    const detail = t("instance.connections.detail.readOnce", {
      variable: context.hostVariable,
      name: context.name,
    });
    return { status: ConnectionStatuses.NOT_CONNECTED, detail };
  }
  const detail = t("instance.connections.detail.purpose");
  return { status: ConnectionStatuses.NOT_CONNECTED, detail };
}

/** One model provider's row from the rows its type holds. */
export function readProvider(
  t: TFunction,
  rows: readonly ConnectionEntry[],
  context: ReadingContext,
): ProviderReading {
  const live = rows.find(isLive);
  const rejected = findState(rows, ConnectionStates.REJECTED);
  const holdsKey = rows.some((row) => row.state !== ConnectionStates.RETIRED);
  const waitsOrLive =
    live !== undefined ||
    rows.some((row) => row.state === ConnectionStates.PENDING) ||
    findState(rows, UnknownValues.UNKNOWN) !== undefined;
  const refused = live?.state === ConnectionStates.FAILING ? live : rejected;
  const { status, detail } = decideStatus(t, rows, context);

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
): ConnectionProblem {
  const unconfirmed =
    write === ConnectionWrites.REMOVE ? REMOVE_UNCONFIRMED : SAVE_UNCONFIRMED;
  if (!(error instanceof ApiError)) {
    return { notice: unconfirmed, onField: false };
  }
  if (isSignInRequired(error.code)) {
    return { notice: SIGNED_OUT, onField: false };
  }
  switch (error.code) {
    case ApiErrorCodes.CONNECTION_SECRET_INVALID: {
      return { notice: SECRET_INVALID, onField: true };
    }
    case ApiErrorCodes.SETTINGS_KEY_UNAVAILABLE: {
      return { notice: KEY_UNAVAILABLE, onField: false };
    }
    case ApiErrorCodes.OPERATOR_ONLY:
    case ApiErrorCodes.HUMAN_ONLY: {
      return { notice: NOT_OPERATOR, onField: false };
    }
    case ApiErrorCodes.SETTINGS_PASSPHRASE_LOCKED: {
      return { notice: PASSPHRASE_LOCKED, onField: false };
    }
    default: {
      return { notice: unconfirmed, onField: false };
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

/** The model provider key variables the host still sets, which a Connection replaced. */
export function listLeftoverVariables(
  entries: ReadonlyMap<InstanceConfigKey, InstanceConfigEntry>,
): readonly string[] {
  return MODEL_PROVIDERS.flatMap((provider) => {
    const variable = entries.get(provider.configKey)?.leftoverVariable;
    return variable === undefined ? [] : [variable];
  });
}

/** A model provider's row as the list draws it, from every row the read holds. */
export function buildProviderRow(
  t: TFunction,
  provider: ModelProvider,
  connections: readonly ConnectionEntry[],
  context: ProviderRowContext,
): ProviderRowView {
  const { name } = provider;
  const rows = listTypeRows(connections, provider.type);
  const reading = readProvider(t, rows, {
    name,
    nowMs: context.nowMs,
    locale: context.locale,
    viewerId: context.viewerId,
    hostVariable: readHostVariable(context.entries, provider.configKey),
  });
  const badge = STATUS_BADGES[reading.status];
  const actionCopy = ACTION_COPY[reading.action];
  const usedByGenerator = context.generatorProvider === provider.type;

  return {
    id: provider.type,
    type: provider.type,
    name,
    mark: provider.mark,
    aside: usedByGenerator
      ? t("instance.connections.generatorAside")
      : undefined,
    badge: t(badge.labelKey),
    badgeColor: badge.color,
    detail: reading.detail,
    hostVariable: reading.hostVariable,
    variableLineKey: "instance.connections.detail.readOnceCode",
    refused: REFUSED_STATUSES.has(reading.status),
    action: reading.action,
    actionLabel: t(actionCopy.labelKey),
    actionName: t(actionCopy.nameKey, { name }),
    removable: reading.removable,
    refusal: reading.refusal,
    usedByGenerator,
  };
}

/** A credential only the host sets, as the list draws it. */
export function buildHostRow(
  t: TFunction,
  credential: HostCredential,
  entries: ReadonlyMap<InstanceConfigKey, InstanceConfigEntry>,
): ConnectionRowView {
  const variable = readHostVariable(entries, credential.configKey);
  const badge =
    HOST_BADGES[
      variable === undefined ? HostStatuses.NOT_SET : HostStatuses.SET
    ];
  const detail =
    variable === undefined
      ? t(credential.purposeKey)
      : t("instance.connections.detail.readFrom", { variable });

  return {
    id: credential.id,
    name: credential.name,
    mark: credential.mark,
    aside:
      credential.asideKey === undefined ? undefined : t(credential.asideKey),
    badge: t(badge.labelKey),
    badgeColor: badge.color,
    detail,
    hostVariable: variable,
    variableLineKey: "instance.connections.detail.readFromCode",
    refused: false,
  };
}

/** A Connection type's brand name; a type with no name here reads as itself. */
export function nameProvider(type: ConnectionType): string {
  const provider = MODEL_PROVIDERS.find((item) => item.type === type);
  return provider?.name ?? type;
}
