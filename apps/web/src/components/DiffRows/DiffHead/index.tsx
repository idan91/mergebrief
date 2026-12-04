import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { formatDisplayPath } from "brief-core/hidden-chars";
import type { TranslationKey } from "i18n";

import { ScreenReaderOnly } from "../../ScreenReaderOnly";
import type { RevisionColumn } from "../types";
import styles from "./DiffHead.module.scss";

export interface DiffHeadProps {
  file: string;
  /** Two sides per row: each gets its number and its content column. */
  split: boolean;
  /** The column of revision marks ahead of each side's numbers. Left out, the table draws none. */
  revisionColumn?: RevisionColumn;
}

/**
 * A diff table's caption and column headers, for assistive tech alone, and
 * the column widths that give the split view two equal halves. Without them
 * table navigation reads bare cells.
 */
export function DiffHead({ file, split, revisionColumn }: DiffHeadProps) {
  const { t } = useTranslation();
  const caption = t("brief.diff.caption", { file: formatDisplayPath(file) });
  const hasRail = revisionColumn !== undefined;
  const besideRail = hasRail ? "" : undefined;

  function buildRevisionHeader(labelKey: TranslationKey): ReactNode {
    if (revisionColumn === undefined) {
      return null;
    }
    const label = revisionColumn.named ? t(labelKey) : null;
    const hidden = revisionColumn.named ? undefined : true;

    return (
      <th aria-hidden={hidden} scope="col">
        {label}
      </th>
    );
  }

  return (
    <>
      {split ? (
        <colgroup>
          {hasRail ? <col className={styles["rail"]} /> : null}
          <col className={styles["number"]} />
          <col className={styles["code"]} data-beside-rail={besideRail} />
          {hasRail ? <col className={styles["rail"]} /> : null}
          <col className={styles["number"]} />
          <col className={styles["code"]} data-beside-rail={besideRail} />
        </colgroup>
      ) : null}
      <ScreenReaderOnly as="caption">{caption}</ScreenReaderOnly>
      <ScreenReaderOnly as="thead">
        <tr>
          {buildRevisionHeader("brief.diff.colRevision")}
          {split ? (
            <>
              <th scope="col">{t("brief.diff.colOld")}</th>
              <th scope="col">{t("brief.diff.colContentOld")}</th>
              {buildRevisionHeader("brief.diff.colRevisionNew")}
              <th scope="col">{t("brief.diff.colNew")}</th>
              <th scope="col">{t("brief.diff.colContentNew")}</th>
            </>
          ) : (
            <>
              <th scope="col">{t("brief.diff.colOld")}</th>
              <th scope="col">{t("brief.diff.colNew")}</th>
              <th scope="col">{t("brief.diff.colContent")}</th>
            </>
          )}
        </tr>
      </ScreenReaderOnly>
    </>
  );
}
