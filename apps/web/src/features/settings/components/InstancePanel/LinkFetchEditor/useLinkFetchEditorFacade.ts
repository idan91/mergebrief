import { useQueryClient } from "@tanstack/react-query";
import { decideLinkFetchEffect } from "contract";
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import {
  LinkFetchModes,
  type LinkFetchMode,
  type LinkFetchPolicy,
} from "types";

import { ApiError, ApiErrorCodes } from "@web/data/apiFetch";
import { useCommittedRef } from "@web/hooks/useCommittedRef";
import { useUnsavedComposerText } from "@web/hooks/useUnsavedComposerGuard";
import { buildInstanceConfigQueryOptions } from "../../../queries";
import { setLinkFetch } from "../../../writes";
import type { ListNotice } from "../allowed-lists/types";
import type { SettingSaver } from "../setting-save/types";
import { CLEAN_ROW, VALUE_CHANGED_UNREAD } from "../value-save/consts";
import {
  RowOutcomeKinds,
  type RowState,
  type ValueReading,
} from "../value-save/types";
import {
  clearOutcome,
  editDraft,
  explainValueSaveFailure,
  isStaleRefusal,
  markProblem,
  settleSaved,
  pickLatestReading,
} from "../value-save/utils";
import { NEW_HOST_ID_PREFIX } from "../HostList/consts";
import { LINK_FETCH_COPY } from "./consts";
import type { LinkFetchDraft } from "./types";
import {
  checkLinkFetchDraft,
  describeLinkFetch,
  describeLinkFetchChange,
  isDirtyLinkFetchEdit,
  markLinkFetchStale,
  pickLiveLinkFetchEdit,
  readLinkFetchValue,
  toLinkFetchDraft,
  toLinkFetchForm,
  writeLinkFetchValue,
} from "./utils";

export interface LinkFetchEditorOptions {
  readonly saved: ValueReading<LinkFetchPolicy>;
  readonly saver: SettingSaver;
  readonly refreshConfig: () => Promise<boolean>;
  /** Holds the mode's options; focus lands on the chosen one. */
  readonly modeRef: RefObject<HTMLDivElement | null>;
  readonly addRef: RefObject<HTMLButtonElement | null>;
  readonly saveRef: RefObject<HTMLButtonElement | null>;
}

/** Where focus goes once the form has drawn its next render. */
type FocusTarget =
  | { readonly kind: "mode" }
  | { readonly kind: "host"; readonly id: string }
  | { readonly kind: "add" };

type LinkFetchRow = RowState<LinkFetchDraft, LinkFetchPolicy>;

function explainRefusal(error: unknown): ListNotice {
  const invalid =
    error instanceof ApiError &&
    error.code === ApiErrorCodes.LINK_FETCH_INVALID;
  return invalid
    ? LINK_FETCH_COPY.invalid
    : explainValueSaveFailure(error, LINK_FETCH_COPY);
}

/**
 * The link fetching form as one save: the mode, the allowlist's hosts and
 * the character budget. It follows the config read until something is
 * typed, and its save names the revision the draft began on, as every
 * single-value row does. A wider mode or a new host loosens the guard, so
 * that save asks for the host passphrase where one is set. Focus lands on
 * the chosen mode after a save, a cancel, Keep and Review, on a host row
 * that was added, and on the next row, or Add host, after a removal.
 */
