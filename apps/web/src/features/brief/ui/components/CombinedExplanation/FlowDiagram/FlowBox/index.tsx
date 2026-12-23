import { useTranslation } from "react-i18next";
import type { FlowNode } from "types/combined";

import { InlineCodeText } from "@web/components/InlineCodeText";
import styles from "./FlowBox.module.scss";

export interface FlowBoxProps {
  node: FlowNode;
}

export function FlowBox({ node: { label, detail, change } }: FlowBoxProps) {
  const { t } = useTranslation();
  return (
    <div className={styles["box"]} data-change={change}>
      {change ? (
        <span className={styles["tag"]}>
          {t(`combined.explanation.flow.${change}`)}
        </span>
      ) : null}
      <strong>
        <InlineCodeText text={label} />
      </strong>
      {detail ? (
        <p>
          <InlineCodeText text={detail} />
        </p>
      ) : null}
    </div>
  );
}
