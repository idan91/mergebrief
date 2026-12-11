import { Trans } from "react-i18next";

import styles from "./LeftoverLines.module.scss";

export interface LeftoverLinesProps {
  /** The config file's dotted keys still set for what this editor saves, each once. */
  lines: readonly string[];
}

/** One note per config file line an editor's keys left behind, each saying the line is no longer read. */
export function LeftoverLines({ lines }: LeftoverLinesProps) {
  return lines.map((line) => (
    <p key={line} className={styles["leftover"]}>
      <Trans
        components={[
          <code key="line" className={styles["line"]}>
            {line}
          </code>,
        ]}
        i18nKey="instance.leftover"
      />
    </p>
  ));
}
