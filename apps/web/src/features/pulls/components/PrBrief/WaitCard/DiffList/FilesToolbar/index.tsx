import { useTranslation } from "react-i18next";
import { formatDisplayPath } from "brief-core/hidden-chars";

import { Button, ButtonSizes, ButtonVariants } from "@web/components/Button";
import { LocSign, LocSigns } from "@web/components/LocSign";
import type { ChangedFilesTotals } from "../../changed-files/types";
import styles from "./FilesToolbar.module.scss";

export interface FilesToolbarProps {
  totals: ChangedFilesTotals;
  /** The folder every listed file shares, empty when they share none. */
  root: string;
  allOpen: boolean;
  onToggleAll: () => void;
}

/** What the list holds, and the one switch that opens or folds all of it. */
export function FilesToolbar({
  totals,
  root,
  allOpen,
  onToggleAll,
}: FilesToolbarProps) {
  const { t } = useTranslation();
  const toggleAllLabel = allOpen
    ? t("pulls.wait.files.collapseAll")
    : t("pulls.wait.files.expandAll");

  return (
    <div className={styles["toolbar"]}>
      <p className={styles["facts"]} data-testid="diff-list-facts">
        <span className={styles["count"]}>
          {t("pulls.wait.files.count", { count: totals.files })}
        </span>
        {root === "" ? null : (
          <span className={styles["root"]}>{formatDisplayPath(root)}</span>
        )}
        <LocSign count={totals.added} sign={LocSigns.ADD} />
        <LocSign count={totals.removed} sign={LocSigns.DEL} />
      </p>
      <Button
        onClick={onToggleAll}
        size={ButtonSizes.SM}
        variant={ButtonVariants.GHOST}
      >
        {toggleAllLabel}
      </Button>
    </div>
  );
}
