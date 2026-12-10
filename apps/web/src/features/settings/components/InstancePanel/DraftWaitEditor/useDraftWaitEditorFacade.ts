import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { SaveEffects } from "types";

import { setDraftDebounce } from "../../../writes";
import type { SettingSaver } from "../setting-save/types";
import type { ValueReading } from "../value-save/types";
import { useValueSave } from "../value-save/useValueSave";
import { DRAFT_WAIT_CODEC, DRAFT_WAIT_COPY } from "./consts";
import { describeWait, toWaitReading, type DraftWait } from "./utils";

export interface DraftWaitEditorOptions {
  readonly saved: ValueReading<DraftWait>;
  readonly saver: SettingSaver;
  readonly refreshConfig: () => Promise<boolean>;
  readonly fieldRef: RefObject<HTMLInputElement | null>;
  readonly saveRef: RefObject<HTMLButtonElement | null>;
}

/**
 * The draft wait as its row edits it: seconds, or an empty field for no
 * wait. A change to it neither loosens nor tightens the guard, so its save
 * never asks for the host passphrase. The wire says no wait as `null`.
 */
export function useDraftWaitEditorFacade({
  saved,
  saver,
  refreshConfig,
  fieldRef,
  saveRef,
}: DraftWaitEditorOptions) {
  const { t } = useTranslation();

  const row = useValueSave({
    read: saved,
    codec: DRAFT_WAIT_CODEC,
    saver,
    copy: DRAFT_WAIT_COPY,
    refreshConfig,
    summarise: (from, to) =>
      t("instance.draftWait.summary", {
        from: describeWait(t, from),
        to: describeWait(t, to),
      }),
    decideEffect: () => SaveEffects.NEITHER,
    send: async (value, readRevision) => {
      const body = { value: value ?? null, readRevision };
      return toWaitReading(await setDraftDebounce(body));
    },
    focusControl: () => {
      fieldRef.current?.focus();
    },
  });

  function submit(): void {
    row.save(saveRef.current ?? undefined);
  }

  const stale =
    row.stale === undefined
      ? undefined
      : {
          theirs: describeWait(t, row.stale.theirs),
          mine: describeWait(t, row.stale.mine),
        };

  return {
    draft: row.draft,
    dirty: row.dirty,
    invalid: row.invalid,
    saved: row.saved,
    sending: row.sending,
    problem: row.problem,
    stale,
    edit: row.edit,
    submit,
    cancel: row.cancel,
    keepTheirs: row.keepTheirs,
    reviewOwn: row.reviewOwn,
  };
}
