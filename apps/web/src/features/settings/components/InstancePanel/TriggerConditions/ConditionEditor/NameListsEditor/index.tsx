import type { NameListSetting } from "generators/trigger-conditions";
import { useTranslation } from "react-i18next";

import { NAME_LIST_FIELD_KEYS } from "../../consts";
import type { NameListKind } from "../../types";
import { NameListField } from "../NameListField";
import styles from "./NameListsEditor.module.scss";

export interface NameListsEditorProps {
  kind: NameListKind;
  lists: NameListSetting;
  onChange: (lists: NameListSetting) => void;
}

/** The names one of which a pull request must have, and the names it must not. */
export function NameListsEditor({
  kind,
  lists,
  onChange,
}: NameListsEditorProps) {
  const { t } = useTranslation();
  const keys = NAME_LIST_FIELD_KEYS[kind];
  const placeholder = t(keys.placeholder);

  return (
    <div className={styles["lists"]}>
      <NameListField
        label={t(keys.include)}
        names={lists.include}
        placeholder={placeholder}
        onChange={(include) => {
          onChange({ ...lists, include });
        }}
      />
      <NameListField
        label={t(keys.exclude)}
        names={lists.exclude}
        placeholder={placeholder}
        onChange={(exclude) => {
          onChange({ ...lists, exclude });
        }}
      />
      <p className={styles["hint"]}>
        {t("instance.triggerConditions.editor.listsHint")}
      </p>
    </div>
  );
}
