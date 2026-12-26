import { useTranslation } from "react-i18next";

import type { ConcernShare } from "../types";
import { hasConcernSplit, labelConcernShares } from "../utils";
import { MIN_METER_GROW } from "./consts";
import { FactBar } from "../FactBar";
import styles from "./SplitBar.module.scss";

export interface SplitBarProps {
  shares: readonly ConcernShare[];
  /** Put the meter on the title's line, for the bars that stand in for the card. */
  inline?: boolean;
}

/** The concern Split as one segmented meter with a legend. */
export function SplitBar({ shares, inline = false }: SplitBarProps) {
  const { t } = useTranslation();
  if (!hasConcernSplit(shares)) {
    return null;
  }

  const segments = labelConcernShares(t, shares);
  const meter = (
    <span
      aria-hidden="true"
      className={styles["meter"]}
      data-inline={inline || undefined}
    >
      {segments.map(({ key, concern, share }) => {
        const segmentStyle = {
          flexGrow: Math.max(share.percent, MIN_METER_GROW),
        };
        return (
          <i
            className={styles["segment"]}
            data-concern={concern}
            key={key}
            style={segmentStyle}
          />
        );
      })}
    </span>
  );

  const items = segments.map(({ key, concern, name, percentLabel }) => (
    <li className={styles["item"]} data-concern={concern} key={key}>
      <span aria-hidden="true" className={styles["dot"]} />
      {name}
      <b className={styles["percent"]}>{percentLabel}%</b>
    </li>
  ));
  const legend = (
    <ul
      aria-label={t("brief.masthead.splitLabel")}
      className={styles["legend"]}
    >
      {items}
    </ul>
  );

  const title = t("brief.masthead.split");
  if (inline) {
    return (
      <FactBar aside={meter} testId="split-bar" title={title}>
        {legend}
      </FactBar>
    );
  }
  return (
    <section data-testid="split-bar">
      <h2>{title}</h2>
      {meter}
      {legend}
    </section>
  );
}
