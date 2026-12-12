import { useId } from "react";
import { useTranslation } from "react-i18next";

import { NumberField } from "../../../NumberField";
import { NumberKeypads } from "../../../NumberField/types";
import {
  MEASURE_INLINE_KEYS,
  MEASURE_NAME_KEYS,
  MEASURE_ORDER,
} from "../../consts";
import { readBound } from "../../stored-block";
import { BOUND_END_ORDER, BOUND_LABEL_KEYS } from "./consts";
import type { SizeValues } from "./types";
import { readSizeText, typeSizeText } from "./utils";
import styles from "./SizeEditor.module.scss";

export interface SizeEditorProps {
  values: SizeValues;
  onChange: (values: SizeValues) => void;
}

/**
 * At least and at most for each measure; an empty field sets no limit. Each
 * field keeps its text as typed; text that is not a whole number stays in
 * its field under the reason and leaves its bound as it was.
 */
export function SizeEditor({ values, onChange }: SizeEditorProps) {
  const { t } = useTranslation();
  const hintId = useId();
  const fieldId = useId();

  return (
    <div className={styles["size"]}>
      {MEASURE_ORDER.map((measure) => (
        <fieldset key={measure} className={styles["measure"]}>
          <legend className={styles["legend"]}>
            {t(MEASURE_NAME_KEYS[measure])}
          </legend>
          {BOUND_END_ORDER.map((end) => {
            const id = `${fieldId}-${measure}-${end}`;
            const text = readSizeText(values, measure, end);
            const refused = !readBound(text).ok;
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
                    refused
                      ? t("instance.triggerConditions.editor.sizeInvalid")
                      : undefined
                  }
                  ref={null}
                  unit={t(MEASURE_INLINE_KEYS[measure])}
                  value={text}
                  onEdit={(typed) => {
                    onChange(typeSizeText(values, measure, end, typed));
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
