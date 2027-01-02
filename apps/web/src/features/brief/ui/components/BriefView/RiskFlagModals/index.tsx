import { DismissModal, EvidenceModal } from "@web/features/review";
import { useReviewSession } from "@web/features/review/session";
import type { RiskFlag } from "../../../../model/utils/view-model";
import { useRiskFlagModalsFacade } from "./useRiskFlagModalsFacade";

export interface RiskFlagModalsProps {
  flagsById: Map<string, RiskFlag>;
}

export function RiskFlagModals({ flagsById }: RiskFlagModalsProps) {
  const comments = useReviewSession((state) => state.reviewComments);
  const facade = useRiskFlagModalsFacade({ flagsById });
  return (
    <>
      <DismissModal
        target={facade.dismissTarget}
        reason={facade.dismissReason}
        warned={facade.dismissWarned}
        cancel={facade.cancelDismiss}
        confirm={facade.confirmDismiss}
        setReason={facade.setDismissReason}
      />
      <EvidenceModal
        comments={comments}
        target={facade.evidenceTarget}
        cancel={facade.cancelEvidence}
        confirm={facade.confirmEvidence}
      />
    </>
  );
}
