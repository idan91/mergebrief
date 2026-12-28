import { useId } from "react";
import type { ExplanationFlow } from "types/explanation";

import { InlineCodeText } from "@web/components/InlineCodeText";
import { FlowTrack } from "./FlowTrack";
import styles from "./FlowDiagram.module.scss";

export interface FlowDiagramProps {
  flow: ExplanationFlow;
}

export function FlowDiagram({ flow }: FlowDiagramProps) {
  const caption = useId();
  return (
    <figure className={styles["flow"]} aria-labelledby={caption}>
      <figcaption id={caption}>
        <InlineCodeText text={flow.caption} />
      </figcaption>
      <div className={styles["card"]}>
        {flow.paths.map(({ name, steps }, index) => (
          <div key={index} className={styles["path"]}>
            {name ? (
              <p>
                <InlineCodeText text={name} />
              </p>
            ) : null}
            <FlowTrack steps={steps} />
          </div>
        ))}
      </div>
    </figure>
  );
}
