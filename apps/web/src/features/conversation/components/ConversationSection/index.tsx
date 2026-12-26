// Chips need text as well as color; digest rows use button disclosures.
// Keep expansion keyed by thread id across refetches. Refresh on focus/navigation
// and manual request, without background polling.
import { SharedReviewHistory } from "./SharedReviewHistory";
import { ReviewSummaries } from "./ReviewSummaries";
import { useDeferredValue, useState } from "react";
import { useTranslation } from "react-i18next";

import { isFilterActive } from "../../utils/filter";
import { Button } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { CollapsibleBar } from "@web/components/CollapsibleBar";
import { BarHeadingLevels } from "@web/components/CollapsibleBar/types";
import rowStyles from "../../rows.module.scss";
import { DigestGroupView } from "./DigestGroupView";
import { HeadSummary } from "./HeadSummary";
import { RegionBoundary } from "@web/components/RegionBoundary";
import styles from "./ConversationSection.module.scss";
import type { BriefChunk } from "@web/features/brief/model";
import type { ReviewComment } from "@web/features/review/utils";
import type { ConversationFilter } from "../../utils/filter";
import type { ConversationPlan } from "./types";
import { useConversationSectionFacade } from "./useConversationSectionFacade";

export interface ConversationSectionProps {
  plan: ConversationPlan;
  /** Writes are off (no session): the reply composers refuse. */
  readOnlyReason?: string | undefined;
  chunks: readonly BriefChunk[];
  localComments: readonly ReviewComment[];
  submittedReviewIds: readonly number[];
  /**
   * Jump to a chunk, or with `target` to a thread's row inside its diff: the
   * row is the destination, the chunk its container.
   */
  jumpToChunk: (
    chunkId: string,
    target?: { rowId: string; threadId: number },
  ) => void;
  markCommentsSubmitted: (ids: readonly string[]) => void;
  /** Collapsed/expanded state is the PAGE's (the C shortcut expands it). */
  open: boolean;
  onToggle: () => void;
  /**
   * A thread to land on: once the conversation is loaded, its digest row
   * expands, scrolls into view, flashes, and takes focus.
   */
  focusThreadId?: number | undefined;
  /**
   * The toolbar owns filter writes; this section reads the same URL state as the diff.
   * Keep it off the plan whose identity protects memoized chunk cards.
   */
  filter?: ConversationFilter | undefined;
  beginSmoothScroll?: () => () => void;
}

/**
 * Error states stay specific and the empty state teaches. Own threads carry a
 * "yours" tag from the review-id reconciliation, and drafts the reconciliation
 * proved posted flip to submitted (server-backed wins).
 */
export function ConversationSection(props: ConversationSectionProps) {
  const { plan, jumpToChunk, open, onToggle } = props;
  const { t } = useTranslation();
  const facade = useConversationSectionFacade(props);
  const [visited, setVisited] = useState(open);
  const deferredOpen = useDeferredValue(open);
  // The landing gives up after a few frames, so a linked row cannot wait.
  const opensOnLinkedThread = open && props.focusThreadId !== undefined;
  if (!visited && (deferredOpen || opensOnLinkedThread)) {
    setVisited(true);
  }
  const { query, conversation, digest, verdicts, disclosure } = facade;

  const summary =
    facade.summaryParts.length === 0 ? undefined : (
      <HeadSummary parts={facade.summaryParts} />
    );
  const empty =
    conversation !== undefined && digest.length === 0 && verdicts.length === 0;
  const hasReviews = verdicts.length > 0;
  const hasThreads = Boolean(facade.filtered?.threads.length);
  const discussionHeading = hasThreads
    ? t("conversation.fileThreads")
    : t("conversation.generalComments");
  const refreshAction = open ? (
    <Button
      className={styles["refresh"]}
      disabled={query.isFetching}
      loading={query.isFetching}
      variant="quiet"
      onClick={facade.refresh}
    >
      {query.isFetching ? null : (
        <Icon name={IconNames.ARROWS_CLOCKWISE} size={IconSizes.MD} />
      )}
      {query.isFetching
        ? t("conversation.refreshing")
        : t("conversation.refresh")}
    </Button>
  ) : undefined;
  const threadsResetKey = String(query.dataUpdatedAt);

  return (
    <CollapsibleBar
      data-conversation-section=""
      headingLevel={BarHeadingLevels.H2}
      open={open}
      summary={summary}
      title={
        <>
          <Icon name={IconNames.CHAT_TEXT} size={IconSizes.LG} />
          {t("conversation.heading")}
        </>
      }
      toggleClassName={styles["headingToggle"]}
      toggleId="conversation-heading"
      onToggle={onToggle}
    >
      {visited ? (
        <div className={styles["body"]}>
          {plan.sharedReviews ? (
            <SharedReviewHistory
              plan={plan.sharedReviews}
              conversationOpen={open}
            />
          ) : null}
          <div className={styles["actions"]}>
            {empty ? (
              <p className={rowStyles["note"]}>
                {isFilterActive(facade.filter)
                  ? t("conversation.noneMatchFilter")
                  : t("conversation.noneYet")}
              </p>
            ) : null}
            {conversation !== undefined && !empty ? (
              <h3 className={styles["label"]}>
                {hasReviews ? t("conversation.reviews") : discussionHeading}
              </h3>
            ) : null}
            {query.isPending ? (
              <p className={rowStyles["note"]} role="status">
                {t("conversation.loading")}
              </p>
            ) : null}
            {query.isError ? (
              <p className={rowStyles["error"]} role="alert">
                {t("conversation.readFailed")}
              </p>
            ) : null}
            {query.data?.kind === "unauthorized" ? (
              <p className={rowStyles["error"]} role="alert">
                {t("conversation.unauthorized")}
              </p>
            ) : null}
            {query.data?.kind === "not-found" ? (
              <p className={rowStyles["error"]} role="alert">
                {t("conversation.notFound")}
              </p>
            ) : null}
            {query.data?.kind === "unavailable" ? (
              <p className={rowStyles["error"]} role="alert">
                {t("conversation.unavailable")}
              </p>
            ) : null}
            {refreshAction}
          </div>
          {conversation !== undefined ? (
            <RegionBoundary
              heading={<h3>{t("conversation.renderFailed")}</h3>}
              holdsServerFailure
              resetKey={threadsResetKey}
            >
              <ReviewSummaries
                reviews={verdicts}
                threads={facade.filtered?.threads}
                onThread={facade.landOnThread}
              />
              {hasReviews && hasThreads ? (
                <h3 className={styles["label"]}>
                  {t("conversation.fileThreads")}
                </h3>
              ) : null}
              {digest.map((group) => (
                <DigestGroupView
                  briefGeneratedAt={plan.briefGeneratedAt}
                  composer={facade.composer}
                  expandedGroups={disclosure.expandedGroups}
                  expandedThreads={disclosure.expandedThreads}
                  group={group}
                  jumpToChunk={jumpToChunk}
                  key={group.id}
                  showGeneralHeading={hasReviews || hasThreads}
                  showAll={disclosure.showAll}
                  shownAll={disclosure.shownAllGroups.has(group.id)}
                  toggleGroup={disclosure.toggleGroup}
                  toggleThread={disclosure.toggleThread}
                />
              ))}

              {conversation.hasMoreThreads ||
              conversation.hasMoreReviews ||
              conversation.hasMorePrComments ? (
                <p className={rowStyles["note"]}>
                  {t("conversation.tooLarge")}
                </p>
              ) : null}
            </RegionBoundary>
          ) : null}
        </div>
      ) : null}
    </CollapsibleBar>
  );
}
