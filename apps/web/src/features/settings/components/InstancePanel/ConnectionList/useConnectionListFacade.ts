import { useQuery } from "@tanstack/react-query";
import type { SaveConnectionBody } from "contract";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  InstanceConfigKeys,
  type ConnectionType,
  type InstanceConfigKey,
} from "types";

import { useToast } from "@web/components/Toast/useToast";
import { useViewerId } from "@web/features/account";
import { useCommittedRef } from "@web/hooks/useCommittedRef";
import { renderedLocale } from "@web/i18n/locale";
import {
  GITHUB_SERVICE,
  MODEL_PROVIDERS,
  TRACKER_SERVICES,
} from "../../../consts";
import { buildConnectionsQueryOptions } from "../../../queries";
import type {
  ConnectionService,
  ConnectionsReadout,
  InstanceConfigEntry,
} from "../../../types";
import { findConnectionService } from "../../../utils";
import { SECRET_COPY } from "../connections/consts";
import type { ServiceRowView } from "../connections/types";
import {
  useConnectionWrites,
  type ConnectionWriteOutcome,
} from "../connections/useConnectionWrites";
import {
  buildServiceRow,
  buildTrackerServiceRow,
  listSettledChecks,
  readGeneratorProvider,
} from "../connections/utils";
import type { SettingSaver } from "../setting-save/types";
import { KIND_CONNECTIONS } from "../TrackerList/consts";
import { useTrackerEntries } from "../TrackerList/hooks/useTrackerEntries";
import { isFocusLost } from "../TrackerList/utils";
import { hasReadFailedSince } from "../utils";

/** A service's row with what its form needs from the list. */
export interface ServiceItem {
  readonly view: ServiceRowView;
  readonly open: boolean;
  /** The id of the form's holder, which the row's action controls. */
  readonly formId: string;
  /** This row's write is on the wire. */
  readonly sending: boolean;
  /** A Connection write is on the wire: no row's action moves the open form until it answers. */
  readonly writeOut: boolean;
}

export interface ConnectionListOptions {
  readonly entries: ReadonlyMap<InstanceConfigKey, InstanceConfigEntry>;
  readonly saver: SettingSaver;
  /** The Connections sub-tab is the one shown; the list is read and polled only then. */
  readonly shown: boolean;
}

/**
 * The Connections list: the read, its rows by group, the one open
 * Connection form, the writes and the result line, and the trackers each
 * tracker service's row carries. A check that ends between two reads is
 * said once. The tracker services keep their rows when the Connections
 * could not be read, so their boards stay in reach.
 *
 * Focus: the row's action when its form closes, by Cancel or by a write
 * that landed. An action that leaves the page while it holds focus hands it
 * to the action its service draws next.
 */
