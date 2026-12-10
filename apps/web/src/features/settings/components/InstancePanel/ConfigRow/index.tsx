import { Trans, useTranslation } from "react-i18next";
import { KeyLocations, type InstanceConfigKey } from "types";

import { CONFIG_FILE } from "@web/utils/instance-config";
import type { InstanceConfigEntry } from "../../../types";
import { ConfigValueText } from "../ConfigValueText";
import { KEY_LABELS } from "../consts";
import styles from "./ConfigRow.module.scss";

export interface ConfigRowProps {
  configKey: InstanceConfigKey;
  entry: InstanceConfigEntry;
}

/** One key, read-only: its label, its value in effect and where it lives. */
export function ConfigRow({ configKey, entry }: ConfigRowProps) {
  const { t } = useTranslation();

  return (
    <div className={styles["row"]}>
      <dt className={styles["label"]}>{t(KEY_LABELS[configKey])}</dt>
      <dd className={styles["value"]}>
        <ConfigValueText configKey={configKey} value={entry.value} />
      </dd>
      <dd className={styles["where"]}>
        {entry.livesIn === KeyLocations.FILE ? (
          <Trans
            components={[
              <code key="file" className={styles["file"]}>
                {CONFIG_FILE}
              </code>,
            ]}
            i18nKey="instance.livesIn.file"
          />
        ) : undefined}
        {entry.livesIn === KeyLocations.DEFAULT
          ? t("instance.livesIn.default")
          : undefined}
      </dd>
    </div>
  );
}
