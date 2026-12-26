import { useState, type ReactNode } from "react";
import { RowButton, RowButtonVariants } from "@web/components/RowButton";
import { Icon } from "@web/components/Icon";
import {
  IconNames,
  IconRotations,
  IconSizes,
} from "@web/components/Icon/types";
import styles from "./InventoryDisclosure.module.scss";

export interface InventoryDisclosureProps {
  label: string;
  searching: boolean;
  renderRows: () => ReactNode;
}

export function InventoryDisclosure({
  label,
  searching,
  renderRows,
}: InventoryDisclosureProps) {
  const [expanded, setExpanded] = useState(searching);
  const rotation = expanded ? IconRotations.NONE : IconRotations.THREE_QUARTERS;
  return (
    <>
      <RowButton
        variant={RowButtonVariants.ITEM}
        className={styles["toggle"]}
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <Icon
          name={IconNames.CARET_DOWN}
          rotation={rotation}
          size={IconSizes.SM}
        />
        {label}
      </RowButton>
      {expanded ? renderRows() : null}
    </>
  );
}
