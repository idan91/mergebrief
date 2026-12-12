import { useId, type ReactNode, type Ref } from "react";

import { Icon } from "../../Icon";
import { IconNames, IconSizes } from "../../Icon/types";
import { PopoverTrigger } from "../../Popover/Trigger";
import styles from "./FieldTrigger.module.scss";

export interface DropdownFieldTriggerProps {
  /** The id a visible `label` names it by. */
  id?: string | undefined;
  /** The visible label's id: the trigger reads as the label, then what it holds. */
  labelId: string;
  /** What the field holds; absent shows `placeholder`. */
  children?: ReactNode;
  placeholder: string;
  /** A mark before what it holds, such as the chosen option's own. */
  glyph?: ReactNode;
  /** Ids of the lines that describe the field, such as its hint or a refusal. */
  describedBy?: string | undefined;
  ref?: Ref<HTMLButtonElement>;
}

/**
 * A trigger drawn as a form field: the chosen option's glyph and label, and
 * a caret. It names itself by its label and its value, as a select does.
 */
export function DropdownFieldTrigger({
  id,
  labelId,
  children,
  placeholder,
  glyph,
  describedBy,
  ref,
}: DropdownFieldTriggerProps) {
  const valueId = useId();
  const empty = children === undefined;

  return (
    <PopoverTrigger>
      <button
        aria-describedby={describedBy}
        aria-labelledby={`${labelId} ${valueId}`}
        className={styles["field"]}
        data-state={empty ? "empty" : undefined}
        id={id}
        ref={ref}
        type="button"
      >
        {glyph === undefined ? null : (
          <span aria-hidden="true" className={styles["glyph"]}>
            {glyph}
          </span>
        )}
        <span className={styles["value"]} id={valueId}>
          {empty ? placeholder : children}
        </span>
        <Icon
          className={styles["caret"]}
          name={IconNames.CARET_DOWN}
          size={IconSizes.MD}
        />
      </button>
    </PopoverTrigger>
  );
}
