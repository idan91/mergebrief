import { useState } from "react";
import type { VisualState } from "types/explanation";

import { InlineCodeText } from "@web/components/InlineCodeText";
import { SegmentedControl } from "@web/components/SegmentedControl";
import { ResultList } from "../ResultList";
import styles from "./StateResults.module.scss";

export interface StateResultsProps {
  caption: string;
  states: readonly VisualState[];
}

/** Every state is laid out in one cell, so the tallest sets the card's height. */
export function StateResults({ caption, states }: StateResultsProps) {
  const [selected, setSelected] = useState("0");
  const options = states.map(({ label }, index) => ({
    value: String(index),
    label,
  }));

  return (
    <>
      <SegmentedControl
        className={styles["choice"]}
        name="outcome-state"
        legend={caption}
        value={selected}
        options={options}
        onChange={setSelected}
      />
      <div className={styles["states"]}>
        {states.map(({ rows, note }, index) => {
          const active = selected === String(index);
          return (
            <div
              key={index}
              aria-hidden={active ? undefined : true}
              data-active={active || undefined}
            >
              <ResultList rows={rows} />
              {note ? (
                <p>
                  <InlineCodeText text={note} />
                </p>
              ) : null}
            </div>
          );
        })}
      </div>
    </>
  );
}
