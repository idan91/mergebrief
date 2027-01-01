import { Link, useMatchRoute } from "@tanstack/react-router";
import { memo, type CSSProperties, type Ref } from "react";
import { useTranslation } from "react-i18next";
import {
  type InboxArchivedFilter,
  type InboxSort,
  PullRequestSources,
} from "types";

import { AuthorChip } from "@web/components/AuthorChip";
import {
  Chip,
  ChipElements,
  ChipTones,
  ChipVariants,
} from "@web/components/Chip";
import { NAVIGATION_NOTICE_DELAY } from "@web/components/NavigationProgress/consts";
import { ScreenReaderOnly } from "@web/components/ScreenReaderOnly";
import { TitleSegmentKinds, type InboxItem } from "../../../types";
import { needsReviewer, pickAgeAt, splitTitleCode } from "../../../utils";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { ROW_PRELOAD_DELAY_MS } from "../consts";
import styles from "./InboxRow.module.scss";
import { RowActions } from "./RowActions";
import { RowEnd } from "./RowEnd";
import { RowLead } from "./RowLead";
import { RowMark } from "./RowMark";
import { RowReason } from "./RowReason";
import { useRowGeneration } from "./useRowGeneration";
import {
  describeRow,
  formatAgeLabel,
  readOtherAuthor,
  readRowTitle,
} from "./utils";

type RowStyle = CSSProperties & {
  "--index": number;
  "--notice-delay": typeof NAVIGATION_NOTICE_DELAY;
};

export interface InboxRowProps {
  item: InboxItem;
  /** Position in the page, for the first-load stagger and the keyboard cursor. */
  index: number;
  sort: InboxSort;
  /** Epoch ms at the start of the minute the list rendered in: ages count from it. */
  nowMinute: number;
  /** The keyboard cursor rests on this row. */
  cursor: boolean;
  /** The row is ticked for a bulk action. */
  selected: boolean;
  selecting?: boolean;
  /** `range` is a shift-click: the rows since the last tick take `checked`. */
  onSelectRow: (item: InboxItem, checked: boolean, range?: boolean) => void;
  /** The list holds the cursor row so it can scroll it into view. */
  rowRef?: Ref<HTMLLIElement> | undefined;
  /** The view the row sits in, for the archive action's direction. */
  archived: InboxArchivedFilter;
  /** A restore is pending, so this row's Archive waits for it. */
  archiveHeld: boolean;
  /** Every matching row is being read for a bulk action, so this row's Delete waits. */
  deleteHeld: boolean;
  onAnnounce: (message: string) => void;
  onArchived: (message: string, gone: readonly InboxItem[]) => void;
  onDelete: (item: InboxItem) => void;
  onPurgeAttachments: (item: InboxItem) => void;
  /** The row archived or unarchived and is leaving the list. */
  onRemoved: (item: InboxItem) => void;
  /** Focus landed in the row or in its menu, which renders in a portal. */
  onFocusRow: (item: InboxItem) => void;
}

/**
 * The checkbox and the review mark lead, each in its own column. Then two
 * lines: the title with its chips, then the source, repository, number, age
 * and a held head's first reason; on a phone the title takes up to two lines
 * beside the actions, the states close the second line, and the chips and
 * the reason each take a line below. The checkbox, review mark and actions are separate
 * targets outside the link.
 * Memoized for a measured cost: the list renders on every cursor key, tick
 * and toast, and a page of rows took that render with it.
 */
