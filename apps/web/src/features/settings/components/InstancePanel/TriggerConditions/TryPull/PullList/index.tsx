import { useTranslation } from "react-i18next";

import { Button, ButtonSizes } from "@web/components/Button";
import { Skeleton } from "@web/components/Skeleton";
import type { PullButtonView } from "../types";
import styles from "./PullList.module.scss";

const SHAPE_COUNT = 3;
const SHAPES = Array.from({ length: SHAPE_COUNT }, (_, index) => index);

export interface PullListProps {
  /** Absent while the list is read: shapes stand in for the buttons. */
  pulls: readonly PullButtonView[] | undefined;
  pressedKey: string | undefined;
  blocked: boolean;
  blockedId: string;
  onPress: (pull: PullButtonView) => void;
}

/** The buttons, one per pull request; one stays pressed once tried. */
export function PullList({
  pulls,
  pressedKey,
  blocked,
  blockedId,
  onPress,
}: PullListProps) {
  const { t } = useTranslation();
  if (pulls === undefined) {
    return (
      <Skeleton label={t("instance.triggerConditions.try.loading")}>
        <div className={styles["pulls"]}>
          {SHAPES.map((shape) => (
            <Skeleton.Rectangle key={shape} className={styles["shape"]} />
          ))}
        </div>
      </Skeleton>
    );
  }
  return (
    <ul className={styles["pulls"]}>
      {pulls.map((pull) => (
        <li key={pull.key}>
          <Button
            aria-describedby={blocked ? blockedId : undefined}
            aria-pressed={pull.key === pressedKey}
            className={styles["pull"]}
            disabled={blocked}
            size={ButtonSizes.SM}
            title={pull.title}
            onClick={() => {
              onPress(pull);
            }}
          >
            {pull.label}
          </Button>
        </li>
      ))}
    </ul>
  );
}
