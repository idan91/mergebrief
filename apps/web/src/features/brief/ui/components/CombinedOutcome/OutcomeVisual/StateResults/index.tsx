import { useState } from "react";
import type { VisualState } from "types/combined";

import { InlineCodeText } from "@web/components/InlineCodeText";
import { SegmentedControl } from "@web/components/SegmentedControl";
import { ResultList } from "../ResultList";

export interface StateResultsProps {
  caption: string;
  states: readonly VisualState[];
}

export function StateResults({ caption, states }: StateResultsProps) {
  const [selected, setSelected] = useState("0");
  const options = states.map(({ label }, index) => ({
    value: String(index),
    label,
  }));
  const state = states[Number(selected)];

  return (
    <>
      <SegmentedControl
        name="outcome-state"
        legend={caption}
        value={selected}
        options={options}
        onChange={setSelected}
      />
      {state ? <ResultList rows={state.rows} /> : null}
      {state?.note ? (
        <p>
          <InlineCodeText text={state.note} />
        </p>
      ) : null}
    </>
  );
}
