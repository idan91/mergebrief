import { Icon } from "@web/components/Icon";
import type { IconName } from "@web/components/Icon/types";
import styles from "./ProviderMark.module.scss";

export interface ProviderMarkProps {
  name: IconName;
}

/** A brand's mark in one grey, in a fixed box so every row's name starts at the same place. The name beside it says what it is. */
export function ProviderMark({ name }: ProviderMarkProps) {
  return (
    <span aria-hidden="true" className={styles["box"]}>
      <Icon className={styles["mark"]} name={name} />
    </span>
  );
}
