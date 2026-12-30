import { useTranslation } from "react-i18next";
import {
  ExplanationVisualChanges,
  type ExplanationVisualChange,
  type ComparisonEntry,
} from "types/explanation";

import { InlineCodeText } from "@web/components/InlineCodeText";
import { ScreenReaderOnly } from "@web/components/ScreenReaderOnly";
import styles from "./ComparisonLists.module.scss";

const CHANGE_TAGS = {
  [ExplanationVisualChanges.ADDED]: "ins",
  [ExplanationVisualChanges.REMOVED]: "del",
  [ExplanationVisualChanges.CHANGED]: "mark",
} as const satisfies Record<ExplanationVisualChange, string>;

export interface ComparisonListsProps {
  before: readonly ComparisonEntry[];
  after: readonly ComparisonEntry[];
}

export function ComparisonLists({ before, after }: ComparisonListsProps) {
  const { t } = useTranslation();
  const sides = [
    { name: t("brief.outcome.before"), entries: before },
    { name: t("brief.outcome.after"), entries: after },
  ];

  return (
    <dl className={styles["comparison"]}>
      {sides.map(({ name, entries }) => (
        <div key={name}>
          <dt>{name}</dt>
          {entries.map(({ text, change }, index) => {
            const Tag = change ? CHANGE_TAGS[change] : "span";
            return (
              <dd key={index} data-change={change}>
                {change ? (
                  <ScreenReaderOnly>
                    {t(`brief.outcome.change.${change}`)}{" "}
                  </ScreenReaderOnly>
                ) : null}
                <Tag className={styles["entry"]}>
                  <InlineCodeText text={text} />
                </Tag>
              </dd>
            );
          })}
        </div>
      ))}
    </dl>
  );
}
