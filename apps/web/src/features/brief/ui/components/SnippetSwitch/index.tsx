import { useTranslation } from "react-i18next";

import { Button, ButtonVariants } from "@web/components/Button";
import styles from "./SnippetSwitch.module.scss";

export interface SnippetSwitchProps {
  checked: boolean;
  /** What the switch shows all of; absent names the snippets. */
  label?: string;
  describedBy?: string;
  onToggle: () => void;
}

export function SnippetSwitch({
  checked,
  onToggle,
  describedBy,
  label,
}: SnippetSwitchProps) {
  const { t } = useTranslation();

  return (
    <Button
      variant={ButtonVariants.GHOST}
      className={styles["switch"]}
      role="switch"
      tabIndex={0}
      aria-checked={checked}
      aria-describedby={describedBy}
      onClick={onToggle}
    >
      {label ?? t("brief.outcome.showAll")}
      <span aria-hidden="true" className={styles["track"]} />
    </Button>
  );
}
