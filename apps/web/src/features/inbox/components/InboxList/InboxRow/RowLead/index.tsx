import clsx from "clsx";
import { useRef } from "react";
import { useTranslation } from "react-i18next";

import { Checkbox } from "@web/components/Checkbox";
import styles from "./RowLead.module.scss";

export interface RowLeadProps {
  className: string | undefined;
  /** The row's title, which names its checkbox. */
  title: string;
  selected: boolean;
  /** `range` is a shift-click. */
  onSelect: (checked: boolean, range: boolean) => void;
}

export function RowLead({
  className,
  title,
  selected,
  onSelect,
}: RowLeadProps) {
  const { t } = useTranslation();
  // The change event carries no modifier; the click before it does.
  const shiftRef = useRef(false);

  function handleChange(checked: boolean): void {
    onSelect(checked, shiftRef.current);
  }

  return (
    <span
      className={clsx(className, styles["slot"])}
      data-testid="inbox-row-lead"
      onClickCapture={(event) => {
        shiftRef.current = event.shiftKey;
      }}
    >
      <Checkbox
        ariaLabel={t("home.inbox.select.row", { title })}
        checked={selected}
        className={styles["checkbox"]}
        onChange={handleChange}
      />
    </span>
  );
}
