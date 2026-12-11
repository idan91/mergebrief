import { useTranslation } from "react-i18next";

import { LinkButton } from "@web/components/LinkButton";
import styles from "./KnobDefault.module.scss";

export interface KnobDefaultProps {
  /** The knob's label, which names the action for a screen reader. */
  label: string;
  /** The read holds no value, so the engine's own default applies. */
  atDefault: boolean;
  /** Draws the default mark; off where the control already says it. */
  marksDefault: boolean;
  /** A save is under way, on this row or another, or this row's refused save is being read back. */
  busy: boolean;
  onUseDefault: () => void;
}

/** Beside a knob's control: the mark of a value left at its default, or the action that saves the default. */
export function KnobDefault({
  label,
  atDefault,
  marksDefault,
  busy,
  onUseDefault,
}: KnobDefaultProps) {
  const { t } = useTranslation();

  if (atDefault) {
    return marksDefault ? (
      <span className={styles["mark"]}>{t("instance.value.builtIn")}</span>
    ) : null;
  }
  return (
    <LinkButton
      aria-label={t("instance.knobs.useDefaultFor", { label })}
      className={styles["action"]}
      disabled={busy}
      onClick={onUseDefault}
    >
      {t("instance.knobs.useDefault")}
    </LinkButton>
  );
}
