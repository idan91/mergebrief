// The PR's runs wait for a collaborator's Trigger approval: nothing ran and
// nothing failed. A pusher's Generate click approves the PR and queues its
// brief. Presentational; the state announcement lives in the body's region.
import { useTranslation } from "react-i18next";
import type { UnknownValue } from "@web/utils/open-enum/types";
import type { PrState } from "types";

import { TriggerAction } from "../TriggerAction";
import { useAwaitingTriggerCardFacade } from "./useAwaitingTriggerCardFacade";
import { StatusCard } from "../StatusCard";

export interface AwaitingTriggerCardProps {
  repoId: string;
  prNumber: number;
  /** Push alone, from PR meta: the route's collaborator bar. */
  viewerCanPush: boolean;
  /** The PR sits in an installation's world, which the route requires. */
  appInstalled: boolean;
  /** From PR meta; the route refuses a closed or merged PR. */
  prState: PrState | UnknownValue;
}

export function AwaitingTriggerCard(props: AwaitingTriggerCardProps) {
  const { t } = useTranslation();
  const { heading, detail, pending, announcement, onGenerate } =
    useAwaitingTriggerCardFacade(props);

  return (
    <StatusCard
      action={
        <TriggerAction
          actionLabel={t("pulls.awaitingTrigger.generate.action")}
          announcement={announcement}
          pending={pending}
          pendingLabel={t("pulls.awaitingTrigger.generate.pending")}
          onTrigger={onGenerate}
        />
      }
      detail={detail}
      ghostMark
      heading={heading}
      headingId="awaiting-trigger-heading"
      testId="brief-awaiting-trigger-card"
    />
  );
}
