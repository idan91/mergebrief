import type { CombinedResult } from "contract";
import { createPortal } from "react-dom";
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ReviewPlanStatuses, ReviewPlanTargetKinds } from "types/reviews";
import { UnknownValues } from "@web/utils/open-enum/types";
import { Button, ButtonSizes } from "@web/components/Button";
import { Modal } from "@web/components/Modal";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import type { Brief } from "@web/features/brief/model";
import type { SessionWriteTarget } from "../../session/writes";
import { PlanForm } from "./PlanForm";
import { PlanItem } from "./PlanItem";
import styles from "./MyReview.module.scss";
import { useMyReviewFacade } from "./useMyReviewFacade";

export interface MyReviewProps {
  target: SessionWriteTarget;
  displayedResult?: CombinedResult | undefined;
  groups: Brief["changeGroups"];
  outsideGroups?: ReadonlySet<string> | undefined;
  readOnly: boolean;
  revisionPending?: boolean;
  jumpToGroup: (id: string) => void;
}
export function MyReview({
  target: sessionTarget,
  displayedResult,
  groups,
  outsideGroups,
  readOnly,
  revisionPending = false,
  jumpToGroup,
}: MyReviewProps) {
  const { t } = useTranslation();
  const toggleId = useId();
  const outsideId = useId();
  const {
    viewerId,
    scope,
    query,
    open,
    mounted,
    hasPlans,
    asked,
    opener,
    heading,
    question,
    initialFocus,
    openList,
    close,
  } = useMyReviewFacade(sessionTarget, revisionPending);
  if (viewerId === undefined) {
    return null;
  }

  const plans: ReactNode[] = [];
  const outside: ReactNode[] = [];
  const ready = open && query.isSuccess;
  if (ready) {
    const titles = new Map<string, string>();
    const outcomeTitles = new Map<string, string>();
    if (
      displayedResult?.current &&
      displayedResult.baseSha === scope.base &&
      displayedResult.headSha === scope.head
    ) {
      for (const outcome of displayedResult.answer.outcomes) {
        outcomeTitles.set(`${displayedResult.id}:${outcome.id}`, outcome.title);
      }
    }
    for (const group of groups) {
      titles.set(group.id, group.title);
    }

    for (const plan of query.data.plans) {
      const { original, lastVerified, status } = plan;
      const { revision, target } = lastVerified;
      const current =
        scope.base === revision.baseSha && scope.head === revision.headSha;
      const placed =
        status !== ReviewPlanStatuses.PROVISIONAL &&
        status !== UnknownValues.UNKNOWN;
      const askedGroup =
        target.kind === ReviewPlanTargetKinds.QUESTION &&
        original.target.kind === ReviewPlanTargetKinds.QUESTION;
      const outcome =
        target.kind === ReviewPlanTargetKinds.OUTCOME &&
        original.target.kind === ReviewPlanTargetKinds.OUTCOME;
      const labels = outcome ? outcomeTitles : titles;
      const match = placed && (outcome || askedGroup) && current;
      const title = match ? labels.get(target.id) : undefined;
      const separate =
        askedGroup && title !== undefined && outsideGroups?.has(target.id);
      const rows = separate ? outside : plans;
      rows.push(
        <PlanItem
          key={plan.id}
          plan={plan}
          onLeave={close}
          jumpToGroup={jumpToGroup}
          title={title}
          scope={scope}
          readOnly={readOnly}
          toggleId={toggleId}
        />,
      );
    }
  }
  const title = t("review.plans.title");
  const modal = (
    <Modal
      open={open}
      instant
      labelledBy={toggleId}
      opener={opener}
      close={close}
      initialFocus={initialFocus}
    >
      <Modal.Header
        id={toggleId}
        headingRef={heading}
        title={title}
        detail={t("review.plans.note")}
        close={close}
      />
      <div className={styles["plans"]}>
        {open && query.isPending ? (
          <span role="status">{t("review.plans.loading")}</span>
        ) : null}
        {query.isError ? (
          <span role="alert">{t("review.plans.unavailable")}</span>
        ) : null}
        {ready ? (
          <>
            {plans}
            {outside.length === 0 ? null : (
              <section aria-labelledby={outsideId} className={styles["plans"]}>
                <h3 id={outsideId}>{t("review.plans.outside")}</h3>
                {outside}
              </section>
            )}
          </>
        ) : null}
        {!readOnly ? (
          <PlanForm
            plans={ready ? query.data.plans : undefined}
            key={viewerId}
            groups={groups}
            scope={scope}
            asked={asked}
            question={question}
          />
        ) : null}
        {open && query.isError ? (
          <Button
            size={ButtonSizes.SM}
            disabled={query.isFetching}
            onClick={() => {
              document.getElementById(toggleId)?.focus();
              void query.refetch();
            }}
          >
            {t("review.plans.reload")}
          </Button>
        ) : null}
      </div>
    </Modal>
  );
  return (
    <>
      {hasPlans ? (
        <Button
          className={styles["trigger"]}
          size={ButtonSizes.SM}
          aria-label={title}
          disabled={revisionPending}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={(event) => openList(event.currentTarget)}
        >
          <Icon name={IconNames.LIST_CHECKS} size={IconSizes.MD} />
          <span className={styles["label"]}>{title}</span>
        </Button>
      ) : null}
      {mounted ? createPortal(modal, document.body) : null}
    </>
  );
}
