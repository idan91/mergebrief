import { useTranslation } from "react-i18next";

import type { ChangeGroupCategory } from "types";
import {
  useReviewActions,
  useReviewSession,
  useReviewSessionActions,
} from "@web/features/review/session";
import { useFlagSurface } from "../../../../../hooks/useFlagSurface";
import { useDominantCategory } from "../../../hooks/useDominantCategory";
import {
  getCategoryInlineLabel,
  type AttributedGroupView,
  type BriefViewModel,
  type RiskFlag,
} from "../../../../../../model/utils/view-model";

const EMPTY_RISK_FLAGS: RiskFlag[] = [];

export interface AttributedGroupCardFacadeParams {
  group: AttributedGroupView;
  model: BriefViewModel;
}

/**
 * Group-scoped store slices and the card's risk/dominant actions. The flag
 * slice is the one a Changes section reads too, so both surfaces agree.
 */
export function useAttributedGroupCardFacade({
  group,
  model,
}: AttributedGroupCardFacadeParams) {
  const { t } = useTranslation();
  const groupFlags = model.flagsByGroup.get(group.id) ?? EMPTY_RISK_FLAGS;
  const dominant = useDominantCategory(group);
  const isReclassified = useReviewSession((state) =>
    state.reclassifiedGroups.has(group.id),
  );
  const flagSurface = useFlagSurface(groupFlags);
  const actions = useReviewSessionActions();
  const { announce } = useReviewActions();

  function chooseDominant(category: ChangeGroupCategory) {
    const categoryLabel = getCategoryInlineLabel(t, category);

    actions.reclassifyGroup(group.id, category);
    announce(t("brief.story.dominantAnnounce", { category: categoryLabel }));
  }

  return {
    groupFlags,
    dominant,
    isReclassified,
    dispositions: flagSurface.dispositions,
    flagsReadOnly: flagSurface.flagsReadOnly,
    flagsReadOnlyReason: flagSurface.flagsReadOnlyReason,
    selectedFlagSet: flagSurface.selectedFlagSet,
    reopenFlag: flagSurface.reopenFlag,
    chooseDominant,
    setDismissTarget: flagSurface.setDismissTarget,
    setEvidenceTarget: flagSurface.setEvidenceTarget,
    toggleRiskGroup: flagSurface.toggleRiskGroup,
  };
}
