import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { AllowedAccountCandidateView } from "contract";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { InstanceConfigKeys, SaveEffects } from "types";

import { buildAccountCandidatesQueryOptions } from "../../../queries";
import { addAllowedAccount } from "../../../writes";
import { SentChangeKinds, type ListNotice } from "../allowed-lists/types";
import { useAllowedEntries } from "../allowed-lists/useAllowedEntries";
import {
  explainSaveFailure,
  findListBlock,
  readListEntries,
} from "../allowed-lists/utils";
import type { SettingSaver } from "../setting-save/types";
import { listUnlistedCandidates, pickFocusAfterAdd } from "./utils";

const LIST_KEY = InstanceConfigKeys.ALLOWED_ACCOUNTS;

/**
 * The accounts list and the installed accounts that add to it. The
 * candidates read calls GitHub, so it runs only once Add an account is
 * pressed, again on each opening, and never when the tab shows.
 *
 * Focus: opening leaves it on Add an account; closing returns it there.
 * An add lands on the next candidate's Add, else on Add an account; a
 * removal follows the shared rule, ending on Add an account.
 */
export function useAllowedAccountsFacade(shown: boolean, saver: SettingSaver) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const addStart = useRef<HTMLButtonElement>(null);
  const list = useAllowedEntries({ listKey: LIST_KEY, shown, saver, addStart });
  const [open, setOpen] = useState(false);
  const [addProblem, setAddProblem] = useState<ListNotice>();
  const candidatesQuery = buildAccountCandidatesQueryOptions();
  const candidates = useQuery({ ...candidatesQuery, enabled: shown && open });
  const addButtons = useRef(new Map<string, HTMLButtonElement>());

  const accounts = list.entries;
  const listBlock =
    accounts === undefined ? undefined : findListBlock(LIST_KEY, accounts);
  const offered =
    accounts === undefined || candidates.data === undefined
      ? undefined
      : listUnlistedCandidates(candidates.data.accounts, accounts);

  function toggleCandidates(): void {
    setAddProblem(undefined);
    setOpen(!open);
  }

  function closeCandidates(): void {
    setAddProblem(undefined);
    setOpen(false);
    addStart.current?.focus();
  }

  function retryCandidates(): void {
    void candidates.refetch();
  }

  /** The candidates as the caches hold them now, for a settle that runs after the render that sent it. */
  function readOffered(): readonly AllowedAccountCandidateView[] {
    const latestLists = list.readLists();
    const latestCandidates = queryClient.getQueryData(candidatesQuery.queryKey);
    if (latestLists === undefined || latestCandidates === undefined) {
      return [];
    }
    const listed = readListEntries(latestLists, LIST_KEY);
    return listUnlistedCandidates(latestCandidates.accounts, listed);
  }

  function add(
    candidate: AllowedAccountCandidateView,
    opener: HTMLElement,
  ): void {
    const reading = list.readLists();
    if (reading === undefined || listBlock !== undefined) {
      return;
    }
    const { githubId, login } = candidate;
    const body = { githubId, readRevision: reading.revision };
    const change = { kind: SentChangeKinds.ADD, githubId };
    list.clearSaved();
    setAddProblem(undefined);
    saver.submit({
      summary: t("instance.accounts.addSummary", { login }),
      effect: SaveEffects.LOOSENING,
      opener,
      send: (passphrase) =>
        list.sendMarked(change, () => addAllowedAccount(body, passphrase)),
      onSaved: (answer) => {
        const nextId = pickFocusAfterAdd(readOffered(), githubId);
        const nextButton =
          nextId === undefined ? undefined : addButtons.current.get(nextId);
        // Before the candidate goes, so focus never falls to the page.
        (nextButton ?? addStart.current)?.focus();
        list.writeAdded(answer);
        list.showSaved(t("instance.accounts.added", { login }));
      },
      onFailed: (error) => {
        setAddProblem(
          explainSaveFailure(error, { listKey: LIST_KEY, name: login }),
        );
        list.rereadLists();
      },
    });
  }

  function registerAdd(
    githubId: string,
    button: HTMLButtonElement | null,
  ): void {
    if (button === null) {
      addButtons.current.delete(githubId);
    } else {
      addButtons.current.set(githubId, button);
    }
  }

  return {
    rows: list.rows,
    failed: list.failed,
    retrying: list.retrying,
    retry: list.retry,
    addStart,
    open,
    toggleCandidates,
    closeCandidates,
    offered,
    candidatesFailed: candidates.data === undefined && candidates.isError,
    candidatesRetrying: candidates.isFetching,
    retryCandidates,
    /** No account can be added: the list is full. */
    listBlock,
    addProblem,
    addingId: list.addingId,
    /** An add is on the wire; the candidates stay open so its outcome is seen there. */
    addOut: list.addingId !== undefined,
    add,
    registerAdd,
    askRemove: list.askRemove,
    keepRemoval: list.keepRemoval,
    confirmRemoval: list.confirmRemoval,
    removalAsk: list.removalAsk,
    registerRemove: list.registerRemove,
    removalProblem: list.removalProblem,
    busy: saver.busy,
    savedLine: list.savedLine,
  };
}
