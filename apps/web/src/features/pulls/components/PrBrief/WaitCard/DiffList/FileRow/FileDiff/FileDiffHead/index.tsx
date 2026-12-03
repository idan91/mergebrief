import { useTranslation } from "react-i18next";
import { formatDisplayPath } from "brief-core/hidden-chars";

import { ScreenReaderOnly } from "@web/components/ScreenReaderOnly";
import styles from "./FileDiffHead.module.scss";

export interface FileDiffHeadProps {
  path: string;
  /** Two sides per row: each gets its number and its content column. */
  split: boolean;
}

/**
 * A file diff's caption and column headers, for assistive tech alone, and
 * the column widths that give the split view two equal halves.
 */
export function FileDiffHead({ path, split }: FileDiffHeadProps) {
  const { t } = useTranslation();
  const caption = t("brief.diff.caption", { file: formatDisplayPath(path) });

  return (
    <>
      {split ? (
        <colgroup>
          <col className={styles["number"]} />
          <col className={styles["code"]} />
          <col className={styles["number"]} />
          <col className={styles["code"]} />
        </colgroup>
      ) : null}
      <ScreenReaderOnly as="caption">{caption}</ScreenReaderOnly>
      <ScreenReaderOnly as="thead">
        {split ? (
          <tr>
            <th scope="col">{t("brief.diff.colOld")}</th>
            <th scope="col">{t("brief.diff.colContentOld")}</th>
            <th scope="col">{t("brief.diff.colNew")}</th>
            <th scope="col">{t("brief.diff.colContentNew")}</th>
          </tr>
        ) : (
          <tr>
            <th scope="col">{t("brief.diff.colOld")}</th>
            <th scope="col">{t("brief.diff.colNew")}</th>
            <th scope="col">{t("brief.diff.colContent")}</th>
          </tr>
        )}
      </ScreenReaderOnly>
    </>
  );
}
