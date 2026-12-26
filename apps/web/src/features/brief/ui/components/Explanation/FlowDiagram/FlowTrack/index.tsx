import type { CSSProperties } from "react";
import type { FlowStep } from "types/explanation";

import { FlowBox } from "../FlowBox";
import type { TrackStyle } from "../types";
import styles from "./FlowTrack.module.scss";
import { TrackBranch } from "./TrackBranch";
import { placeSteps } from "./utils";

export interface StepStyle extends CSSProperties {
  "--column": number;
}

export interface FlowTrackProps {
  steps: readonly FlowStep[];
}

/** One path: its steps in a row, or in a column where the page is narrow. */
export function FlowTrack({ steps }: FlowTrackProps) {
  const trackStyle: TrackStyle = { "--columns": steps.length };
  return (
    <ol className={styles["steps"]} style={trackStyle}>
      {placeSteps(steps).map(({ step, column, room }) => {
        const stepStyle: StepStyle = { "--column": column };
        return (
          <li key={column} style={stepStyle}>
            <div className={styles["cell"]}>
              <FlowBox node={step} />
            </div>
            {step.branch ? (
              <TrackBranch branch={step.branch} room={room} />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
