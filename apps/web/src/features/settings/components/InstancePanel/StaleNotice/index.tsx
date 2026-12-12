import { useEffect, useId, useRef } from "react";
import { useTranslation } from "react-i18next";

import { Button, ButtonSizes } from "@web/components/Button";
import { ReadBackLines } from "../ReadBackLines";
import type { ReadBack } from "../setting-save/types";
import styles from "./StaleNotice.module.scss";

export interface StaleNoticeProps {
  /** The value now saved, in words. */
  theirs: string;
  /** The value still in the field, in words. */
  mine: string;
  /** What saving the field's value would change in the saved one, for values whose words alone can read the same. */
  detail?: ReadBack | undefined;
  /** The panel's one save is busy with another change. */
  busy: boolean;
  /** Puts the saved value back in the field. */
  onKeep: () => void;
  /** Leaves the Operator's value in the field, ready to save. */
  onReview: () => void;
}

/**
 * A save refused because the value changed while it was being edited. It
 * names both values and offers each. The block takes focus when it shows, so
 * a screen reader reads its lead and copy, and the two choices come next.
 */
export function StaleNotice({
  theirs,
  mine,
  detail,
  busy,
  onKeep,
  onReview,
}: StaleNoticeProps) {
  const { t } = useTranslation();
  const leadId = useId();
  const copyId = useId();
  const detailId = useId();
  const describedBy = detail === undefined ? copyId : `${copyId} ${detailId}`;
  const blockRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    blockRef.current?.focus();
  }, []);

  return (
    <div
      aria-describedby={describedBy}
      aria-labelledby={leadId}
      className={styles["notice"]}
      ref={blockRef}
      role="group"
      tabIndex={-1}
    >
      <p className={styles["lead"]} id={leadId}>
        {t("instance.valueSave.stale.lead")}
      </p>
      <p className={styles["copy"]} id={copyId}>
        {t("instance.valueSave.stale.copy", { theirs, mine })}
      </p>
      {detail === undefined ? null : (
        <div id={detailId}>
          <ReadBackLines readBack={detail} />
        </div>
      )}
      <div className={styles["actions"]}>
        <Button
          className={styles["action"]}
          disabled={busy}
          size={ButtonSizes.SM}
          onClick={onKeep}
        >
          {t("instance.valueSave.stale.keep", { value: theirs })}
        </Button>
        <Button
          className={styles["action"]}
          disabled={busy}
          size={ButtonSizes.SM}
          onClick={onReview}
        >
          {t("instance.valueSave.stale.review", { value: mine })}
        </Button>
      </div>
    </div>
  );
}
