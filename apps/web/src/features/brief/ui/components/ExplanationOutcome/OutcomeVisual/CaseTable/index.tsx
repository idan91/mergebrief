import { useTranslation } from "react-i18next";
import type { VisualCase } from "types/explanation";

import { InlineCodeText } from "@web/components/InlineCodeText";
import { ScreenReaderOnly } from "@web/components/ScreenReaderOnly";
import styles from "./CaseTable.module.scss";

export interface CaseTableProps {
  caption: string;
  rows: readonly VisualCase[];
}

export function CaseTable({ caption, rows }: CaseTableProps) {
  const { t } = useTranslation();
  return (
    <table className={styles["cases"]} aria-label={caption}>
      <thead>
        <tr>
          <th scope="col">
            <ScreenReaderOnly>{t("brief.outcome.case")}</ScreenReaderOnly>
          </th>
          <th scope="col">{t("brief.outcome.before")}</th>
          <th scope="col">{t("brief.outcome.after")}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ label, before, after }, index) => (
          <tr key={index} data-same={before === after || undefined}>
            <th scope="row">
              <InlineCodeText text={label} />
            </th>
            <td>
              <InlineCodeText text={before} />
            </td>
            <td>
              <InlineCodeText text={after} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
