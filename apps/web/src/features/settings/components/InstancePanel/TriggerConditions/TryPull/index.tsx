import { useId } from "react";
import { useTranslation } from "react-i18next";

import { Button, ButtonSizes } from "@web/components/Button";
import { Skeleton } from "@web/components/Skeleton";
import type { PullButtonView, TrialReport } from "./types";
import styles from "./TryPull.module.scss";

const SHAPE_COUNT = 3;
const SHAPES = Array.from({ length: SHAPE_COUNT }, (_, index) => index);

export interface TryPullProps {
  pulls: readonly PullButtonView[] | undefined;
  pullsLoading: boolean;
  pullsFailed: boolean;
  pullsRetrying: boolean;
  pressedKey: string | undefined;
  blocked: string | undefined;
  report: TrialReport | undefined;
  onPress: (pull: PullButtonView) => void;
  onRetryPulls: () => void;
}

export interface PullListProps {
  pulls: readonly PullButtonView[];
  pressedKey: string | undefined;
  blocked: boolean;
  blockedId: string;
  onPress: (pull: PullButtonView) => void;
}

/** The buttons, one per pull request; one stays pressed once tried. */
function PullList({
  pulls,
  pressedKey,
  blocked,
  blockedId,
  onPress,
}: PullListProps) {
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

/**
 * Try a pull request: up to five recently pushed pull requests, each a
 * button that checks the draft on the page against it. The answer, and each
 * row's mark beside it, are for the draft as it was when pressed.
 */
export function TryPull({
  pulls,
  pullsLoading,
  pullsFailed,
  pullsRetrying,
  pressedKey,
  blocked,
  report,
  onPress,
  onRetryPulls,
}: TryPullProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const blockedId = useId();
  const result = report?.result;

  let body = null;
  if (pullsLoading) {
    body = (
      <Skeleton
        className={styles["pulls"]}
        label={t("instance.triggerConditions.try.loading")}
      >
        {SHAPES.map((shape) => (
          <Skeleton.Rectangle key={shape} className={styles["shape"]} />
        ))}
      </Skeleton>
    );
  } else if (pullsFailed) {
    body = (
      <div className={styles["failed"]} role="alert">
        <p className={styles["failedText"]}>
          {t("instance.triggerConditions.try.pullsFailed")}
        </p>
        <Button
          disabled={pullsRetrying}
          loading={pullsRetrying}
          size={ButtonSizes.SM}
          onClick={onRetryPulls}
        >
          {t("instance.retry")}
        </Button>
      </div>
    );
  } else if (pulls !== undefined && pulls.length === 0) {
    body = (
      <p className={styles["none"]}>
        {t("instance.triggerConditions.try.none")}
      </p>
    );
  } else if (pulls !== undefined) {
    body = (
      <PullList
        blocked={blocked !== undefined}
        blockedId={blockedId}
        pressedKey={pressedKey}
        pulls={pulls}
        onPress={onPress}
      />
    );
  }

  return (
    <section aria-labelledby={headingId} className={styles["try"]}>
      <h3 className={styles["heading"]} id={headingId}>
        {t("instance.triggerConditions.try.heading")}
      </h3>
      <p className={styles["lead"]}>
        {t("instance.triggerConditions.try.lead")}
      </p>
      {body}
      {blocked === undefined ? null : (
        <p className={styles["blocked"]} id={blockedId}>
          {blocked}
        </p>
      )}
      <div className={styles["report"]} role="status">
        {report?.status === undefined ? null : (
          <p className={styles["status"]}>{report.status}</p>
        )}
        {result === undefined ? null : (
          <p className={styles["result"]}>
            <span className={styles["resultPull"]}>
              <strong className={styles["resultLabel"]}>{result.label}</strong>
              {result.title === undefined ? null : (
                <span className={styles["resultTitle"]}>{result.title}</span>
              )}
            </span>
            <span className={styles["verdict"]}>{result.verdict}</span>
          </p>
        )}
      </div>
    </section>
  );
}
