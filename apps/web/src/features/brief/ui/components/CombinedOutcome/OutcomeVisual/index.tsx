import { useId } from "react";
import {
  CombinedVisualKinds,
  type CombinedVisual,
  type PicturesVisual,
} from "types/combined";

import { InlineCodeText } from "@web/components/InlineCodeText";
import { CaseTable } from "./CaseTable";
import { ComparisonLists } from "./ComparisonLists";
import { ResultList } from "./ResultList";
import { StateResults } from "./StateResults";
import { StepList } from "./StepList";
import { VisualTable } from "./VisualTable";
import styles from "./OutcomeVisual.module.scss";

export interface OutcomeVisualProps {
  visual: Exclude<CombinedVisual, PicturesVisual>;
}

function VisualBody({ visual }: OutcomeVisualProps) {
  switch (visual.kind) {
    case CombinedVisualKinds.COMPARISON:
      return <ComparisonLists before={visual.before} after={visual.after} />;
    case CombinedVisualKinds.CASES:
      return <CaseTable caption={visual.caption} rows={visual.rows} />;
    case CombinedVisualKinds.RESULTS:
      return <ResultList rows={visual.rows} />;
    case CombinedVisualKinds.STATES:
      return <StateResults caption={visual.caption} states={visual.states} />;
    case CombinedVisualKinds.STEPS:
      return <StepList steps={visual.steps} />;
    case CombinedVisualKinds.TABLE:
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
