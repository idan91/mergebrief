import { Button, ButtonSizes } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import styles from "./RemoveButton.module.scss";

export interface RemoveButtonProps {
  /** The action's accessible name, which names the target: "Remove Notion BRIEF". */
  label: string;
  /** The removal is on the wire. */
  removing: boolean;
  /** The panel's save is busy; the button stays focusable. */
  disabled: boolean;
  /** The button itself is the control focus returns to when the confirmation is kept. */
  onRemove: (opener: HTMLElement) => void;
  /** Hands the list this button, where focus lands after a neighbour's removal. */
  onRegister?: ((button: HTMLButtonElement | null) => void) | undefined;
}

/** The neutral bordered trash control on a removable row. It only asks: the confirmation names the target and sends the removal. */
export function RemoveButton({
  label,
  removing,
  disabled,
  onRemove,
  onRegister,
}: RemoveButtonProps) {
  return (
    <Button
      aria-label={label}
      className={styles["remove"]}
      disabled={disabled}
      loading={removing}
      ref={onRegister}
      size={ButtonSizes.SM}
      onClick={(event) => {
        onRemove(event.currentTarget);
      }}
    >
      <Icon name={IconNames.TRASH} size={IconSizes.MD} />
    </Button>
  );
}
