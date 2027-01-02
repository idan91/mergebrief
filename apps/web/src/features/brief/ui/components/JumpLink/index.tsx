import clsx from "clsx";

import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { LinkButton, type LinkButtonProps } from "@web/components/LinkButton";

import styles from "./JumpLink.module.scss";

export interface JumpLinkProps extends LinkButtonProps {
  /** The one to follow first; the rest read quieter. */
  main?: boolean;
}

/** Moves the reader to another part of the brief. */
export function JumpLink({
  main = false,
  className,
  children,
  ...rest
}: JumpLinkProps) {
  return (
    <LinkButton
      {...rest}
      className={clsx(styles["link"], className)}
      data-main={main || undefined}
    >
      <span className={styles["text"]}>
        {children}
        <Icon name={IconNames.ARROW_ELBOW_DOWN_RIGHT} size={IconSizes.MD} />
      </span>
    </LinkButton>
  );
}
