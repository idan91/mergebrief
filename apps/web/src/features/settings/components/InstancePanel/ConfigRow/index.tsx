import type { TranslationKey } from "i18n";
import { Trans, useTranslation } from "react-i18next";
import { KeyLocations, type InstanceConfigKey, type KeyLocation } from "types";

import { UnknownValues } from "@web/utils/open-enum/types";
import type { InstanceConfigEntry } from "../../../types";
import { ConfigValueText } from "../ConfigValueText";
import { KEY_LABELS } from "../consts";
import styles from "./ConfigRow.module.scss";

const LOCATION_LABELS: Readonly<Record<KeyLocation, TranslationKey>> = {
  [KeyLocations.FILE]: "instance.livesIn.file",
  [KeyLocations.DEFAULT]: "instance.livesIn.default",
  [KeyLocations.DATABASE]: "instance.livesIn.database",
  [KeyLocations.ENVIRONMENT]: "instance.livesIn.environment",
};

export interface ConfigRowProps {
  configKey: InstanceConfigKey;
  entry: InstanceConfigEntry;
}

/** One key, read-only: its label, its value in effect, where it lives, and the config file's line or the environment variable a moved key left behind. */
export function ConfigRow({ configKey, entry }: ConfigRowProps) {
  const { t } = useTranslation();
  // A location this bundle predates has no label; the row leaves the cell empty.
  const locationLabel =
    entry.livesIn === UnknownValues.UNKNOWN
      ? undefined
      : LOCATION_LABELS[entry.livesIn];

  return (
    <div className={styles["row"]}>
      <dt className={styles["label"]}>{t(KEY_LABELS[configKey])}</dt>
      <dd className={styles["value"]}>
        <ConfigValueText configKey={configKey} value={entry.value} />
        {entry.leftover === undefined ? undefined : (
          <p className={styles["leftover"]}>
            <Trans
              components={[
                <code key="line" className={styles["line"]}>
                  {entry.leftover}
                </code>,
              ]}
              i18nKey="instance.leftover"
            />
          </p>
        )}
        {entry.leftoverVariable === undefined ? undefined : (
          <p className={styles["leftover"]}>
            <Trans
              components={[
                <code key="variable" className={styles["line"]}>
                  {entry.leftoverVariable}
                </code>,
              ]}
              i18nKey="instance.leftoverVariable"
            />
          </p>
        )}
      </dd>
      <dd className={styles["where"]}>
        {locationLabel === undefined ? undefined : t(locationLabel)}
      </dd>
    </div>
  );
}
