import { Trans, useTranslation } from "react-i18next";
import { ConfigValueTypes, type InstanceConfigKey } from "types";

import { BreakablePath } from "@web/components/BreakablePath";
import type { ConfigValue } from "../../../types";
import { LINE_LIST_KEYS, UNSET_LABELS } from "../consts";
import styles from "./ConfigValueText.module.scss";

export interface ConfigValueTextProps {
  configKey: InstanceConfigKey;
  /** Absent when the key has no value in effect that the server knows. */
  value: ConfigValue | undefined;
}

/** A key's value as text: a credential shows the variable that holds it, never a value. An address or a path wraps after a slash. */
export function ConfigValueText({ configKey, value }: ConfigValueTextProps) {
  const { t } = useTranslation();

  if (value === undefined) {
    return <>{t(UNSET_LABELS[configKey] ?? "instance.value.notSet")}</>;
  }
  switch (value.type) {
    case ConfigValueTypes.SCALAR:
      if (typeof value.scalar === "boolean") {
        return (
          <>{t(value.scalar ? "instance.value.on" : "instance.value.off")}</>
        );
      }
      if (typeof value.scalar === "number") {
        return <span className={styles["number"]}>{value.scalar}</span>;
      }
      return (
        <code className={styles["code"]}>
          <BreakablePath path={value.scalar} />
        </code>
      );
    case ConfigValueTypes.LIST: {
      if (value.items.length === 0) {
        return <>{t("instance.value.none")}</>;
      }
      if (LINE_LIST_KEYS.has(configKey)) {
        return (
          <ul className={styles["lines"]}>
            {value.items.map((item) => (
              <li key={item}>
                <code className={styles["code"]}>{item}</code>
              </li>
            ))}
          </ul>
        );
      }
      const joined = value.items.join(", ");
      return <code className={styles["code"]}>{joined}</code>;
    }
    case ConfigValueTypes.VARIABLE:
      return (
        <Trans
          components={[
            <code key="variable" className={styles["code"]}>
              {value.variable}
            </code>,
          ]}
          i18nKey="instance.value.variable"
        />
      );
    default:
      return <>{t("instance.value.withheld")}</>;
  }
}
