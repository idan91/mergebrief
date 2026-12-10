import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { AllowedEntryView } from "contract";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { useAnnouncer } from "@web/hooks/useAnnouncer";
import {
  buildAllowedListsQueryOptions,
  findAllowedPerson,
} from "../../../queries";
import { addAllowedPerson, removeAllowedPerson } from "../../../writes";
import type { SettingSaver } from "../setting-save/types";
import { TYPING_FLOW } from "./consts";
import {
  AddSteps,
  SentChangeKinds,
  type AddFlow,
  type LoginFieldHandle,
  type PeopleNotice,
  type PersonRow,
  type SentChange,
} from "./types";
import {
  checkLogin,
  explainLookupFailure,
  explainSaveFailure,
  findListBlock,
  pickFocusAfterRemoval,
  showFound,
  showProblem,
  startLookup,
  withEntryAdded,
  withEntryRemoved,
} from "./utils";

/**
 * The people list and its two saves. Each save goes through the panel's one
 * save, which asks for a sign-in when this one is too old; the list is the
 * server's, so a saved change lands in the cached reading at the revision
 * the save answered and a refused one reads the list again.
 *
 * Focus: a lookup that finds nobody returns to the login field; an add
 * lands there too; a removal lands on the next row's Remove, else the one
 * before, else the field. A saved change is said in a line under the list.
 */
