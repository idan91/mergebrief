import { useTranslation } from "react-i18next";

import { SnippetSwitch } from "../../../SnippetSwitch";
import styles from "./CodeSwitch.module.scss";

export interface CodeSwitchProps {
  shown: boolean;
  toggle: () => void;
}

/** The phone's one switch over every chunk's code; the stylesheet hides it anywhere wider. */
export function CodeSwitch({ shown, toggle }: CodeSwitchProps) {
  const { t } = useTranslation();

  return (
    <div className={styles["row"]} data-testid="code-switch">
      <SnippetSwitch
        checked={shown}
        label={t("brief.mobile.showAllCode")}
        onToggle={toggle}
      />
    </div>
  );
}
