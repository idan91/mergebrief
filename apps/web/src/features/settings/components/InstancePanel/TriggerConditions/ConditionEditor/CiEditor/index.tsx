import { CiModes, type CiSetting } from "generators/trigger-conditions";
import { useTranslation } from "react-i18next";

import {
  SegmentedControl,
  SegmentedDensities,
} from "@web/components/SegmentedControl";
import { NameListField } from "../NameListField";
import styles from "./CiEditor.module.scss";

export interface CiEditorProps {
  ci: CiSetting;
  onChange: (ci: CiSetting) => void;
}

/** The checks a push waits for: the ones the base branch requires, or ones named here. */
export function CiEditor({ ci, onChange }: CiEditorProps) {
  const { t } = useTranslation();
  const options = [
    {
      value: CiModes.REQUIRED,
      label: t("instance.triggerConditions.editor.ciRequired"),
    },
    {
      value: CiModes.NAMED,
      label: t("instance.triggerConditions.editor.ciNamed"),
    },
  ];

  return (
    <div className={styles["ci"]}>
      <SegmentedControl
        className={styles["mode"]}
        density={SegmentedDensities.FIELD}
        legend={t("instance.triggerConditions.editor.ciLegend")}
        name="ci-mode"
        options={options}
        showLegend
        value={ci.mode}
        onChange={(mode) => {
          onChange(mode === CiModes.NAMED ? { mode, checks: [] } : { mode });
        }}
      />
      {ci.mode === CiModes.NAMED ? (
        <NameListField
          label={t("instance.triggerConditions.editor.checks")}
          names={ci.checks}
          placeholder={t("instance.triggerConditions.editor.checksPlaceholder")}
          onChange={(checks) => {
            onChange({ mode: CiModes.NAMED, checks });
          }}
        />
      ) : (
        <p className={styles["hint"]}>
          {t("instance.triggerConditions.editor.ciRequiredHint")}
        </p>
      )}
    </div>
  );
}
