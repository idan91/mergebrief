import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { formatDisplayPath } from "brief-core/hidden-chars";

import { Button, ButtonSizes, ButtonVariants } from "@web/components/Button";
import { DiffViews, type DiffView } from "@web/components/DiffRows/types";
import { Icon } from "@web/components/Icon";
import {
  IconNames,
  IconRotations,
  IconSizes,
} from "@web/components/Icon/types";
import { IconButton, IconButtonSizes } from "@web/components/IconButton";
import { LocSign, LocSigns } from "@web/components/LocSign";
import { useSingleKeyShortcutsOn } from "@web/components/ShortcutsModal/useSingleKeyShortcutsOn";
import type { ChangedFilesTotals } from "../../changed-files/types";
import { DIFF_VIEW_KEY } from "../../files-reading/consts";
import { FilterField } from "../../FilterField";
import styles from "./FilesToolbar.module.scss";

/** The switch names and shows the view a click leads to. */
const VIEW_SWITCH_LABELS = {
  [DiffViews.SPLIT]: "brief.sidebar.diffViewToSplit",
  [DiffViews.UNIFIED]: "brief.sidebar.diffViewToUnified",
} as const;

export interface FilesToolbarProps {
  /** How many files the list holds, of how many when a filter narrows it. */
  tallyLine: string;
  /** The line counts of the files the list holds. */
  totals: ChangedFilesTotals;
  /** The folder every changed file shares, empty when they share none. */
  root: string;
  allOpen: boolean;
  onToggleAll: () => void;
  /** The list holds two sides; without the room there is no switch to offer. */
  canSwitchView: boolean;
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
 */
export function FilesToolbar({
  tallyLine,
  totals,
  root,
  allOpen,
  onToggleAll,
  canSwitchView,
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
  const viewIconRotation =
    viewTarget === DiffViews.UNIFIED
      ? IconRotations.QUARTER
      : IconRotations.NONE;

  return (
    <div className={styles["toolbar"]}>
      <div className={styles["filter"]}>
        <FilterField
          fieldRef={filterRef}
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
      {canSwitchView ? (
        <span className={styles["viewSwitch"]}>
          <IconButton
            aria-keyshortcuts={viewKey}
            callout="left"
            data-target={viewTarget}
            data-testid="wait-diff-view"
            label={t(VIEW_SWITCH_LABELS[viewTarget])}
            onClick={onToggleView}
            size={IconButtonSizes.MD}
          >
            <Icon
              name={IconNames.COLUMNS}
              rotation={viewIconRotation}
              size={IconSizes.MD}
            />
          </IconButton>
        </span>
      ) : null}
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
