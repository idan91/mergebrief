import { useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import { FailureBlock } from "@web/components/FailureBlock";
import { FailureBlockScales } from "@web/components/FailureBlock/types";
import styles from "./ConfigFailure.module.scss";

export interface ConfigFailureProps {
  pending: boolean;
  /** The viewer asked for the read again; a retry that fails too is said, since the block's own alert does not change. */
  retried: boolean;
  onRetry: () => void;
  /** Stable across renders: the cleanup that calls it must run only on unmount. */
  onFocusHandOff: () => void;
}

/** The config read that failed; leaving while it holds focus, it hands focus to the rows that replace it. */
export function ConfigFailure({
  pending,
  retried,
  onRetry,
  onFocusHandOff,
}: ConfigFailureProps) {
  const { t } = useTranslation();
  const rootRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const root = rootRef.current;
    return () => {
      if (root?.contains(document.activeElement)) {
        onFocusHandOff();
      }
    };
  }, [onFocusHandOff]);

  return (
    <div ref={rootRef}>
      <FailureBlock
        detail={t("instance.loadFailedDetail")}
        heading={
          <h2 className={styles["heading"]}>{t("instance.loadFailed")}</h2>
        }
        pending={pending}
        retryLabel={t("instance.retry")}
        scale={FailureBlockScales.REGION}
        onRetry={onRetry}
      />
      <p className="sr-only" role="status">
        {retried && !pending ? t("instance.loadFailed") : null}
      </p>
    </div>
  );
}
