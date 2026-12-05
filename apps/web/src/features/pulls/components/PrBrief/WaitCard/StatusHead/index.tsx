import MergeBriefMark from "@web/components/icons/mergebrief-mark.svg?react";
import { MarkLoader } from "@web/components/MarkLoader";
import {
  MarkLoaderSizes,
  MarkLoaderTones,
} from "@web/components/MarkLoader/types";
import styles from "./StatusHead.module.scss";

export interface StatusHeadProps {
  /** The wait's status line, which is the page's h1. */
  heading: string;
  /** A brief is on the way, so the mark reads as a loader. A stalled wait holds it still. */
  busy: boolean;
  prTitle: string | undefined;
  /** The repository and number, already worded. */
  prRef: string | undefined;
}

/** What the wait is doing, and which pull request it is doing it for. */
export function StatusHead({ heading, busy, prTitle, prRef }: StatusHeadProps) {
  const namesPr = prTitle !== undefined || prRef !== undefined;
  const mark = busy ? (
    <MarkLoader
      size={MarkLoaderSizes.LG}
      testId="wait-loader"
      tone={MarkLoaderTones.BRAND}
    />
  ) : (
    <MergeBriefMark
      aria-hidden="true"
      className={styles["stillMark"]}
      data-testid="wait-still-mark"
      focusable="false"
    />
  );

  return (
    <header className={styles["head"]}>
      <div className={styles["lead"]}>
        <span className={styles["mark"]}>{mark}</span>
        <h1 className={styles["heading"]}>{heading}</h1>
      </div>
      {namesPr ? (
        <p className={styles["pr"]}>
          {prTitle === undefined ? null : (
            <span className={styles["prTitle"]}>{prTitle}</span>
          )}
          {prRef === undefined ? null : (
            <span className={styles["prRef"]}>{prRef}</span>
          )}
        </p>
      ) : null}
    </header>
  );
}
