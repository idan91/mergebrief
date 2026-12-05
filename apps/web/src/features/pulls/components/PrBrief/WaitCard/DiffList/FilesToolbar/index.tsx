import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { formatDisplayPath } from "brief-core/hidden-chars";

import { Button, ButtonSizes, ButtonVariants } from "@web/components/Button";
import { DiffViewSwitch } from "@web/components/DiffRows/DiffViewSwitch";
import type { DiffView } from "@web/components/DiffRows/types";
import { LocSign, LocSigns } from "@web/components/LocSign";
import { useSingleKeyShortcutsOn } from "@web/components/ShortcutsModal/useSingleKeyShortcutsOn";
import { Skeleton } from "@web/components/Skeleton";
import type { ChangedFilesTotals } from "../../changed-files/types";
import { DIFF_VIEW_KEY } from "../../files-reading/consts";
import { FilterField } from "../../FilterField";
import { COUNT_WIDTH, ROOT_WIDTH, ToolbarControls } from "./consts";
import styles from "./FilesToolbar.module.scss";

export interface FilesToolbarProps {
  /** The diff is still loading: its facts are shapes and every control waits, unavailable. */
  pending?: boolean;
  /** How many files the list holds, of how many when a filter narrows it. */
  tallyLine: string;
  /** The line counts of the files the list holds. */
  totals: ChangedFilesTotals;
  /** The folder every changed file shares, empty when they share none. */
  root: string;
  allOpen: boolean;
  onToggleAll: () => void;
  /** The list has room for two sides; without it there is no switch to offer. */
  fitsTwoSides: boolean;
  /** The view the switch leads to. */
  viewTarget: DiffView;
  onToggleView: () => void;
  query: string;
  onChangeQuery: (query: string) => void;
  filterRef: RefObject<HTMLInputElement | null>;
}

/**
 * What the list holds, the switch between the diff views, and the one that
 * opens or folds every file.
 * Where no rail is drawn, it carries the filter the rail would.
 * While the diff loads only what the diff brings is drawn as shapes: the
 * controls are the page's own, so they show at once and wait, unavailable.
 * Each carries its name, so focus held on a waiting one stays on it when the
 * list lands.
 */
export function FilesToolbar({
  pending = false,
  tallyLine,
  totals,
  root,
  allOpen,
  onToggleAll,
  fitsTwoSides,
  viewTarget,
  onToggleView,
  query,
  onChangeQuery,
  filterRef,
}: FilesToolbarProps) {
  const { t } = useTranslation();
  const hasFiles = totals.files > 0;
  const viewKey = useSingleKeyShortcutsOn() ? DIFF_VIEW_KEY : undefined;
  const toggleAllLabel = allOpen
    ? t("pulls.wait.files.collapseAll")
    : t("pulls.wait.files.expandAll");

  return (
    <div className={styles["toolbar"]}>
      <div className={styles["filter"]}>
        <FilterField
          disabled={pending}
          fieldRef={filterRef}
          onChange={onChangeQuery}
          value={query}
        />
      </div>
      {pending ? (
        <Skeleton
          aria-hidden="true"
          className={styles["pendingFacts"]}
          data-testid="diff-facts-skeleton"
        >
          <span className={styles["shapes"]}>
            <Skeleton.Rectangle width={COUNT_WIDTH} />
            <Skeleton.Rectangle width={ROOT_WIDTH} />
          </span>
        </Skeleton>
      ) : (
        <p className={styles["facts"]} data-testid="diff-list-facts">
          <span className={styles["count"]}>{tallyLine}</span>
          {root === "" ? null : (
            <span className={styles["root"]}>{formatDisplayPath(root)}</span>
          )}
          {hasFiles ? (
            <LocSign count={totals.added} sign={LocSigns.ADD} />
          ) : null}
          {hasFiles ? (
            <LocSign count={totals.removed} sign={LocSigns.DEL} />
          ) : null}
        </p>
      )}
      {fitsTwoSides ? (
        <span
          className={styles["viewSwitch"]}
          data-control={ToolbarControls.VIEW}
        >
          <DiffViewSwitch
            disabled={pending}
            shortcut={pending ? undefined : viewKey}
            target={viewTarget}
            testId="wait-diff-view"
            onToggle={onToggleView}
          />
        </span>
      ) : null}
      {pending || hasFiles ? (
        <Button
          data-control={ToolbarControls.TOGGLE_ALL}
          disabled={pending}
          size={ButtonSizes.SM}
          variant={ButtonVariants.GHOST}
          onClick={onToggleAll}
        >
          {toggleAllLabel}
        </Button>
      ) : null}
    </div>
  );
}
