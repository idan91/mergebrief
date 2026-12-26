import { Link } from "@tanstack/react-router";
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { IconButton } from "@web/components/IconButton";
import { useViewerOperator } from "@web/features/account";
import { OPEN_GENERATION_SEARCH } from "@web/features/settings";
import { focusMainContent } from "@web/utils/main-content";
import {
  readDismissed,
  readServerDismissed,
  subscribeDismissed,
  writeDismissed,
} from "./storage";
import styles from "./TurnedOffNotice.module.scss";

function dismiss() {
  writeDismissed();
  focusMainContent();
}

/** One quiet line where the explanation would be, so a team learns it can have them. */
export function TurnedOffNotice() {
  const { t } = useTranslation();
  const operator = useViewerOperator();
  const dismissed = useSyncExternalStore(
    subscribeDismissed,
    readDismissed,
    readServerDismissed,
  );
  if (dismissed) {
    return null;
  }

  return (
    <div className={styles["notice"]} data-testid="explanations-off">
      <p className={styles["text"]}>
        <strong className={styles["lead"]}>{t("explanation.off.lead")}</strong>{" "}
        {t("explanation.off.detail")}{" "}
        {operator ? (
          <Link
            className={styles["link"]}
            search={OPEN_GENERATION_SEARCH}
            to="/settings"
          >
            {t("explanation.off.open")}
          </Link>
        ) : (
          t("explanation.off.ask")
        )}
      </p>
      <IconButton
        className={styles["dismiss"]}
        label={t("explanation.off.dismiss")}
        onClick={dismiss}
        size="sm"
      >
        <Icon name={IconNames.X} size={IconSizes.MD} />
      </IconButton>
    </div>
  );
}