export function useLinkFetchEditorFacade({
  saved,
  saver,
  refreshConfig,
  modeRef,
  addRef,
  saveRef,
}: LinkFetchEditorOptions) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const configQuery = buildInstanceConfigQueryOptions();
  const [state, setState] = useState<LinkFetchRow>(CLEAN_ROW);
  const [sending, setSending] = useState(false);
  // The answer to this form's last save, which stands until a read catches up with it.
  const [ownSave, setOwnSave] = useState<ValueReading<LinkFetchPolicy>>();
  const read = pickLatestReading(saved, ownSave);
  const pendingFocus = useRef<FocusTarget | undefined>(undefined);
  const hostFields = useRef(new Map<string, HTMLInputElement>());
  const addedHosts = useRef(0);
  // A refused save settles after a read, and typing may have moved the draft meanwhile.
  const committedState = useCommittedRef(state);

  const liveEdit = pickLiveLinkFetchEdit(state.edit, read);
  const dirty = liveEdit !== undefined && isDirtyLinkFetchEdit(liveEdit);
  const draft = liveEdit?.draft ?? toLinkFetchDraft(read.value);
  const checked = checkLinkFetchDraft(draft);
  const outcome = state.outcome;
  const guardId = useId();
  useUnsavedComposerText(guardId, dirty);

  // A control may only take focus once this render has drawn it.
  useEffect(() => {
    const target = pendingFocus.current;
    if (target === undefined) {
      return;
    }
    pendingFocus.current = undefined;
    if (target.kind === "host") {
      hostFields.current.get(target.id)?.focus();
      return;
    }
    if (target.kind === "add") {
      addRef.current?.focus();
      return;
    }
    modeRef.current
      ?.querySelector<HTMLInputElement>("input[type='radio']:checked")
      ?.focus();
  });

  function edit(next: LinkFetchDraft): void {
    setState(editDraft(liveEdit, next, read));
  }

  /** An allowlist chosen with no host row gets an empty one to type in; focus stays on the mode. */
  function chooseMode(mode: LinkFetchMode): void {
    const needsRow =
      mode === LinkFetchModes.ALLOWLIST && draft.hosts.length === 0;
    const hosts = needsRow ? [buildHostRow()] : draft.hosts;
    edit({ ...draft, mode, hosts });
  }

  function buildHostRow() {
    addedHosts.current += 1;
    return { id: `${NEW_HOST_ID_PREFIX}${addedHosts.current}`, text: "" };
  }

  function addHost(): void {
    const row = buildHostRow();
    pendingFocus.current = { kind: "host", id: row.id };
    edit({ ...draft, hosts: [...draft.hosts, row] });
  }

  function editHost(id: string, text: string): void {
    const hosts = draft.hosts.map((row) =>
      row.id === id ? { id, text } : row,
    );
    edit({ ...draft, hosts });
  }

  function removeHost(id: string): void {
    const index = draft.hosts.findIndex((row) => row.id === id);
    const neighbour = draft.hosts[index + 1] ?? draft.hosts[index - 1];
    pendingFocus.current =
      neighbour === undefined
        ? { kind: "add" }
        : { kind: "host", id: neighbour.id };
    edit({ ...draft, hosts: draft.hosts.filter((row) => row.id !== id) });
  }

  function editBudget(budget: string): void {
    edit({ ...draft, budget });
  }

  function registerHostField(id: string, field: HTMLInputElement | null): void {
    if (field === null) {
      hostFields.current.delete(id);
    } else {
      hostFields.current.set(id, field);
    }
  }

  function cancel(): void {
    if (sending) {
      return;
    }
    pendingFocus.current = { kind: "mode" };
    setState(CLEAN_ROW);
  }

  async function sendMarked<Answer>(
    send: () => Promise<Answer>,
  ): Promise<Answer> {
    setSending(true);
    try {
      return await send();
    } finally {
      setSending(false);
    }
  }

  async function readFresh(): Promise<
    ValueReading<LinkFetchPolicy> | undefined
  > {
    const answered = await refreshConfig();
    const readout = answered
      ? queryClient.getQueryData(configQuery.queryKey)
      : undefined;
    const fresh =
      readout === undefined ? undefined : readLinkFetchValue(readout.keys);
    return readout === undefined || fresh === undefined
      ? undefined
      : { value: fresh.value, revision: readout.revision };
  }

  async function settleStaleRefusal(): Promise<void> {
    const fresh = await sendMarked(readFresh);
    if (fresh === undefined) {
      setState((current) => markProblem(current, VALUE_CHANGED_UNREAD));
      return;
    }
    const settled = markLinkFetchStale(committedState.current, fresh);
    if (settled.outcome === undefined) {
      pendingFocus.current = { kind: "mode" };
    }
    setState(settled);
  }

  function settleRefusal(error: unknown): void {
    if (isStaleRefusal(error)) {
      void settleStaleRefusal();
      return;
    }
    const notice = explainRefusal(error);
    setState((current) => markProblem(current, notice));
  }

  function writeSaved(answer: ValueReading<LinkFetchPolicy>): void {
    queryClient.setQueryData(configQuery.queryKey, (current) =>
      current === undefined
        ? undefined
        : { ...current, keys: writeLinkFetchValue(current.keys, answer.value) },
    );
    void queryClient.invalidateQueries({ queryKey: configQuery.queryKey });
  }

  function submit(): void {
    const held = sending || saver.busy;
    // Enter in a field is no answer to a stale refusal; its two buttons are.
    const awaitsChoice = outcome?.kind === RowOutcomeKinds.STALE;
    if (liveEdit === undefined || !dirty || !checked.ok || held) {
      return;
    }
    if (awaitsChoice) {
      return;
    }
    const { base, draft: sentDraft } = liveEdit;
    const next = checked.value;
    setState(clearOutcome);
    saver.submit({
      guardId,
      summary: t("instance.linkFetch.summary", {
        from: describeLinkFetch(t, base.value),
        to: describeLinkFetch(t, next),
      }),
      readBack: describeLinkFetchChange(t, base.value, next),
      effect: decideLinkFetchEffect(base.value, next),
      opener: saveRef.current ?? undefined,
      send: (passphrase) =>
        sendMarked(() =>
          setLinkFetch(
            { value: toLinkFetchForm(next), readRevision: base.revision },
            passphrase,
          ),
        ),
      onSaved: (answer) => {
        writeSaved(answer);
        setOwnSave(answer);
        const settled = settleSaved(committedState.current, sentDraft, answer);
        // Focus moves only onto a form that is done; one still being typed in keeps it.
        if (settled.edit === undefined) {
          pendingFocus.current = { kind: "mode" };
        }
        setState(settled);
      },
      onFailed: settleRefusal,
    });
  }

  function keepTheirs(): void {
    if (outcome?.kind !== RowOutcomeKinds.STALE) {
      return;
    }
    pendingFocus.current = { kind: "mode" };
    setState(CLEAN_ROW);
  }

  function reviewOwn(): void {
    pendingFocus.current = { kind: "mode" };
    setState(clearOutcome);
  }

  const stale =
    outcome?.kind === RowOutcomeKinds.STALE && checked.ok
      ? {
          theirs: describeLinkFetch(t, outcome.theirs),
          mine: describeLinkFetch(t, checked.value),
          detail: describeLinkFetchChange(t, outcome.theirs, checked.value),
        }
      : undefined;
  const savedHere = outcome?.kind === RowOutcomeKinds.SAVED;

  return {
    draft,
    dirty,
    /** Each rule the draft breaks; shown only once it differs from what is saved. */
    problems: dirty && !checked.ok ? checked.problems : undefined,
    savable: checked.ok,
    saved: savedHere,
    /** A save just left link fetching public: the page says what that reads. */
    savedPublic: savedHere && read.value.mode === LinkFetchModes.PUBLIC,
    sending,
    stale,
    problem:
      outcome?.kind === RowOutcomeKinds.PROBLEM ? outcome.notice : undefined,
    chooseMode,
    addHost,
    editHost,
    removeHost,
    editBudget,
    registerHostField,
    submit,
    cancel,
    keepTheirs,
    reviewOwn,
  };
}
