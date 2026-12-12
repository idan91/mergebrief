import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { SaveEffects } from "types";

import type { SettingSaver } from "../setting-save/types";
import type { SavedValue } from "../value-save/types";
import { useValueSave } from "../value-save/useValueSave";
import type { KnobRow, KnobSpec } from "./types";

export interface KnobRowOptions<Draft, Value> {
  readonly spec: KnobSpec<Draft, Value>;
  /** The knob as the config read holds it; not set when the read sent no value. */
  readonly saved: SavedValue<Value | undefined>;
  /** The revision of the config read. */
  readonly revision: string;
  readonly saver: SettingSaver;
  readonly refreshConfig: () => Promise<boolean>;
}

/**
 * One generator knob or CLI timer as its row edits it, through the panel's
 * one save. No knob moves a guard, so a save asks for the fresh sign-in and
 * never the host passphrase. Not set saves as `null`. Focus lands on the
 * row's control after a save, a cancel, Keep and Review.
 */
export function useKnobRow<
  Draft,
  Value,
  Control extends HTMLElement = HTMLInputElement,
>({
  spec,
  saved,
  revision,
  saver,
  refreshConfig,
}: KnobRowOptions<Draft, Value>): KnobRow<Draft, Control> {
  const { t } = useTranslation();
  const controlRef = useRef<Control>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const label = t(spec.labelKey);

  function describe(value: Value | undefined): string {
    return value === undefined
      ? t("instance.knobs.defaultValue")
      : spec.describe(t, value);
  }

  const row = useValueSave({
    read: { value: saved.value, revision },
    codec: spec.codec,
    saver,
    copy: spec.copy,
    refreshConfig,
    summarise: (from, to) =>
      t("instance.knobs.summary", {
        label,
        from: describe(from),
        to: describe(to),
      }),
    decideEffect: () => SaveEffects.NEITHER,
    send: async (value, readRevision) => {
      const answer = await spec.send(value, readRevision);
      return { value, revision: answer.revision };
    },
    focusControl: () => {
      controlRef.current?.focus();
    },
    revertsRefusedDraft: spec.savesOnChange,
  });

  function opener(): HTMLElement | undefined {
    return controlRef.current ?? undefined;
  }

  const stale =
    row.stale === undefined
      ? undefined
      : { theirs: describe(row.stale.theirs), mine: describe(row.stale.mine) };
  // A line under a control that went back holds nothing to lose, so it does not hold the disclosure.
  const asksOperator =
    (row.problem !== undefined && !row.dismissable) || stale !== undefined;

  return {
    draft: row.draft,
    atDefault: row.stored === undefined,
    dirty: row.dirty,
    invalid: row.invalid,
    saved: row.saved,
    sending: row.sending,
    problem: row.problem,
    dismissable: row.dismissable,
    stale,
    held: row.dirty || row.sending || asksOperator,
    controlRef,
    saveRef,
    edit: row.edit,
    submit: () => {
      row.save(saveRef.current ?? undefined);
    },
    commit: (draft) => {
      row.commit(draft, opener());
    },
    restoreDefault: () => {
      row.commit(spec.codec.toDraft(undefined), opener());
    },
    cancel: row.cancel,
    dismiss: row.dismiss,
    keepTheirs: row.keepTheirs,
    reviewOwn: row.reviewOwn,
  };
}
