import { useTranslation } from "react-i18next";

import styles from "./ModelInput.module.scss";

export interface ModelInputProps {
  id: string;
  value: string;
  /** The provider needs a model; empty breaks its rule. */
  required: boolean;
  invalid: boolean;
  describedBy: string | undefined;
  onChange: (model: string) => void;
}

/** A model id typed by hand, for a provider with no list to pick from. */
export function ModelInput({
  id,
  value,
  required,
  invalid,
  describedBy,
  onChange,
}: ModelInputProps) {
  const { t } = useTranslation();
  const placeholder = required
    ? t("instance.generator.modelPick")
    : t("instance.generator.modelDefault");

  return (
    <input
      aria-describedby={describedBy}
      aria-invalid={invalid ? true : undefined}
      autoCapitalize="off"
      autoComplete="off"
      className={styles["input"]}
      id={id}
      placeholder={placeholder}
      required={required}
      spellCheck={false}
      type="text"
      value={value}
      onChange={(event) => {
        onChange(event.target.value);
      }}
    />
  );
}
