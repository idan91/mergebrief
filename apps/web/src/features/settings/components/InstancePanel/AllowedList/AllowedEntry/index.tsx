import { useTranslation } from "react-i18next";

import type { EntryRow } from "../../allowed-lists/types";
import { AllowedRow } from "../../AllowedRow";
import { RemoveButton } from "../../RemoveButton";

export interface AllowedEntryProps {
  row: EntryRow;
  /** The panel's save is busy; the page sends one change at a time. */
  busy: boolean;
  /** Asks for the removal; the row's own trash control is where focus returns when it is kept. */
  onRemove: (entryId: string, opener: HTMLElement) => void;
  /** Hands the list this row's trash control, so a removal can land focus on a neighbour. */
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

  return (
    <AllowedRow detail={row.detail} name={row.name}>
      <RemoveButton
        disabled={busy}
        label={t("instance.allowed.removeLabel", { name: row.name })}
        removing={row.removing}
        onRegister={(button) => {
          onRegister(row.id, button);
        }}
        onRemove={(opener) => {
          onRemove(row.id, opener);
        }}
      />
    </AllowedRow>
  );
}
