import { useTranslation } from "react-i18next";

import type { ConcernShare } from "../../types";
import { labelConcernShares } from "../../utils";
import styles from "./SplitRows.module.scss";

export interface SplitRowsProps {
  shares: readonly ConcernShare[];
}

/** One row per Split segment: the concern and its share above a full-width bar. */
export function SplitRows({ shares }: SplitRowsProps) {
  const { t } = useTranslation();
  const segments = labelConcernShares(t, shares);

  return (
    <ul
      aria-label={t("brief.masthead.splitLabel")}
      className={styles["rows"]}
      data-testid="split-rows"
    >
      {segments.map(({ key, concern, name, share }) => {
        const barStyle = { inlineSize: `${String(share.percent)}%` };
        return (
          <li className={styles["row"]} data-concern={concern} key={key}>
            <span className={styles["name"]}>
              <span aria-hidden="true" className={styles["dot"]} />
              {name}
            </span>
            <span className={styles["percent"]}>{share.percent}%</span>
            <span aria-hidden="true" className={styles["bar"]}>
              <i style={barStyle} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}
