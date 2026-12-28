import { useQueryClient } from "@tanstack/react-query";
import type { SaveConnectionBody } from "contract";
import type { TranslationKey } from "i18n";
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
  type SecretCopy,
} from "./types";
import { explainConnectionFailure } from "./utils";

/** Which row asked, and where focus returns when a dialog in between closes. */
export interface ConnectionWriteTarget {
  readonly type: ConnectionType;
  readonly name: string;
  /** How the row says its secret, a key or a token. */
  readonly copy: SecretCopy;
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

function pickSummaryKey(
  action: ConnectionAction,
  copy: SecretCopy,
): TranslationKey {
  return action === ConnectionActions.REPLACE
    ? copy.summaryReplace
    : "instance.connections.summary.connect";
}

/** A removal the server answers 404 found nothing to remove: what the page asked for holds. */
function isNothingToRemove(error: unknown): boolean {
  return error instanceof ApiError && error.status === HttpStatuses.NOT_FOUND;
}

export interface ConnectionWriter {
  /** The type whose write is on the wire. */
  readonly sendingType: ConnectionType | undefined;
  readonly save: (
    target: ConnectionWriteTarget,
    action: ConnectionAction,
    body: SaveConnectionBody,
    outcome: ConnectionWriteOutcome,
  ) => void;
  readonly remove: (
    target: ConnectionWriteTarget,
    outcome: ConnectionWriteOutcome,
  ) => void;
}

/**
 * The two Connection writes as the rows send them, through the panel's one
 * save: every one loosens, so the host passphrase is asked for where the
 * host set one. The secret, and a Jira save's email, live in the closure of
 * the one save that sends them and nowhere else. A save reads the list again, so the row shows its check;
 * a removal writes the list the server answered.
 */
export function useConnectionWrites({
  saver,
  announce,
}: ConnectionWritesOptions): ConnectionWriter {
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
    body: SaveConnectionBody,
    outcome: ConnectionWriteOutcome,
  ): void {
    if (sending.current) {
      return;
    }
    const { type, name, copy } = target;
    saver.submit({
      summary: t(pickSummaryKey(action, copy), { name }),
      effect: SaveEffects.LOOSENING,
      opener: target.opener,
      send: (passphrase) =>
        sendMarked(type, () => saveConnection(type, body, passphrase)),
      onSaved: () => {
        rereadConnections();
        outcome.onDone();
        announce(t(copy.outcomeSaved, { name }));
      },
      onFailed: (error) => {
        rereadConnections();
        outcome.onFailed(
          explainConnectionFailure(error, ConnectionWrites.SAVE, copy),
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
    const { type, name, copy } = target;
    const removed = (line: TranslationKey) => {
      outcome.onDone();
      announce(t(line, { name }));
    };
    saver.submit({
      summary: t(copy.summaryRemove, { name }),
      effect: SaveEffects.LOOSENING,
      opener: target.opener,
      send: (passphrase) =>
        sendMarked(type, () => removeConnection(type, passphrase)),
      onSaved: (answer) => {
        queryClient.setQueryData(queryKey, answer);
        removed(copy.outcomeRemoved);
      },
      onFailed: (error) => {
        rereadConnections();
        if (isNothingToRemove(error)) {
          removed(copy.outcomeAlreadyRemoved);
          return;
        }
        outcome.onFailed(
          explainConnectionFailure(error, ConnectionWrites.REMOVE, copy),
        );
      },
    });
  }

  return {
    sendingType,
    save,
    remove,
  };
}
