import type { TrackerForm } from "contract";
import type { TFunction } from "i18next";
import { TicketTrackers, type TicketTracker } from "types";

import { BadgeColors } from "@web/components/Badge";
import {
  ConnectionActions,
  type ConnectionRowView,
  type ServiceRowView,
} from "../../connections/types";
import { KIND_CONNECTIONS } from "../../TrackerList/consts";
import { TrackerLayouts, type TrackerLayout } from "./types";

/** A summary names this many boards or projects before it counts the rest. */
const LISTED_AT_MOST = 3;
const LIST_JOINER = ", ";

export interface TrackerLayoutInput {
  readonly kind: TicketTracker;
  /** The service's Connection, as the list read it; absent while unread or for a kind that reads through none. */
  readonly connection: Pick<ServiceRowView, "action" | "refused"> | undefined;
  /** The trackers list has been read. */
  readonly read: boolean;
  /** How many trackers of the kind are stored. */
  readonly count: number;
}

/** The layout a tracker service's row takes, from its Connection and its stored trackers. */
export function pickTrackerLayout({
  kind,
  connection,
  read,
  count,
}: TrackerLayoutInput): TrackerLayout {
  if (KIND_CONNECTIONS[kind] === undefined) {
    if (!read) {
      return TrackerLayouts.UNREAD;
    }
    return count === 0 ? TrackerLayouts.SET_UP : TrackerLayouts.MANAGE;
  }
  if (connection === undefined) {
    return TrackerLayouts.OPEN;
  }
  if (connection.action === ConnectionActions.CONNECT) {
    return TrackerLayouts.CONNECT;
  }
  return connection.refused ? TrackerLayouts.OPEN : TrackerLayouts.MANAGE;
}

/** A bounded list: up to three names, then how many more. */
export function listBounded(t: TFunction, names: readonly string[]): string {
  if (names.length <= LISTED_AT_MOST) {
    return names.join(LIST_JOINER);
  }
  const shown = names.slice(0, LISTED_AT_MOST).join(LIST_JOINER);
  return t("instance.trackers.listMore", {
    list: shown,
    count: names.length - LISTED_AT_MOST,
  });
}

/** What a set-up service reads, said in one line: its boards, its projects, or its issues' repository. */
export function sayTrackerSummary(
  t: TFunction,
  kind: TicketTracker,
  trackers: readonly TrackerForm[],
): string {
  if (kind === TicketTrackers.NOTION) {
    const boards = trackers.flatMap((tracker) =>
      tracker.kind === TicketTrackers.NOTION ? [tracker.keyPrefix] : [],
    );
    const [only] = boards;
    if (only === undefined) {
      return t("instance.trackers.service.notion.none");
    }
    if (boards.length === 1) {
      return t("instance.trackers.service.notion.one", { board: only });
    }
    return t("instance.trackers.service.notion.many", {
      count: boards.length,
      boards: listBounded(t, boards),
    });
  }
  if (kind === TicketTrackers.JIRA) {
    const keys = trackers.flatMap((tracker) =>
      tracker.kind === TicketTrackers.JIRA ? tracker.projectKeys : [],
    );
    const [first] = keys;
    if (first === undefined) {
      return t("instance.trackers.service.jira.none");
    }
    if (keys.length === 1) {
      return t("instance.trackers.service.jira.project", { project: first });
    }
    return t("instance.trackers.service.jira.many", {
      count: keys.length,
      projects: listBounded(t, keys),
    });
  }
  const github = trackers.find(
    (tracker) => tracker.kind === TicketTrackers.GITHUB,
  );
  const repo =
    github?.kind === TicketTrackers.GITHUB ? github.issuesRepo : undefined;
  return repo === undefined
    ? t("instance.trackers.service.github.ownRepository")
    : t("instance.trackers.service.github.repo", { repo });
}

/** What a disconnected service's second line says: the refusal or host variable it already names, else that saved trackers wait, else the prompt to connect. */
function sayConnectDetail(
  t: TFunction,
  kind: TicketTracker,
  row: ConnectionRowView,
  count: number,
): string {
  if (row.refused || row.hostVariable !== undefined) {
    return row.detail;
  }
  if (kind === TicketTrackers.JIRA) {
    return count === 0
      ? t("instance.trackers.service.jira.connect")
      : t("instance.trackers.service.jira.inactive");
  }
  return count === 0
    ? t("instance.trackers.service.notion.connect")
    : t("instance.trackers.service.notion.inactive", { count });
}

export interface TrackerRowInput {
  readonly layout: TrackerLayout;
  readonly kind: TicketTracker;
  /** The row as the Connection reads it, or as a service with none says it. */
  readonly row: ConnectionRowView;
  /** The stored trackers of the kind; absent while the list is unread. */
  readonly trackers: readonly TrackerForm[] | undefined;
  /** What the service is for, said while its trackers are unread. */
  readonly purpose: string;
}

/** The header row a tracker service draws in its layout. */
export function sayTrackerServiceRow(
  t: TFunction,
  { layout, kind, row, trackers, purpose }: TrackerRowInput,
): ConnectionRowView {
  const count = trackers?.length ?? 0;
  const appAccess = t("instance.trackers.service.github.appAccess");
  if (layout === TrackerLayouts.UNREAD) {
    return { ...row, badge: undefined, detail: appAccess };
  }
  if (layout === TrackerLayouts.SET_UP) {
    return {
      ...row,
      badge: t("instance.trackers.service.github.off"),
      badgeColor: BadgeColors.NEUTRAL,
      detail: appAccess,
    };
  }
  if (layout === TrackerLayouts.CONNECT) {
    return { ...row, detail: sayConnectDetail(t, kind, row, count) };
  }
  if (layout === TrackerLayouts.OPEN) {
    return row;
  }
  const detail =
    trackers === undefined ? purpose : sayTrackerSummary(t, kind, trackers);
  if (KIND_CONNECTIONS[kind] === undefined) {
    return {
      ...row,
      badge: t("instance.trackers.service.github.on"),
      badgeColor: BadgeColors.POSITIVE,
      detail,
    };
  }
  // The key line moves into the region's token line.
  return { ...row, detail, hostVariable: undefined, refused: false };
}
