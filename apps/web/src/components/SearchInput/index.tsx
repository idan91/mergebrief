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
 * draws the box, a flex row, and its focus ring.
 */
export function SearchInput({
  value,
  id,
  label,
  placeholder,
  clearLabel,
  focusKey,
  maxLength,
  inputRef,
  onChange,
  onKeyDown,
  onCompositionStart,
  onCompositionEnd,
  onClear,
}: SearchInputProps) {
  const showsKeyHint = value === "" && focusKey !== undefined;

  return (
    <>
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
        id={id}
        maxLength={maxLength}
        placeholder={placeholder}
        ref={inputRef}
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
      {value === "" ? null : (
        <IconButton label={clearLabel} onClick={onClear}>
          <Icon name={IconNames.X} size={IconSizes.SM} />
        </IconButton>
      )}
    </>
  );
}
