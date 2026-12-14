import { UnknownValues } from "@web/utils/open-enum/types";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { MentionText } from "@web/components/Markdown/MentionText";
import { VERDICT_LABEL_KEYS } from "../../../utils/chips";
import { ReviewVerdictStates, type ReviewVerdictState } from "types";
import { useTranslation } from "react-i18next";
import { formatDate, renderedLocale } from "@web/i18n/locale";
import { LinkButton } from "@web/components/LinkButton";
import type { ConversationThread, ConversationReview } from "../../../types";
import rowStyles from "../../../rows.module.scss";
import styles from "./ReviewSummaries.module.scss";
import { getThreadLocation } from "../../../utils/digest";
import { groupReviewThreads } from "./utils";
const VERDICT_STATE_ATTRIBUTES: Record<ReviewVerdictState, string> = {
  [ReviewVerdictStates.APPROVED]: "approved",
  [ReviewVerdictStates.CHANGES_REQUESTED]: "changes-requested",
  [ReviewVerdictStates.COMMENTED]: "commented",
  [ReviewVerdictStates.DISMISSED]: "dismissed",
};

export interface ReviewSummariesProps {
  reviews: readonly ConversationReview[];
  threads: readonly ConversationThread[] | undefined;
  onThread: (threadId: number) => void;
}
export function ReviewSummaries({
  reviews,
  threads,
  onThread,
}: ReviewSummariesProps) {
  const { t, i18n } = useTranslation();
  if (reviews.length === 0) {
    return null;
  }
  const locale = renderedLocale(i18n.resolvedLanguage);
  const linked = groupReviewThreads(threads ?? []);
  return (
    <ul
      aria-label={t("conversation.ariaLabelVerdicts")}
      className={styles["verdicts"]}
    >
      {reviews.map((review) => (
        <li className={styles["verdict"]} key={review.reviewId}>
          <div className={styles["byline"]}>
            <span className={rowStyles["author"]}>
              @{review.author.login}
              {review.author.isBot ? (
                <span className={rowStyles["botTag"]}>
                  {t("conversation.botTag")}
                </span>
              ) : null}
            </span>
            {review.state === UnknownValues.UNKNOWN ? null : (
              <span
                className={rowStyles["chip"]}
                data-state={VERDICT_STATE_ATTRIBUTES[review.state]}
              >
                {t(VERDICT_LABEL_KEYS[review.state])}
              </span>
            )}
            {review.submittedAt === undefined ? null : (
              <time dateTime={review.submittedAt}>
                {formatDate(review.submittedAt, locale)}
              </time>
            )}
          </div>
          <div className={styles["summary"]}>
            {review.body.trim() !== "" ? (
              <span className={styles["body"]}>
                <MentionText text={review.body} inlineCode />
              </span>
            ) : null}
            {linked.get(review.reviewId)?.map((thread) => (
              <LinkButton
                key={thread.rootCommentId}
                className={styles["link"]}
                onClick={() => onThread(thread.rootCommentId)}
              >
                <bdi>{getThreadLocation(thread)}</bdi>
                <Icon
                  name={IconNames.ARROW_ELBOW_DOWN_RIGHT}
                  size={IconSizes.SM}
                />
              </LinkButton>
            ))}
          </div>
        </li>
      ))}
    </ul>
  );
}
