import type { Ref } from "react";

import { Dropdown } from "@web/components/Dropdown";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import {
  IconButton,
  IconButtonSizes,
  IconButtonVariants,
} from "@web/components/IconButton";
import type { ConditionRowView } from "../../types";
import styles from "./AddCondition.module.scss";

export interface AddConditionProps {
  /** Names the control and its list: where a chosen condition lands. */
  label: string;
  /** The conditions still Off. */
  unplaced: readonly ConditionRowView[];
  /** Rises as a sheet on a phone. */
  sheet: boolean;
  triggerRef?: Ref<HTMLButtonElement> | undefined;
  onAdd: (value: string) => void;
}

/** Adds a condition to the path from the ones still Off, through the app's select. */
export function AddCondition({
  label,
  unplaced,
  sheet,
  triggerRef,
  onAdd,
}: AddConditionProps) {
  const items = unplaced.map((row) => (
    <Dropdown.Item key={row.kind} value={row.kind}>
      {row.name}
    </Dropdown.Item>
  ));

  return (
    <Dropdown placement="bottom-start" value={undefined} onValueChange={onAdd}>
      <Dropdown.Trigger>
        <IconButton
          callout="top"
          className={styles["add"]}
          label={label}
          ref={triggerRef}
          size={IconButtonSizes.MD}
          variant={IconButtonVariants.OUTLINE}
        >
          <Icon name={IconNames.PLUS} size={IconSizes.MD} />
        </IconButton>
      </Dropdown.Trigger>
      {sheet ? (
        <Dropdown.Content label={label} sheet>
          {items}
        </Dropdown.Content>
      ) : (
        <Dropdown.Content label={label}>{items}</Dropdown.Content>
      )}
    </Dropdown>
  );
}
