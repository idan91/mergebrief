import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { InlineCodeText } from "@web/components/InlineCodeText";
import { JumpLink } from "../../JumpLink";
import { TermText } from "../../TermText";
import type { TermUses } from "../../TermText/types";
import { SectionHeading } from "../SectionHeading";
import type { ExplanationSectionView } from "../sections";
import styles from "./SectionIndex.module.scss";

export interface SectionIndexProps {
  sections: readonly ExplanationSectionView[];
  terms: TermUses;
  onShow: (section: number) => void;
  /** A control for every section, at the end of the heading's line. */
  children?: ReactNode;
}

/** The areas a large pull request touches, each leading to its own section. */
export function SectionIndex({
  sections,
  terms,
  onShow,
  children,
}: SectionIndexProps) {
  const { t } = useTranslation();
  const headingId = useId();

  return (
    <nav className={styles["index"]} aria-labelledby={headingId}>
      <SectionHeading
        id={headingId}
        title={t("explanation.page.sections")}
        count={sections.length}
      >
        {children}
      </SectionHeading>
      <ul>
        {sections.map((section) => (
          <li key={section.number}>
            <JumpLink
              main
              className={styles["link"]}
              onClick={() => onShow(section.number)}
            >
              <InlineCodeText text={section.title} />
            </JumpLink>
            <p>
              <TermText source={section} field="text" uses={terms} />
            </p>
          </li>
        ))}
      </ul>
    </nav>
  );
}
