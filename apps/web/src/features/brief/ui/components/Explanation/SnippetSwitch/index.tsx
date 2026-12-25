import { useTranslation } from "react-i18next";

import { Button, ButtonVariants } from "@web/components/Button";
import styles from "./SnippetSwitch.module.scss";

export interface SnippetSwitchProps {
  checked: boolean;
  onToggle: () => void;
}

/** Opens or closes the snippet of every main change at once. */
export function SnippetSwitch({ checked, onToggle }: SnippetSwitchProps) {
  const { t } = useTranslation();

  return (
    <Button
      variant={ButtonVariants.GHOST}
      className={styles["switch"]}
      role="switch"
      tabIndex={0}
      aria-checked={checked}
      onClick={onToggle}
    >
      {t("brief.outcome.showAll")}
      <span aria-hidden="true" className={styles["track"]} />
    </Button>
  );
}
