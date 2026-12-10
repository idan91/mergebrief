import type { Ref } from "react";
import { useTranslation } from "react-i18next";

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
  savable: boolean;
  sending: boolean;
  busy: boolean;
  saved: boolean;
  /** Present when the last save was refused because the value had changed. */
  stale: StaleValues | undefined;
  /** Why the last save was refused, for any other reason. */
  problem: ListNotice | undefined;
  saveRef: Ref<HTMLButtonElement>;
  onCancel: () => void;
  onKeep: () => void;
  onReview: () => void;
}

/** Everything a row shows under its control: its save, or the two values a stale refusal left, and the line that says why a save failed. */
export function SaveOutcome({
  dirty,
  savable,
  sending,
  busy,
  saved,
  stale,
  problem,
  saveRef,
  onCancel,
  onKeep,
  onReview,
}: SaveOutcomeProps) {
  const { t } = useTranslation();
  const shows = dirty || saved;

  return (
    <div className={styles["outcome"]} data-state={shows ? "shown" : "empty"}>
      {stale === undefined ? (
        <SaveActions
          busy={busy}
          dirty={dirty}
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
        <p className={styles["problem"]} role="alert">
          {t(problem.key, problem.values)}
        </p>
      )}
    </div>
  );
}
