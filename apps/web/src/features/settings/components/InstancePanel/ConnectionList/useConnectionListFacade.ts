import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ConnectionType, InstanceConfigKey } from "types";

import { useToast } from "@web/components/Toast/useToast";
import { useViewerId } from "@web/features/account";
import { renderedLocale } from "@web/i18n/locale";
import { MODEL_PROVIDERS } from "../../../consts";
import { buildConnectionsQueryOptions } from "../../../queries";
import type { ConnectionsReadout, InstanceConfigEntry } from "../../../types";
import { nameProvider } from "../../../utils";
import { HOST_CREDENTIALS } from "../connections/consts";
import type { ProviderRowView } from "../connections/types";
import {
  useConnectionWrites,
  type ConnectionWriteOutcome,
} from "../connections/useConnectionWrites";
import {
  buildHostRow,
  buildProviderRow,
  listLeftoverVariables,
  listSettledChecks,
  readGeneratorProvider,
} from "../connections/utils";
import type { SettingSaver } from "../setting-save/types";

/** A model provider's row with what its form needs from the list. */
export interface ProviderItem {
  readonly view: ProviderRowView;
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
      const name = nameProvider(check.type);
      const outcomeKey = check.passed
        ? "instance.connections.outcome.connected"
        : "instance.connections.outcome.refused";
      showToast(t(outcomeKey, { name }));
    }
  }, [readout, t, showToast]);

  const rowContext = {
    nowMs: connections.dataUpdatedAt,
    locale,
    viewerId,
    generatorProvider: readGeneratorProvider(entries),
    entries,
  };
  const providers: readonly ProviderItem[] | undefined =
    readout === undefined
      ? undefined
      : MODEL_PROVIDERS.map((provider) => {
          const view = buildProviderRow(
            t,
            provider,
            readout.connections,
            rowContext,
          );
          return {
            view,
            open: openType === provider.type,
            formId: `${formIdPrefix}-${provider.type}`,
            sending: writes.sendingType === provider.type,
          };
        });
  const hosts = HOST_CREDENTIALS.map((credential) =>
    buildHostRow(t, credential, entries),
  );

  const failed = readout === undefined && connections.isError;

  function toggle(type: ConnectionType): void {
    setOpenType((current) => (current === type ? undefined : type));
  }

  function close(type: ConnectionType): void {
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
    view: ProviderRowView,
    secret: string,
    opener: HTMLElement | undefined,
    outcome: ConnectionWriteOutcome,
  ): void {
    const target = { type: view.type, name: view.name, opener };
    writes.save(target, view.action, secret, outcome);
  }

  function remove(
    view: ProviderRowView,
    opener: HTMLElement | undefined,
    outcome: ConnectionWriteOutcome,
  ): void {
    writes.remove({ type: view.type, name: view.name, opener }, outcome);
  }

  function retry(): void {
    void connections.refetch();
  }

  return {
    providers,
    hosts,
    leftoverVariables: listLeftoverVariables(entries),
    failed,
    /** Shapes stand in for the rows while the shown list is read; a hidden one draws none. */
    loading: shown && providers === undefined && !failed,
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