export const InboxRow = memo(function InboxRow({
  item,
  index,
  sort,
  nowMinute,
  cursor,
  selected,
  selecting = false,
  onSelectRow,
  rowRef,
  archived,
  archiveHeld,
  deleteHeld,
  onAnnounce,
  onArchived,
  onDelete,
  onPurgeAttachments,
  onRemoved,
  onFocusRow,
}: InboxRowProps) {
  const { t } = useTranslation();
  const rowParams = { repoId: item.repoId, prNumber: String(item.prNumber) };
  const matchRoute = useMatchRoute();
  const pendingMatch = matchRoute({
    to: "/repos/$repoId/pulls/$prNumber",
    params: rowParams,
    pending: true,
    includeSearch: false,
  });
  const opening = pendingMatch !== false;
  const generation = useRowGeneration(item);
  const ageAt = pickAgeAt(item, sort);
  const rowTitle =
    readRowTitle(item.title) ??
    t("home.inbox.number", { number: item.prNumber });
  const titleSegments = splitTitleCode(rowTitle);
  const repoLabel = item.repoSlug ?? item.repoId;
  const stackPosition =
    item.stack === undefined ? undefined : { ...item.stack };
  const hasChips =
    stackPosition !== undefined || item.unreachable || item.behind;
  const age =
    ageAt === undefined
      ? undefined
      : formatAgeLabel(t, ageAt, new Date(nowMinute));
  const description = describeRow(t, item, generation);
  const rowStyle: RowStyle = {
    "--index": index,
    "--notice-delay": NAVIGATION_NOTICE_DELAY,
  };

  function handleSelect(checked: boolean, range: boolean): void {
    onSelectRow(item, checked, range);
  }
  function handleRemoved(): void {
    onRemoved(item);
  }
  function handleFocus(): void {
    onFocusRow(item);
  }

  const otherAuthor = readOtherAuthor(item);

  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- observes focus bubbling from the row's controls and its portalled menu; adds no interaction
    <li
      className={styles["row"]}
      data-cursor={cursor}
      data-opening={opening ? "" : undefined}
      data-needs-you={needsReviewer(item)}
      data-selected={selected}
      data-selecting={selecting}
      data-testid="inbox-row"
      data-unreachable={item.unreachable}
      ref={rowRef}
      style={rowStyle}
      onFocus={handleFocus}
    >
      <RowLead
        className={styles["lead"]}
        selected={selected}
        title={rowTitle}
        onSelect={handleSelect}
      />
      <RowMark className={styles["mark"]} reviewState={item.reviewState} />
      <Link
        className={styles["main"]}
        data-row-link=""
        params={rowParams}
        preloadDelay={ROW_PRELOAD_DELAY_MS}
        to="/repos/$repoId/pulls/$prNumber"
      >
        <ScreenReaderOnly>{description}</ScreenReaderOnly>{" "}
        <span className={styles["title"]}>
          <span className={styles["titleText"]} data-testid="inbox-row-title">
            {titleSegments.map((segment, position) =>
              segment.kind === TitleSegmentKinds.CODE ? (
                <code key={position}>{segment.text}</code>
              ) : (
                segment.text
              ),
            )}
          </span>{" "}
          {hasChips ? (
            <span className={styles["chips"]}>
              {stackPosition === undefined ? null : (
                <Chip
                  as={ChipElements.SPAN}
                  className={styles["chip"]}
                  variant={ChipVariants.FACT}
                >
                  <Icon name={IconNames.STACK} size={IconSizes.SM} />
                  <ScreenReaderOnly>
                    {t("home.inbox.stackChipLabel", stackPosition)}
                  </ScreenReaderOnly>
                  <span aria-hidden="true">
                    {t("home.inbox.stackChip", stackPosition)}
                  </span>
                </Chip>
              )}
              {item.unreachable ? (
                <Chip
                  as={ChipElements.SPAN}
                  className={styles["chip"]}
                  tone={ChipTones.MUTED}
                  variant={ChipVariants.FACT}
                >
                  <Icon name={IconNames.EYE_SLASH} size={IconSizes.SM} />
                  <ScreenReaderOnly>
                    {t("home.inbox.unreachableChipLabel")}
                  </ScreenReaderOnly>
                  <span aria-hidden="true">
                    {t("home.inbox.unreachableChip")}
                  </span>
                </Chip>
              ) : null}
              {item.behind ? (
                <Chip
                  as={ChipElements.SPAN}
                  className={styles["chip"]}
                  tone={ChipTones.CHANGED}
                  variant={ChipVariants.FACT}
                >
                  <Icon name={IconNames.ARROW_UP} size={IconSizes.SM} />
                  <ScreenReaderOnly>
                    {t("home.inbox.behindChipLabel")}
                  </ScreenReaderOnly>
                  <span aria-hidden="true">{t("home.inbox.behindChip")}</span>
                </Chip>
              ) : null}
            </span>
          ) : null}
        </span>
        <span className={styles["sub"]}>
          {" "}
          <span className={styles["meta"]}>
            {item.viewerIsAuthor ? (
              <span
                aria-hidden="true"
                className={styles["you"]}
                data-testid="inbox-row-you"
              >
                {t("home.inbox.authorYou")}
              </span>
            ) : null}
            {otherAuthor === undefined ? null : (
              <span aria-hidden="true" className={styles["author"]}>
                <AuthorChip linked={false} login={otherAuthor} />
              </span>
            )}
            {item.source === PullRequestSources.URL ? (
              <span className={styles["source"]}>
                <Icon name={IconNames.LINK} size={IconSizes.SM} />
              </span>
            ) : null}
            <span className={styles["repo"]}>{repoLabel}</span>{" "}
            <span>{t("home.inbox.number", { number: item.prNumber })}</span>{" "}
            {age === undefined ? null : (
              <span suppressHydrationWarning>{age}</span>
            )}
          </span>{" "}
          <RowReason
            className={styles["reason"]}
            generation={generation}
            state={item.state}
          />
        </span>
      </Link>
      <span className={styles["end"]}>
        <RowEnd
          className={styles["states"]}
          draft={item.draft}
          generation={generation}
          state={item.state}
        />
        <RowActions
          archived={archived}
          archiveHeld={archiveHeld}
          className={styles["actions"]}
          deleteHeld={deleteHeld}
          item={item}
          onAnnounce={onAnnounce}
          onArchived={onArchived}
          onDelete={onDelete}
          onPurgeAttachments={onPurgeAttachments}
          onRemoved={handleRemoved}
        />
      </span>
    </li>
  );
});
