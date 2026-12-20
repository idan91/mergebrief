import type { CombinedResult } from "contract";
import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@web/components/Button";
import { CollapsibleBar } from "@web/components/CollapsibleBar";
import { BarHeadingLevels } from "@web/components/CollapsibleBar/types";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { useViewerId } from "@web/features/account";
import type { Brief } from "@web/features/brief/model";
import type { SessionWriteTarget } from "../../session/writes";
import { PlanForm } from "./PlanForm";
import { PlanItem } from "./PlanItem";
import styles from "./MyReview.module.scss";
import { buildReviewPlansQueryOptions } from "../../session/plans/queries";

export interface MyReviewProps {
  target: SessionWriteTarget;
  displayedResult?: CombinedResult | undefined;
  groups: Brief["changeGroups"];
  readOnly: boolean;
  jumpToGroup: (id: string) => void;
}
export function MyReview({
  target,
  displayedResult,
  groups,
  readOnly,
  jumpToGroup,
}: MyReviewProps) {
  const { t } = useTranslation();
  const toggleId = useId();
  const viewerId = useViewerId();
  const [openFor, setOpenFor] = useState<string>();
  const open = viewerId !== undefined && openFor === viewerId;
  if (openFor !== undefined && !open) {
    setOpenFor(undefined);
  }
  const scope = { ...target, viewerId: open ? viewerId : "" };
  const query = useQuery({
    ...buildReviewPlansQueryOptions(scope),
    enabled: open,
  });
  if (viewerId === undefined) {
    return null;
  }

  const titles = new Map<string, string>();
  const outcomeTitles = new Map<string, string>();
  if (open) {
    if (
      displayedResult?.current &&
      displayedResult.baseSha === target.base &&
      displayedResult.headSha === target.head
    ) {
      for (const outcome of displayedResult.answer.outcomes) {
        outcomeTitles.set(`${displayedResult.id}:${outcome.id}`, outcome.title);
      }
    }
    for (const group of groups) {
      titles.set(group.id, group.title);
    }
  }
  return (
    <CollapsibleBar
      toggleId={toggleId}
      headingLevel={BarHeadingLevels.H2}
      title={
        <>
          <Icon name={IconNames.LIST_CHECKS} size={IconSizes.LG} />
          {t("review.plans.title")}
        </>
      }
      summary={t("review.plans.private")}
      open={open}
      onToggle={() => setOpenFor(open ? undefined : viewerId)}
    >
      <div className={styles["plans"]}>
        {open && query.isPending ? (
          <span role="status">{t("review.plans.loading")}</span>
        ) : null}
        {query.isError ? (
          <span role="alert">{t("review.plans.unavailable")}</span>
        ) : null}
        {open && query.isSuccess ? (
          <>
            <p>{t("review.plans.note")}</p>
            {query.data.plans.map((plan) => (
              <PlanItem
                key={plan.id}
                plan={plan}
                jumpToGroup={jumpToGroup}
                outcomeTitles={outcomeTitles}
                titles={titles}
                scope={scope}
                readOnly={readOnly}
                toggleId={toggleId}
              />
            ))}
            {!readOnly ? (
              <PlanForm
                plans={query.data.plans}
                key={viewerId}
                groups={groups}
                scope={scope}
              />
            ) : null}
          </>
        ) : null}
        {open ? (
          <Button
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            {t("review.plans.reload")}
          </Button>
        ) : null}
      </div>
    </CollapsibleBar>
  );
}
