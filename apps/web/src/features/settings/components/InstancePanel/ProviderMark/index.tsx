import { Icon } from "@web/components/Icon";
import type { IconName } from "@web/components/Icon/types";
import styles from "./ProviderMark.module.scss";
import { ProviderMarkSizes, type ProviderMarkSize } from "./types";

export interface ProviderMarkProps {
  name: IconName;
  size?: ProviderMarkSize | undefined;
}

/** A brand's mark in one grey, in a fixed box so every row's name starts at the same place. The name beside it says what it is. */
export function ProviderMark({
  name,
  size = ProviderMarkSizes.ROW,
}: ProviderMarkProps) {
  return (
    <span aria-hidden="true" className={styles["box"]} data-size={size}>
      <Icon className={styles["mark"]} name={name} />
    </span>
  );
}
