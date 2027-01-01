import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { InstanceConfigKeys, SaveEffects } from "types";

import { useAnnouncer } from "@web/hooks/useAnnouncer";
import { findAllowedPerson } from "../../../queries";
import { addAllowedPerson } from "../../../writes";
import { SentChangeKinds, type ListNotice } from "../allowed-lists/types";
import { useAllowedEntries } from "../allowed-lists/useAllowedEntries";
import { explainSaveFailure, findListBlock } from "../allowed-lists/utils";
import type { SettingSaver } from "../setting-save/types";
import { TYPING_FLOW } from "./consts";
import { AddSteps, type AddFlow, type LoginFieldHandle } from "./types";
import {
  checkLogin,
  explainLookupFailure,
  showFound,
  showProblem,
  startLookup,
} from "./utils";

const LIST_KEY = InstanceConfigKeys.ALLOWED_USERS;

/**
 * The people list and the lookup that adds to it. Each save goes through the
 * panel's one save, which asks for a sign-in when this one is too old.
 *
 * Focus: a lookup that finds nobody returns to the login field; an add
 * lands there too, unless a new login was typed while it was out; a removal
 * follows the shared rule, ending on the field.
 */
export function useAllowedPeopleFacade(shown: boolean, saver: SettingSaver) {
  const { t } = useTranslation();
  const field = useRef<LoginFieldHandle>(null);
  const list = useAllowedEntries({
    listKey: LIST_KEY,
    shown,
    saver,
    addStart: field,
  });
  const [flow, setFlow] = useState<AddFlow>(TYPING_FLOW);
  const lookups = useRef(0);
  const { text: announcement, announce } = useAnnouncer();

  const users = list.entries;
  const found = flow.kind === AddSteps.FOUND ? flow.person : undefined;
  const listBlock =
    users === undefined ? undefined : findListBlock(LIST_KEY, users, found);

  function dropLookup(): void {
    // A lookup still out answers a login the field no longer holds.
    lookups.current += 1;
    setFlow(TYPING_FLOW);
  }

  function showLookupProblem(problem: ListNotice): void {
    setFlow(showProblem(problem));
    field.current?.focus();
  }

  async function lookUp(login: string): Promise<void> {
    const entered = login.trim();
    const held = flow.kind === AddSteps.LOOKING || listBlock !== undefined;
    if (entered === "" || held || users === undefined) {
      return;
    }
    const wanted = entered.replace(/^@/, "");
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
    const reading = list.readLists();
    if (
      found === undefined ||
      reading === undefined ||
      listBlock !== undefined
    ) {
      return;
    }
    const person = found;
    const lookup = lookups.current;
    const body = {
      login: person.login,
      githubId: person.githubId,
      readRevision: reading.revision,
    };
    const change = { kind: SentChangeKinds.ADD, githubId: person.githubId };
    list.clearOutcome();
    setFlow(showFound(person));
    saver.submit({
      summary: t("instance.people.addSummary", { login: person.login }),
      effect: SaveEffects.LOOSENING,
      opener,
      send: (passphrase) =>
        list.sendMarked(change, () => addAllowedPerson(body, passphrase)),
      onSaved: (answer) => {
        list.writeAdded(answer);
        list.showSaved(t("instance.people.added", { login: person.login }));
        if (lookups.current !== lookup) {
          return;
        }
        lookups.current += 1;
        field.current?.clear();
        setFlow(TYPING_FLOW);
        field.current?.focus();
      },
      onFailed: (error) => {
        const name = person.login;
        const problem = explainSaveFailure(error, { listKey: LIST_KEY, name });
        if (lookups.current === lookup) {
          setFlow(showFound(person, problem));
        } else {
          list.showProblem(problem);
        }
        list.rereadLists();
      },
    });
  }

  const flowProblem = flow.kind === AddSteps.LOOKING ? undefined : flow.problem;
  const lookupProblem = flow.kind === AddSteps.TYPING ? flowProblem : undefined;
  const addProblem = flow.kind === AddSteps.FOUND ? flowProblem : undefined;
  const fullList = found === undefined ? listBlock : undefined;
  const foundBlock = found === undefined ? undefined : listBlock;

  return {
    rows: list.rows,
    failed: list.failed,
    retrying: list.retrying,
    retry: list.retry,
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
    adding: list.addingId !== undefined,
    confirmAdd,
    dismissFound,
    askRemove: list.askRemove,
    keepRemoval: list.keepRemoval,
    confirmRemoval: list.confirmRemoval,
    removalAsk: list.removalAsk,
    registerRemove: list.registerRemove,
    listProblem: list.problem,
    busy: saver.busy,
    savedLine: list.savedLine,
    /** Heard only: the card that follows shows the same thing. */
    announcement,
  };
}
