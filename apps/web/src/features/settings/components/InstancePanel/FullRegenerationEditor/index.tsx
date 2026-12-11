import { useId } from "react";
import { useTranslation } from "react-i18next";

import { Dropdown } from "@web/components/Dropdown";
import { KnobDefault } from "../KnobDefault";
import { SaveOutcome } from "../SaveOutcome";
import { SettingRow } from "../SettingRow";
import {
  FULL_REGENERATION_OPTION_KEYS,
  FULL_REGENERATION_ORDER,
} from "./consts";
import {
  useFullRegenerationEditorFacade,
  type FullRegenerationEditorOptions,
} from "./useFullRegenerationEditorFacade";
import styles from "./FullRegenerationEditor.module.scss";

export interface FullRegenerationEditorProps extends FullRegenerationEditorOptions {
  /** The config file's dotted key still set for this key, which is no longer read. */
  leftover: string | undefined;
}

/** When a new revision is briefed from scratch, as a row an Operator edits: a word from a menu, saved on its own. */
export function FullRegenerationEditor({
  leftover,
  ...options
}: FullRegenerationEditorProps) {
  const { t } = useTranslation();
  const triggerId = useId();
  const labelId = useId();
  const hintId = useId();
  const { row, mobile, choose } = useFullRegenerationEditorFacade(options);
  const label = t("instance.key.fullRegeneration");
  const chosen = row.draft;

  const items = FULL_REGENERATION_ORDER.map((word) => (
    <Dropdown.Item key={word} value={word}>
      {t(FULL_REGENERATION_OPTION_KEYS[word])}
    </Dropdown.Item>
  ));

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        row.submit();
      }}
    >
      <SettingRow
        below={
          <SaveOutcome
            busy={options.saver.busy}
            dirty={row.dirty}
            problem={row.problem}
            savable
            saved={row.saved}
            saveRef={row.saveRef}
            sending={row.sending}
            stale={row.stale}
            onCancel={row.cancel}
            onKeep={row.keepTheirs}
            onReview={row.reviewOwn}
          />
        }
        controlId={triggerId}
        hint={t("instance.knobs.fullRegeneration.hint")}
        hintId={hintId}
        label={label}
        labelId={labelId}
        leftover={leftover}
      >
        <div className={styles["controls"]}>
          <div className={styles["menu"]}>
            <Dropdown value={chosen} onValueChange={choose}>
              <Dropdown.FieldTrigger
                describedBy={hintId}
                id={triggerId}
                labelId={labelId}
                placeholder={t("instance.value.builtIn")}
                ref={row.controlRef}
              >
                {chosen === undefined
                  ? undefined
                  : t(FULL_REGENERATION_OPTION_KEYS[chosen])}
              </Dropdown.FieldTrigger>
              {mobile ? (
                <Dropdown.Content label={label} sheet>
                  {items}
                </Dropdown.Content>
              ) : (
                <Dropdown.Content label={label}>{items}</Dropdown.Content>
              )}
            </Dropdown>
          </div>
          <KnobDefault
            atDefault={row.atDefault}
            busy={options.saver.busy || row.sending}
            label={label}
            marksDefault={false}
            onUseDefault={row.restoreDefault}
          />
        </div>
      </SettingRow>
    </form>
  );
}
