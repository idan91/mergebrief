import type { KeyboardEvent, ReactNode, Ref } from "react";

import { Button, ButtonSizes } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import {
  IconNames,
  IconRotations,
  IconSizes,
} from "@web/components/Icon/types";
import styles from "./DisclosureButton.module.scss";

export interface DisclosureButtonProps {
  ref?: Ref<HTMLButtonElement>;
  panelId: string;
  headingId: string;
  expanded: boolean;
  onToggle: () => void;
  onKeyDown?: (event: KeyboardEvent) => void;
  /** Reads the same open or closed, so its neighbours never move. */
  children: ReactNode;
}

export function DisclosureButton({
  ref,
  panelId,
  headingId,
  expanded,
  onToggle,
  onKeyDown,
  children,
}: DisclosureButtonProps) {
  const rotation = expanded ? IconRotations.HALF : IconRotations.NONE;

  return (
    <Button
      ref={ref}
      className={styles["disclosure"]}
      size={ButtonSizes.SM}
      aria-controls={panelId}
      aria-describedby={headingId}
      aria-expanded={expanded}
      onClick={onToggle}
      onKeyDown={onKeyDown}
    >
      {children}
      <Icon
        name={IconNames.CARET_DOWN}
        rotation={rotation}
        size={IconSizes.SM}
      />
    </Button>
  );
}
