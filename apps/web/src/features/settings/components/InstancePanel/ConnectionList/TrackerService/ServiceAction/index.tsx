import { Button, ButtonSizes } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import {
  IconNames,
  IconRotations,
  IconSizes,
} from "@web/components/Icon/types";
import type { HeaderAction } from "../types";
import styles from "./ServiceAction.module.scss";

export interface ServiceActionProps {
  action: HeaderAction;
}

/** A tracker service's header action: Connect, Replace, Set up or Manage, as one button, so focus stays when the row's layout changes. */
export function ServiceAction({ action }: ServiceActionProps) {
  const rotation = action.expanded ? IconRotations.HALF : IconRotations.NONE;

  return (
    <Button
      aria-controls={action.controls}
      aria-describedby={action.describedBy}
      aria-expanded={action.expanded}
      aria-label={action.name}
      className={styles["action"]}
      data-filled={action.filled ? "" : undefined}
      disabled={action.disabled}
      ref={action.register}
      size={ButtonSizes.SM}
      onClick={(event) => {
        action.press(event.currentTarget);
      }}
    >
      {action.label}
      {action.caret ? (
        <Icon
          className={styles["caret"]}
          name={IconNames.CARET_DOWN}
          rotation={rotation}
          size={IconSizes.SM}
        />
      ) : undefined}
    </Button>
  );
}
