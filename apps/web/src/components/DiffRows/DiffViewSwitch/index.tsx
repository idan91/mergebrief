import { useTranslation } from "react-i18next";

import { Icon } from "../../Icon";
import { IconNames, IconSizes } from "../../Icon/types";
import { IconButton, IconButtonSizes } from "../../IconButton";
import { DIFF_VIEW_SWITCH_LABELS, DIFF_VIEW_SWITCH_ROTATIONS } from "../consts";
import type { DiffView } from "../types";

export interface DiffViewSwitchProps {
  /** The view a click leads to: the label names it and the icon turns to it. */
  target: DiffView;
  onToggle: () => void;
  testId: string;
  /** The key that makes the same switch, named to assistive tech. */
  shortcut?: string | undefined;
  /** Nothing to switch yet: the control shows where it will be used, dimmed and out of reach. */
  disabled?: boolean;
}

/** The one control that switches a diff between its split and unified views. */
export function DiffViewSwitch({
  target,
  onToggle,
  testId,
  shortcut,
  disabled = false,
}: DiffViewSwitchProps) {
  const { t } = useTranslation();

  return (
    <IconButton
      aria-keyshortcuts={shortcut}
      callout="left"
      data-target={target}
      data-testid={testId}
      disabled={disabled}
      inert={disabled}
      label={t(DIFF_VIEW_SWITCH_LABELS[target])}
      size={IconButtonSizes.MD}
      onClick={onToggle}
    >
      <Icon
        name={IconNames.COLUMNS}
        rotation={DIFF_VIEW_SWITCH_ROTATIONS[target]}
        size={IconSizes.MD}
      />
    </IconButton>
  );
}
