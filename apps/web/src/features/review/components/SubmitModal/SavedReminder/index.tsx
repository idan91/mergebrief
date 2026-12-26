import { useTranslation } from "react-i18next";

import { LinkButton } from "@web/components/LinkButton";
import { useReviewActions } from "../../../session/flow/provider";
import { useSavedItemsAccess } from "../../../session/saved-items/provider";
import type { SavedItemsScope } from "../../../session/saved-items/types";
import { useSavedItems } from "../../../session/saved-items/useSavedItems";
import styles from "../SubmitModal.module.scss";

interface ReminderLineProps {
  scope: SavedItemsScope;
  close: () => void;
}

function ReminderLine({ scope, close }: ReminderLineProps) {
  const { t } = useTranslation();
  const { setSavedListOpen } = useReviewActions();
  const { items = [], failed } = useSavedItems(scope, { readOnMount: true });
  const count = items.length;
  if (failed) {
    return (
      <p className={styles["submitStatus"]}>{t("review.saved.unavailable")}</p>
    );
  }
  if (count === 0) {
    return null;
  }

  function showList() {
    close();
    setSavedListOpen(true);
  }

  return (
    <p className={styles["submitStatus"]}>
      {t("review.saved.reminder", { count })}{" "}
      <LinkButton onClick={showList}>{t("review.saved.show")}</LinkButton>
    </p>
  );
}

export interface SavedReminderProps {
  /** Closes Submit; the comment being written stays in the review. */
  close: () => void;
}

/** What the reviewer put aside, said once before they submit. It holds nothing up. */
export function SavedReminder({ close }: SavedReminderProps) {
  const access = useSavedItemsAccess();
  return access === undefined ? null : (
    <ReminderLine close={close} scope={access.scope} />
  );
}
