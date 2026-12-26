import type { VisualStep } from "types/combined";

import { InlineCodeText } from "@web/components/InlineCodeText";

export interface StepListProps {
  steps: readonly VisualStep[];
}

export function StepList({ steps }: StepListProps) {
  return (
    <ol>
      {steps.map(({ label, detail, tone }, index) => (
        <li key={index} data-tone={tone}>
          <InlineCodeText text={label} />
          {detail ? (
            <p>
              <InlineCodeText text={detail} />
            </p>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
