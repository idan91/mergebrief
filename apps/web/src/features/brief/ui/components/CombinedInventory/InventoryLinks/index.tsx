import { useTranslation } from "react-i18next";

import { RowButton, RowButtonVariants } from "@web/components/RowButton";
import type { JumpFromSidebar } from "../../BriefView/Sidebar/types";
import { InventoryDisclosure } from "../InventoryDisclosure";
import type { InventoryGroup } from "../types";
import styles from "./InventoryLinks.module.scss";

export interface InventoryLinksProps {
  groups: readonly InventoryGroup[];
  jumpToGroup: JumpFromSidebar;
  searching?: boolean;
}

export function InventoryLinks({
  groups,
  jumpToGroup,
  searching = false,
}: InventoryLinksProps) {
  const { t } = useTranslation();
  const additional = groups.filter((entry) => entry.additional);
  const remaining = groups.filter((entry) => !entry.additional);
  const showAdditional = additional.length > 0;
  if (!groups.length) {
    return null;
  }

  return (
    <div className={styles["links"]}>
      {showAdditional ? (
        <InventoryDisclosure
          key={String(searching)}
          label={t("brief.inventory.additional")}
          searching={searching}
          renderRows={() =>
            additional.map(({ group, label, summary }) => (
              <RowButton
                key={group.id}
                variant={RowButtonVariants.ITEM}
                onClick={(event) => jumpToGroup(group.id, event)}
              >
                <strong>{label}</strong>
                <span>{summary}</span>
              </RowButton>
            ))
          }
        />
      ) : null}
      {remaining.map(({ group, label }) => (
        <RowButton
          key={group.id}
          variant={RowButtonVariants.ITEM}
          onClick={(event) => jumpToGroup(group.id, event)}
        >
          {label}
        </RowButton>
      ))}
    </div>
  );
}
