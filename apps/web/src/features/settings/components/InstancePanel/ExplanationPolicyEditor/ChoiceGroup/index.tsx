import type { Ref } from "react";

import {
  SegmentedControl,
  SegmentedDensities,
  type SegmentedOption,
} from "@web/components/SegmentedControl";
import styles from "./ChoiceGroup.module.scss";

export interface ChoiceGroupProps<Choice extends string> {
  name: string;
  legend: string;
  /** What the chosen option means. */
  hint: string;
  value: Choice;
  options: readonly SegmentedOption<Choice>[];
  /** Holds the options, for a form that puts focus on the chosen one. */
  groupRef?: Ref<HTMLDivElement> | undefined;
  onChange: (value: Choice) => void;
}

/** One choice of the form: its name, its options and a line on the one chosen. */
export function ChoiceGroup<Choice extends string>({
  name,
  legend,
  hint,
  value,
  options,
  groupRef,
  onChange,
}: ChoiceGroupProps<Choice>) {
  return (
    <div className={styles["group"]} ref={groupRef}>
      <SegmentedControl
        className={styles["choice"]}
        density={SegmentedDensities.ROOMY}
        legend={legend}
        name={name}
        options={options}
        showLegend
        value={value}
        onChange={onChange}
      />
      <p className={styles["hint"]}>{hint}</p>
    </div>
  );
}
