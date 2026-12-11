import type { Ref } from "react";
import { useTranslation } from "react-i18next";

import { Button, ButtonSizes, ButtonVariants } from "@web/components/Button";
import type { ListNotice } from "../allowed-lists/types";
import { SaveActions } from "../SaveActions";
import { StaleNotice } from "../StaleNotice";
import styles from "./SaveOutcome.module.scss";

/** Both values of a save refused as stale, in words. */
export interface StaleValues {
  readonly theirs: string;
  readonly mine: string;
}

export interface SaveOutcomeProps {
  dirty: boolean;
  /** Save stays in view while clean, off until there is a draft. */
  holdsSave?: boolean | undefined;
  savable: boolean;
  sending: boolean;
  busy: boolean;
  saved: boolean;
  /** Present when the last save was refused because the value had changed. */
  stale: StaleValues | undefined;
  /** Why the last save was refused, for any other reason. */
  problem: ListNotice | undefined;
  /** The refusal line's id, for a form that names it in its description. */
  problemId?: string | undefined;
  saveRef: Ref<HTMLButtonElement>;
  onCancel: () => void;
  /** Present when the line holds nothing the Operator could lose, so a Dismiss clears it. */
  onDismiss?: (() => void) | undefined;
  onKeep: () => void;
  onReview: () => void;
}

/** Everything a row shows under its control: its save, or the two values a stale refusal left, and the line that says why a save failed. */
export function SaveOutcome({
  dirty,
  holdsSave = false,
  savable,
  sending,
  busy,
  saved,
  stale,
  problem,
  problemId,
  saveRef,
  onCancel,
  onDismiss,
  onKeep,
  onReview,
}: SaveOutcomeProps) {
  const { t } = useTranslation();
  const shows = dirty || saved || holdsSave;

  return (
    <div className={styles["outcome"]} data-state={shows ? "shown" : "empty"}>
      {stale === undefined ? (
        <SaveActions
          busy={busy}
          dirty={dirty}
          holdsSave={holdsSave}
          savable={savable}
          saved={saved}
          saveRef={saveRef}
          sending={sending}
          onCancel={onCancel}
        />
      ) : (
        <StaleNotice
          busy={busy}
          mine={stale.mine}
          theirs={stale.theirs}
          onKeep={onKeep}
          onReview={onReview}
        />
      )}
      {problem === undefined ? undefined : (
        <p className={styles["problem"]} id={problemId} role="alert">
          {t(problem.key, problem.values)}
        </p>
      )}
      {problem === undefined || onDismiss === undefined ? undefined : (
        <Button
          aria-describedby={problemId}
          className={styles["dismiss"]}
          size={ButtonSizes.SM}
          variant={ButtonVariants.GHOST}
          onClick={onDismiss}
        >
          {t("instance.valueSave.dismiss")}
        </Button>
      )}
    </div>
  );
}
