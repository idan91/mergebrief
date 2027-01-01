import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { ExplanationSmallerChange } from "types/explanation";

import { useMobileViewport } from "@web/hooks/useMobileViewport";
import type { TermUses } from "../../TermText/types";
import { SectionHeading } from "../../SectionHeading";
import { SmallerChange } from "./SmallerChange";
import styles from "./SmallerChanges.module.scss";

export interface SmallerChangesProps {
  changes: readonly ExplanationSmallerChange[];
  terms?: TermUses | undefined;
  /** The changes of one section, not of the whole answer. */
  nested?: boolean | undefined;
  /** Whether the code was found. */
  onOpenCode: (change: ExplanationSmallerChange) => boolean;
}

/** What else changed, one row each; a phone folds every row to its title. */
export function SmallerChanges({
  changes,
  terms,
  nested,
  onOpenCode,
}: SmallerChangesProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const phone = useMobileViewport();
  const level = nested ? 4 : 3;

  return (
    <section
      className={styles["changes"]}
      data-nested={nested || undefined}
      aria-labelledby={headingId}
    >
      <SectionHeading
        id={headingId}
        title={t("explanation.page.smaller")}
        count={changes.length}
        level={level}
      />
      <ul>
        {changes.map((change) => (
          <SmallerChange
            key={`${change.title}:${change.passage.path}:${change.passage.startId}`}
            change={change}
            folds={phone}
            terms={terms}
            onOpenCode={() => onOpenCode(change)}
          />
        ))}
      </ul>
    </section>
  );
}
