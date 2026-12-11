import { decideRetentionEffect } from "contract";
import { useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { SaveEffects } from "types";

import { useMobileViewport } from "@web/hooks/useMobileViewport";
import { setRetention } from "../../../writes";
import type { SettingSaver } from "../setting-save/types";
import type { ValueReading } from "../value-save/types";
import { useValueSave } from "../value-save/useValueSave";
import { RETENTION_COPY } from "./consts";
import type { RetentionDays, RetentionSpec } from "./types";
import {
  buildRetentionCodec,
  describePurge,
  describeRetention,
  describeRetentionErasure,
  listRetentionDays,
  matchesConfirmation,
} from "./utils";

export interface RetentionEditorOptions {
  readonly spec: RetentionSpec;
  readonly saved: ValueReading<RetentionDays>;
  readonly saver: SettingSaver;
  readonly refreshConfig: () => Promise<boolean>;
  /** The menu's trigger, where focus lands after a save, a cancel, Keep and Review. */
  readonly triggerRef: RefObject<HTMLButtonElement | null>;
  readonly saveRef: RefObject<HTMLButtonElement | null>;
  readonly confirmRef: RefObject<HTMLButtonElement | null>;
}

/**
 * One retention window as its row edits it: a window chosen from a menu,
 * or keep forever. A shorter window, or a window after forever, lets the
 * next nightly purge erase rows it kept, so the row first asks the Operator
 * to type the window back, then the save asks for the host passphrase
 * where one is set. A longer window or forever saves with Save. Nothing is
 * erased by the save itself; the dialog's lines say so.
 */
export function useRetentionEditorFacade({
  spec,
  saved,
  saver,
  refreshConfig,
  triggerRef,
  saveRef,
  confirmRef,
}: RetentionEditorOptions) {
  const { t } = useTranslation();
  const mobile = useMobileViewport();
  const [typed, setTyped] = useState("");
  const codec = buildRetentionCodec(spec);

  const row = useValueSave({
    read: saved,
    codec,
    saver,
    copy: RETENTION_COPY,
    refreshConfig,
    summarise: (from, to) =>
      t("instance.retention.summary", {
        setting: t(spec.labelKey),
        from: describeRetention(t, from),
        to: describeRetention(t, to),
      }),
    readBack: (_from, to) => describeRetentionErasure(t, spec, to),
    decideEffect: decideRetentionEffect,
    send: (value, readRevision, passphrase) =>
      setRetention(spec.actionId, { value, readRevision }, passphrase),
    focusControl: () => {
      triggerRef.current?.focus();
    },
    onStoredChange: () => {
      setTyped("");
    },
  });

  const chosen = codec.parseDraft(row.draft);
  const chosenDays = chosen.ok ? chosen.value : row.stored;
  const shortens =
    row.dirty &&
    chosen.ok &&
    decideRetentionEffect(row.stored, chosen.value) === SaveEffects.LOOSENING;
  /** The typed confirmation stands in for Save while a shorter window waits, unless a stale refusal holds the row. */
  const confirming = shortens && row.stale === undefined;
  const phrase = describeRetention(t, chosenDays);
  const confirmed = matchesConfirmation(typed, phrase);

  function choose(value: string): void {
    setTyped("");
    row.edit(value);
  }

  function cancel(): void {
    setTyped("");
    row.cancel();
  }

  function submit(): void {
    if (confirming && !confirmed) {
      return;
    }
    const opener = confirming ? confirmRef.current : saveRef.current;
    row.save(opener ?? undefined);
  }

  const stale =
    row.stale === undefined
      ? undefined
      : {
          theirs: describeRetention(t, row.stale.theirs),
          mine: describeRetention(t, row.stale.mine),
        };

  return {
    mobile,
    draft: row.draft,
    /** The windows the menu offers, shortest first, before keep forever. */
    days: listRetentionDays(spec, [row.stored, chosenDays]),
    chosenDays,
    dirty: row.dirty,
    saved: row.saved,
    sending: row.sending,
    problem: row.problem,
    stale,
    confirming,
    phrase,
    /** What the next nightly purge erases under the chosen window. */
    erases: describePurge(t, spec, chosenDays),
    typed,
    confirmed,
    setTyped,
    choose,
    submit,
    cancel,
    keepTheirs: row.keepTheirs,
    reviewOwn: row.reviewOwn,
  };
}
