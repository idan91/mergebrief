import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { SaveEffects } from "types";

import { ApiError, ApiErrorCodes } from "@web/data/apiFetch";
import { useCommittedRef } from "@web/hooks/useCommittedRef";
import { useUnsavedComposerText } from "@web/hooks/useUnsavedComposerGuard";
import { buildInstanceConfigQueryOptions } from "../../../queries";
import { setJiraLinkHosts } from "../../../writes";
import type { ListNotice } from "../allowed-lists/types";
import { NEW_HOST_ID_PREFIX } from "../HostList/consts";
import type { HostDraft } from "../HostList/types";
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
import { LINK_HOSTS_SAVE_COPY } from "./consts";
import type { LinkHostsDraft } from "./types";
import {
  checkLinkHostsDraft,
  describeLinkHosts,
  isDirtyLinkHostsEdit,
  markLinkHostsStale,
  pickLiveLinkHostsEdit,
  readJiraLinkHosts,
  toLinkHostsDraft,
  writeJiraLinkHosts,
} from "./utils";

export interface JiraLinkHostsEditorOptions {
  readonly saved: ValueReading<readonly string[]>;
  readonly saver: SettingSaver;
  readonly refreshConfig: () => Promise<boolean>;
  readonly addRef: RefObject<HTMLButtonElement | null>;
  readonly saveRef: RefObject<HTMLButtonElement | null>;
}

/** Where focus goes once the form has drawn its next render. */
type FocusTarget =
  | { readonly kind: "host"; readonly id: string }
  | { readonly kind: "add" };

type LinkHostsRow = RowState<LinkHostsDraft, readonly string[]>;

function explainRefusal(error: unknown): ListNotice {
  const invalid =
    error instanceof ApiError &&
    error.code === ApiErrorCodes.JIRA_LINK_HOSTS_INVALID;
  return invalid
    ? LINK_HOSTS_SAVE_COPY.invalid
    : explainValueSaveFailure(error, LINK_HOSTS_SAVE_COPY);
}

/**
 * The Jira link hosts as one save, apart from the Jira token: the list
 * never loosens the guard, so its save asks for no passphrase. It follows
 * the config read until something is typed, and its save names the
 * revision the draft began on. Focus lands on a host row that was added,
 * on the next row, or Add link host, after a removal, and on Add link host
 * after a save, Keep and Review. Closing the form, from Cancel or Edit,
 * drops the draft and hands focus to Edit.
 */
