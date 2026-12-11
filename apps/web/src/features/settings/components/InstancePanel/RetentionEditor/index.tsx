import { useId, useRef } from "react";
import { useTranslation } from "react-i18next";

import { Dropdown } from "@web/components/Dropdown";
import { SaveOutcome } from "../SaveOutcome";
import { SettingRow } from "../SettingRow";
import type { SettingSaver } from "../setting-save/types";
import type { ValueReading } from "../value-save/types";
import { FOREVER_OPTION } from "./consts";
import { RetentionConfirm } from "./RetentionConfirm";
import type { RetentionDays, RetentionSpec } from "./types";
import { useRetentionEditorFacade } from "./useRetentionEditorFacade";
import { describeRetention } from "./utils";
import styles from "./RetentionEditor.module.scss";

export interface RetentionEditorProps {
  spec: RetentionSpec;
  /** The window as the config read holds it, with the read's revision. */
  saved: ValueReading<RetentionDays>;
  /** The config file's dotted key still set for the window, which is no longer read. */
  leftover: string | undefined;
  /** The panel's one save. */
  saver: SettingSaver;
  /** Reads the config again; false when the read failed. */
  refreshConfig: () => Promise<boolean>;
}

/** One retention window as a row an Operator edits: a window from a menu, or keep forever. A shorter window asks to be typed back before it saves. */
export function RetentionEditor({
  spec,
  saved,
  leftover,
  saver,
  refreshConfig,
}: RetentionEditorProps) {
  const { t } = useTranslation();
  const triggerId = useId();
  const labelId = useId();
  const hintId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const row = useRetentionEditorFacade({
    spec,
    saved,
    saver,
    refreshConfig,
    triggerRef,
    saveRef,
    confirmRef,
  });
  const label = t(spec.labelKey);

  const items = [
    ...row.days.map((days) => (
      <Dropdown.Item key={days} value={String(days)}>
        {describeRetention(t, days)}
      </Dropdown.Item>
    )),
    <Dropdown.Item key={FOREVER_OPTION} value={FOREVER_OPTION}>
      {describeRetention(t, null)}
    </Dropdown.Item>,
  ];

  const below = row.confirming ? (
    <RetentionConfirm
      busy={saver.busy}
      confirmRef={confirmRef}
      confirmed={row.confirmed}
      erases={row.erases}
      phrase={row.phrase}
      problem={row.problem}
      sending={row.sending}
      typed={row.typed}
      onCancel={row.cancel}
      onType={row.setTyped}
    />
  ) : (
    <SaveOutcome
      busy={saver.busy}
      dirty={row.dirty}
      problem={row.problem}
      savable
      saved={row.saved}
      saveRef={saveRef}
      sending={row.sending}
      stale={row.stale}
      onCancel={row.cancel}
      onKeep={row.keepTheirs}
      onReview={row.reviewOwn}
    />
  );

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        row.submit();
      }}
    >
      <SettingRow
        below={below}
        controlId={triggerId}
        hint={t(spec.hintKey)}
        hintId={hintId}
        label={label}
        labelId={labelId}
        leftover={leftover}
      >
        <div className={styles["menu"]}>
          <Dropdown value={row.draft} onValueChange={row.choose}>
            <Dropdown.FieldTrigger
              describedBy={hintId}
              id={triggerId}
              labelId={labelId}
              placeholder={describeRetention(t, null)}
              ref={triggerRef}
            >
              {describeRetention(t, row.chosenDays)}
            </Dropdown.FieldTrigger>
            {row.mobile ? (
              <Dropdown.Content label={label} sheet>
                {items}
              </Dropdown.Content>
            ) : (
              <Dropdown.Content label={label}>{items}</Dropdown.Content>
            )}
          </Dropdown>
        </div>
      </SettingRow>
    </form>
  );
}
