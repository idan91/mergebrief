import type { ReactNode } from "react";

import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import styles from "./FoldedNote.module.scss";

export interface FoldedNoteProps {
  label: string;
  /** The list items the label counts. */
  children: ReactNode;
}

/** Says how much an explanation leaves out; opened, it names each one. */
export function FoldedNote({ label, children }: FoldedNoteProps) {
  return (
    <details className={styles["note"]}>
      <summary>
        {label}
        <Icon name={IconNames.CARET_DOWN} size={IconSizes.SM} />
      </summary>
      <ul>{children}</ul>
    </details>
  );
}
