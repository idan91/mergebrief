import type { VisualResult } from "types/combined";

import { InlineCodeText } from "@web/components/InlineCodeText";

export interface ResultListProps {
  rows: readonly VisualResult[];
}

export function ResultList({ rows }: ResultListProps) {
  return (
    <dl>
      {rows.map(({ label, result, tone }, index) => (
        <div key={index} data-tone={tone}>
          <dt>
            <InlineCodeText text={label} />
          </dt>
          <dd>
            <InlineCodeText text={result} />
          </dd>
        </div>
      ))}
    </dl>
  );
}
