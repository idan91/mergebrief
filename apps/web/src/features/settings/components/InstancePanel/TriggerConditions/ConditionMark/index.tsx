import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import type { TrialMark } from "../types";
import styles from "./ConditionMark.module.scss";

export interface ConditionMarkProps {
  mark: TrialMark;
}

/** A condition's mark for the pull request tried: a check where it is met, the waiting mark where it is not, named for assistive tech. */
export function ConditionMark({ mark }: ConditionMarkProps) {
  return (
    <span className={styles["mark"]} data-state={mark.met ? "met" : "held"}>
      <Icon
        name={mark.met ? IconNames.CHECK : IconNames.HOURGLASS_MEDIUM}
        size={IconSizes.SM}
      />
      <span className="sr-only">{mark.label}</span>
    </span>
  );
}
