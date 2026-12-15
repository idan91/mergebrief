import { FloatingPortal } from "@floating-ui/react";
import clsx from "clsx";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { BottomSheet } from "../../BottomSheet";
import { usePopoverContext } from "../../Popover/context";
import styles from "./Sheet.module.scss";

export interface DropdownSheetProps {
  /** Names both the sheet and its listbox. */
  label: string;
  className?: string | undefined;
  /** A search part is inside: the BottomSheet is then the one dialog. */
  searchable?: boolean | undefined;
  actions?: ReactNode;
  children: ReactNode;
}

/**
 * The list on a BottomSheet. The floating element is the sheet's whole
 * layer, so a press on its scrim or handle is never an outside press: the
 * scrim closes on its own click, after a slow tap has landed.
 */
export function DropdownSheet({
  label,
  className,
  actions,
  searchable = false,
  children,
}: DropdownSheetProps) {
  const { t } = useTranslation();
  const popover = usePopoverContext();
  if (!popover.open) {
    return null;
  }

  // Around a search part the BottomSheet is the one dialog and this box only
  // lays the part out: it takes no role, and so no name.
  const boxProps = searchable
    ? popover.getFloatingProps({ role: undefined })
    : popover.getFloatingProps();
  const boxLabel = searchable ? undefined : label;

  const sheet = (
    <div ref={popover.setFloating}>
      <BottomSheet
        close={popover.close}
        closeLabel={t("shell.sheet.close")}
        label={label}
      >
        <div
          {...boxProps}
          aria-label={boxLabel}
          className={clsx(styles["list"], className)}
          id={popover.panelId}
          tabIndex={-1}
        >
          {children}
        </div>
        {actions}
      </BottomSheet>
    </div>
  );

  if (!popover.portal) {
    return sheet;
  }
  return <FloatingPortal>{sheet}</FloatingPortal>;
}
