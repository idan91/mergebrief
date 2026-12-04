import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { formatDisplayPath } from "brief-core/hidden-chars";

import { Button, ButtonSizes, ButtonVariants } from "@web/components/Button";
import { LocSign, LocSigns } from "@web/components/LocSign";
import type { ChangedFilesTotals } from "../../changed-files/types";
import { FilterField } from "../../FilterField";
import styles from "./FilesToolbar.module.scss";

export interface FilesToolbarProps {
  /** How many files the list holds, of how many when a filter narrows it. */
  tallyLine: string;
  /** The line counts of the files the list holds. */
  totals: ChangedFilesTotals;
  /** The folder every changed file shares, empty when they share none. */
  root: string;
  allOpen: boolean;
  onToggleAll: () => void;
  query: string;
  onChangeQuery: (query: string) => void;
  filterRef: RefObject<HTMLInputElement | null>;
  /** Where focus goes when the filter leaves the page holding it. */
  findFocusFallback: () => HTMLElement | null;
}

/**
 * What the list holds, and the one switch that opens or folds all of it.
 * Where no rail is drawn, it carries the filter the rail would.
 */
export function FilesToolbar({
  tallyLine,
  totals,
  root,
  allOpen,
  onToggleAll,
  query,
  onChangeQuery,
  filterRef,
  findFocusFallback,
}: FilesToolbarProps) {
  const { t } = useTranslation();
  const hasFiles = totals.files > 0;
  const toggleAllLabel = allOpen
    ? t("pulls.wait.files.collapseAll")
    : t("pulls.wait.files.expandAll");

  return (
    <div className={styles["toolbar"]}>
      <div className={styles["filter"]}>
        <FilterField
          fieldRef={filterRef}
          findFocusFallback={findFocusFallback}
          onChange={onChangeQuery}
          value={query}
        />
      </div>
      <p className={styles["facts"]} data-testid="diff-list-facts">
        <span className={styles["count"]}>{tallyLine}</span>
        {root === "" ? null : (
          <span className={styles["root"]}>{formatDisplayPath(root)}</span>
        )}
        {hasFiles ? <LocSign count={totals.added} sign={LocSigns.ADD} /> : null}
        {hasFiles ? (
          <LocSign count={totals.removed} sign={LocSigns.DEL} />
        ) : null}
      </p>
      {hasFiles ? (
        <Button
          onClick={onToggleAll}
          size={ButtonSizes.SM}
          variant={ButtonVariants.GHOST}
        >
          {toggleAllLabel}
        </Button>
      ) : null}
    </div>
  );
}
