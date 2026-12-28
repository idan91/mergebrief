import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { InlineCodeText } from "@web/components/InlineCodeText";
import { JumpLink } from "../../JumpLink";
import { SectionHeading } from "../SectionHeading";
import type { ExplanationSectionView } from "../sections";
import styles from "./SectionIndex.module.scss";

export interface SectionIndexProps {
  sections: readonly ExplanationSectionView[];
  onShow: (section: number) => void;
  /** A control for every section, at the end of the heading's line. */
  children?: ReactNode;
}

/** The areas a large pull request touches, each leading to its own section. */
export function SectionIndex({
  sections,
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
        {sections.map(({ number, title, text }) => (
          <li key={number}>
            <JumpLink
              main
              className={styles["link"]}
              onClick={() => onShow(number)}
            >
              <InlineCodeText text={title} />
            </JumpLink>
            <p>
              <InlineCodeText text={text} />
            </p>
          </li>
        ))}
      </ul>
    </nav>
  );
}
