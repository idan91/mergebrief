import { useTranslation } from "react-i18next";
import type { GenerationFailureCode, PrState } from "types";
import type { UnknownValue } from "@web/utils/open-enum/types";

import { TriggerAction } from "../TriggerAction";
import { useFailedCardFacade } from "./useFailedCardFacade";
import { StatusCard } from "../StatusCard";

export interface FailedCardProps {
  /** Absent when the wire sent none or one this bundle doesn't know. */
  errorCode: GenerationFailureCode | undefined;
  /** Sanitized detail for the two codes that carry one. */
  errorDetail: string | undefined;
  attempts: number;
  repoId: string;
  prNumber: number;
  /** Push alone, from PR meta. */
  viewerCanPush: boolean;
  /** The PR sits in an installation's world, which the route requires. */
  appInstalled: boolean;
  /** From PR meta; the route refuses a closed or merged PR. */
  prState: PrState | UnknownValue;
}

export function FailedCard(props: FailedCardProps) {
  const { t } = useTranslation();
  const { detail, note, pending, announcement, onRegenerate } =
    useFailedCardFacade(props);

  return (
    <StatusCard
      action={
        <TriggerAction
          actionLabel={t("pulls.failed.regenerate.action")}
          announcement={announcement}
          pending={pending}
          pendingLabel={t("pulls.failed.regenerate.pending")}
          onTrigger={onRegenerate}
        />
      }
      detail={detail}
      heading={t("pulls.failed.heading")}
      headingId="failed-heading"
      note={note}
    />
  );
}
