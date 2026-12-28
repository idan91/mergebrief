import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import type { SaveEffect } from "types";

import { useCommittedRef } from "@web/hooks/useCommittedRef";
import { useUnsavedComposerText } from "@web/hooks/useUnsavedComposerGuard";
import { buildInstanceConfigQueryOptions } from "../../../queries";
import type { ReadBack, SettingSaver } from "../setting-save/types";
import type { ListNotice } from "../allowed-lists/types";
import {
  CLEAN_ROW,
  VALUE_CHANGED_UNREAD,
  VALUE_UNCONFIRMED,
  VALUE_UNCONFIRMED_REVERTED,
  VALUE_UNCONFIRMED_UNREAD,
} from "./consts";
import {
  RowOutcomeKinds,
  type RowState,
  type SavedValue,
  type ValueCodec,
  type ValueEdit,
  type ValueReading,
  type ValueSaveCopy,
} from "./types";
import {
  clearOutcome,
  editDraft,
  explainValueSaveFailure,
  isDirtyEdit,
  isStaleRefusal,
  markProblem,
  markStale,
  pickLatestReading,
  pickLiveEdit,
  readValueReading,
  settleSaved,
  withSavedValue,
} from "./utils";

export interface ValueSaveOptions<Draft, Value> {
  /** The setting as the config read holds it now. */
  readonly read: ValueReading<Value>;
  readonly codec: ValueCodec<Draft, Value>;
  readonly saver: SettingSaver;
  readonly copy: ValueSaveCopy;
  /** Reads the config again; false when the read failed. */
  readonly refreshConfig: () => Promise<boolean>;
  /** The change in words, for a dialog that holds it. */
  readonly summarise: (from: Value, to: Value) => string;
  /** Lines under the summary, for a change whose consequence a sentence would bury. */
  readonly readBack?: (from: Value, to: Value) => ReadBack;
  readonly decideEffect: (from: Value, to: Value) => SaveEffect;
  /** Sends the save and answers the value and revision now stored. */
  readonly send: (
    value: Value,
    readRevision: string,
    passphrase: string | undefined,
  ) => Promise<ValueReading<Value>>;
  /** Moves focus to the control that holds `value`, once the row has drawn it. */
  readonly focusControl: (value: Value) => void;
  /** Runs once the stored value moved: this row saved it, or a stale refusal's read found it changed. */
  readonly onStoredChange?: () => void;
  /** A refused save drops its draft, so a control that saves on change shows the stored value again. */
  readonly revertsRefusedDraft?: boolean;
}

/** A save refused as stale: the value stored meanwhile and the one typed here. */
export interface StaleValues<Value> {
  readonly theirs: Value;
  readonly mine: Value;
}

export interface ValueSaveState<Draft, Value> {
  /** The value stored now, as the row last read or saved it. */
  readonly stored: Value;
  /** What the row's controls hold. */
  readonly draft: Draft;
  readonly dirty: boolean;
  /** The draft breaks the setting's rule; Save is off and the row says the rule. */
  readonly invalid: boolean;
  readonly saved: boolean;
  /** Both values of a save refused as stale: the one now stored and the one still in the field. */
  readonly stale: StaleValues<Value> | undefined;
  readonly problem: ListNotice | undefined;
  /** The line under a control that went back to the stored value: it holds nothing the Operator could lose, so it may be dismissed. */
  readonly dismissable: boolean;
  /** This row's save is on the wire, or the read a refusal asks for. */
  readonly sending: boolean;
  readonly edit: (next: Draft) => void;
  readonly cancel: () => void;
  readonly save: (opener: HTMLElement | undefined) => void;
  readonly commit: (next: Draft, opener: HTMLElement | undefined) => void;
  readonly dismiss: () => void;
  readonly keepTheirs: () => void;
  readonly reviewOwn: () => void;
}

