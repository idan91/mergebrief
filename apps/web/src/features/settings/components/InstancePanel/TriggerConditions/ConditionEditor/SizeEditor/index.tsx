import { useId } from "react";
import { useTranslation } from "react-i18next";

import { NumberField, NumberKeypads } from "../../../NumberField";
import {
  MEASURE_INLINE_KEYS,
  MEASURE_NAME_KEYS,
  MEASURE_ORDER,
} from "../../consts";
import type { ConditionValues } from "../../types";
import { BOUND_END_ORDER, BOUND_LABEL_KEYS } from "./consts";
import { useSizeEditorFacade } from "./useSizeEditorFacade";
import styles from "./SizeEditor.module.scss";

export interface SizeEditorProps {
  size: ConditionValues["size"];
  onChange: (size: ConditionValues["size"]) => void;
}

/** At least and at most for each measure; an empty field sets no limit. */
export function SizeEditor({ size, onChange }: SizeEditorProps) {
  const { t } = useTranslation();
  const hintId = useId();
  const fieldId = useId();
  const editor = useSizeEditorFacade(size, onChange);

  return (
    <div className={styles["size"]}>
      {MEASURE_ORDER.map((measure) => (
        <fieldset key={measure} className={styles["measure"]}>
          <legend className={styles["legend"]}>
            {t(MEASURE_NAME_KEYS[measure])}
          </legend>
          {BOUND_END_ORDER.map((end) => {
            const id = `${fieldId}-${measure}-${end}`;
            return (
              <div key={end} className={styles["bound"]}>
                <label className={styles["label"]} htmlFor={id}>
                  {t(BOUND_LABEL_KEYS[end])}
                </label>
                <NumberField
                  hintId={hintId}
                  id={id}
                  keypad={NumberKeypads.WHOLE}
                  problem={
                    editor.isRefused(measure, end)
                      ? t("instance.triggerConditions.editor.sizeInvalid")
                      : undefined
                  }
                  ref={null}
                  unit={t(MEASURE_INLINE_KEYS[measure])}
                  value={editor.readText(measure, end)}
                  onEdit={(text) => {
                    editor.edit(measure, end, text);
                  }}
                />
              </div>
            );
          })}
        </fieldset>
      ))}
      <p className={styles["hint"]} id={hintId}>
        {t("instance.triggerConditions.editor.sizeHint")}
      </p>
    </div>
  );
}
