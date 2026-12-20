import { useTranslation } from "react-i18next";
import { DispositionDecisions } from "types";

import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { useReviewSession } from "@web/features/review/session";
import {
  getRiskAttributeLabel,
  type RiskFlag,
} from "../../../../model/utils/view-model";
import styles from "./FlagLabel.module.scss";

export interface FlagLabelProps {
  flag: RiskFlag;
}

export function FlagLabel({ flag }: FlagLabelProps) {
  const { t } = useTranslation();
  const decision = useReviewSession(
    (state) => state.dispositions[flag.id]?.kind,
  );
  const label = getRiskAttributeLabel(t, flag.attr);
  const dismissed = decision === DispositionDecisions.DISMISSED;
  const addressed = decision === DispositionDecisions.ADDRESSED;
  let status: string = t("brief.inventory.open");
  if (dismissed) {
    status = t("brief.inventory.dismissed");
  } else if (addressed) {
    status = t("brief.group.addressed");
  }
  const warn = !dismissed && !addressed && !flag.deEmphasized;

  return (
    <span className={styles["flag"]} data-warning={warn}>
      <Icon name={IconNames.WARNING_DIAMOND} size={IconSizes.SM} />
      {label} · {status}
    </span>
  );
}
