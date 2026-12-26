import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { CollapsibleBar } from "@web/components/CollapsibleBar";
import { BarHeadingLevels } from "@web/components/CollapsibleBar/types";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import type { HeldFocus } from "../types";
import { useTakeFocus } from "../useTakeFocus";

export interface BriefOverviewProps {
  heldFocus: HeldFocus;
  /** The brief's own summary, which the explanation above takes the place of. */
  children: ReactNode;
}

export function BriefOverview({ heldFocus, children }: BriefOverviewProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const toggleId = useTakeFocus(heldFocus);

  return (
    <CollapsibleBar
      headingLevel={BarHeadingLevels.H2}
      open={open}
      toggleId={toggleId}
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