/**
 * One single-value setting as its row edits it. The row follows the config
 * read until something is typed; the draft then keeps the reading it began
 * on, and a save names that reading's revision, so a refetch neither wipes
 * a draft nor hides another Operator's change from the stale check. A save
 * refused as stale reads the config again and puts both values to the
 * Operator. Focus lands on the control holding the value after a save, a
 * cancel, a dismiss, Keep and Review; a refused save leaves it on Save.
 */
export function useValueSave<Draft, Value>(
  options: ValueSaveOptions<Draft, Value>,
): ValueSaveState<Draft, Value> {
  const { codec, saver, copy, refreshConfig } = options;
  const queryClient = useQueryClient();
  const configQuery = buildInstanceConfigQueryOptions();
  const [state, setState] = useState<RowState<Draft, Value>>(CLEAN_ROW);
  const [sending, setSending] = useState(false);
  // The answer to this row's last save, which stands until a read catches up with it.
  const [ownSave, setOwnSave] = useState<ValueReading<Value>>();
  const read = pickLatestReading(options.read, ownSave);
  const pendingFocus = useRef<SavedValue<Value> | undefined>(undefined);
  // A refused save settles after a read, and typing may have moved the draft meanwhile.
  const committedState = useCommittedRef(state);

  const isSame = codec.isSameValue ?? Object.is;
  const liveEdit = pickLiveEdit(state.edit, read, codec.parseDraft, isSame);
  const dirty =
    liveEdit !== undefined && isDirtyEdit(liveEdit, codec.parseDraft, isSame);
  const draft = liveEdit?.draft ?? codec.toDraft(read.value);
  const parsed = codec.parseDraft(draft);
  const outcome = state.outcome;
  const guardId = useId();
  useUnsavedComposerText(guardId, dirty);

  // The control may only take focus once this render has drawn it enabled.
  useEffect(() => {
    const pending = pendingFocus.current;
    if (pending === undefined) {
      return;
    }
    pendingFocus.current = undefined;
    options.focusControl(pending.value);
  });

  function edit(next: Draft): void {
    setState(editDraft(liveEdit, next, read));
  }

  function cancel(): void {
    if (sending) {
      return;
    }
    pendingFocus.current = { value: read.value };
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

  async function readFresh(): Promise<ValueReading<Value> | undefined> {
    const answered = await refreshConfig();
    const readout = answered
      ? queryClient.getQueryData(configQuery.queryKey)
      : undefined;
    return readout === undefined ? undefined : readValueReading(readout, codec);
  }

  async function settleStaleRefusal(): Promise<void> {
    const fresh = await sendMarked(readFresh);
    if (fresh === undefined) {
      setState((current) => markProblem(current, VALUE_CHANGED_UNREAD));
      return;
    }
    options.onStoredChange?.();
    const settled = markStale(
      committedState.current,
      fresh,
      codec.parseDraft,
      isSame,
    );
    if (settled.outcome === undefined) {
      pendingFocus.current = { value: fresh.value };
    }
    setState(settled);
  }

  function settleRefusal(error: unknown): void {
    if (isStaleRefusal(error)) {
      void settleStaleRefusal();
      return;
    }
    const notice = explainValueSaveFailure(error, copy);
    if (options.revertsRefusedDraft === true) {
      void settleRevert(notice);
      return;
    }
    setState((current) => markProblem(current, notice));
  }

  /**
   * A control that saves on change goes back to the stored value at once.
   * When nobody can tell whether the save landed, the config is read again
   * first, so the control shows what is stored and the line says so.
   */
  async function settleRevert(notice: ListNotice): Promise<void> {
    if (notice.key !== VALUE_UNCONFIRMED.key) {
      setState(markProblem(CLEAN_ROW, notice));
      return;
    }
    setState(CLEAN_ROW);
    const answered = await sendMarked(refreshConfig);
    const reread = answered
      ? VALUE_UNCONFIRMED_REVERTED
      : VALUE_UNCONFIRMED_UNREAD;
    // A change made while the read was out is the Operator's next move, and stands.
    setState((current) =>
      current.edit === undefined ? markProblem(current, reread) : current,
    );
  }

  function writeSaved(answer: ValueReading<Value>): void {
    queryClient.setQueryData(configQuery.queryKey, (current) =>
      current === undefined
        ? undefined
        : withSavedValue(current, codec, answer),
    );
    void queryClient.invalidateQueries({ queryKey: configQuery.queryKey });
  }

  function submit(
    sent: ValueEdit<Draft, Value>,
    opener: HTMLElement | undefined,
  ): void {
    const next = codec.parseDraft(sent.draft);
    const held = sending || saver.busy;
    if (!isDirtyEdit(sent, codec.parseDraft, isSame) || !next.ok || held) {
      return;
    }
    const { base } = sent;
    setState(clearOutcome);
    saver.submit({
      guardId,
      summary: options.summarise(base.value, next.value),
      readBack: options.readBack?.(base.value, next.value),
      effect: options.decideEffect(base.value, next.value),
      opener,
      send: (passphrase) =>
        sendMarked(() => options.send(next.value, base.revision, passphrase)),
      onSaved: (answer) => {
        writeSaved(answer);
        setOwnSave(answer);
        const settled = settleSaved(committedState.current, sent.draft, answer);
        // Focus moves only onto a row that is done; a row still being typed in keeps it.
        if (settled.edit === undefined) {
          pendingFocus.current = { value: answer.value };
        }
        setState(settled);
        options.onStoredChange?.();
      },
      onFailed: settleRefusal,
    });
  }

  function save(opener: HTMLElement | undefined): void {
    // Enter in the field is no answer to a stale refusal; its two buttons are.
    const awaitsChoice = outcome?.kind === RowOutcomeKinds.STALE;
    if (liveEdit === undefined || awaitsChoice) {
      return;
    }
    submit(liveEdit, opener);
  }

  /**
   * Puts `next` in the row and saves it at once: a control that saves on
   * change, or a way back to a value. While a save or the read after a
   * refusal is out, the click is dropped: it could not be sent, and the read
   * would settle over it.
   */
  function commit(next: Draft, opener: HTMLElement | undefined): void {
    if (sending || saver.busy) {
      return;
    }
    const changed = editDraft(liveEdit, next, read);
    setState(changed);
    if (changed.edit !== undefined) {
      submit(changed.edit, opener);
    }
  }

  /** Clears the line a reverted save left; the control it sat under takes focus. */
  function dismiss(): void {
    pendingFocus.current = { value: read.value };
    setState(clearOutcome);
  }

  function keepTheirs(): void {
    if (outcome?.kind !== RowOutcomeKinds.STALE) {
      return;
    }
    pendingFocus.current = { value: outcome.theirs };
    setState(CLEAN_ROW);
  }

  function reviewOwn(): void {
    if (!parsed.ok) {
      return;
    }
    pendingFocus.current = { value: parsed.value };
    setState(clearOutcome);
  }

  const staleOutcome =
    outcome?.kind === RowOutcomeKinds.STALE && parsed.ok
      ? { theirs: outcome.theirs, mine: parsed.value }
      : undefined;

  return {
    stored: read.value,
    draft,
    dirty,
    invalid: dirty && !parsed.ok,
    saved: outcome?.kind === RowOutcomeKinds.SAVED,
    stale: staleOutcome,
    problem:
      outcome?.kind === RowOutcomeKinds.PROBLEM ? outcome.notice : undefined,
    dismissable:
      options.revertsRefusedDraft === true &&
      outcome?.kind === RowOutcomeKinds.PROBLEM &&
      liveEdit === undefined,
    sending,
    edit,
    cancel,
    save,
    commit,
    dismiss,
    keepTheirs,
    reviewOwn,
  };
}
