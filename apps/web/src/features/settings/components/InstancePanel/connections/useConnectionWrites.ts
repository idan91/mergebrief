import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { HttpStatuses, SaveEffects, type ConnectionType } from "types";

import { ApiError } from "@web/data/apiFetch";
import { buildConnectionsQueryOptions } from "../../../queries";
import { removeConnection, saveConnection } from "../../../writes";
import type { SettingSaver } from "../setting-save/types";
import {
  ConnectionActions,
  ConnectionWrites,
  type ConnectionAction,
  type ConnectionProblem,
} from "./types";
import { explainConnectionFailure } from "./utils";

/** Which row asked, and where focus returns when a dialog in between closes. */
export interface ConnectionWriteTarget {
  readonly type: ConnectionType;
  readonly name: string;
  readonly opener: HTMLElement | undefined;
}

/** What the form does once the write lands or is refused. */
export interface ConnectionWriteOutcome {
  readonly onDone: () => void;
  readonly onFailed: (problem: ConnectionProblem) => void;
}

export interface ConnectionWritesOptions {
  readonly saver: SettingSaver;
  /** Says an outcome in the page's result line. */
  readonly announce: (message: string) => void;
}

const SUMMARY_KEYS = {
  [ConnectionActions.CONNECT]: "instance.connections.summary.connect",
  [ConnectionActions.REPLACE]: "instance.connections.summary.replace",
} as const;

/** A removal the server answers 404 found nothing to remove: what the page asked for holds. */
function isNothingToRemove(error: unknown): boolean {
  return error instanceof ApiError && error.status === HttpStatuses.NOT_FOUND;
}

/**
 * The two Connection writes as the rows send them, through the panel's one
 * save: every one loosens, so the host passphrase is asked for where the
 * host set one. The key lives in the closure of the one save that sends it
 * and nowhere else. A save reads the list again, so the row shows its check;
 * a removal writes the list the server answered.
 */
export function useConnectionWrites({
  saver,
  announce,
}: ConnectionWritesOptions) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { queryKey } = buildConnectionsQueryOptions();
  const [sendingType, setSendingType] = useState<ConnectionType>();
  const sending = useRef(false);

  function rereadConnections(): void {
    void queryClient.invalidateQueries({ queryKey });
  }

  /** Marks the row's write while it is on the wire; a second one is refused until it answers. */
  async function sendMarked<Answer>(
    type: ConnectionType,
    send: () => Promise<Answer>,
  ): Promise<Answer> {
    sending.current = true;
    setSendingType(type);
    try {
      return await send();
    } finally {
      sending.current = false;
      setSendingType(undefined);
    }
  }

  function save(
    target: ConnectionWriteTarget,
    action: ConnectionAction,
    secret: string,
    outcome: ConnectionWriteOutcome,
  ): void {
    if (sending.current) {
      return;
    }
    const { type, name } = target;
    saver.submit({
      summary: t(SUMMARY_KEYS[action], { name }),
      effect: SaveEffects.LOOSENING,
      opener: target.opener,
      send: (passphrase) =>
        sendMarked(type, () => saveConnection(type, { secret }, passphrase)),
      onSaved: () => {
        rereadConnections();
        outcome.onDone();
        announce(t("instance.connections.outcome.saved", { name }));
      },
      onFailed: (error) => {
        rereadConnections();
        outcome.onFailed(
          explainConnectionFailure(error, ConnectionWrites.SAVE),
        );
      },
    });
  }

  function remove(
    target: ConnectionWriteTarget,
    outcome: ConnectionWriteOutcome,
  ): void {
    if (sending.current) {
      return;
    }
    const { type, name } = target;
    const removed = () => {
      outcome.onDone();
      announce(t("instance.connections.outcome.removed", { name }));
    };
    saver.submit({
      summary: t("instance.connections.summary.remove", { name }),
      effect: SaveEffects.LOOSENING,
      opener: target.opener,
      send: (passphrase) =>
        sendMarked(type, () => removeConnection(type, passphrase)),
      onSaved: (answer) => {
        queryClient.setQueryData(queryKey, answer);
        removed();
      },
      onFailed: (error) => {
        rereadConnections();
        if (isNothingToRemove(error)) {
          removed();
          return;
        }
        outcome.onFailed(
          explainConnectionFailure(error, ConnectionWrites.REMOVE),
        );
      },
    });
  }

  return {
    /** The type whose write is on the wire. */
    sendingType,
    save,
    remove,
  };
}
