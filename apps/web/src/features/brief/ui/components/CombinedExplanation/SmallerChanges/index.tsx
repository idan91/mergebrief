import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { CombinedSmallerChange } from "types/combined";

import type { TermUses } from "../../TermText/types";
import { SmallerChange } from "./SmallerChange";
import styles from "./SmallerChanges.module.scss";

export interface SmallerChangesProps {
  changes: readonly CombinedSmallerChange[];
  terms?: TermUses | undefined;
  /** Whether the code was found. */
  onOpenCode: (change: CombinedSmallerChange) => boolean;
}

/** What else changed, one line each. */
export function SmallerChanges({
  changes,
  terms,
  onOpenCode,
}: SmallerChangesProps) {
  const { t } = useTranslation();
  const headingId = useId();

  return (
    <section className={styles["changes"]} aria-labelledby={headingId}>
      <h3 id={headingId}>{t("combined.explanation.smaller")}</h3>
      <ul>
        {changes.map((change) => (
          <SmallerChange
            key={`${change.title}:${change.passage.path}:${change.passage.startId}`}
            change={change}
            terms={terms}
            onOpenCode={() => onOpenCode(change)}
          />
        ))}
      </ul>
    </section>
  );
}