export function useAllowedPeopleFacade(shown: boolean, saver: SettingSaver) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const listsQuery = buildAllowedListsQueryOptions();
  const lists = useQuery({ ...listsQuery, enabled: shown });
  const [flow, setFlow] = useState<AddFlow>(TYPING_FLOW);
  const [removalProblem, setRemovalProblem] = useState<PeopleNotice>();
  const [sent, setSent] = useState<SentChange>();
  const lookups = useRef(0);
  const field = useRef<LoginFieldHandle>(null);
  const removeButtons = useRef(new Map<string, HTMLButtonElement>());
  const { text: announcement, announce } = useAnnouncer();
  const { text: savedLine, announce: showSaved } = useAnnouncer();

  const users = lists.data?.users;
  const found = flow.kind === AddSteps.FOUND ? flow.person : undefined;
  const listBlock =
    users === undefined ? undefined : findListBlock(users, found);

  function readLists() {
    return queryClient.getQueryData(listsQuery.queryKey);
  }

  function rereadLists(): void {
    void queryClient.invalidateQueries({ queryKey: listsQuery.queryKey });
  }

  function nameEntry(entry: AllowedEntryView): string {
    return entry.login ?? t("instance.people.entryId", { id: entry.githubId });
  }

  function dropLookup(): void {
    // A lookup still out answers a login the field no longer holds.
    lookups.current += 1;
    setFlow(TYPING_FLOW);
  }

  function showLookupProblem(problem: PeopleNotice): void {
    setFlow(showProblem(problem));
    field.current?.focus();
  }

  async function lookUp(login: string): Promise<void> {
    const wanted = login.trim();
    const held = flow.kind === AddSteps.LOOKING || listBlock !== undefined;
    if (wanted === "" || held || users === undefined) {
      return;
    }
    const malformed = checkLogin(wanted);
    if (malformed !== undefined) {
      showLookupProblem(malformed);
      return;
    }

    lookups.current += 1;
    const token = lookups.current;
    setFlow(startLookup(token));
    try {
      const person = await findAllowedPerson(wanted);
      if (lookups.current !== token) {
        return;
      }
      setFlow(showFound(person));
      announce(t("instance.people.found", { login: person.login }));
    } catch (error) {
      if (lookups.current === token) {
        showLookupProblem(explainLookupFailure(error, wanted));
      }
    }
  }

  function dismissFound(): void {
    setFlow(TYPING_FLOW);
    field.current?.focus();
  }

  function confirmAdd(opener: HTMLElement): void {
    const reading = readLists();
    if (
      found === undefined ||
      reading === undefined ||
      listBlock !== undefined
    ) {
      return;
    }
    const person = found;
    const body = {
      login: person.login,
      githubId: person.githubId,
      readRevision: reading.revision,
    };
    showSaved("");
    setSent({ kind: SentChangeKinds.ADD });
    setFlow(showFound(person));
    saver.submit({
      summary: t("instance.people.addSummary", { login: person.login }),
      opener,
      send: () => addAllowedPerson(body),
      onSaved: (answer) => {
        queryClient.setQueryData(listsQuery.queryKey, (current) =>
          current === undefined ? undefined : withEntryAdded(current, answer),
        );
        lookups.current += 1;
        field.current?.clear();
        setFlow(TYPING_FLOW);
        showSaved(t("instance.people.added", { login: person.login }));
        field.current?.focus();
      },
      onFailed: (error) => {
        const problem = explainSaveFailure(error, { name: person.login });
        setFlow(showFound(person, problem));
        rereadLists();
      },
    });
  }

  function remove(entryId: string, opener: HTMLElement): void {
    const reading = readLists();
    const entry = reading?.users.find((user) => user.id === entryId);
    if (reading === undefined || entry === undefined) {
      return;
    }
    const name = nameEntry(entry);
    const removal = { entryId, readRevision: reading.revision };
    showSaved("");
    setSent({ kind: SentChangeKinds.REMOVE, entryId });
    setRemovalProblem(undefined);
    saver.submit({
      summary: t("instance.people.removeSummary", { name }),
      opener,
      send: () => removeAllowedPerson(removal),
      onSaved: (answer) => {
        const latest = readLists()?.users ?? [];
        const nextId = pickFocusAfterRemoval(latest, entryId);
        const nextButton =
          nextId === undefined ? undefined : removeButtons.current.get(nextId);
        // Before the row goes, so focus never falls to the page.
        (nextButton ?? field.current)?.focus();
        queryClient.setQueryData(listsQuery.queryKey, (current) =>
          current === undefined
            ? undefined
            : withEntryRemoved(current, entryId, answer.revision),
        );
        showSaved(t("instance.people.removed", { name }));
      },
      onFailed: (error) => {
        setRemovalProblem(explainSaveFailure(error, { name, removal: true }));
        rereadLists();
      },
    });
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

  const sentWhileSaving = saver.saving ? sent : undefined;
  const removingId =
    sentWhileSaving?.kind === SentChangeKinds.REMOVE
      ? sentWhileSaving.entryId
      : undefined;
  const rows: readonly PersonRow[] | undefined = users?.map((entry) => ({
    id: entry.id,
    name: nameEntry(entry),
    detail:
      entry.login === undefined
        ? t("instance.people.fromFile")
        : t("instance.people.entryId", { id: entry.githubId }),
    removing: entry.id === removingId,
  }));
  const flowProblem = flow.kind === AddSteps.LOOKING ? undefined : flow.problem;
  const lookupProblem = flow.kind === AddSteps.TYPING ? flowProblem : undefined;
  const addProblem = flow.kind === AddSteps.FOUND ? flowProblem : undefined;
  const fullList = found === undefined ? listBlock : undefined;
  const foundBlock = found === undefined ? undefined : listBlock;

  return {
    rows,
    failed: lists.data === undefined && lists.isError,
    retrying: lists.isFetching,
    retry,
    field,
    dropLookup,
    lookUp,
    looking: flow.kind === AddSteps.LOOKING,
    /** The lookup is off: the list is full, or the panel's save is busy. */
    lookupBlock: fullList,
    lookupProblem,
    found,
    /** The add is off for the found person, in words. */
    addBlock: foundBlock,
    addProblem,
    adding: sentWhileSaving?.kind === SentChangeKinds.ADD,
    confirmAdd,
    dismissFound,
    remove,
    registerRemove,
    removalProblem,
    busy: saver.busy,
    /** What the last save did, shown under the list until the next change is sent. */
    savedLine,
    /** Heard only: the card that follows shows the same thing. */
    announcement,
  };
}
