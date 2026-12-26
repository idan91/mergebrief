import { useId } from "react";
import {
  ExplanationVisualKinds,
  type ExplanationVisual,
  type PicturesVisual,
} from "types/explanation";

import { InlineCodeText } from "@web/components/InlineCodeText";
import { CaseTable } from "./CaseTable";
import { ComparisonLists } from "./ComparisonLists";
import { ResultList } from "./ResultList";
import { StateResults } from "./StateResults";
import { StepList } from "./StepList";
import { VisualTable } from "./VisualTable";
import styles from "./OutcomeVisual.module.scss";

export interface OutcomeVisualProps {
  visual: Exclude<ExplanationVisual, PicturesVisual>;
}

function VisualBody({ visual }: OutcomeVisualProps) {
  switch (visual.kind) {
    case ExplanationVisualKinds.COMPARISON:
      return <ComparisonLists before={visual.before} after={visual.after} />;
    case ExplanationVisualKinds.CASES:
      return <CaseTable caption={visual.caption} rows={visual.rows} />;
    case ExplanationVisualKinds.RESULTS:
      return <ResultList rows={visual.rows} />;
    case ExplanationVisualKinds.STATES:
      return <StateResults caption={visual.caption} states={visual.states} />;
    case ExplanationVisualKinds.STEPS:
      return <StepList steps={visual.steps} />;
    case ExplanationVisualKinds.TABLE:
      return <VisualTable table={visual} />;
  }
}

export function OutcomeVisual({ visual }: OutcomeVisualProps) {
  const caption = useId();
  return (
    <figure
      className={styles["visual"]}
      aria-labelledby={caption}
      data-kind={visual.kind}
    >
      <figcaption id={caption}>
        <InlineCodeText text={visual.caption} />
      </figcaption>
      <VisualBody visual={visual} />
    </figure>
  );
}
