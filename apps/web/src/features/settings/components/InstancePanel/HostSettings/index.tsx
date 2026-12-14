import { useId } from "react";
import { Trans, useTranslation } from "react-i18next";

import { Icon } from "@web/components/Icon";
import { IconNames } from "@web/components/Icon/types";
import { CONFIG_FILE } from "@web/utils/instance-config";
import { ConfigRow } from "../ConfigRow";
import { ConfigRowLayouts } from "../ConfigRow/types";
import type { PresentKey } from "../types";
import styles from "./HostSettings.module.scss";

export interface HostSettingsProps {
  /** The sub-tab's keys that change only on the host, the ones the server sent. */
  rows: readonly PresentKey[];
}

/** The keys a sub-tab shows and never edits, in one list that says where each one is set and how to change it. */
export function HostSettings({ rows }: HostSettingsProps) {
  const { t } = useTranslation();
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className={styles["root"]}>
      <div className={styles["intro"]}>
        <h2 className={styles["heading"]} id={headingId}>
          <Icon name={IconNames.TERMINAL} />
          {t("instance.host.heading")}
        </h2>
        <p className={styles["note"]}>
          <Trans
            components={[
              <code key="file" className={styles["file"]}>
                {CONFIG_FILE}
              </code>,
            ]}
            i18nKey="instance.host.note"
          />
        </p>
        <details className={styles["details"]}>
          <summary>{t("instance.host.how")}</summary>
          <p className={styles["note"]}>{t("instance.host.restart")}</p>
          <p className={styles["note"]}>{t("instance.host.recreate")}</p>
        </details>
      </div>
      <table aria-labelledby={headingId} className={styles["rows"]}>
        <thead>
          <tr>
            <th scope="col">{t("instance.host.setting")}</th>
            <th scope="col">{t("instance.host.value")}</th>
            <th scope="col">{t("instance.host.source")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ configKey, entry }) => (
            <ConfigRow
              key={configKey}
              configKey={configKey}
              entry={entry}
              layout={ConfigRowLayouts.TABLE}
            />
          ))}
        </tbody>
      </table>
    </section>
  );
}
