import type { TranslationKey } from "i18n";
import { useTranslation } from "react-i18next";
import { KeyLocations, type InstanceConfigKey, type KeyLocation } from "types";

import { UnknownValues } from "@web/utils/open-enum/types";
import type { InstanceConfigEntry } from "../../../types";
import { ConfigValueText } from "../ConfigValueText";
import { KEY_LABELS } from "../consts";
import styles from "./ConfigRow.module.scss";
import { ConfigRowLayouts, type ConfigRowLayout } from "./types";

const LOCATION_LABELS: Readonly<Record<KeyLocation, TranslationKey>> = {
  [KeyLocations.FILE]: "instance.livesIn.file",
  [KeyLocations.DEFAULT]: "instance.livesIn.default",
  [KeyLocations.DATABASE]: "instance.livesIn.database",
  [KeyLocations.ENVIRONMENT]: "instance.livesIn.environment",
};

export interface ConfigRowProps {
  configKey: InstanceConfigKey;
  entry: InstanceConfigEntry;
  layout?: ConfigRowLayout;
}

/** One key, read-only: its label, its value in effect, where it lives, and the config file's line or the environment variable a moved key left behind. */
export function ConfigRow({
  configKey,
  entry,
  layout = ConfigRowLayouts.LINE,
}: ConfigRowProps) {
  const { t } = useTranslation();
  // A location this bundle predates has no label; the row leaves the cell empty.
  const locationLabel =
    entry.livesIn === UnknownValues.UNKNOWN
      ? undefined
      : LOCATION_LABELS[entry.livesIn];

  const label = t(KEY_LABELS[configKey]);
  const value = <ConfigValueText configKey={configKey} value={entry.value} />;
  const location = locationLabel === undefined ? undefined : t(locationLabel);

  if (layout === ConfigRowLayouts.TABLE) {
    return (
      <tr>
        <th scope="row">{label}</th>
        <td>{value}</td>
        <td>{location}</td>
      </tr>
    );
  }

  return (
    <div className={styles["row"]} data-layout={layout}>
      <dt className={styles["label"]}>{label}</dt>
      <dd className={styles["value"]}>{value}</dd>
      <dd className={styles["where"]}>{location}</dd>
    </div>
  );
}
