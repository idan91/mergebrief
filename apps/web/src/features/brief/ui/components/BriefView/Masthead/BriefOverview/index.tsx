import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { CollapsibleBar } from "@web/components/CollapsibleBar";
import { BarHeadingLevels } from "@web/components/CollapsibleBar/types";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";

export interface BriefOverviewProps {
  /** The brief's own summary, which the explanation above takes the place of. */
  children: ReactNode;
}

export function BriefOverview({ children }: BriefOverviewProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <CollapsibleBar
      headingLevel={BarHeadingLevels.H2}
      open={open}
      title={
        <>
          <Icon name={IconNames.LIST_BULLETS} size={IconSizes.LG} />
          {t("combined.explanation.overview")}
        </>
      }
      onToggle={() => setOpen(!open)}
    >
      {children}
    </CollapsibleBar>
  );
}
