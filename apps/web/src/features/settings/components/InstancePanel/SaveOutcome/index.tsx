import type { Ref } from "react";
import { useTranslation } from "react-i18next";

import { Button, ButtonSizes, ButtonVariants } from "@web/components/Button";
import type { ListNotice } from "../allowed-lists/types";
import { SaveActions, type SaveNote } from "../SaveActions";
import type { ReadBack } from "../setting-save/types";
import { StaleNotice } from "../StaleNotice";
import styles from "./SaveOutcome.module.scss";

/** Both values of a save refused as stale, in words. */
export interface StaleValues {
  readonly theirs: string;
  readonly mine: string;
  /** What saving `mine` would change in `theirs`, as marked lines. */
  readonly detail?: ReadBack | undefined;
}

export interface SaveOutcomeProps {
  dirty: boolean;
  /** Save stays in view while clean, off until there is a draft. */
  holdsSave?: boolean | undefined;
  /** Cancel stays in view while clean, for a form that Cancel closes. */
  holdsCancel?: boolean | undefined;
  /** The outcome closes a card form: a line over it, and Save stays in view. */
  footer?: boolean | undefined;
  /** A line at the start of the bar. */
  note?: SaveNote | undefined;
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
  holdsCancel = false,
  footer = false,
  note,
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
  const held = holdsSave || footer;
  const shows = dirty || saved || held || holdsCancel;

  return (
    <div
      className={styles["outcome"]}
      data-layout={footer ? "footer" : undefined}
      data-state={shows ? "shown" : "empty"}
    >
      {stale === undefined ? (
        <SaveActions
          busy={busy}
          dirty={dirty}
          holdsCancel={holdsCancel}
          holdsSave={held}
          note={note}
          savable={savable}
          saved={saved}
          saveRef={saveRef}
          sending={sending}
          onCancel={onCancel}
        />
      ) : (
        <StaleNotice
          busy={busy}
          detail={stale.detail}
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
