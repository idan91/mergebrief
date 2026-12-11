import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { SaveEffects } from "types";

import { setUpdateCheck } from "../../../writes";
import type { SettingSaver } from "../setting-save/types";
import type { ValueReading } from "../value-save/types";
import { useValueSave } from "../value-save/useValueSave";
import { UPDATE_CHECK_CODEC, UPDATE_CHECK_COPY } from "./consts";
import { describeUpdateCheck } from "./utils";

export interface UpdateCheckEditorOptions {
  readonly saved: ValueReading<boolean>;
  readonly saver: SettingSaver;
  readonly refreshConfig: () => Promise<boolean>;
  readonly boxRef: RefObject<HTMLInputElement | null>;
  readonly saveRef: RefObject<HTMLButtonElement | null>;
}

/**
 * The update check switch, saved the moment it changes. Neither way moves
 * the guard, so it never asks for the host passphrase. A refused save puts
 * the box back and says why beside it.
 */
export function useUpdateCheckEditorFacade({
  saved,
  saver,
  refreshConfig,
  boxRef,
  saveRef,
}: UpdateCheckEditorOptions) {
  const { t } = useTranslation();

  const row = useValueSave({
    read: saved,
    codec: UPDATE_CHECK_CODEC,
    saver,
    copy: UPDATE_CHECK_COPY,
    refreshConfig,
    summarise: (from, to) =>
      t("instance.updateCheck.summary", {
        from: describeUpdateCheck(t, from),
        to: describeUpdateCheck(t, to),
      }),
    decideEffect: () => SaveEffects.NEITHER,
    send: (value, readRevision) => setUpdateCheck({ value, readRevision }),
    focusControl: () => {
      boxRef.current?.focus();
    },
    revertsRefusedDraft: true,
  });

  function change(enabled: boolean): void {
    if (!saver.busy) {
      row.commit(enabled, boxRef.current ?? undefined);
    }
  }

  function submit(): void {
    row.save(saveRef.current ?? undefined);
  }

  const stale =
    row.stale === undefined
      ? undefined
      : {
          theirs: describeUpdateCheck(t, row.stale.theirs),
          mine: describeUpdateCheck(t, row.stale.mine),
        };

  return {
    draft: row.draft,
    dirty: row.dirty,
    saved: row.saved,
    sending: row.sending,
    problem: row.problem,
    dismissable: row.dismissable,
    stale,
    change,
    submit,
    cancel: row.cancel,
    dismiss: row.dismiss,
    keepTheirs: row.keepTheirs,
    reviewOwn: row.reviewOwn,
  };
}