export function useJiraLinkHostsEditorFacade({
  saved,
  saver,
  refreshConfig,
  addRef,
  saveRef,
}: JiraLinkHostsEditorOptions) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const configQuery = buildInstanceConfigQueryOptions();
  const [state, setState] = useState<LinkHostsRow>(CLEAN_ROW);
  const [sending, setSending] = useState(false);
  const [open, setOpen] = useState(false);
  const editRef = useRef<HTMLButtonElement>(null);
  // The answer to this form's last save, which stands until a read catches up with it.
  const [ownSave, setOwnSave] = useState<ValueReading<readonly string[]>>();
  const read = pickLatestReading(saved, ownSave);
  const pendingFocus = useRef<FocusTarget | undefined>(undefined);
  const hostFields = useRef(new Map<string, HTMLInputElement>());
  const addedHosts = useRef(0);
  // A refused save settles after a read, and typing may have moved the draft meanwhile.
  const committedState = useCommittedRef(state);

  const liveEdit = pickLiveLinkHostsEdit(state.edit, read);
  const dirty = liveEdit !== undefined && isDirtyLinkHostsEdit(liveEdit);
  const draft = liveEdit?.draft ?? toLinkHostsDraft(read.value);
  const checked = checkLinkHostsDraft(draft);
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
    addRef.current?.focus();
  });

  function edit(next: LinkHostsDraft): void {
    setState(editDraft(liveEdit, next, read));
  }

  function addHost(): void {
    addedHosts.current += 1;
    const row: HostDraft = {
      id: `${NEW_HOST_ID_PREFIX}${addedHosts.current}`,
      text: "",
    };
    pendingFocus.current = { kind: "host", id: row.id };
    edit([...draft, row]);
  }

  function editHost(id: string, text: string): void {
    edit(draft.map((row) => (row.id === id ? { id, text } : row)));
  }

  function removeHost(id: string): void {
    const index = draft.findIndex((row) => row.id === id);
    const neighbour = draft[index + 1] ?? draft[index - 1];
    pendingFocus.current =
      neighbour === undefined
        ? { kind: "add" }
        : { kind: "host", id: neighbour.id };
    edit(draft.filter((row) => row.id !== id));
  }

  function registerHostField(id: string, field: HTMLInputElement | null): void {
    if (field === null) {
      hostFields.current.delete(id);
    } else {
      hostFields.current.set(id, field);
    }
  }

  function discard(): void {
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
    ValueReading<readonly string[]> | undefined
  > {
    const answered = await refreshConfig();
    const readout = answered
      ? queryClient.getQueryData(configQuery.queryKey)
      : undefined;
    const fresh =
      readout === undefined ? undefined : readJiraLinkHosts(readout.keys);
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
    const settled = markLinkHostsStale(committedState.current, fresh);
    if (settled.outcome === undefined) {
      pendingFocus.current = { kind: "add" };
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

  function writeSaved(answer: ValueReading<readonly string[]>): void {
    queryClient.setQueryData(configQuery.queryKey, (current) =>
      current === undefined
        ? undefined
        : { ...current, keys: writeJiraLinkHosts(current.keys, answer.value) },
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
    const hosts = checked.value;
    setState(clearOutcome);
    saver.submit({
      guardId,
      summary: t("instance.jiraLinkHosts.summary", {
        from: describeLinkHosts(t, base.value),
        to: describeLinkHosts(t, hosts),
      }),
      effect: SaveEffects.NEITHER,
      opener: saveRef.current ?? undefined,
      send: () =>
        sendMarked(() =>
          setJiraLinkHosts({ hosts, readRevision: base.revision }),
        ),
      onSaved: (answer) => {
        const reading = { value: answer.hosts, revision: answer.revision };
        writeSaved(reading);
        setOwnSave(reading);
        const settled = settleSaved(committedState.current, sentDraft, reading);
        // Focus moves only onto a form that is done; one still being typed in keeps it.
        if (settled.edit === undefined) {
          pendingFocus.current = { kind: "add" };
        }
        setState(settled);
      },
      onFailed: settleRefusal,
    });
  }

  /** A save on the wire keeps the form open. */
  function close(): void {
    if (sending) {
      return;
    }
    discard();
    setOpen(false);
    editRef.current?.focus();
  }

  function toggle(): void {
    if (open) {
      close();
      return;
    }
    setOpen(true);
  }

  function keepTheirs(): void {
    if (outcome?.kind !== RowOutcomeKinds.STALE) {
      return;
    }
    pendingFocus.current = { kind: "add" };
    setState(CLEAN_ROW);
  }

  function reviewOwn(): void {
    pendingFocus.current = { kind: "add" };
    setState(clearOutcome);
  }

  const stale =
    outcome?.kind === RowOutcomeKinds.STALE && checked.ok
      ? {
          theirs: describeLinkHosts(t, outcome.theirs),
          mine: describeLinkHosts(t, checked.value),
        }
      : undefined;

  return {
    open,
    editRef,
    draft,
    dirty,
    /** Each rule the draft breaks; shown only once it differs from what is saved. */
    problems: dirty && !checked.ok ? checked.problems : undefined,
    savable: checked.ok,
    saved: outcome?.kind === RowOutcomeKinds.SAVED,
    sending,
    stale,
    problem:
      outcome?.kind === RowOutcomeKinds.PROBLEM ? outcome.notice : undefined,
    addHost,
    editHost,
    removeHost,
    registerHostField,
    submit,
    close,
    toggle,
    keepTheirs,
    reviewOwn,
  };
}
