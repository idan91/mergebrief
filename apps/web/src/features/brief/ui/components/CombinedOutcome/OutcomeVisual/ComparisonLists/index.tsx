import { useTranslation } from "react-i18next";
import {
  CombinedVisualChanges,
  type CombinedVisualChange,
  type ComparisonEntry,
} from "types/combined";

import { InlineCodeText } from "@web/components/InlineCodeText";
import { ScreenReaderOnly } from "@web/components/ScreenReaderOnly";
import styles from "./ComparisonLists.module.scss";

const CHANGE_TAGS = {
  [CombinedVisualChanges.ADDED]: "ins",
  [CombinedVisualChanges.REMOVED]: "del",
  [CombinedVisualChanges.CHANGED]: "mark",
} as const satisfies Record<CombinedVisualChange, string>;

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
                <Tag>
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
