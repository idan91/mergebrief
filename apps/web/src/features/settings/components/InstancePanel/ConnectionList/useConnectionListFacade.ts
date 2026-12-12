import { useQuery } from "@tanstack/react-query";
import type { SaveConnectionBody } from "contract";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ConnectionType, InstanceConfigKey } from "types";

import { useToast } from "@web/components/Toast/useToast";
import { useViewerId } from "@web/features/account";
import { useCommittedRef } from "@web/hooks/useCommittedRef";
import { renderedLocale } from "@web/i18n/locale";
import { CONNECTION_SERVICES } from "../../../consts";
import { buildConnectionsQueryOptions } from "../../../queries";
import type { ConnectionsReadout, InstanceConfigEntry } from "../../../types";
import { findConnectionService } from "../../../utils";
import { SECRET_COPY } from "../connections/consts";
import type { ServiceRowView } from "../connections/types";
import {
  useConnectionWrites,
  type ConnectionWriteOutcome,
} from "../connections/useConnectionWrites";
import {
  buildServiceRow,
  listLeftoverVariables,
  listSettledChecks,
  readGeneratorProvider,
} from "../connections/utils";
import type { SettingSaver } from "../setting-save/types";

/** A service's row with what its form needs from the list. */
export interface ServiceItem {
  readonly view: ServiceRowView;
  readonly open: boolean;
  /** The id of the form's holder, which the row's action controls. */
  readonly formId: string;
  /** This row's write is on the wire. */
  readonly sending: boolean;
}

export interface ConnectionListOptions {
  readonly entries: ReadonlyMap<InstanceConfigKey, InstanceConfigEntry>;
  readonly saver: SettingSaver;
  /** The Connections sub-tab is the one shown; the list is read and polled only then. */
  readonly shown: boolean;
}

/**
 * The Connections list: the read, its rows, the one open form, the writes
 * and the result line. A check that ends between two reads is said once.
 *
 * Focus: the row's action when its form closes, by Cancel or by a write
 * that landed.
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
  const formIdPrefix = useId();
  const toast = useToast();
  const { show: showToast } = toast;
  const writes = useConnectionWrites({ saver, announce: showToast });
  const [openType, setOpenType] = useState<ConnectionType>();
  // A save settles after the Operator may have opened another row's form.
  const committedOpenType = useCommittedRef(openType);
  const actionButtons = useRef(new Map<ConnectionType, HTMLButtonElement>());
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
  const services: readonly ServiceItem[] | undefined =
    readout === undefined
      ? undefined
      : CONNECTION_SERVICES.map((service) => {
          const view = buildServiceRow(
            t,
            service,
            readout.connections,
            rowContext,
          );
          return {
            view,
            open: openType === service.type,
            formId: `${formIdPrefix}-${service.type}`,
            sending: writes.sendingType === service.type,
          };
        });

  const failed = readout === undefined && connections.isError;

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
      actionButtons.current.delete(type);
    } else {
      actionButtons.current.set(type, button);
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
    services,
    leftoverVariables: listLeftoverVariables(entries),
    failed,
    /** Shapes stand in for the rows while the shown list is read; a hidden one draws none. */
    loading: shown && services === undefined && !failed,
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
