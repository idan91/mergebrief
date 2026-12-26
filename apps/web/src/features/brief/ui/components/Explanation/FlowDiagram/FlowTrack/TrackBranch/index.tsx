import type { FlowBranch } from "types/explanation";

import { InlineCodeText } from "@web/components/InlineCodeText";
import { FlowBox } from "../../FlowBox";
import type { TrackStyle } from "../../types";
import styles from "./TrackBranch.module.scss";

export interface TrackBranchProps {
  branch: FlowBranch;
  /** The columns free for its steps; with fewer than it needs they stack. */
  room: number;
}

export function TrackBranch({
  branch: { when, steps },
  room,
}: TrackBranchProps) {
  const stacked = steps.length > room;
  const style: TrackStyle = { "--columns": room };
  return (
    <div
      className={styles["branch"]}
      style={style}
      data-stacked={stacked || undefined}
    >
      <p>
        <InlineCodeText text={when} />
      </p>
      <ol>
        {steps.map((node, index) => (
          <li key={index}>
            <FlowBox node={node} />
          </li>
        ))}
      </ol>
    </div>
  );
}
