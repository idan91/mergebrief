import { MAX_NAME_CHARS } from "generators/trigger-conditions";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { IconButton } from "@web/components/IconButton";
import { useNameListFieldFacade } from "./useNameListFieldFacade";
import styles from "./NameListField.module.scss";

export interface NameListFieldProps {
  label: string;
  placeholder: string;
  names: readonly string[];
  onChange: (names: readonly string[]) => void;
}

/** Names typed one at a time, each listed with its own Remove; nothing is looked up. */
export function NameListField({
  label,
  placeholder,
  names,
  onChange,
}: NameListFieldProps) {
  const { t } = useTranslation();
  const fieldId = useId();
  const refusalId = useId();
  const field = useNameListFieldFacade(names, onChange);

  return (
    <div className={styles["field"]}>
      <label className={styles["label"]} htmlFor={fieldId}>
        {label}
      </label>
      {names.length === 0 ? null : (
        <ul aria-label={label} className={styles["names"]}>
          {names.map((name) => (
            <li key={name} className={styles["name"]}>
              <span className={styles["nameText"]}>{name}</span>
              <IconButton
                label={t("instance.triggerConditions.token.remove", { name })}
                onClick={() => {
                  field.remove(name);
                }}
              >
                <Icon name={IconNames.X} size={IconSizes.SM} />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      <input
        aria-describedby={refusalId}
        aria-invalid={field.refusal === undefined ? undefined : true}
        autoComplete="off"
        className={styles["input"]}
        enterKeyHint="done"
        id={fieldId}
        maxLength={MAX_NAME_CHARS}
        placeholder={placeholder}
        spellCheck={false}
        type="text"
        value={field.text}
        onBlur={field.add}
        onChange={(event) => {
          field.type(event.target.value);
        }}
        onKeyDown={field.press}
      />
      <p className={styles["refusal"]} id={refusalId} role="alert">
        {field.refusal === undefined
          ? null
          : t(field.refusal.key, field.refusal.values)}
      </p>
    </div>
  );
}
