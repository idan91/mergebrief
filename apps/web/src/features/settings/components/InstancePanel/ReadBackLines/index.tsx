import { useTranslation } from "react-i18next";

import {
  ChangeMarks,
  type ReadBack,
  type ReadBackLine,
} from "../setting-save/types";
import { CHANGE_MARK_KEYS } from "./consts";
import styles from "./ReadBackLines.module.scss";

export interface ReadBackLinesProps {
  readBack: ReadBack;
}

/** A setting read back as a lead and its lines, each line carrying its change mark when it has one. */
export function ReadBackLines({ readBack }: ReadBackLinesProps) {
  return (
    <div className={styles["readBack"]}>
      <p className={styles["lead"]}>{readBack.lead}</p>
      {readBack.lines.length > 0 && <LineList lines={readBack.lines} />}
    </div>
  );
}

export interface LineListProps {
  lines: readonly ReadBackLine[];
}

function LineList({ lines }: LineListProps) {
  const { t } = useTranslation();

  return (
    <ul className={styles["lines"]}>
      {lines.map((line) => (
        <li key={line.id} className={styles["line"]} data-mark={line.mark}>
          {line.mark !== undefined && (
            <span className={styles["mark"]}>
              {t(CHANGE_MARK_KEYS[line.mark])}
            </span>
          )}
          {line.mark === ChangeMarks.REMOVED ? (
            <del className={styles["text"]}>{line.text}</del>
          ) : (
            <span className={styles["text"]}>{line.text}</span>
          )}
          {line.lines !== undefined && line.lines.length > 0 && (
            <LineList lines={line.lines} />
          )}
        </li>
      ))}
    </ul>
  );
}
