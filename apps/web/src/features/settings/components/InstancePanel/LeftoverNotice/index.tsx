import { useId, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { Button, ButtonSizes } from "@web/components/Button";
import { CONFIG_FILE } from "@web/utils/instance-config";
import { LEFTOVER_BODY_KEYS } from "./consts";
import styles from "./LeftoverNotice.module.scss";
import { LeftoverKinds } from "./types";
import { pickLeftoverKind } from "./utils";

export interface LeftoverNoticeProps {
  /** The config file's dotted keys still set for keys that moved to the database. */
  lines: readonly string[];
  /** The environment variables still set for a key or token a Connection holds. */
  variables: readonly string[];
}

/**
 * What the host still sets and nothing reads, above the sub-tabs on every
 * one: the only place the Instance tab names a leftover. No dismiss: the
 * next minor release will not start while a config file line is there. The
 * names sit behind a disclosure that stays mounted, so its button always
 * names the lists it controls.
 */
export function LeftoverNotice({ lines, variables }: LeftoverNoticeProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const listsId = useId();
  const linesLabelId = useId();
  const variablesLabelId = useId();
  const kind = pickLeftoverKind(lines.length, variables.length);
  const toggleLabel = open
    ? t("instance.leftovers.hide")
    : t("instance.leftovers.show");

  function readLead(): string {
    if (kind === LeftoverKinds.LINES) {
      return t("instance.leftovers.lead", { count: lines.length });
    }
    if (kind === LeftoverKinds.VARIABLES) {
      return t("instance.leftovers.variablesLead", { count: variables.length });
    }
    return t("instance.leftovers.mixedLead", {
      total: lines.length + variables.length,
    });
  }

  return (
    <section
      aria-label={t("instance.leftovers.label")}
      className={styles["notice"]}
    >
      <p className={styles["lead"]}>{readLead()}</p>
      {lines.length > 0 ? (
        <p className={styles["body"]}>{t("instance.leftovers.upgrade")}</p>
      ) : null}
      <Button
        aria-controls={listsId}
        aria-expanded={open}
        className={styles["toggle"]}
        size={ButtonSizes.SM}
        onClick={() => {
          setOpen(!open);
        }}
      >
        {toggleLabel}
      </Button>
      <div className={styles["lists"]} hidden={!open} id={listsId}>
        <p className={styles["body"]}>
          <Trans
            components={[
              <code key="file" className={styles["code"]}>
                {CONFIG_FILE}
              </code>,
            ]}
            i18nKey={LEFTOVER_BODY_KEYS[kind]}
          />
        </p>
        {lines.length > 0 ? (
          <div className={styles["group"]}>
            <p className={styles["groupLabel"]} id={linesLabelId}>
              {t("instance.livesIn.file")}
            </p>
            <ul aria-labelledby={linesLabelId} className={styles["names"]}>
              {lines.map((line) => (
                <li key={line}>
                  <code className={styles["code"]}>{line}</code>
                </li>
              ))}
            </ul>
          </div>
        ) : undefined}
        {variables.length > 0 ? (
          <div className={styles["group"]}>
            <p className={styles["groupLabel"]} id={variablesLabelId}>
              {t("instance.livesIn.environment")}
            </p>
            <ul aria-labelledby={variablesLabelId} className={styles["names"]}>
              {variables.map((variable) => (
                <li key={variable}>
                  <code className={styles["code"]}>{variable}</code>
                </li>
              ))}
            </ul>
          </div>
        ) : undefined}
      </div>
    </section>
  );
}
