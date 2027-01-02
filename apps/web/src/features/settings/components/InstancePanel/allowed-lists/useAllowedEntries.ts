import { useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  AllowedEntryAddedResponse,
  AllowedListsView,
  AllowedEntryView,
} from "contract";
import { useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { SaveEffects } from "types";

import { useAnnouncer } from "@web/hooks/useAnnouncer";
import { buildAllowedListsQueryOptions } from "../../../queries";
import type { RemovalAsk } from "../RemovalDialog/types";
import type { SettingSaver } from "../setting-save/types";
import { ENTRY_REMOVERS, LIST_COPY } from "./consts";
import {
  SentChangeKinds,
  type AllowedListKey,
  type EntryRow,
  type FocusTarget,
  type ListNotice,
  type SentChange,
} from "./types";
import {
  explainSaveFailure,
  listEntryRows,
  nameEntry,
  pickFocusAfterRemoval,
  readListEntries,
  withEntryAdded,
  withEntryRemoved,
} from "./utils";

export interface AllowedEntriesOptions {
  readonly listKey: AllowedListKey;
  /** The block's sub-tab is the one shown; the lists are read only then. */
  readonly shown: boolean;
  readonly saver: SettingSaver;
  /** Where focus lands when a removal leaves no row to land on: the start of the block's add. */
  readonly addStart: RefObject<FocusTarget | null>;
}

export interface AllowedEntries {
  readonly entries: readonly AllowedEntryView[] | undefined;
  readonly rows: readonly EntryRow[] | undefined;
  readonly failed: boolean;
  readonly retrying: boolean;
  readonly retry: () => void;
  readonly readLists: () => AllowedListsView | undefined;
  readonly rereadLists: () => void;
  readonly clearOutcome: () => void;
  readonly sendMarked: <Answer>(
    change: SentChange,
    send: () => Promise<Answer>,
  ) => Promise<Answer>;
  readonly writeAdded: (answer: AllowedEntryAddedResponse) => void;
  readonly showSaved: (next: string) => void;
  readonly showProblem: (problem: ListNotice) => void;
  readonly askRemove: (entryId: string, opener: HTMLElement) => void;
  readonly keepRemoval: () => void;
  readonly confirmRemoval: () => void;
  /** The removal waiting on its confirmation. */
  readonly removalAsk: RemovalAsk | undefined;
  readonly registerRemove: (
    entryId: string,
    button: HTMLButtonElement | null,
  ) => void;
  /** Why the last removal was not saved, or an add the block no longer shows. */
  readonly problem: ListNotice | undefined;
  /** The GitHub id whose add is on the wire. */
  readonly addingId: string | undefined;
  /** What the last save did, shown under the list until the next change is sent. */
  readonly savedLine: string;
}

/**
 * One `allowed` list as a block edits it. A saved change lands in the cached
 * reading at the revision the save answered. Saved or refused, the lists are
 * then read again, which drops a read still out from before the save. A
 * removal is confirmed by name first, and only the confirm sends it.
 * Focus after a removal: the next row's Remove, else the one before, else
 * `addStart`; a kept one returns to its own Remove. A saved change is said
 * in a line under the list.
 */
export function useAllowedEntries({
  listKey,
  shown,
  saver,
  addStart,
}: AllowedEntriesOptions): AllowedEntries {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const listsQuery = buildAllowedListsQueryOptions();
  const lists = useQuery({ ...listsQuery, enabled: shown });
  const [problem, setProblem] = useState<ListNotice>();
  const [sent, setSent] = useState<SentChange>();
  const [asked, setAsked] = useState<{
    readonly entryId: string;
    readonly ask: RemovalAsk;
  }>();
  const removeButtons = useRef(new Map<string, HTMLButtonElement>());
  const { text: savedLine, announce: showSaved } = useAnnouncer();

  const entries =
    lists.data === undefined ? undefined : readListEntries(lists.data, listKey);

  function readLists() {
    return queryClient.getQueryData(listsQuery.queryKey);
  }

  function rereadLists(): void {
    void queryClient.invalidateQueries({ queryKey: listsQuery.queryKey });
  }

  /** The last outcome no longer says what the list is doing once a new change is handed over. */
  function clearOutcome(): void {
    showSaved("");
    setProblem(undefined);
  }

  /**
   * Sends a save and marks its change for as long as it is on the wire. The
   * mark is this block's own: the other list shares the panel's save, and a
   * change dropped at the sign-in dialog was never sent.
   */
  async function sendMarked<Answer>(
    change: SentChange,
    send: () => Promise<Answer>,
  ): Promise<Answer> {
    setSent(change);
    try {
      return await send();
    } finally {
      setSent(undefined);
    }
  }

  function writeAdded(answer: AllowedEntryAddedResponse): void {
    queryClient.setQueryData(listsQuery.queryKey, (current) =>
      current === undefined
        ? undefined
        : withEntryAdded(current, listKey, answer),
    );
    rereadLists();
  }

  function remove(entryId: string, opener: HTMLElement): void {
    const reading = readLists();
    const entry =
      reading === undefined
        ? undefined
        : readListEntries(reading, listKey).find((item) => item.id === entryId);
    if (reading === undefined || entry === undefined) {
      return;
    }
    const name = nameEntry(t, listKey, entry);
    const removal = { entryId, readRevision: reading.revision };
    const removeEntry = ENTRY_REMOVERS[listKey];
    const change = { kind: SentChangeKinds.REMOVE, entryId };
    clearOutcome();
    saver.submit({
      summary: t(LIST_COPY[listKey].removeSummary, { name }),
      effect: SaveEffects.TIGHTENING,
      opener,
      send: () => sendMarked(change, () => removeEntry(removal)),
      onSaved: (answer) => {
        const latest = readLists();
        const latestEntries =
          latest === undefined ? [] : readListEntries(latest, listKey);
        const nextId = pickFocusAfterRemoval(latestEntries, entryId);
        const nextButton =
          nextId === undefined ? undefined : removeButtons.current.get(nextId);
        // Before the row goes, so focus never falls to the page.
        (nextButton ?? addStart.current)?.focus();
        queryClient.setQueryData(listsQuery.queryKey, (current) =>
          current === undefined
            ? undefined
            : withEntryRemoved(current, listKey, entryId, answer.revision),
        );
        rereadLists();
        showSaved(t(LIST_COPY[listKey].removed, { name }));
      },
      onFailed: (error) => {
        setProblem(explainSaveFailure(error, { listKey, name, removal: true }));
        rereadLists();
      },
    });
  }

  /** Opens the confirmation for an entry's removal; nothing is sent yet. */
  function askRemove(entryId: string, opener: HTMLElement): void {
    const entry = entries?.find((item) => item.id === entryId);
    if (entry === undefined || saver.busy) {
      return;
    }
    const name = nameEntry(t, listKey, entry);
    const copy = LIST_COPY[listKey];
    setAsked({
      entryId,
      ask: {
        title: t(copy.removalTitle, { name }),
        body: t(copy.removalBody),
        confirmLabel: t(copy.removalConfirm),
        opener,
      },
    });
  }

  /** Closes the confirmation unsent; the dialog hands focus back to the row's Remove. */
  function keepRemoval(): void {
    setAsked(undefined);
  }

  /** Closes the confirmation and sends its removal, once. */
  function confirmRemoval(): void {
    if (asked === undefined) {
      return;
    }
    setAsked(undefined);
    remove(asked.entryId, asked.ask.opener);
  }

  function registerRemove(
    entryId: string,
    button: HTMLButtonElement | null,
  ): void {
    if (button === null) {
      removeButtons.current.delete(entryId);
    } else {
      removeButtons.current.set(entryId, button);
    }
  }

  function retry(): void {
    void lists.refetch();
  }

  const removingId =
    sent?.kind === SentChangeKinds.REMOVE ? sent.entryId : undefined;
  const addingId =
    sent?.kind === SentChangeKinds.ADD ? sent.githubId : undefined;
  const rows =
    entries === undefined
      ? undefined
      : listEntryRows(t, listKey, entries, removingId);

  return {
    entries,
    rows,
    failed: lists.data === undefined && lists.isError,
    retrying: lists.isFetching,
    retry,
    readLists,
    rereadLists,
    clearOutcome,
    sendMarked,
    writeAdded,
    showSaved,
    showProblem: setProblem,
    askRemove,
    keepRemoval,
    confirmRemoval,
    removalAsk: asked?.ask,
    registerRemove,
    problem,
    addingId,
    savedLine,
  };
}
