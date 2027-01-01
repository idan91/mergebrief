import { useTranslation } from "react-i18next";

import { Button, ButtonVariants } from "@web/components/Button";
import styles from "./SnippetSwitch.module.scss";

export interface SnippetSwitchProps {
  checked: boolean;
  describedBy?: string;
  onToggle: () => void;
}

export function SnippetSwitch({
  checked,
  onToggle,
  describedBy,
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
      {t("brief.outcome.showAll")}
      <span aria-hidden="true" className={styles["track"]} />
    </Button>
  );
}