export function useConnectionListFacade({
  entries,
  saver,
  shown,
}: ConnectionListOptions) {
  const { t, i18n } = useTranslation();
  const locale = renderedLocale(i18n.resolvedLanguage);
  const viewerId = useViewerId();
  const connections = useQuery({
    ...buildConnectionsQueryOptions(),
    enabled: shown,
  });
  const [mountedAtMs] = useState(() => Date.now());
  const formIdPrefix = useId();
  const toast = useToast();
  const { show: showToast } = toast;
  const writes = useConnectionWrites({ saver, announce: showToast });
  const trackers = useTrackerEntries({
    siblingRepos: entries.get(InstanceConfigKeys.SIBLING_REPOS),
    saver,
    shown,
  });
  const [openType, setOpenType] = useState<ConnectionType>();
  // A save settles after the Operator may have opened another row's form.
  const committedOpenType = useCommittedRef(openType);
  const actionButtons = useRef(new Map<ConnectionType, HTMLButtonElement>());
  /** The service whose action held focus as it left the page. */
  const orphanedFocus = useRef<ConnectionType>(undefined);
  const previousRead = useRef<ConnectionsReadout>(undefined);
  const readout = connections.data;

  useEffect(() => {
    if (readout === undefined) {
      return;
    }
    const settled = listSettledChecks(previousRead.current, readout);
    previousRead.current = readout;
    for (const check of settled) {
      const service = findConnectionService(check.type);
      if (service === undefined) {
        continue;
      }
      const copy = SECRET_COPY[service.secretKind];
      const outcomeKey = check.passed
        ? copy.outcomeConnected
        : copy.outcomeRefused;
      showToast(t(outcomeKey, { name: service.name }));
    }
  }, [readout, t, showToast]);

  const rowContext = {
    nowMs: connections.dataUpdatedAt,
    locale,
    viewerId,
    generatorProvider: readGeneratorProvider(entries),
    entries,
  };

  function readItem(service: ConnectionService): ServiceItem | undefined {
    if (readout === undefined) {
      return undefined;
    }
    return {
      view: buildServiceRow(t, service, readout.connections, rowContext),
      open: openType === service.type,
      formId: `${formIdPrefix}-${service.type}`,
      sending: writes.sendingType === service.type,
      writeOut: writes.sendingType !== undefined,
    };
  }

  const failed = hasReadFailedSince(connections, mountedAtMs);
  const loading = shown && readout === undefined && !failed;
  const providers = MODEL_PROVIDERS.flatMap(
    (service) => readItem(service) ?? [],
  );
  const trackerServices = trackers.kinds.map((kind) => {
    const service = TRACKER_SERVICES.find(
      (candidate) => candidate.type === KIND_CONNECTIONS[kind.kind],
    );
    const item = service === undefined ? undefined : readItem(service);
    return {
      kind,
      /** Absent for GitHub Issues, which reads through no Connection, and while the Connections are unread. */
      item,
      row: item?.view ?? buildTrackerServiceRow(t, kind, service),
    };
  });

  function toggle(type: ConnectionType): void {
    setOpenType((current) => (current === type ? undefined : type));
  }

  /** Closes `type`'s form and hands focus to its row; a form another row opened since stays open. */
  function close(type: ConnectionType): void {
    if (committedOpenType.current !== type) {
      return;
    }
    setOpenType(undefined);
    actionButtons.current.get(type)?.focus();
  }

  function registerAction(
    type: ConnectionType,
    button: HTMLButtonElement | null,
  ): void {
    if (button === null) {
      const leaving = actionButtons.current.get(type);
      if (leaving?.ownerDocument.activeElement === leaving) {
        orphanedFocus.current = type;
      }
      actionButtons.current.delete(type);
      return;
    }
    actionButtons.current.set(type, button);
    if (orphanedFocus.current !== type) {
      return;
    }
    orphanedFocus.current = undefined;
    if (isFocusLost(button.ownerDocument.activeElement)) {
      button.focus();
    }
  }

  function save(
    view: ServiceRowView,
    body: SaveConnectionBody,
    opener: HTMLElement | undefined,
    outcome: ConnectionWriteOutcome,
  ): void {
    const target = {
      type: view.type,
      name: view.name,
      copy: view.copy,
      opener,
    };
    writes.save(target, view.action, body, outcome);
  }

  function remove(
    view: ServiceRowView,
    opener: HTMLElement | undefined,
    outcome: ConnectionWriteOutcome,
  ): void {
    const target = {
      type: view.type,
      name: view.name,
      copy: view.copy,
      opener,
    };
    writes.remove(target, outcome);
  }

  function retry(): void {
    void connections.refetch();
  }

  return {
    providers,
    trackerServices,
    github: readItem(GITHUB_SERVICE),
    trackers,
    failed,
    /** Shapes stand in for the rows while the shown list is read; a hidden one draws none. */
    loading,
    /** The tracker services wait for both reads, so a board never lands under a row already drawn. */
    trackersLoading: loading || trackers.loading,
    retrying: connections.isFetching,
    retry,
    toggle,
    close,
    registerAction,
    save,
    remove,
    busy: saver.busy,
    toast,
  };
}
