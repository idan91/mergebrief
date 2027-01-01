import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";

import { useLatestRef } from "@web/hooks/useLatestRef";
import type { TFunction } from "i18next";
import { PullRequestSources } from "types";
import { useTranslation } from "react-i18next";

import { BULK_CONCURRENCY, INBOX_QUERY_ROOT } from "../../consts";
import { deleteOwnPull, deletePull } from "../../queries";
import {
  RowWriteResultKinds,
  type InboxItem,
  type RowWriteFailureKind,
} from "../../types";
import { runWithConcurrency } from "../../utils";
import type { ArchiveScope, PendingDelete } from "./types";

/** The copy a refused delete announces, by the transport's failure kind. */
const DeleteFailureCopy = {
  [RowWriteResultKinds.FORBIDDEN]: "home.inbox.actions.deleteForbidden",
  [RowWriteResultKinds.NOT_FOUND]: "home.inbox.actions.deleteFailed",
  [RowWriteResultKinds.FAILED]: "home.inbox.actions.deleteFailed",
  [RowWriteResultKinds.UNAUTHORIZED]: "home.inbox.actions.deleteFailed",
  [RowWriteResultKinds.INDETERMINATE]: "home.inbox.actions.deleteIndeterminate",
} as const satisfies Record<RowWriteFailureKind, string>;

export interface InboxDeleteInput {
  /** The page-level live region. */
  readonly announce: (message: string) => void;
  /** The rows that went, before the re-read, with the scope they were asked from. */
  readonly onDeleted: (gone: readonly InboxItem[], scope: ArchiveScope) => void;
}

interface RowOutcome {
  readonly item: InboxItem;
  readonly kind: RowWriteFailureKind | typeof RowWriteResultKinds.DELETED;
}

/** A pasted row goes through the owner-only purge, which needs no GitHub read; an installation row through the gate. */
async function deleteRow(item: InboxItem): Promise<RowOutcome> {
  const remove =
    item.source === PullRequestSources.URL ? deleteOwnPull : deletePull;
  try {
    const outcome = await remove(item.repoId, item.prNumber);
    return { item, kind: outcome.kind };
  } catch {
    return { item, kind: RowWriteResultKinds.INDETERMINATE };
  }
}

/** One line for the live region: the single row's fate, or the tally. */
function describeOutcome(
  t: TFunction,
  outcomes: readonly RowOutcome[],
  failedCount: number,
  indeterminate: boolean,
): string {
  const single = outcomes[0];
  if (outcomes.length === 1 && single !== undefined) {
    return single.kind === RowWriteResultKinds.DELETED
      ? t("home.inbox.actions.deleted")
      : t(DeleteFailureCopy[single.kind]);
  }
  const deleted = outcomes.length - failedCount;
  if (failedCount === 0) {
    return t("home.inbox.actions.deletedMany", { count: deleted });
  }
  if (indeterminate) {
    return t("home.inbox.actions.deletedIndeterminate", {
      done: deleted,
      total: outcomes.length,
    });
  }
  return t("home.inbox.actions.deletedSome", {
    done: deleted,
    total: outcomes.length,
    failed: failedCount,
  });
}

export interface InboxDelete {
  readonly pending: PendingDelete | undefined;
  readonly busy: boolean;
  readonly requestDelete: (
    items: readonly InboxItem[],
    scope: ArchiveScope,
  ) => void;
  readonly cancel: () => void;
  readonly confirm: () => Promise<readonly InboxItem[]>;
}

/**
 * The delete flow above the rows: a row (or a selection) asks, the modal
 * confirms, the transport runs four at a time, and the outcome is announced
 * once. The modal closes as soon as every answer is in; the inbox query is
 * re-read after that, when a row went or may have gone.
 */
export function useInboxDelete({
  announce,
  onDeleted,
}: InboxDeleteInput): InboxDelete {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<PendingDelete | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  // A bulk request lands after its matching read, from a click-time closure.
  const pendingRef = useLatestRef(pending);

  /** An open delete keeps its rows: a later request is refused and announced. */
  const requestDelete = useCallback(
    (items: readonly InboxItem[], scope: ArchiveScope): void => {
      if (pendingRef.current !== undefined) {
        announce(t("home.inbox.select.deletePending"));
        return;
      }
      setPending({ items, scope });
    },
    [announce, pendingRef, t],
  );

  const cancel = useCallback((): void => {
    setPending(undefined);
  }, []);

  /** Runs the delete over every pending row; answers the rows that went. */
  const confirm = useCallback(async (): Promise<readonly InboxItem[]> => {
    const confirmUnavailable = pending === undefined || busy;
    if (confirmUnavailable) {
      return [];
    }
    setBusy(true);
    const outcomes = await runWithConcurrency(
      pending.items,
      BULK_CONCURRENCY,
      deleteRow,
    ).finally(() => {
      setBusy(false);
    });
    setPending(undefined);

    const gone = outcomes
      .filter((outcome) => outcome.kind === RowWriteResultKinds.DELETED)
      .map((outcome) => outcome.item);
    const failedCount = outcomes.length - gone.length;
    const indeterminate = outcomes.some(
      (outcome) => outcome.kind === RowWriteResultKinds.INDETERMINATE,
    );
    announce(describeOutcome(t, outcomes, failedCount, indeterminate));
    if (gone.length > 0) {
      onDeleted(gone, pending.scope);
    }
    const listMayHaveMoved = gone.length > 0 || indeterminate;
    if (listMayHaveMoved) {
      await queryClient.invalidateQueries({ queryKey: [INBOX_QUERY_ROOT] });
    }
    return gone;
  }, [announce, busy, onDeleted, pending, queryClient, t]);

  return { pending, busy, requestDelete, cancel, confirm };
}
