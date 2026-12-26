import { useTranslation } from "react-i18next";

import { useReviewSession } from "@web/features/review/session";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { LocSign, LocSigns } from "@web/components/LocSign";
import { ScreenReaderOnly } from "@web/components/ScreenReaderOnly";

import { GroupViewKinds } from "../../../../../../../model/utils/remainder";
import {
  getCategoryLabel,
  hasChangedLines,
  type GroupView,
} from "../../../../../../../model/utils/view-model";
import { resolveGroupName } from "../../../../../../../model/utils/resolve-group-name";
import { useDominantCategory } from "../../../../hooks/useDominantCategory";
import { MatchedText } from "../../../../../MatchedText";
import type { JumpFromSidebar } from "../../../types";
import { getChunkCountsLabel } from "./utils";
import styles from "./GroupRow.module.scss";

// Above this count the gaps alone can consume the available track.
const MAX_SEGMENTS = 24;

export interface GroupRowProps {
  group: GroupView;
  activeGroupId: string | null;
  groupThreadCounts?: ReadonlyMap<string, number> | undefined;
  jumpToGroup: JumpFromSidebar;
  /** What a search found this group by, marked in its title and its kind of change. */
  match?: string | undefined;
}

export function GroupRow({
  group,
  activeGroupId,
  groupThreadCounts,
  jumpToGroup,
  match = "",
}: GroupRowProps) {
  const { t } = useTranslation();
  const current = group.id === activeGroupId;
  const threadCount = groupThreadCounts?.get(group.id) ?? 0;
  const attributed = group.kind === GroupViewKinds.ATTRIBUTED;

  const reviewedChunks = useReviewSession((state) => state.reviewedChunks);
  const viewed = group.chunks.filter((chunk) =>
    reviewedChunks.has(chunk.id),
  ).length;
  const total = group.chunks.length;
  const unviewed = total - viewed;
  const segments =
    total <= MAX_SEGMENTS
      ? group.chunks.map((chunk) => (
          <span key={chunk.id} data-viewed={reviewedChunks.has(chunk.id)} />
        ))
      : undefined;
  const flagCount = group.chunks.reduce(
    (sum, chunk) => sum + chunk.riskSurface.length,
    0,
  );
  const ordinal = group.index + 1;
  const name = resolveGroupName(t, group);
  const dominant = useDominantCategory(group);
  const categoryLabel =
    dominant === undefined ? "" : getCategoryLabel(t, dominant);
  const chunkCounts = attributed ? getChunkCountsLabel(t, group) : undefined;
  const filesCount = attributed
    ? undefined
    : t("brief.group.filesCount", { count: group.chunks.length });
  const added = attributed ? group.coreAdded : group.added;
  const deleted = attributed ? group.coreDeleted : group.deleted;
  const showsLines = attributed || hasChangedLines(group);

  return (
    // oxlint-disable-next-line house/no-raw-button -- two-line list row on an alignment grid: block content the shared Button does not model
    <button
      aria-current={current ? "true" : undefined}
      className={styles["row"]}
      data-current={current ? "" : undefined}
      type="button"
      onClick={(event) => jumpToGroup(group.id, event)}
    >
      <span aria-hidden="true" className={styles["ordinal"]}>
        {ordinal}
      </span>
      <span className={styles["name"]}>
        <MatchedText match={match} text={name} />
      </span>
      <span className={styles["meta"]}>
        {attributed ? (
          <span className={styles["facts"]}>
            <span>
              <MatchedText match={match} text={categoryLabel} />
            </span>
            <span>{chunkCounts}</span>
          </span>
        ) : (
          <span className={styles["facts"]}>
            <span>{filesCount}</span>
          </span>
        )}
        {showsLines ? (
          <span className={styles["lines"]}>
            <LocSign sign={LocSigns.ADD} count={added} />{" "}
            <LocSign sign={LocSigns.DEL} count={deleted} />
            {attributed ? <> {t("brief.group.coreSuffix")}</> : null}
          </span>
        ) : null}
      </span>
      <span className={styles["progress"]}>
        {flagCount > 0 ? (
          <span>
            <Icon name={IconNames.WARNING_DIAMOND} size={IconSizes.SM} />{" "}
            {t("brief.group.flagsCount", { count: flagCount })}
          </span>
        ) : null}
        {segments && total > 0 ? (
          <span className={styles["segments"]} aria-hidden="true">
            {segments}
          </span>
        ) : null}
        {!segments ? (
          <span className={styles["segments"]} aria-hidden="true">
            <span data-viewed="true" style={{ flex: viewed }} />
            <span style={{ flex: unviewed }} />
          </span>
        ) : null}
        {t("brief.mobile.viewedSummary", { viewed, total })}
      </span>
      {threadCount > 0 ? (
        <span className={styles["threads"]}>
          <Icon name={IconNames.CHAT_FILL} size={IconSizes.SM} />
          <span aria-hidden="true">{threadCount}</span>
          <ScreenReaderOnly>
            {t("brief.toc.srThreads", { count: threadCount })}
          </ScreenReaderOnly>
        </span>
      ) : null}
    </button>
  );
}
