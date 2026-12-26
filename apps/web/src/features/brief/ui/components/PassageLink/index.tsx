import type { KeyboardEvent, MouseEvent } from "react";
import type { ExplanationPassage } from "types/explanation";

import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { InlineCodeText } from "@web/components/InlineCodeText";
import { LinkButton } from "@web/components/LinkButton";
import { readFileName } from "./utils";
import styles from "./PassageLink.module.scss";

export interface PassageLinkProps {
  passage: ExplanationPassage;
  /** Absent, the file names the link. */
  label: string | undefined;
  /** The change's own passage; the rest read quieter. */
  main?: boolean;
  describedBy: string;
  onOpen: (passage: ExplanationPassage) => void;
  onKeyDown?: (event: KeyboardEvent) => void;
}

/** Jumps to a passage in the code review below. */
export function PassageLink({
  passage,
  label,
  main = false,
  describedBy,
  onOpen,
  onKeyDown,
}: PassageLinkProps) {
  const text = label ?? readFileName(passage.path);

  function openPassage(event: MouseEvent<HTMLButtonElement>) {
    // Safari leaves a clicked button unfocused, and a missed jump returns here.
    event.currentTarget.focus({ preventScroll: true });
    onOpen(passage);
  }

  return (
    <LinkButton
      className={styles["link"]}
      data-main={main || undefined}
      title={passage.path}
      aria-describedby={describedBy}
      onClick={openPassage}
      onKeyDown={onKeyDown}
    >
      <span className={styles["text"]}>
        <InlineCodeText text={text} />
        <Icon name={IconNames.ARROW_UP_RIGHT} size={IconSizes.MD} />
      </span>
    </LinkButton>
  );
}
