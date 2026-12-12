import { useTranslation } from "react-i18next";

import { Button, ButtonSizes } from "@web/components/Button";
import type { EntryRow } from "../../allowed-lists/types";
import styles from "./AllowedEntry.module.scss";

export interface AllowedEntryProps {
  row: EntryRow;
  /** The panel's save is busy; the page sends one change at a time. */
  busy: boolean;
  /** The row's own Remove is the control focus returns to. */
  onRemove: (entryId: string, opener: HTMLElement) => void;
  /** Hands the list this row's Remove, so a removal can land focus on a neighbour. */
  onRegister: (entryId: string, button: HTMLButtonElement | null) => void;
}

/**
 * One listed entry. The stored login is plain text, not a profile link:
 * it is never looked up again, so after a rename it may name someone else.
 */
export function AllowedEntry({
  row,
  busy,
  onRemove,
  onRegister,
}: AllowedEntryProps) {
  const { t } = useTranslation();
  const removeLabel = row.removing
    ? t("instance.allowed.removing")
    : t("instance.allowed.remove");

  return (
    <li className={styles["row"]}>
      <div className={styles["text"]}>
        <span className={styles["name"]}>{row.name}</span>
        <span className={styles["detail"]}>{row.detail}</span>
      </div>
      <Button
        aria-label={t("instance.allowed.removeLabel", { name: row.name })}
        className={styles["remove"]}
        disabled={busy}
        loading={row.removing}
        ref={(button) => {
          onRegister(row.id, button);
        }}
        size={ButtonSizes.SM}
        onClick={(event) => {
          onRemove(row.id, event.currentTarget);
        }}
      >
        {removeLabel}
      </Button>
    </li>
  );
}
