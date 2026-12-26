import {
  useId,
  useLayoutEffect,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { useTranslation } from "react-i18next";

import { CollapsibleBar } from "@web/components/CollapsibleBar";
import { BarHeadingLevels } from "@web/components/CollapsibleBar/types";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";

export interface BriefOverviewProps {
  /** True when the Overview left the page's head with the focus inside it. */
  heldFocus: RefObject<boolean>;
  /** The brief's own summary, which the explanation above takes the place of. */
  children: ReactNode;
}

export function BriefOverview({ heldFocus, children }: BriefOverviewProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const toggleId = useId();

  useLayoutEffect(() => {
    if (heldFocus.current) {
      heldFocus.current = false;
      document.getElementById(toggleId)?.focus({ preventScroll: true });
    }
  }, [heldFocus, toggleId]);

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
