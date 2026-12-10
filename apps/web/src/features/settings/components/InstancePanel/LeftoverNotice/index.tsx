import { useId, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { Button, ButtonSizes } from "@web/components/Button";
import { CONFIG_FILE } from "@web/utils/instance-config";
import styles from "./LeftoverNotice.module.scss";

export interface LeftoverNoticeProps {
  /** The config file's dotted keys still set for keys that moved to the database. */
  lines: readonly string[];
}

/**
 * The config file lines that are no longer read, above the sub-tabs on
 * every one. No dismiss: the next minor release will not start while they
 * are there. The lines sit behind a disclosure that stays mounted, so its
 * button always names the list it controls.
 */
export function LeftoverNotice({ lines }: LeftoverNoticeProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const linesId = useId();
  const toggleLabel = open
    ? t("instance.leftovers.hide")
    : t("instance.leftovers.show");

  return (
    <section
      aria-label={t("instance.leftovers.label")}
      className={styles["notice"]}
    >
      <p className={styles["lead"]}>
        {t("instance.leftovers.lead", { count: lines.length })}
      </p>
      <p className={styles["body"]}>
        <Trans
          components={[
            <code key="file" className={styles["code"]}>
              {CONFIG_FILE}
            </code>,
          ]}
          i18nKey="instance.leftovers.body"
        />
      </p>
      <Button
        aria-controls={linesId}
        aria-expanded={open}
        className={styles["toggle"]}
        size={ButtonSizes.SM}
        onClick={() => {
          setOpen(!open);
        }}
      >
        {toggleLabel}
      </Button>
      <ul className={styles["lines"]} hidden={!open} id={linesId}>
        {lines.map((line) => (
          <li key={line}>
            <code className={styles["code"]}>{line}</code>
          </li>
        ))}
      </ul>
    </section>
  );
}
