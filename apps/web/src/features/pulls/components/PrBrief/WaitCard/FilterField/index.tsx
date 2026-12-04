import {
  useId,
  type ChangeEvent,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { useTranslation } from "react-i18next";

import { SearchInput } from "@web/components/SearchInput";
import { useSingleKeyShortcutsOn } from "@web/components/ShortcutsModal/useSingleKeyShortcutsOn";
import { FILTER_FOCUS_KEY } from "../files-reading/consts";
import styles from "./FilterField.module.scss";

export interface FilterFieldProps {
  value: string;
  onChange: (text: string) => void;
  /** The input, for the page key that hands focus to it. */
  fieldRef: RefObject<HTMLInputElement | null>;
  /** No files to filter yet: the field shows, unavailable, where it will be used. */
  disabled?: boolean;
}

/**
 * The path filter over a PR's changed files. A slash hint at rest gives way
 * to a clear button; Escape empties the field, then leaves it. An unavailable
 * field keeps its text, so Escape only leaves it. The box is the field's
 * label, so a click anywhere in it lands in the field.
 */
export function FilterField({
  value,
  onChange,
  fieldRef,
  disabled = false,
}: FilterFieldProps) {
  const { t } = useTranslation();
  const fieldId = useId();
  const label = t("pulls.wait.files.filter");
  const singleKeysOn = useSingleKeyShortcutsOn();
  const takesFocusKey = singleKeysOn && !disabled;
  const focusKey = takesFocusKey ? FILTER_FOCUS_KEY : undefined;
  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    onChange(event.target.value);
  };
  const clear = () => {
    onChange("");
    fieldRef.current?.focus();
  };
  const pressKey = (event: KeyboardEvent<HTMLInputElement>) => {
    // Escape cancels an IME candidate first; that press is not the field's.
    if (event.key !== "Escape" || event.nativeEvent.isComposing) {
      return;
    }
    if (value === "" || disabled) {
      fieldRef.current?.blur();
      return;
    }
    event.preventDefault();
    clear();
  };

  return (
    <search className={styles["search"]}>
      <label className={styles["field"]} htmlFor={fieldId}>
        <span className="sr-only">{label}</span>
        <SearchInput
          clearLabel={t("pulls.wait.files.clearFilter")}
          disabled={disabled}
          focusKey={focusKey}
          id={fieldId}
          inputRef={fieldRef}
          label={label}
          placeholder={label}
          value={value}
          onChange={handleChange}
          onClear={clear}
          onKeyDown={pressKey}
        />
      </label>
    </search>
  );
}
