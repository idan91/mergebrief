import { useQueryClient } from "@tanstack/react-query";
import { decideDailyCapEffect } from "contract";
import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { DailyCaps, type DailyCap } from "types";

import { buildSpendQueryOptions } from "../../../queries";
import { setDailyCap } from "../../../writes";
import type { SettingSaver } from "../setting-save/types";
import type { ValueReading } from "../value-save/types";
import { useValueSave } from "../value-save/useValueSave";
import { DAILY_CAP_CODEC, DAILY_CAP_COPY } from "./consts";
import { describeCap } from "./utils";

export interface DailyCapEditorOptions {
  readonly saved: ValueReading<DailyCap>;
  readonly saver: SettingSaver;
  readonly refreshConfig: () => Promise<boolean>;
  readonly fieldRef: RefObject<HTMLInputElement | null>;
  readonly checkboxRef: RefObject<HTMLInputElement | null>;
  readonly saveRef: RefObject<HTMLButtonElement | null>;
}

/**
 * The daily cap as its row edits it: a number, or no cap at all. Raising or
 * lifting the cap loosens the guard, so the save asks for the host
 * passphrase where one is set. A saved cap asks today's count again, since
 * the meter draws against it. Focus lands on the box when the cap is
 * unlimited, where the number field is off, and on the field otherwise.
 */
export function useDailyCapEditorFacade({
  saved,
  saver,
  refreshConfig,
  fieldRef,
  checkboxRef,
  saveRef,
}: DailyCapEditorOptions) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const row = useValueSave({
    read: saved,
    codec: DAILY_CAP_CODEC,
    saver,
    copy: DAILY_CAP_COPY,
    refreshConfig,
    summarise: (from, to) =>
      t("instance.dailyCap.summary", {
        from: describeCap(t, from),
        to: describeCap(t, to),
      }),
    decideEffect: decideDailyCapEffect,
    send: (value, readRevision, passphrase) =>
      setDailyCap({ value, readRevision }, passphrase),
    focusControl: (cap) => {
      const control =
        cap === DailyCaps.UNLIMITED ? checkboxRef.current : fieldRef.current;
      control?.focus();
    },
    onStoredChange: () => {
      const spendKey = buildSpendQueryOptions().queryKey;
      void queryClient.invalidateQueries({ queryKey: spendKey });
    },
  });

  function editText(text: string): void {
    row.edit({ text, unlimited: row.draft.unlimited });
  }

  function setUnlimited(unlimited: boolean): void {
    row.edit({ text: row.draft.text, unlimited });
  }

  function submit(): void {
    row.save(saveRef.current ?? undefined);
  }

  const stale =
    row.stale === undefined
      ? undefined
      : {
          theirs: describeCap(t, row.stale.theirs),
          mine: describeCap(t, row.stale.mine),
        };

  return {
    draft: row.draft,
    dirty: row.dirty,
    invalid: row.invalid,
    saved: row.saved,
    sending: row.sending,
    problem: row.problem,
    stale,
    editText,
    setUnlimited,
    submit,
    cancel: row.cancel,
    keepTheirs: row.keepTheirs,
    reviewOwn: row.reviewOwn,
  };
}
