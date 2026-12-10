import type {
  ChangeEvent,
  CompositionEvent,
  KeyboardEvent,
  RefObject,
} from "react";

import { Icon } from "../Icon";
import { IconNames, IconSizes } from "../Icon/types";
import { IconButton } from "../IconButton";
import { Kbd, KbdSizes } from "../Kbd";
import styles from "./SearchInput.module.scss";

/** The list an input filters, where its rows stay out of the focus order. */
export interface SearchInputList {
  /** The listbox's id. */
  readonly id: string;
  /** The row the arrows are on. Absent while the list holds none. */
  readonly activeRowId: string | undefined;
}

export interface SearchInputProps {
  value: string;
  /** The input's id, for a caller whose box is its `<label>`. */
  id?: string | undefined;
  /** The input's accessible name. */
  label: string;
  placeholder: string;
  clearLabel: string;
  /** The key that hands focus to the input: named to assistive tech, and hinted while the input is empty. */
  focusKey?: string | undefined;
  maxLength?: number | undefined;
  /** Makes the input a combobox over this list; without it, a plain search box. */
  list?: SearchInputList | undefined;
  /** Nothing to search yet: the input reads as unavailable and takes focus, but no text. */
  disabled?: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  onCompositionStart?:
    | ((event: CompositionEvent<HTMLInputElement>) => void)
    | undefined;
  onCompositionEnd?:
    | ((event: CompositionEvent<HTMLInputElement>) => void)
    | undefined;
  onClear: () => void;
}

/**
 * What a search box holds: the magnifier, the input, and after it the focus
 * key's hint while empty or a clear button once it holds text. The caller
 * draws the box, a flex row, and its focus ring, and dims the box's own fill
 * while the input is disabled. Given a `list`, the input is the combobox
 * over it: focus stays here and the list's active row is named to it.
 */
export function SearchInput({
  value,
  id,
  label,
  placeholder,
  clearLabel,
  focusKey,
  maxLength,
  list,
  disabled = false,
  inputRef,
  onChange,
  onKeyDown,
  onCompositionStart,
  onCompositionEnd,
  onClear,
}: SearchInputProps) {
  const showsKeyHint = value === "" && focusKey !== undefined;
  const showsClear = value !== "" && !disabled;
  const unavailable = disabled ? true : undefined;
  const filtersList = list !== undefined;

  return (
    <>
      <Icon
        className={styles["icon"]}
        name={IconNames.MAGNIFYING_GLASS}
        size={IconSizes.SM}
      />
      <input
        aria-activedescendant={list?.activeRowId}
        aria-autocomplete={filtersList ? "list" : undefined}
        aria-controls={list?.id}
        aria-disabled={unavailable}
        aria-expanded={filtersList ? true : undefined}
        aria-keyshortcuts={focusKey}
        aria-label={label}
        autoComplete="off"
        className={styles["input"]}
        enterKeyHint="search"
        id={id}
        maxLength={maxLength}
        placeholder={placeholder}
        readOnly={disabled}
        ref={inputRef}
        role={filtersList ? "combobox" : undefined}
        spellCheck={false}
        type="search"
        value={value}
        onChange={onChange}
        onCompositionEnd={onCompositionEnd}
        onCompositionStart={onCompositionStart}
        onKeyDown={onKeyDown}
      />
      {showsKeyHint ? (
        <span aria-hidden="true" className={styles["hint"]}>
          <Kbd size={KbdSizes.SM}>{focusKey}</Kbd>
        </span>
      ) : null}
      {showsClear ? (
        <IconButton label={clearLabel} onClick={onClear}>
          <Icon name={IconNames.X} size={IconSizes.SM} />
        </IconButton>
      ) : null}
    </>
  );
}
