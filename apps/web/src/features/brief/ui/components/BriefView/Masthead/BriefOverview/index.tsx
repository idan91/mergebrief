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
  /** The length of the summary inside, shown beside the row's title. */
  words: number;
  /** The brief's own summary, which the explanation above takes the place of. */
  children: ReactNode;
}

export function BriefOverview({
  heldFocus,
  words,
  children,
}: BriefOverviewProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const toggleId = useTakeFocus(heldFocus);
  const summary = t("explanation.page.overviewWords", { count: words });

  return (
    <CollapsibleBar
      headingLevel={BarHeadingLevels.H2}
      open={open}
      summary={summary}
      toggleId={toggleId}
      title={
        <>
          <Icon name={IconNames.LIST_BULLETS} size={IconSizes.LG} />
          {t("explanation.page.overview")}
        </>
      }
      onToggle={() => setOpen(!open)}
    >
      {children}
    </CollapsibleBar>
  );
}
