import type { ChangeEvent, KeyboardEvent, RefObject } from "react";
import { useTranslation } from "react-i18next";

import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { IconButton } from "@web/components/IconButton";
import { Kbd, KbdSizes } from "@web/components/Kbd";
import { useSingleKeyShortcutsOn } from "@web/components/ShortcutsModal/useSingleKeyShortcutsOn";
import { FILTER_FOCUS_KEY } from "../files-reading/consts";
import styles from "./FilterField.module.scss";

export interface FilterFieldProps {
  value: string;
  onChange: (text: string) => void;
  /** The input, for the page key that hands focus to it. */
  fieldRef: RefObject<HTMLInputElement | null>;
}

/**
 * The path filter over a PR's changed files. A slash hint at rest gives way
 * to a clear button; Escape empties the field, then leaves it. The box is the
 * field's label, so a click anywhere in it lands in the field.
 */
export function FilterField({ value, onChange, fieldRef }: FilterFieldProps) {
  const { t } = useTranslation();
  const label = t("pulls.wait.files.filter");
  const focusKey = useSingleKeyShortcutsOn() ? FILTER_FOCUS_KEY : undefined;
  const showsKeyHint = value === "" && focusKey !== undefined;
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
    if (value === "") {
      fieldRef.current?.blur();
      return;
    }
    event.preventDefault();
    clear();
  };

  return (
    <search className={styles["search"]}>
      <label className={styles["field"]}>
        <Icon
          className={styles["icon"]}
          name={IconNames.MAGNIFYING_GLASS}
          size={IconSizes.SM}
        />
        <input
          aria-keyshortcuts={focusKey}
          aria-label={label}
          autoComplete="off"
          className={styles["input"]}
          enterKeyHint="search"
          placeholder={label}
          ref={fieldRef}
          spellCheck={false}
          type="search"
          value={value}
          onChange={handleChange}
          onKeyDown={pressKey}
        />
        {showsKeyHint ? (
          <span aria-hidden="true" className={styles["hint"]}>
            <Kbd size={KbdSizes.SM}>{focusKey}</Kbd>
          </span>
        ) : null}
        {value === "" ? null : (
          <IconButton label={t("pulls.wait.files.clearFilter")} onClick={clear}>
            <Icon name={IconNames.X} size={IconSizes.SM} />
          </IconButton>
        )}
      </label>
    </search>
  );
}
